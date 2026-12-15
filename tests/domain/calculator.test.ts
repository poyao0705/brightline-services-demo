import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { loadPolicyFromFile } from "@/domain/policy";
import { ingestMonthlySources } from "@/domain/ingestion";
import {
  calculatePayoutRun,
  daysBetweenIso,
  resolveRepTarget,
  splitCents,
} from "@/domain/calculator";
import type { DealRecord, InvoiceRecord, RepTarget, SalesRep } from "@/domain/types";

const mockDir = path.join(process.cwd(), "mock_data");

function loadFixtures() {
  const { policy } = loadPolicyFromFile();
  const repsData = JSON.parse(
    fs.readFileSync(path.join(mockDir, "reps_and_targets.json"), "utf8"),
  );
  return {
    policy,
    reps: repsData.reps as SalesRep[],
    targets: repsData.targets as RepTarget[],
    hubspotCsv: fs.readFileSync(
      path.join(mockDir, "hubspot_nov_2026.csv"),
      "utf8",
    ),
    xeroInvoices: JSON.parse(
      fs.readFileSync(path.join(mockDir, "xero_invoices_nov_2026.json"), "utf8"),
    ),
    octoberRollovers: JSON.parse(
      fs.readFileSync(path.join(mockDir, "october_rollovers.json"), "utf8"),
    ),
    opsCancellations: JSON.parse(
      fs.readFileSync(path.join(mockDir, "ops_cancellations.json"), "utf8"),
    ),
  };
}

describe("calculator primitives", () => {
  it("resolves effective-dated targets for Priya Shah across her Oct 1 move", () => {
    const { policy, targets } = loadFixtures();
    const sep = resolveRepTarget("REP-02", "2026-09", targets, policy);
    const oct = resolveRepTarget("REP-02", "2026-10", targets, policy);
    const nov = resolveRepTarget("REP-02", "2026-11", targets, policy);

    expect(sep.team).toBe("SMB");
    expect(sep.monthlyTargetCents).toBe(4_000_000);
    expect(oct.team).toBe("Enterprise");
    expect(oct.monthlyTargetCents).toBe(8_000_000);
    expect(nov.team).toBe("Enterprise");
    expect(nov.monthlyTargetCents).toBe(8_000_000);
  });

  it("splits cents accurately with exact cent conservation on odd values", () => {
    expect(splitCents(2_600_000, 60)).toEqual({
      ownerCents: 1_560_000,
      coOwnerCents: 1_040_000,
    });
    const odd50 = splitCents(101, 50);
    expect(odd50.ownerCents + odd50.coOwnerCents).toBe(101);
    expect(odd50).toEqual({ ownerCents: 51, coOwnerCents: 50 });

    const odd33 = splitCents(100, 33);
    expect(odd33.ownerCents + odd33.coOwnerCents).toBe(100);
    expect(odd33).toEqual({ ownerCents: 33, coOwnerCents: 67 });
  });

  it("computes days between ISO dates accurately", () => {
    expect(daysBetweenIso("2026-09-02", "2026-11-20")).toBe(79);
  });
});

describe("calculatePayoutRun core rules", () => {
  it("applies chronological marginal tier straddling across monthly target", () => {
    const { policy, reps, targets } = loadFixtures();
    const jack = reps.find((r) => r.staffId === "REP-05")!;
    const deals: DealRecord[] = [
      {
        dealId: "D-1",
        clientName: "Alpha",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-02",
        valueCents: 3_000_000,
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "D-2",
        clientName: "Beta",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-10",
        valueCents: 2_000_000,
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
    ];
    const invoices: InvoiceRecord[] = [
      {
        invoiceId: "I-1",
        xeroInvoiceId: "xi-1",
        dealId: "D-1",
        status: "Paid",
        totalAmountCents: 3_000_000,
        amountPaidCents: 3_000_000,
        amountDueCents: 0,
        fullyPaidDate: "2026-11-04",
      },
      {
        invoiceId: "I-2",
        xeroInvoiceId: "xi-2",
        dealId: "D-2",
        status: "Paid",
        totalAmountCents: 2_000_000,
        amountPaidCents: 2_000_000,
        amountDueCents: 0,
        fullyPaidDate: "2026-11-12",
      },
    ];

    const res = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: [jack],
      targets,
      deals,
      invoices,
      policy,
    });

    const d1 = res.logs.find((l) => l.dealId === "D-1")!;
    const d2 = res.logs.find((l) => l.dealId === "D-2")!;
    expect(d1.commissionAmountCents).toBe(150_000);
    expect(d2.commissionAmountCents).toBe(130_000);
    expect(d2.calcSnapshot).toMatchObject({
      basePortionCents: 1_000_000,
      baseCommissionCents: 50_000,
      accelPortionCents: 1_000_000,
      accelCommissionCents: 80_000,
    });
  });

  it("handles rollovers, excluded deals, 90-day clawback boundary, and negative net payout carry-forward", () => {
    const { policy, reps, targets } = loadFixtures();
    const jack = reps.find((r) => r.staffId === "REP-05")!;
    const deals: DealRecord[] = [
      {
        dealId: "D-PAID",
        clientName: "Paid Co",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-05",
        valueCents: 1_820_000, // $18,200 @ 5% = $910
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "D-PART",
        clientName: "Part Co",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-10",
        valueCents: 1_000_000,
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "D-CLAW-79",
        clientName: "Westend Gyms",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-09-02",
        valueCents: 1_600_000, // -$1,280 at 8% override
        stage: "Closed Won",
        cancelledDate: "2026-11-20",
        clawbackRateOverride: 0.08,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "D-CLAW-91",
        clientName: "Old Cancel",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-08-20", // 92 days before 2026-11-20 -> no clawback
        valueCents: 1_000_000,
        stage: "Closed Won",
        cancelledDate: "2026-11-20",
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "D-LOST",
        clientName: "Lost Co",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-15",
        valueCents: 500_000,
        stage: "Closed Lost",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
    ];
    const invoices: InvoiceRecord[] = [
      {
        invoiceId: "I-PAID",
        xeroInvoiceId: "xi-paid",
        dealId: "D-PAID",
        status: "Paid",
        totalAmountCents: 1_820_000,
        amountPaidCents: 1_820_000,
        amountDueCents: 0,
        fullyPaidDate: "2026-11-06",
      },
      {
        invoiceId: "I-PART",
        xeroInvoiceId: "xi-part",
        dealId: "D-PART",
        status: "Part paid",
        totalAmountCents: 1_000_000,
        amountPaidCents: 500_000,
        amountDueCents: 500_000,
        fullyPaidDate: null,
      },
    ];

    const res = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: [jack],
      targets,
      deals,
      invoices,
      policy,
    });

    expect(res.logs.find((l) => l.dealId === "D-PART")?.outcome).toBe("ROLLED_OVER");
    expect(res.logs.find((l) => l.dealId === "D-LOST")?.outcome).toBe("EXCLUDED");
    expect(res.logs.find((l) => l.dealId === "D-CLAW-79")).toMatchObject({
      outcome: "CLAWBACK",
      commissionAmountCents: -128_000,
    });
    expect(res.logs.find((l) => l.dealId === "D-CLAW-91")?.outcome).toBe("EXCLUDED");

    const summary = res.summaries[0];
    expect(summary.creditedValueCents).toBe(1_820_000); // clawback does not reduce attainment
    expect(summary.netPayoutCents).toBe(-37_000);
    expect(summary.xeroPayableCents).toBe(0);
    expect(summary.carryForwardClawbackCents).toBe(37_000);
  });

  it("matches exact Brightline Nov 2026 golden totals with policy.yaml 50/50 splits (and reacts to policy.yaml split changes)", () => {
    const f = loadFixtures();
    const ingested = ingestMonthlySources(
      {
        periodMonth: "2026-11",
        hubspotCsv: f.hubspotCsv,
        xeroInvoices: f.xeroInvoices,
        reps: f.reps,
        octoberRollovers: f.octoberRollovers,
        opsCancellations: f.opsCancellations,
      },
      f.policy,
    );

    const initial = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: f.reps,
      targets: f.targets,
      deals: ingested.deals,
      invoices: ingested.invoices,
      policy: f.policy,
    });

    const byName = (res: typeof initial) =>
      Object.fromEntries(res.summaries.map((s) => [s.payrollName, s.netPayoutCents]));

    expect(byName(initial)).toEqual({
      "Samuel Lee": 292_000,
      "Priya Shah": 900_000,
      "Tom Burke": 560_000,
      "Aisha Khan": 1_296_000,
      "Mei Tan": 312_000,
      "Jack Reid": 60_000,
    });

    // If policy.yaml itself changes to 60/40, calculator enforces it globally on all co-owned deals
    const policy6040 = { ...f.policy, splits: { defaultOwnerPct: 60 } };
    const withPolicy6040 = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: f.reps,
      targets: f.targets,
      deals: ingested.deals,
      invoices: ingested.invoices,
      policy: policy6040,
    });
    expect(
      withPolicy6040.logs.find((l) => l.dealId === "BL-1051" && l.staffId === "REP-03")
        ?.splitPctApplied,
    ).toBe(60);
    expect(
      withPolicy6040.logs.find((l) => l.dealId === "BL-1042" && l.staffId === "REP-02")
        ?.splitPctApplied,
    ).toBe(60);

    // An explicit Finance override on one deal takes precedence over policy default
    const dealsWithManualOverride = ingested.deals.map((d) =>
      d.dealId === "BL-1051"
        ? { ...d, ownerSplitPct: 60, splitNote: "Manual override by Karen" }
        : d,
    );
    const withManual = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: f.reps,
      targets: f.targets,
      deals: dealsWithManualOverride,
      invoices: ingested.invoices,
      policy: f.policy,
    });
    expect(
      withManual.logs.find((l) => l.dealId === "BL-1051" && l.staffId === "REP-03")
        ?.splitPctApplied,
    ).toBe(60);
    expect(
      withManual.logs.find((l) => l.dealId === "BL-1042" && l.staffId === "REP-02")
        ?.splitPctApplied,
    ).toBe(50);

    // Apply Karen's fixes: exclude BL-1046, fix BL-1056 date, promote Waratah BL-1064, assign BL-1050 to Jack Reid
    const fixedDeals: DealRecord[] = [
      ...ingested.deals.map((d) => {
        if (d.dealId === "BL-1046") {
          return { ...d, isExcluded: true, exclusionReason: "Duplicate of BL-1045" };
        }
        if (d.dealId === "BL-1056") {
          return { ...d, closeDate: "2026-11-02", isExcluded: false, exclusionReason: null };
        }
        return d;
      }),
      {
        dealId: "BL-1064",
        clientName: "Waratah Print & Design",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-16",
        valueCents: 1_120_000,
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
      {
        dealId: "BL-1050",
        clientName: "Metro Physio",
        ownerStaffId: "REP-05",
        coOwnerStaffId: null,
        ownerSplitPct: 100,
        splitConfirmed: true,
        splitNote: null,
        closeDate: "2026-11-21",
        valueCents: 750_000,
        stage: "Closed Won",
        cancelledDate: null,
        clawbackRateOverride: null,
        isExcluded: false,
        exclusionReason: null,
      },
    ];
    const fixedInvoices: InvoiceRecord[] = [
      ...ingested.invoices,
      {
        invoiceId: "INV-ROW16",
        xeroInvoiceId: "xero-inv-waratah",
        dealId: "BL-1064",
        status: "Paid",
        totalAmountCents: 1_120_000,
        amountPaidCents: 1_120_000,
        amountDueCents: 0,
        fullyPaidDate: "2026-11-20",
      },
      {
        invoiceId: "INV-1050",
        xeroInvoiceId: "xero-inv-1050",
        dealId: "BL-1050",
        status: "Paid",
        totalAmountCents: 750_000,
        amountPaidCents: 750_000,
        amountDueCents: 0,
        fullyPaidDate: "2026-11-25",
      },
    ];

    const afterFix = calculatePayoutRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      reps: f.reps,
      targets: f.targets,
      deals: fixedDeals,
      invoices: fixedInvoices,
      policy: f.policy,
    });

    expect(byName(afterFix)).toEqual({
      "Samuel Lee": 292_000,
      "Priya Shah": 900_000,
      "Tom Burke": 560_000,
      "Aisha Khan": 1_296_000,
      "Mei Tan": 367_200,
      "Jack Reid": 104_500,
    });

    // Verify Mei Tan chronological sort order
    const meiIncluded = afterFix.logs
      .filter((l) => l.staffId === "REP-06" && l.outcome === "INCLUDED")
      .map((l) => l.dealId);
    expect(meiIncluded).toEqual(["BL-1039", "BL-1056", "BL-1029", "BL-1051", "BL-1062"]);
  });
});
