import type {
  CalcLogEntry,
  CalcSnapshot,
  DealRecord,
  InvoiceRecord,
  PolicyConfig,
  RepPayoutSummary,
  RepTarget,
  SalesRep,
} from "./types";

export function daysBetweenIso(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export function splitCents(
  totalCents: number,
  ownerPct: number,
): { ownerCents: number; coOwnerCents: number } {
  const ownerCents = Math.round((totalCents * ownerPct) / 100);
  const coOwnerCents = totalCents - ownerCents;
  return { ownerCents, coOwnerCents };
}

function getMonthBounds(periodMonth: string): { start: string; end: string } {
  const [yearStr, monthStr] = periodMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${periodMonth}-01`,
    end: `${periodMonth}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function resolveRepTarget(
  staffId: string,
  periodMonth: string,
  targets: RepTarget[],
  policy: PolicyConfig,
): RepTarget {
  const { start, end } = getMonthBounds(periodMonth);
  const matching = targets
    .filter(
      (t) =>
        t.staffId === staffId &&
        t.effectiveFrom <= end &&
        (t.effectiveTo === null || t.effectiveTo >= start),
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  if (matching.length > 0) {
    return matching[0];
  }

  return {
    targetId: `FALLBACK-${staffId}`,
    staffId,
    team: "SMB",
    monthlyTargetCents: policy.teamTargetsCents.SMB,
    effectiveFrom: policy.effectiveFrom,
    effectiveTo: null,
    note: "Policy default fallback",
  };
}

interface ParticipantSlice {
  deal: DealRecord;
  invoice: InvoiceRecord | null;
  staffId: string;
  splitPct: number;
  creditedCents: number;
}

export interface CalculatePayoutInput {
  runId: string;
  periodMonth: string;
  reps: SalesRep[];
  targets: RepTarget[];
  deals: DealRecord[];
  invoices: InvoiceRecord[];
  policy: PolicyConfig;
}

export interface CalculatePayoutOutput {
  logs: CalcLogEntry[];
  summaries: RepPayoutSummary[];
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

export function calculatePayoutRun(
  input: CalculatePayoutInput,
): CalculatePayoutOutput {
  const { runId, periodMonth, reps, targets, deals, invoices, policy } = input;
  const invoiceByDealId = new Map<string, InvoiceRecord>();
  for (const inv of invoices) {
    invoiceByDealId.set(inv.dealId, inv);
  }

  const slicesByStaff = new Map<string, ParticipantSlice[]>();
  for (const rep of reps) {
    slicesByStaff.set(rep.staffId, []);
  }

  for (const deal of deals) {
    const invoice = invoiceByDealId.get(deal.dealId) ?? null;
    if (deal.coOwnerStaffId) {
      const ownerPct =
        deal.splitNote !== null
          ? deal.ownerSplitPct
          : policy.splits.defaultOwnerPct;
      const { ownerCents, coOwnerCents } = splitCents(
        deal.valueCents,
        ownerPct,
      );
      slicesByStaff.get(deal.ownerStaffId)?.push({
        deal,
        invoice,
        staffId: deal.ownerStaffId,
        splitPct: ownerPct,
        creditedCents: ownerCents,
      });
      slicesByStaff.get(deal.coOwnerStaffId)?.push({
        deal,
        invoice,
        staffId: deal.coOwnerStaffId,
        splitPct: 100 - ownerPct,
        creditedCents: coOwnerCents,
      });
    } else {
      slicesByStaff.get(deal.ownerStaffId)?.push({
        deal,
        invoice,
        staffId: deal.ownerStaffId,
        splitPct: 100,
        creditedCents: deal.valueCents,
      });
    }
  }

  const logs: CalcLogEntry[] = [];
  const summaries: RepPayoutSummary[] = [];
  let logSeq = 1;
  const nextLogId = () => `LOG-${String(logSeq++).padStart(4, "0")}`;

  for (const rep of reps) {
    const target = resolveRepTarget(rep.staffId, periodMonth, targets, policy);
    const slices = slicesByStaff.get(rep.staffId) ?? [];

    const includedCandidates: Array<{
      slice: ParticipantSlice;
      sortDate: string;
      isRollover: boolean;
    }> = [];
    const deferredEntries: Omit<CalcLogEntry, "logId">[] = [];

    for (const slice of slices) {
      const { deal, invoice, splitPct, creditedCents } = slice;
      const baseSnapshot = (): CalcSnapshot => ({
        policyVersion: policy.version,
        targetCents: target.monthlyTargetCents,
        team: target.team,
        targetNote: target.note,
        cumBeforeCents: 0,
        cumAfterCents: 0,
        basePortionCents: 0,
        baseCommissionCents: 0,
        accelPortionCents: 0,
        accelCommissionCents: 0,
        baseRate: policy.rates.base,
        accelRate: policy.rates.accelerator,
        invoiceStatus: invoice?.status ?? null,
        sortDate: null,
        isRolloverFromPriorMonth: false,
      });

      // 1. Excluded by stage or Karen
      if (deal.stage !== "Closed Won") {
        deferredEntries.push({
          runId,
          staffId: rep.staffId,
          dealId: deal.dealId,
          clientName: deal.clientName,
          closeDate: deal.closeDate,
          outcome: "EXCLUDED",
          splitPctApplied: splitPct,
          creditedValueCents: 0,
          appliedRate: 0,
          commissionAmountCents: 0,
          ruleReason: `Deal stage is ${deal.stage}`,
          calcSnapshot: baseSnapshot(),
        });
        continue;
      }

      if (deal.isExcluded) {
        deferredEntries.push({
          runId,
          staffId: rep.staffId,
          dealId: deal.dealId,
          clientName: deal.clientName,
          closeDate: deal.closeDate,
          outcome: "EXCLUDED",
          splitPctApplied: splitPct,
          creditedValueCents: 0,
          appliedRate: 0,
          commissionAmountCents: 0,
          ruleReason: deal.exclusionReason ?? "Excluded by Finance review",
          calcSnapshot: baseSnapshot(),
        });
        continue;
      }

      // 2. Ops cancellation in periodMonth -> clawback check
      if (deal.cancelledDate && deal.cancelledDate.startsWith(periodMonth)) {
        const days = daysBetweenIso(deal.closeDate, deal.cancelledDate);
        if (days <= policy.clawback.windowDays) {
          const clawbackRate =
            deal.clawbackRateOverride ?? policy.clawback.defaultRate;
          const deductionCents = -Math.round(creditedCents * clawbackRate);
          const snap = baseSnapshot();
          snap.clawbackDays = days;
          snap.clawbackRate = clawbackRate;
          deferredEntries.push({
            runId,
            staffId: rep.staffId,
            dealId: deal.dealId,
            clientName: deal.clientName,
            closeDate: deal.closeDate,
            outcome: "CLAWBACK",
            splitPctApplied: splitPct,
            creditedValueCents: creditedCents,
            appliedRate: clawbackRate,
            commissionAmountCents: deductionCents,
            ruleReason: `Client cancelled ${days} days after close (within ${policy.clawback.windowDays}-day clawback window; ${(clawbackRate * 100).toFixed(0)}% rate applied)`,
            calcSnapshot: snap,
          });
        } else {
          deferredEntries.push({
            runId,
            staffId: rep.staffId,
            dealId: deal.dealId,
            clientName: deal.clientName,
            closeDate: deal.closeDate,
            outcome: "EXCLUDED",
            splitPctApplied: splitPct,
            creditedValueCents: 0,
            appliedRate: 0,
            commissionAmountCents: 0,
            ruleReason: `Client cancelled ${days} days after close (outside ${policy.clawback.windowDays}-day clawback window — no clawback)`,
            calcSnapshot: baseSnapshot(),
          });
        }
        continue;
      }

      const closedInPeriod = deal.closeDate.startsWith(periodMonth);
      const paidInPeriodFromPriorMonth =
        !closedInPeriod &&
        deal.closeDate < `${periodMonth}-01` &&
        Boolean(invoice?.fullyPaidDate?.startsWith(periodMonth)) &&
        Boolean(
          invoice &&
            policy.payment.eligibleInvoiceStatuses.includes(invoice.status),
        );

      // 3. Out-of-period close date (not a paid rollover)
      if (!closedInPeriod && !paidInPeriodFromPriorMonth) {
        deferredEntries.push({
          runId,
          staffId: rep.staffId,
          dealId: deal.dealId,
          clientName: deal.clientName,
          closeDate: deal.closeDate,
          outcome: "EXCLUDED",
          splitPctApplied: splitPct,
          creditedValueCents: 0,
          appliedRate: 0,
          commissionAmountCents: 0,
          ruleReason: `Close date ${deal.closeDate} is outside ${periodMonth} (held pending date verification)`,
          calcSnapshot: baseSnapshot(),
        });
        continue;
      }

      // 4. Invoice payment status check
      const invoiceEligible =
        invoice !== null &&
        policy.payment.eligibleInvoiceStatuses.includes(invoice.status);
      if (!invoiceEligible) {
        const statusLabel = invoice?.status ?? "Missing invoice";
        deferredEntries.push({
          runId,
          staffId: rep.staffId,
          dealId: deal.dealId,
          clientName: deal.clientName,
          closeDate: deal.closeDate,
          outcome: "ROLLED_OVER",
          splitPctApplied: splitPct,
          creditedValueCents: 0,
          appliedRate: 0,
          commissionAmountCents: 0,
          ruleReason: `Invoice is ${statusLabel} in Xero — rolled over until paid in full`,
          calcSnapshot: baseSnapshot(),
        });
        continue;
      }

      // 5. Eligible INCLUDED deal
      const sortDate = paidInPeriodFromPriorMonth
        ? invoice!.fullyPaidDate!
        : deal.closeDate;
      includedCandidates.push({
        slice,
        sortDate,
        isRollover: paidInPeriodFromPriorMonth,
      });
    }

    // Sort included deals deterministically: (sortDate ASC, dealId ASC)
    includedCandidates.sort((a, b) => {
      const dateCmp = a.sortDate.localeCompare(b.sortDate);
      if (dateCmp !== 0) return dateCmp;
      return a.slice.deal.dealId.localeCompare(b.slice.deal.dealId);
    });

    let cumCreditedCents = 0;
    let baseCommissionTotalCents = 0;
    let accelCommissionTotalCents = 0;

    for (const item of includedCandidates) {
      const { deal, invoice, splitPct, creditedCents } = item.slice;
      const cumBefore = cumCreditedCents;
      const cumAfter = cumBefore + creditedCents;
      cumCreditedCents = cumAfter;

      const remainingBeforeTarget = Math.max(
        0,
        target.monthlyTargetCents - cumBefore,
      );
      const basePortionCents = Math.min(creditedCents, remainingBeforeTarget);
      const accelPortionCents = creditedCents - basePortionCents;

      const baseCommissionCents = Math.round(
        basePortionCents * policy.rates.base,
      );
      const accelCommissionCents = Math.round(
        accelPortionCents * policy.rates.accelerator,
      );
      const totalCommissionCents = baseCommissionCents + accelCommissionCents;

      baseCommissionTotalCents += baseCommissionCents;
      accelCommissionTotalCents += accelCommissionCents;

      let appliedRate = policy.rates.base;
      if (basePortionCents === 0 && accelPortionCents > 0) {
        appliedRate = policy.rates.accelerator;
      } else if (basePortionCents > 0 && accelPortionCents > 0) {
        appliedRate =
          creditedCents > 0
            ? Number((totalCommissionCents / creditedCents).toFixed(6))
            : policy.rates.base;
      }

      const reasonParts: string[] = [];
      if (item.isRollover) {
        reasonParts.push(
          `Rolled over from ${deal.closeDate.slice(0, 7)}, paid ${invoice?.fullyPaidDate}`,
        );
      } else {
        reasonParts.push("Paid in Xero");
      }
      if (deal.coOwnerStaffId) {
        reasonParts.push(
          deal.splitNote !== null
            ? `${splitPct}% split (Finance override: ${deal.splitNote})`
            : `${splitPct}% split (${policy.version} policy)`,
        );
      }
      if (basePortionCents > 0 && accelPortionCents > 0) {
        reasonParts.push(
          `Straddled target ($${(basePortionCents / 100).toLocaleString("en-AU")} @ ${(policy.rates.base * 100).toFixed(0)}% + $${(accelPortionCents / 100).toLocaleString("en-AU")} @ ${(policy.rates.accelerator * 100).toFixed(0)}%)`,
        );
      } else if (accelPortionCents > 0) {
        reasonParts.push(
          `Above target (${(policy.rates.accelerator * 100).toFixed(0)}% accelerator)`,
        );
      } else {
        reasonParts.push(
          `Within target (${(policy.rates.base * 100).toFixed(0)}% base rate)`,
        );
      }

      logs.push({
        logId: nextLogId(),
        runId,
        staffId: rep.staffId,
        dealId: deal.dealId,
        clientName: deal.clientName,
        closeDate: deal.closeDate,
        outcome: "INCLUDED",
        splitPctApplied: splitPct,
        creditedValueCents: creditedCents,
        appliedRate,
        commissionAmountCents: totalCommissionCents,
        ruleReason: reasonParts.join(" · "),
        calcSnapshot: {
          policyVersion: policy.version,
          targetCents: target.monthlyTargetCents,
          team: target.team,
          targetNote: target.note,
          cumBeforeCents: cumBefore,
          cumAfterCents: cumAfter,
          basePortionCents,
          baseCommissionCents,
          accelPortionCents,
          accelCommissionCents,
          baseRate: policy.rates.base,
          accelRate: policy.rates.accelerator,
          invoiceStatus: invoice?.status ?? null,
          sortDate: item.sortDate,
          isRolloverFromPriorMonth: item.isRollover,
        },
      });
    }

    let clawbackCents = 0;
    let rolledOverDealCount = 0;
    let clawbackCount = 0;

    for (const entry of deferredEntries) {
      if (entry.outcome === "CLAWBACK") {
        clawbackCents += entry.commissionAmountCents;
        clawbackCount++;
      } else if (entry.outcome === "ROLLED_OVER") {
        rolledOverDealCount++;
      }
      logs.push({
        logId: nextLogId(),
        ...entry,
      });
    }

    const netPayoutCents =
      baseCommissionTotalCents + accelCommissionTotalCents + clawbackCents;
    const xeroPayableCents = Math.max(0, netPayoutCents);
    const carryForwardClawbackCents =
      netPayoutCents < 0 ? Math.abs(netPayoutCents) : 0;
    const attainmentPct =
      target.monthlyTargetCents > 0
        ? Math.round((cumCreditedCents / target.monthlyTargetCents) * 1000) / 10
        : 0;

    summaries.push({
      staffId: rep.staffId,
      payrollName: rep.payrollName,
      team: target.team,
      monthlyTargetCents: target.monthlyTargetCents,
      targetNote: target.note,
      creditedValueCents: cumCreditedCents,
      attainmentPct,
      baseCommissionCents: baseCommissionTotalCents,
      accelCommissionCents: accelCommissionTotalCents,
      clawbackCents,
      netPayoutCents,
      xeroPayableCents,
      carryForwardClawbackCents,
      includedDealCount: includedCandidates.length,
      rolledOverDealCount,
      clawbackCount,
    });
  }

  const totalNetPayoutCents = summaries.reduce(
    (sum, s) => sum + s.netPayoutCents,
    0,
  );
  const totalXeroPayableCents = summaries.reduce(
    (sum, s) => sum + s.xeroPayableCents,
    0,
  );
  const totalCarryForwardCents = summaries.reduce(
    (sum, s) => sum + s.carryForwardClawbackCents,
    0,
  );

  // Count distinct deals by outcome for executive KPIs
  const distinctByOutcome = (outcome: CalcLogEntry["outcome"]) =>
    new Set(logs.filter((l) => l.outcome === outcome).map((l) => l.dealId)).size;

  return {
    logs,
    summaries,
    totals: {
      totalNetPayoutCents,
      totalXeroPayableCents,
      totalCarryForwardCents,
      includedCount: distinctByOutcome("INCLUDED"),
      rolledOverCount: distinctByOutcome("ROLLED_OVER"),
      clawbackCount: distinctByOutcome("CLAWBACK"),
      excludedCount: distinctByOutcome("EXCLUDED"),
    },
  };
}
