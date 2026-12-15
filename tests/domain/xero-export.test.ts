import { describe, it, expect } from "vitest";
import { buildXeroPayRun } from "@/domain/xero-export";
import type { RepPayoutSummary, SalesRep } from "@/domain/types";

const sampleReps: SalesRep[] = [
  {
    staffId: "REP-01",
    workEmail: "samuel.lee@brightline.com.au",
    payrollName: "Samuel Lee",
    aliases: ["Samuel Lee", "Sam Lee", "Lee, Sam"],
    hubspotOwnerId: "hs-owner-01",
    xeroEmployeeId: "xero-emp-01",
    slackUserId: "U01SAMUEL",
  },
  {
    staffId: "REP-05",
    workEmail: "jack.reid@brightline.com.au",
    payrollName: "Jack Reid",
    aliases: ["Jack Reid"],
    hubspotOwnerId: "hs-owner-05",
    xeroEmployeeId: "xero-emp-05",
    slackUserId: "U05JACK",
  },
  {
    staffId: "REP-06",
    workEmail: "mei.tan@brightline.com.au",
    payrollName: "Tan, Mei",
    aliases: ["Mei Tan"],
    hubspotOwnerId: "hs-owner-06",
    xeroEmployeeId: "xero-emp-06",
    slackUserId: "U06MEI",
  },
];

function makeSummary(
  overrides: Partial<RepPayoutSummary> & { staffId: string; payrollName: string },
): RepPayoutSummary {
  return {
    team: "SMB",
    monthlyTargetCents: 4_000_000,
    targetNote: null,
    creditedValueCents: 0,
    attainmentPct: 0,
    baseCommissionCents: 0,
    accelCommissionCents: 0,
    clawbackCents: 0,
    netPayoutCents: 0,
    xeroPayableCents: 0,
    carryForwardClawbackCents: 0,
    includedDealCount: 0,
    rolledOverDealCount: 0,
    clawbackCount: 0,
    ...overrides,
  };
}

describe("buildXeroPayRun", () => {
  it("generates RFC-4180 Xero Payroll CSV using canonical payroll names and two-decimal AUD", () => {
    const preview = buildXeroPayRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      policyVersion: "FY27-v1",
      reps: sampleReps,
      summaries: [
        makeSummary({
          staffId: "REP-01",
          payrollName: "Samuel Lee",
          netPayoutCents: 292_000,
          xeroPayableCents: 292_000,
        }),
        makeSummary({
          staffId: "REP-06",
          payrollName: "Tan, Mei",
          netPayoutCents: 346_400,
          xeroPayableCents: 346_400,
        }),
      ],
    });

    const lines = preview.csv.trim().split("\n");
    expect(lines[0]).toBe(
      "EmployeeID,PayrollName,PayPeriod,EarningsType,Description,AmountAUD",
    );
    expect(lines[1]).toBe(
      "xero-emp-01,Samuel Lee,2026-11,Sales Commission,Nov 2026 Sales Commission (RUN-2026-11 / FY27-v1),2920.00",
    );
    // Comma in name must be RFC-4180 quoted
    expect(lines[2]).toContain('"Tan, Mei"');
    expect(lines[2]).toContain("3464.00");
    expect(preview.totalPayableCents).toBe(638_400);
    expect(preview.omittedReps).toEqual([]);
  });

  it("omits zero-payout and negative-payout reps from CSV and records carry-forward metadata", () => {
    const preview = buildXeroPayRun({
      runId: "RUN-2026-11",
      periodMonth: "2026-11",
      policyVersion: "FY27-v1",
      reps: sampleReps,
      summaries: [
        makeSummary({
          staffId: "REP-01",
          payrollName: "Samuel Lee",
          netPayoutCents: 292_000,
          xeroPayableCents: 292_000,
        }),
        makeSummary({
          staffId: "REP-06",
          payrollName: "Tan, Mei",
          netPayoutCents: 0,
          xeroPayableCents: 0,
        }),
        makeSummary({
          staffId: "REP-05",
          payrollName: "Jack Reid",
          netPayoutCents: -37_000,
          xeroPayableCents: 0,
          carryForwardClawbackCents: 37_000,
        }),
      ],
    });

    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].payrollName).toBe("Samuel Lee");
    expect(preview.totalPayableCents).toBe(292_000);
    expect(preview.omittedReps).toEqual([
      {
        staffId: "REP-06",
        payrollName: "Tan, Mei",
        netPayoutCents: 0,
        carryForwardCents: 0,
        reason: "Zero net payout",
      },
      {
        staffId: "REP-05",
        payrollName: "Jack Reid",
        netPayoutCents: -37_000,
        carryForwardCents: 37_000,
        reason: "Negative net payout — clawback carried forward",
      },
    ]);
    expect(preview.csv).not.toContain("Jack Reid");
    expect(preview.csv).not.toContain("Tan, Mei");
  });
});
