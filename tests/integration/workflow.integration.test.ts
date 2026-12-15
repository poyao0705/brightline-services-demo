import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createDb, type AppDb } from "@/db";
import {
  CommissionServiceError,
  createCommissionService,
  type CommissionService,
} from "@/services/commission-service";
import type Database from "better-sqlite3";

describe("CommissionService workflow integration (SQLite :memory:)", () => {
  let sqlite: Database.Database;
  let db: AppDb;
  let service: CommissionService;

  beforeEach(() => {
    const conn = createDb(":memory:");
    db = conn.db;
    sqlite = conn.sqlite;
    service = createCommissionService(db);
  });

  afterEach(() => {
    sqlite.close();
  });

  it("returns run: null before sync, syncs idempotently, and enforces the Blocker Gate", () => {
    const empty = service.getCurrentRunView();
    expect(empty.run).toBeNull();
    expect(empty.policy.version).toBe("FY27-v1");

    const synced = service.syncMonthlyRun();
    expect(synced.run?.runId).toBe("RUN-2026-11");
    expect(synced.run?.status).toBe("DRAFT");
    expect(synced.reps).toHaveLength(6);
    expect(synced.openBlockerCount).toBe(2);
    expect(synced.openWarningCount).toBe(3);

    const dealCount = (sqlite.prepare("SELECT COUNT(*) as c FROM deals").get() as { c: number }).c;
    const invCount = (sqlite.prepare("SELECT COUNT(*) as c FROM invoices").get() as { c: number }).c;
    const targetCount = (sqlite.prepare("SELECT COUNT(*) as c FROM rep_targets").get() as { c: number }).c;
    expect(dealCount).toBe(27);
    expect(invCount).toBe(26);
    expect(targetCount).toBe(7);

    const payouts = Object.fromEntries(
      synced.summaries.map((s) => [s.payrollName, s.netPayoutCents]),
    );
    expect(payouts).toEqual({
      "Samuel Lee": 292_000,
      "Priya Shah": 900_000,
      "Tom Burke": 560_000,
      "Aisha Khan": 1_296_000,
      "Mei Tan": 312_000,
      "Jack Reid": 60_000,
    });

    // Idempotent second sync
    const resynced = service.syncMonthlyRun();
    expect(resynced.openBlockerCount).toBe(2);
    expect(resynced.openWarningCount).toBe(3);
    expect(resynced.summaries).toHaveLength(6);

    // Blocker Gate rejects SUBMIT_TO_MARK with 409
    try {
      service.transitionRunStatus("RUN-2026-11", { action: "SUBMIT_TO_MARK" });
      expect.fail("Expected Blocker Gate to reject submission");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }
  });

  it("rejects duplicate Deal ID on Waratah with 409, promotes fixes, recalculates live, and runs full Mark approval + Xero export + reset", () => {
    const initial = service.syncMonthlyRun();
    const waratah = initial.exceptions.find((e) => e.type === "MISSING_DEAL_ID")!;
    const bl1050 = initial.exceptions.find((e) => e.type === "MISSING_OWNER")!;
    const bl1046Dup = initial.exceptions.find((e) => e.type === "SUSPECTED_DUPLICATE")!;
    const bl1056Swap = initial.exceptions.find((e) => e.type === "DATE_SWAP")!;
    const clawbackWarn = initial.exceptions.find((e) => e.type === "CLAWBACK_RATE_CHECK")!;

    // Duplicate Deal ID rejected cleanly with 409
    try {
      service.resolveException(waratah.exceptionId, {
        action: "ASSIGN_DEAL_ID",
        dealId: "BL-1038",
        note: "Oops existing ID",
      });
      expect.fail("Expected duplicate Deal ID to throw 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }

    // Resolve Waratah, BL-1050, BL-1046, BL-1056
    service.resolveException(waratah.exceptionId, {
      action: "ASSIGN_DEAL_ID",
      dealId: "BL-1064",
      note: "Created BL-1064 in HubSpot",
    });
    service.resolveException(bl1050.exceptionId, {
      action: "ASSIGN_OWNER",
      staffId: "REP-05",
      note: "Confirmed Jack Reid closed Metro Physio",
    });
    service.resolveException(bl1046Dup.exceptionId, {
      action: "EXCLUDE_DUPLICATE",
      note: "Duplicate entry of BL-1045",
    });
    const afterFixes = service.resolveException(bl1056Swap.exceptionId, {
      action: "FIX_DATE",
      fixedDate: "2026-11-02",
      note: "Corrected US date format to 02/11/2026",
    });

    expect(afterFixes.openBlockerCount).toBe(0);
    const resolvedWaratah = afterFixes.exceptions.find(
      (e) => e.exceptionId === waratah.exceptionId,
    )!;
    expect(resolvedWaratah.status).toBe("RESOLVED");
    expect(resolvedWaratah.syncBackToSource).toBe(true);

    const mei = afterFixes.summaries.find((s) => s.payrollName === "Mei Tan")!;
    const jack = afterFixes.summaries.find((s) => s.payrollName === "Jack Reid")!;
    expect(mei.netPayoutCents).toBe(367_200);
    expect(jack.netPayoutCents).toBe(104_500);

    // Submit to Mark -> PENDING_MARK
    const pending = service.transitionRunStatus("RUN-2026-11", {
      action: "SUBMIT_TO_MARK",
    });
    expect(pending.run?.status).toBe("PENDING_MARK");

    // Mutations while locked (PENDING_MARK) throw 409
    expect(() =>
      service.resolveException(clawbackWarn.exceptionId, {
        action: "SET_CLAWBACK_RATE",
        rate: 0.08,
      }),
    ).toThrowError(CommissionServiceError);
    expect(() =>
      service.updateDealSplit("BL-1051", {
        ownerSplitPct: 60,
        note: "Locked while pending Mark",
      }),
    ).toThrowError(CommissionServiceError);

    // Mark requests update -> returns to DRAFT with feedback
    const bounced = service.transitionRunStatus("RUN-2026-11", {
      action: "MARK_REQUEST_UPDATE",
      feedback: "Jack hit accelerator in Sep — set BL-0987 clawback to 8%",
    });
    expect(bounced.run?.status).toBe("DRAFT");
    expect(bounced.run?.markFeedback).toContain("BL-0987");

    // Karen can still manually edit a split in DRAFT (BL-1051 -> 60/40: Tom +$208 = $5,808, Mei -$208 = $3,464)
    const afterSplit = service.updateDealSplit("BL-1051", {
      ownerSplitPct: 60,
      note: "Manual override approved by Finance",
    });
    expect(
      afterSplit.summaries.find((s) => s.payrollName === "Tom Burke")?.netPayoutCents,
    ).toBe(580_800);
    expect(
      afterSplit.summaries.find((s) => s.payrollName === "Mei Tan")?.netPayoutCents,
    ).toBe(346_400);

    // Karen updates BL-0987 clawback rate to 8% (-$1,280 instead of -$800 -> Jack $1,845 - $1,280 = $565)
    const afterClawback = service.resolveException(clawbackWarn.exceptionId, {
      action: "SET_CLAWBACK_RATE",
      rate: 0.08,
      note: "Mark confirmed Jack earned 8% in Sep",
    });
    const jackAfter = afterClawback.summaries.find((s) => s.payrollName === "Jack Reid")!;
    expect(jackAfter.netPayoutCents).toBe(56_500);

    // Re-submit -> Mark Approves -> Export Xero -> Finalize Paid -> Reset Demo
    service.transitionRunStatus("RUN-2026-11", { action: "SUBMIT_TO_MARK" });
    const approved = service.transitionRunStatus("RUN-2026-11", {
      action: "MARK_APPROVE",
    });
    expect(approved.run?.status).toBe("APPROVED");
    expect(approved.run?.approvedByMark).toBeTruthy();

    const xero = service.exportXeroRun("RUN-2026-11");
    expect(xero.rows).toHaveLength(6);
    expect(xero.csv).toContain("Samuel Lee");
    expect(xero.csv).not.toContain("Sam Lee");

    const paid = service.transitionRunStatus("RUN-2026-11", {
      action: "KAREN_FINALIZE",
    });
    expect(paid.run?.status).toBe("PAID");
    expect(paid.run?.approvedByKaren).toBeTruthy();

    const reset = service.resetDemo();
    expect(reset.run).toBeNull();
  });

  it("allows clearing quarantined Blockers via EXCLUDE_ROW without inserting broken rows into deals", () => {
    const initial = service.syncMonthlyRun();
    const waratah = initial.exceptions.find((e) => e.type === "MISSING_DEAL_ID")!;
    const bl1050 = initial.exceptions.find((e) => e.type === "MISSING_OWNER")!;

    service.resolveException(waratah.exceptionId, {
      action: "EXCLUDE_ROW",
      note: "Invalid test record in HubSpot",
    });
    const afterExclude = service.resolveException(bl1050.exceptionId, {
      action: "EXCLUDE_ROW",
      note: "House account — no rep commission",
    });

    expect(afterExclude.openBlockerCount).toBe(0);
    const dealCount = (sqlite.prepare("SELECT COUNT(*) as c FROM deals").get() as { c: number }).c;
    expect(dealCount).toBe(27);

    const submitted = service.transitionRunStatus("RUN-2026-11", {
      action: "SUBMIT_TO_MARK",
    });
    expect(submitted.run?.status).toBe("PENDING_MARK");
  });

  it("blocks quarantined Deal ID collisions (BL-1050), case-insensitive duplicates (bl-1038), re-resolution, mismatched actions, and unapproved Xero exports", () => {
    const initial = service.syncMonthlyRun();
    const waratah = initial.exceptions.find((e) => e.type === "MISSING_DEAL_ID")!;
    const bl1050 = initial.exceptions.find((e) => e.type === "MISSING_OWNER")!;
    const autoCleaned = initial.exceptions.find((e) => e.severity === "AUTO_CLEANED")!;

    // Export blocked while DRAFT
    try {
      service.exportXeroRun("RUN-2026-11");
      expect.fail("Expected exportXeroRun to reject DRAFT run with 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }

    // Quarantined Deal ID collision (BL-1050) -> 409
    try {
      service.resolveException(waratah.exceptionId, {
        action: "ASSIGN_DEAL_ID",
        dealId: "BL-1050",
      });
      expect.fail("Expected BL-1050 quarantined collision to throw 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }

    // Case-insensitive Deal ID collision (bl-1038) -> 409
    try {
      service.resolveException(waratah.exceptionId, {
        action: "ASSIGN_DEAL_ID",
        dealId: "bl-1038",
      });
      expect.fail("Expected lowercase bl-1038 collision to throw 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }

    // Action mismatched to exception type -> 400
    try {
      service.resolveException(bl1050.exceptionId, {
        action: "EXCLUDE_DUPLICATE",
      });
      expect.fail("Expected mismatched action to throw 400");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(400);
    }

    // Already-resolved exception (AUTO_CLEANED) -> 409
    try {
      service.resolveException(autoCleaned.exceptionId, {
        action: "EXCLUDE_ROW",
      });
      expect.fail("Expected resolving AUTO_CLEANED to throw 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }

    // Resolve Waratah once, then attempting second ASSIGN_DEAL_ID throws 409
    service.resolveException(waratah.exceptionId, {
      action: "ASSIGN_DEAL_ID",
      dealId: "BL-1064",
    });
    try {
      service.resolveException(waratah.exceptionId, {
        action: "ASSIGN_DEAL_ID",
        dealId: "BL-1065",
      });
      expect.fail("Expected re-resolving Waratah to throw 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }
    const bl1065 = sqlite.prepare("SELECT deal_id FROM deals WHERE deal_id = 'BL-1065'").get();
    expect(bl1065).toBeUndefined();

    // Export also blocked while PENDING_MARK
    service.resolveException(bl1050.exceptionId, {
      action: "ASSIGN_OWNER",
      staffId: "REP-05",
    });
    service.transitionRunStatus("RUN-2026-11", { action: "SUBMIT_TO_MARK" });
    try {
      service.exportXeroRun("RUN-2026-11");
      expect.fail("Expected exportXeroRun to reject PENDING_MARK run with 409");
    } catch (err) {
      expect(err).toBeInstanceOf(CommissionServiceError);
      expect((err as CommissionServiceError).statusCode).toBe(409);
    }
  });
});
