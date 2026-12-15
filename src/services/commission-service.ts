import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "@/db";
import {
  commissionCalcLog,
  deals,
  invoices,
  payoutRuns,
  repTargets,
  runExceptions,
  salesReps,
} from "@/db/schema";
import { calculatePayoutRun } from "@/domain/calculator";
import { ingestMonthlySources, type RawXeroInvoice } from "@/domain/ingestion";
import { loadPolicyFromFile } from "@/domain/policy";
import type {
  CalcLogEntry,
  CalcSnapshot,
  DealRecord,
  DealStage,
  ExceptionSeverity,
  ExceptionStatus,
  ExceptionType,
  InvoiceRecord,
  InvoiceStatus,
  PolicyConfig,
  RepPayoutSummary,
  RepTarget,
  RunExceptionRecord,
  RunStatus,
  SalesRep,
  TeamName,
  XeroPayRunPreview,
} from "@/domain/types";
import { buildXeroPayRun } from "@/domain/xero-export";

export const DEFAULT_RUN_ID = "RUN-2026-11";
export const DEFAULT_PERIOD_MONTH = "2026-11";

export class CommissionServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "CommissionServiceError";
  }
}

export const ResolveExceptionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ASSIGN_OWNER"),
    staffId: z.string().min(1),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("ASSIGN_DEAL_ID"),
    dealId: z
      .string()
      .trim()
      .min(2)
      .regex(/^[A-Za-z0-9-]+$/, "Deal ID must be alphanumeric with hyphens"),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("EXCLUDE_ROW"),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("EXCLUDE_DUPLICATE"),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("KEEP_BOTH"),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("FIX_DATE"),
    fixedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("CONFIRM_OUT_OF_PERIOD"),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("SET_SPLIT"),
    ownerSplitPct: z.number().int().min(0).max(100),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal("SET_CLAWBACK_RATE"),
    rate: z.number().gt(0).lt(1),
    note: z.string().optional(),
  }),
]);

export type ResolveExceptionInput = z.infer<typeof ResolveExceptionSchema>;

export const UpdateDealSplitSchema = z.object({
  ownerSplitPct: z.number().int().min(0).max(100),
  note: z.string().optional(),
});

export type UpdateDealSplitInput = z.infer<typeof UpdateDealSplitSchema>;

export const TransitionRunStatusSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SUBMIT_TO_MARK") }),
  z.object({ action: z.literal("MARK_APPROVE") }),
  z.object({
    action: z.literal("MARK_REQUEST_UPDATE"),
    feedback: z.string().trim().min(1, "Please provide feedback for Karen"),
  }),
  z.object({ action: z.literal("KAREN_FINALIZE") }),
]);

export type TransitionRunStatusInput = z.infer<typeof TransitionRunStatusSchema>;

export interface PayoutRunSummary {
  runId: string;
  periodMonth: string;
  policyVersion: string;
  status: RunStatus;
  markFeedback: string | null;
  approvedByMark: string | null;
  approvedByKaren: string | null;
  createdAt: string;
}

export interface RunView {
  run: PayoutRunSummary | null;
  policy: PolicyConfig;
  rawPolicyYaml: string;
  reps: SalesRep[];
  targets: RepTarget[];
  deals: DealRecord[];
  exceptions: RunExceptionRecord[];
  logs: CalcLogEntry[];
  summaries: RepPayoutSummary[];
  openBlockerCount: number;
  openWarningCount: number;
  totals: {
    totalNetPayoutCents: number;
    totalXeroPayableCents: number;
    totalCarryForwardCents: number;
    includedCount: number;
    rolledOverCount: number;
    clawbackCount: number;
    excludedCount: number;
  };
}

export interface CommissionService {
  getCurrentRunView(): RunView;
  syncMonthlyRun(): RunView;
  resolveException(exceptionId: string, payload: ResolveExceptionInput): RunView;
  updateDealSplit(dealId: string, payload: UpdateDealSplitInput): RunView;
  recalculateRun(runId: string): RunView;
  transitionRunStatus(
    runId: string,
    payload: TransitionRunStatusInput,
  ): RunView;
  exportXeroRun(runId: string): XeroPayRunPreview;
  resetDemo(): RunView;
}

export function createCommissionService(
  db: AppDb,
  opts?: { mockDataDir?: string; policyPath?: string },
): CommissionService {
  const mockDataDir = opts?.mockDataDir ?? path.join(process.cwd(), "mock_data");
  const policyPath = opts?.policyPath;

  function loadPolicy() {
    return loadPolicyFromFile(policyPath);
  }

  function readReps(): SalesRep[] {
    return db
      .select()
      .from(salesReps)
      .all()
      .map((r) => ({
        staffId: r.staffId,
        workEmail: r.workEmail,
        payrollName: r.payrollName,
        aliases: JSON.parse(r.aliasesJson) as string[],
        hubspotOwnerId: r.hubspotOwnerId,
        xeroEmployeeId: r.xeroEmployeeId,
        slackUserId: r.slackUserId,
      }));
  }

  function readTargets(): RepTarget[] {
    return db
      .select()
      .from(repTargets)
      .all()
      .map((t) => ({
        targetId: t.targetId,
        staffId: t.staffId,
        team: t.team as TeamName,
        monthlyTargetCents: t.monthlyTargetCents,
        effectiveFrom: t.effectiveFrom,
        effectiveTo: t.effectiveTo,
        note: t.note,
      }));
  }

  function readDeals(): DealRecord[] {
    return db
      .select()
      .from(deals)
      .all()
      .map((d) => ({
        dealId: d.dealId,
        clientName: d.clientName,
        ownerStaffId: d.ownerStaffId,
        coOwnerStaffId: d.coOwnerStaffId,
        ownerSplitPct: d.ownerSplitPct,
        splitConfirmed: d.splitConfirmed === 1,
        splitNote: d.splitNote,
        closeDate: d.closeDate,
        valueCents: d.valueCents,
        stage: d.stage as DealStage,
        cancelledDate: d.cancelledDate,
        clawbackRateOverride: d.clawbackRateOverride,
        isExcluded: d.isExcluded === 1,
        exclusionReason: d.exclusionReason,
      }));
  }

  function readInvoices(): InvoiceRecord[] {
    return db
      .select()
      .from(invoices)
      .all()
      .map((i) => ({
        invoiceId: i.invoiceId,
        xeroInvoiceId: i.xeroInvoiceId,
        dealId: i.dealId,
        status: i.status as InvoiceStatus,
        totalAmountCents: i.totalAmountCents,
        amountPaidCents: i.amountPaidCents,
        amountDueCents: i.amountDueCents,
        fullyPaidDate: i.fullyPaidDate,
      }));
  }

  function readExceptions(runId: string): RunExceptionRecord[] {
    return db
      .select()
      .from(runExceptions)
      .where(eq(runExceptions.runId, runId))
      .all()
      .map((e) => ({
        exceptionId: e.exceptionId,
        runId: e.runId,
        severity: e.severity as ExceptionSeverity,
        type: e.type as ExceptionType,
        status: e.status as ExceptionStatus,
        dealId: e.dealId,
        sourceRowRef: e.sourceRowRef,
        title: e.title,
        description: e.description,
        rawPayload: JSON.parse(e.rawPayloadJson) as Record<string, unknown>,
        resolutionAction: e.resolutionAction,
        resolutionNote: e.resolutionNote,
        syncBackToSource: e.syncBackToSource === 1,
        resolvedAt: e.resolvedAt,
      }));
  }

  function readRun(runId: string): PayoutRunSummary | null {
    const row = db
      .select()
      .from(payoutRuns)
      .where(eq(payoutRuns.runId, runId))
      .get();
    if (!row) return null;
    return {
      runId: row.runId,
      periodMonth: row.periodMonth,
      policyVersion: row.policyVersion,
      status: row.status as RunStatus,
      markFeedback: row.markFeedback,
      approvedByMark: row.approvedByMark,
      approvedByKaren: row.approvedByKaren,
      createdAt: row.createdAt,
    };
  }

  function ensureDraftRun(runId: string): PayoutRunSummary {
    const run = readRun(runId);
    if (!run) {
      throw new CommissionServiceError(`Payout run ${runId} not found`, 404);
    }
    if (run.status !== "DRAFT") {
      throw new CommissionServiceError(
        `Run ${runId} is ${run.status} and cannot be modified; only DRAFT runs can be edited`,
        409,
      );
    }
    return run;
  }

  function persistCalculation(runId: string, periodMonth: string) {
    const { policy } = loadPolicy();
    const repList = readReps();
    const targetList = readTargets();
    const dealList = readDeals();
    const invoiceList = readInvoices();

    const calc = calculatePayoutRun({
      runId,
      periodMonth,
      reps: repList,
      targets: targetList,
      deals: dealList,
      invoices: invoiceList,
      policy,
    });

    db.delete(commissionCalcLog).where(eq(commissionCalcLog.runId, runId)).run();
    for (const log of calc.logs) {
      db.insert(commissionCalcLog)
        .values({
          logId: log.logId,
          runId: log.runId,
          staffId: log.staffId,
          dealId: log.dealId,
          outcome: log.outcome,
          splitPctApplied: log.splitPctApplied,
          creditedValueCents: log.creditedValueCents,
          appliedRate: log.appliedRate,
          commissionAmountCents: log.commissionAmountCents,
          ruleReason: log.ruleReason,
          calcSnapshotJson: JSON.stringify(log.calcSnapshot),
        })
        .run();
    }

    return calc;
  }

  function getCurrentRunView(): RunView {
    const { policy, rawYaml } = loadPolicy();
    const run = readRun(DEFAULT_RUN_ID);
    const repList = readReps();
    const targetList = readTargets();
    const dealList = readDeals();

    if (!run) {
      return {
        run: null,
        policy,
        rawPolicyYaml: rawYaml,
        reps: repList,
        targets: targetList,
        deals: dealList,
        exceptions: [],
        logs: [],
        summaries: [],
        openBlockerCount: 0,
        openWarningCount: 0,
        totals: {
          totalNetPayoutCents: 0,
          totalXeroPayableCents: 0,
          totalCarryForwardCents: 0,
          includedCount: 0,
          rolledOverCount: 0,
          clawbackCount: 0,
          excludedCount: 0,
        },
      };
    }

    const invoiceList = readInvoices();
    const exceptionsList = readExceptions(run.runId);
    const storedLogs = db
      .select()
      .from(commissionCalcLog)
      .where(eq(commissionCalcLog.runId, run.runId))
      .all();

    const dealById = new Map(dealList.map((d) => [d.dealId, d]));
    const calc = calculatePayoutRun({
      runId: run.runId,
      periodMonth: run.periodMonth,
      reps: repList,
      targets: targetList,
      deals: dealList,
      invoices: invoiceList,
      policy,
    });

    const hydratedLogs: CalcLogEntry[] = storedLogs.map((l) => {
      const deal = dealById.get(l.dealId);
      return {
        logId: l.logId,
        runId: l.runId,
        staffId: l.staffId,
        dealId: l.dealId,
        clientName: deal?.clientName ?? l.dealId,
        closeDate: deal?.closeDate ?? "",
        outcome: l.outcome as CalcLogEntry["outcome"],
        splitPctApplied: l.splitPctApplied,
        creditedValueCents: l.creditedValueCents,
        appliedRate: l.appliedRate,
        commissionAmountCents: l.commissionAmountCents,
        ruleReason: l.ruleReason,
        calcSnapshot: JSON.parse(l.calcSnapshotJson) as CalcSnapshot,
      };
    });

    const openBlockerCount = exceptionsList.filter(
      (e) => e.severity === "BLOCKER" && e.status === "OPEN",
    ).length;
    const openWarningCount = exceptionsList.filter(
      (e) => e.severity === "WARNING" && e.status === "OPEN",
    ).length;

    return {
      run,
      policy,
      rawPolicyYaml: rawYaml,
      reps: repList,
      targets: targetList,
      deals: dealList,
      exceptions: exceptionsList,
      logs: hydratedLogs,
      summaries: calc.summaries,
      openBlockerCount,
      openWarningCount,
      totals: calc.totals,
    };
  }

  function clearRunTables() {
    db.delete(runExceptions).run();
    db.delete(commissionCalcLog).run();
    db.delete(payoutRuns).run();
    db.delete(invoices).run();
    db.delete(deals).run();
    db.delete(repTargets).run();
    db.delete(salesReps).run();
  }

  function syncMonthlyRun(): RunView {
    const { policy } = loadPolicy();
    const repsData = JSON.parse(
      fs.readFileSync(path.join(mockDataDir, "reps_and_targets.json"), "utf8"),
    ) as { reps: SalesRep[]; targets: RepTarget[] };
    const hubspotCsv = fs.readFileSync(
      path.join(mockDataDir, "hubspot_nov_2026.csv"),
      "utf8",
    );
    const xeroInvoices = JSON.parse(
      fs.readFileSync(
        path.join(mockDataDir, "xero_invoices_nov_2026.json"),
        "utf8",
      ),
    ) as RawXeroInvoice[];
    const octoberRollovers = JSON.parse(
      fs.readFileSync(
        path.join(mockDataDir, "october_rollovers.json"),
        "utf8",
      ),
    );
    const opsCancellations = JSON.parse(
      fs.readFileSync(
        path.join(mockDataDir, "ops_cancellations.json"),
        "utf8",
      ),
    );
    const slackSplits = JSON.parse(
      fs.readFileSync(path.join(mockDataDir, "slack_splits.json"), "utf8"),
    );

    const ingested = ingestMonthlySources(
      {
        periodMonth: DEFAULT_PERIOD_MONTH,
        hubspotCsv,
        xeroInvoices,
        reps: repsData.reps,
        octoberRollovers,
        opsCancellations,
        slackSplits,
      },
      policy,
    );

    // Idempotent full reset & re-ingest for November demo run (atomic transaction)
    db.transaction(() => {
      clearRunTables();

      for (const rep of repsData.reps) {
        db.insert(salesReps)
          .values({
            staffId: rep.staffId,
            workEmail: rep.workEmail,
            payrollName: rep.payrollName,
            aliasesJson: JSON.stringify(rep.aliases),
            hubspotOwnerId: rep.hubspotOwnerId,
            xeroEmployeeId: rep.xeroEmployeeId,
            slackUserId: rep.slackUserId,
          })
          .run();
      }

      for (const t of repsData.targets) {
        db.insert(repTargets)
          .values({
            targetId: t.targetId,
            staffId: t.staffId,
            team: t.team,
            monthlyTargetCents: t.monthlyTargetCents,
            effectiveFrom: t.effectiveFrom,
            effectiveTo: t.effectiveTo,
            note: t.note,
          })
          .run();
      }

      for (const d of ingested.deals) {
        db.insert(deals)
          .values({
            dealId: d.dealId,
            clientName: d.clientName,
            ownerStaffId: d.ownerStaffId,
            coOwnerStaffId: d.coOwnerStaffId,
            ownerSplitPct: d.ownerSplitPct,
            splitConfirmed: d.splitConfirmed ? 1 : 0,
            splitNote: d.splitNote,
            closeDate: d.closeDate,
            valueCents: d.valueCents,
            stage: d.stage,
            cancelledDate: d.cancelledDate,
            clawbackRateOverride: d.clawbackRateOverride,
            isExcluded: d.isExcluded ? 1 : 0,
            exclusionReason: d.exclusionReason,
          })
          .run();
      }

      for (const inv of ingested.invoices) {
        db.insert(invoices)
          .values({
            invoiceId: inv.invoiceId,
            xeroInvoiceId: inv.xeroInvoiceId,
            dealId: inv.dealId,
            status: inv.status,
            totalAmountCents: inv.totalAmountCents,
            amountPaidCents: inv.amountPaidCents,
            amountDueCents: inv.amountDueCents,
            fullyPaidDate: inv.fullyPaidDate,
          })
          .run();
      }

      db.insert(payoutRuns)
        .values({
          runId: DEFAULT_RUN_ID,
          periodMonth: DEFAULT_PERIOD_MONTH,
          policyVersion: policy.version,
          status: "DRAFT",
          markFeedback: null,
          approvedByMark: null,
          approvedByKaren: null,
          createdAt: new Date().toISOString(),
        })
        .run();

      for (const ex of ingested.exceptions) {
        db.insert(runExceptions)
          .values({
            exceptionId: ex.exceptionId,
            runId: DEFAULT_RUN_ID,
            severity: ex.severity,
            type: ex.type,
            status: ex.status,
            dealId: ex.dealId,
            sourceRowRef: ex.sourceRowRef,
            title: ex.title,
            description: ex.description,
            rawPayloadJson: JSON.stringify(ex.rawPayload),
            resolutionAction: ex.severity === "AUTO_CLEANED" ? "AUTO" : null,
            resolutionNote: null,
            syncBackToSource: 0,
            resolvedAt:
              ex.severity === "AUTO_CLEANED" ? new Date().toISOString() : null,
          })
          .run();
      }

      persistCalculation(DEFAULT_RUN_ID, DEFAULT_PERIOD_MONTH);
    });
    return getCurrentRunView();
  }

  const ACTION_ALLOWED_TYPES: Record<
    ResolveExceptionInput["action"],
    ExceptionType[]
  > = {
    ASSIGN_OWNER: ["MISSING_OWNER"],
    ASSIGN_DEAL_ID: ["MISSING_DEAL_ID"],
    EXCLUDE_ROW: ["MISSING_OWNER", "MISSING_DEAL_ID"],
    EXCLUDE_DUPLICATE: ["SUSPECTED_DUPLICATE"],
    KEEP_BOTH: ["SUSPECTED_DUPLICATE"],
    FIX_DATE: ["DATE_SWAP"],
    CONFIRM_OUT_OF_PERIOD: ["DATE_SWAP"],
    SET_SPLIT: ["UNCONFIRMED_SPLIT"],
    SET_CLAWBACK_RATE: ["CLAWBACK_RATE_CHECK"],
  };

  function resolveException(
    exceptionId: string,
    payload: ResolveExceptionInput,
  ): RunView {
    const parsed = ResolveExceptionSchema.parse(payload);

    db.transaction(() => {
      const existing = db
        .select()
        .from(runExceptions)
        .where(eq(runExceptions.exceptionId, exceptionId))
        .get();

      if (!existing) {
        throw new CommissionServiceError(
          `Exception ${exceptionId} not found`,
          404,
        );
      }

      const run = ensureDraftRun(existing.runId);

      if (existing.status !== "OPEN") {
        throw new CommissionServiceError(
          `Exception ${exceptionId} is already ${existing.status}`,
          409,
        );
      }

      const allowedTypes = ACTION_ALLOWED_TYPES[parsed.action];
      if (!allowedTypes.includes(existing.type as ExceptionType)) {
        throw new CommissionServiceError(
          `Action ${parsed.action} is not valid for ${existing.type} exceptions`,
          400,
        );
      }

      const raw = JSON.parse(existing.rawPayloadJson) as Record<string, unknown>;
      const now = new Date().toISOString();
      let syncBack = 0;
      let resolvedDealId = existing.dealId;
      let newStatus: ExceptionStatus = "RESOLVED";

      switch (parsed.action) {
        case "ASSIGN_OWNER": {
          const rep = db
            .select()
            .from(salesReps)
            .where(eq(salesReps.staffId, parsed.staffId))
            .get();
          if (!rep) {
            throw new CommissionServiceError(
              `Sales rep ${parsed.staffId} not found`,
              400,
            );
          }
          const dealId = String(raw.dealId);
          const alreadyDeal = db
            .select()
            .from(deals)
            .where(eq(deals.dealId, dealId))
            .get();
          if (alreadyDeal) {
            throw new CommissionServiceError(
              `Deal ID ${dealId} already exists in ledger`,
              409,
            );
          }
          db.insert(deals)
            .values({
              dealId,
              clientName: String(raw.clientName),
              ownerStaffId: parsed.staffId,
              coOwnerStaffId: (raw.coOwnerStaffId as string | null) ?? null,
              ownerSplitPct: raw.coOwnerStaffId ? 50 : 100,
              splitConfirmed: raw.coOwnerStaffId ? 0 : 1,
              splitNote: null,
              closeDate: String(raw.closeDate),
              valueCents: Number(raw.valueCents),
              stage: String(raw.stage),
              cancelledDate: null,
              clawbackRateOverride: null,
              isExcluded: 0,
              exclusionReason: null,
            })
            .run();

          const rawInv = raw.invoice as RawXeroInvoice | null;
          if (rawInv) {
            db.insert(invoices)
              .values({
                invoiceId: rawInv.invoiceId,
                xeroInvoiceId: rawInv.xeroInvoiceId,
                dealId,
                status: rawInv.status,
                totalAmountCents: rawInv.totalAmountCents,
                amountPaidCents: rawInv.amountPaidCents,
                amountDueCents: rawInv.amountDueCents,
                fullyPaidDate: rawInv.fullyPaidDate,
              })
              .run();
          }
          resolvedDealId = dealId;
          syncBack = 1;
          break;
        }

        case "ASSIGN_DEAL_ID": {
          const candidateLower = parsed.dealId.toLowerCase();
          const dealConflict = db
            .select({ dealId: deals.dealId })
            .from(deals)
            .all()
            .find((d) => d.dealId.toLowerCase() === candidateLower);
          const quarantinedConflict = db
            .select({
              exceptionId: runExceptions.exceptionId,
              dealId: runExceptions.dealId,
            })
            .from(runExceptions)
            .where(eq(runExceptions.runId, run.runId))
            .all()
            .find(
              (e) =>
                e.exceptionId !== exceptionId &&
                e.dealId !== null &&
                e.dealId.toLowerCase() === candidateLower,
            );

          if (dealConflict || quarantinedConflict) {
            throw new CommissionServiceError(
              `Deal ID ${parsed.dealId} already exists`,
              409,
            );
          }

          const ownerStaffId = String(raw.ownerStaffId ?? "");
          if (!ownerStaffId) {
            throw new CommissionServiceError(
              "Quarantined row has no valid owner staff ID",
              400,
            );
          }

          db.insert(deals)
            .values({
              dealId: parsed.dealId,
              clientName: String(raw.clientName),
              ownerStaffId,
              coOwnerStaffId: (raw.coOwnerStaffId as string | null) ?? null,
              ownerSplitPct: raw.coOwnerStaffId ? 50 : 100,
              splitConfirmed: raw.coOwnerStaffId ? 0 : 1,
              splitNote: null,
              closeDate: String(raw.closeDate),
              valueCents: Number(raw.valueCents),
              stage: String(raw.stage),
              cancelledDate: null,
              clawbackRateOverride: null,
              isExcluded: 0,
              exclusionReason: null,
            })
            .run();

          const rawInv = raw.invoice as RawXeroInvoice | null;
          if (rawInv) {
            db.insert(invoices)
              .values({
                invoiceId: rawInv.invoiceId,
                xeroInvoiceId: rawInv.xeroInvoiceId,
                dealId: parsed.dealId,
                status: rawInv.status,
                totalAmountCents: rawInv.totalAmountCents,
                amountPaidCents: rawInv.amountPaidCents,
                amountDueCents: rawInv.amountDueCents,
                fullyPaidDate: rawInv.fullyPaidDate,
              })
              .run();
          }
          resolvedDealId = parsed.dealId;
          syncBack = 1;
          break;
        }

        case "EXCLUDE_ROW": {
          // Quarantined row stays out of deals; simply mark exception resolved
          break;
        }

        case "EXCLUDE_DUPLICATE": {
          if (!existing.dealId) {
            throw new CommissionServiceError("Exception has no deal ID", 400);
          }
          const dupOf = String(raw.duplicateOfDealId ?? "existing deal");
          db.update(deals)
            .set({
              isExcluded: 1,
              exclusionReason:
                parsed.note ?? `Excluded as duplicate of ${dupOf}`,
            })
            .where(eq(deals.dealId, existing.dealId))
            .run();
          syncBack = 1;
          break;
        }

        case "KEEP_BOTH": {
          if (existing.dealId) {
            db.update(deals)
              .set({ isExcluded: 0, exclusionReason: null })
              .where(eq(deals.dealId, existing.dealId))
              .run();
          }
          newStatus = "ACKNOWLEDGED";
          break;
        }

        case "FIX_DATE": {
          if (!existing.dealId) {
            throw new CommissionServiceError("Exception has no deal ID", 400);
          }
          db.update(deals)
            .set({
              closeDate: parsed.fixedDate,
              isExcluded: 0,
              exclusionReason: null,
            })
            .where(eq(deals.dealId, existing.dealId))
            .run();
          syncBack = 1;
          break;
        }

        case "CONFIRM_OUT_OF_PERIOD": {
          if (!existing.dealId) {
            throw new CommissionServiceError("Exception has no deal ID", 400);
          }
          db.update(deals)
            .set({
              isExcluded: 1,
              exclusionReason:
                parsed.note ??
                `Confirmed close date ${String(raw.isoDate)} is outside ${run.periodMonth}`,
            })
            .where(eq(deals.dealId, existing.dealId))
            .run();
          break;
        }

        case "SET_SPLIT": {
          if (!existing.dealId) {
            throw new CommissionServiceError("Exception has no deal ID", 400);
          }
          db.update(deals)
            .set({
              ownerSplitPct: parsed.ownerSplitPct,
              splitConfirmed: 1,
              splitNote:
                parsed.note ??
                `Confirmed ${parsed.ownerSplitPct}/${100 - parsed.ownerSplitPct} by Finance`,
            })
            .where(eq(deals.dealId, existing.dealId))
            .run();
          break;
        }

        case "SET_CLAWBACK_RATE": {
          if (!existing.dealId) {
            throw new CommissionServiceError("Exception has no deal ID", 400);
          }
          db.update(deals)
            .set({ clawbackRateOverride: parsed.rate })
            .where(eq(deals.dealId, existing.dealId))
            .run();
          break;
        }
      }

      db.update(runExceptions)
        .set({
          status: newStatus,
          dealId: resolvedDealId,
          resolutionAction: parsed.action,
          resolutionNote: parsed.note ?? null,
          syncBackToSource: syncBack,
          resolvedAt: now,
        })
        .where(eq(runExceptions.exceptionId, exceptionId))
        .run();

      persistCalculation(run.runId, run.periodMonth);
    });

    return getCurrentRunView();
  }

  function updateDealSplit(
    dealId: string,
    payload: UpdateDealSplitInput,
  ): RunView {
    const parsed = UpdateDealSplitSchema.parse(payload);
    db.transaction(() => {
      const run = ensureDraftRun(DEFAULT_RUN_ID);
      const deal = db
        .select()
        .from(deals)
        .where(eq(deals.dealId, dealId))
        .get();
      if (!deal) {
        throw new CommissionServiceError(`Deal ${dealId} not found`, 404);
      }
      if (!deal.coOwnerStaffId) {
        throw new CommissionServiceError(
          `Deal ${dealId} has no co-owner and cannot be split`,
          400,
        );
      }

      db.update(deals)
        .set({
          ownerSplitPct: parsed.ownerSplitPct,
          splitConfirmed: 1,
          splitNote:
            parsed.note ??
            `Updated to ${parsed.ownerSplitPct}/${100 - parsed.ownerSplitPct} by Finance`,
        })
        .where(eq(deals.dealId, dealId))
        .run();

      const openSplitWarn = db
        .select()
        .from(runExceptions)
        .where(eq(runExceptions.dealId, dealId))
        .all()
        .find((e) => e.type === "UNCONFIRMED_SPLIT" && e.status === "OPEN");
      if (openSplitWarn) {
        db.update(runExceptions)
          .set({
            status: "RESOLVED",
            resolutionAction: "SET_SPLIT",
            resolutionNote: parsed.note ?? null,
            resolvedAt: new Date().toISOString(),
          })
          .where(eq(runExceptions.exceptionId, openSplitWarn.exceptionId))
          .run();
      }

      persistCalculation(run.runId, run.periodMonth);
    });
    return getCurrentRunView();
  }

  function recalculateRun(runId: string): RunView {
    db.transaction(() => {
      const run = ensureDraftRun(runId);
      persistCalculation(run.runId, run.periodMonth);
    });
    return getCurrentRunView();
  }

  function transitionRunStatus(
    runId: string,
    payload: TransitionRunStatusInput,
  ): RunView {
    const parsed = TransitionRunStatusSchema.parse(payload);
    db.transaction(() => {
      const run = readRun(runId);
      if (!run) {
        throw new CommissionServiceError(`Payout run ${runId} not found`, 404);
      }

      const now = new Date().toISOString();

      switch (parsed.action) {
        case "SUBMIT_TO_MARK": {
          if (run.status !== "DRAFT") {
            throw new CommissionServiceError(
              `Only DRAFT runs can be submitted to Mark (current: ${run.status})`,
              409,
            );
          }
          const openBlockers = readExceptions(runId).filter(
            (e) => e.severity === "BLOCKER" && e.status === "OPEN",
          );
          if (openBlockers.length > 0) {
            throw new CommissionServiceError(
              `Cannot submit to Mark: ${openBlockers.length} open blocker(s) must be resolved first`,
              409,
            );
          }
          persistCalculation(run.runId, run.periodMonth);
          db.update(payoutRuns)
            .set({ status: "PENDING_MARK", markFeedback: null })
            .where(eq(payoutRuns.runId, runId))
            .run();
          break;
        }

        case "MARK_APPROVE": {
          if (run.status !== "PENDING_MARK") {
            throw new CommissionServiceError(
              `Only PENDING_MARK runs can be approved by Mark (current: ${run.status})`,
              409,
            );
          }
          db.update(payoutRuns)
            .set({
              status: "APPROVED",
              approvedByMark: `Mark Ellis @ ${now}`,
              markFeedback: null,
            })
            .where(eq(payoutRuns.runId, runId))
            .run();
          break;
        }

        case "MARK_REQUEST_UPDATE": {
          if (run.status !== "PENDING_MARK") {
            throw new CommissionServiceError(
              `Only PENDING_MARK runs can be returned for update (current: ${run.status})`,
              409,
            );
          }
          db.update(payoutRuns)
            .set({
              status: "DRAFT",
              markFeedback: parsed.feedback,
            })
            .where(eq(payoutRuns.runId, runId))
            .run();
          break;
        }

        case "KAREN_FINALIZE": {
          if (run.status !== "APPROVED") {
            throw new CommissionServiceError(
              `Only APPROVED runs can be finalized to PAID (current: ${run.status})`,
              409,
            );
          }
          db.update(payoutRuns)
            .set({
              status: "PAID",
              approvedByKaren: `Karen Doyle @ ${now}`,
            })
            .where(eq(payoutRuns.runId, runId))
            .run();
          break;
        }
      }
    });

    return getCurrentRunView();
  }

  function exportXeroRun(runId: string): XeroPayRunPreview {
    const run = readRun(runId);
    if (!run) {
      throw new CommissionServiceError(`Payout run ${runId} not found`, 404);
    }
    if (run.status !== "APPROVED" && run.status !== "PAID") {
      throw new CommissionServiceError(
        `Xero Payroll export requires Mark's approval first (current status: ${run.status})`,
        409,
      );
    }
    const { policy } = loadPolicy();
    const repList = readReps();
    const targetList = readTargets();
    const dealList = readDeals();
    const invoiceList = readInvoices();

    const calc = calculatePayoutRun({
      runId: run.runId,
      periodMonth: run.periodMonth,
      reps: repList,
      targets: targetList,
      deals: dealList,
      invoices: invoiceList,
      policy,
    });

    return buildXeroPayRun({
      runId: run.runId,
      periodMonth: run.periodMonth,
      policyVersion: run.policyVersion,
      reps: repList,
      summaries: calc.summaries,
    });
  }

  function resetDemo(): RunView {
    db.transaction(() => {
      clearRunTables();
    });
    return getCurrentRunView();
  }

  return {
    getCurrentRunView,
    syncMonthlyRun,
    resolveException,
    updateDealSplit,
    recalculateRun,
    transitionRunStatus,
    exportXeroRun,
    resetDemo,
  };
}
