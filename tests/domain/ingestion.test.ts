import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { loadPolicyFromFile } from "@/domain/policy";
import {
  ingestMonthlySources,
  parseAuDate,
  parseMoneyToCents,
  resolveRepAlias,
} from "@/domain/ingestion";
import type { SalesRep } from "@/domain/types";

const mockDir = path.join(process.cwd(), "mock_data");

function loadMockSources() {
  const repsData = JSON.parse(
    fs.readFileSync(path.join(mockDir, "reps_and_targets.json"), "utf8"),
  );
  return {
    periodMonth: "2026-11",
    hubspotCsv: fs.readFileSync(
      path.join(mockDir, "hubspot_nov_2026.csv"),
      "utf8",
    ),
    xeroInvoices: JSON.parse(
      fs.readFileSync(path.join(mockDir, "xero_invoices_nov_2026.json"), "utf8"),
    ),
    reps: repsData.reps as SalesRep[],
    octoberRollovers: JSON.parse(
      fs.readFileSync(path.join(mockDir, "october_rollovers.json"), "utf8"),
    ),
    opsCancellations: JSON.parse(
      fs.readFileSync(path.join(mockDir, "ops_cancellations.json"), "utf8"),
    ),
    slackSplits: JSON.parse(
      fs.readFileSync(path.join(mockDir, "slack_splits.json"), "utf8"),
    ),
  };
}

describe("ingestion helpers", () => {
  it("parses formatted dollar values and flags normalized dirty strings", () => {
    expect(parseMoneyToCents("$14,200")).toEqual({
      cents: 1_420_000,
      wasNormalized: false,
    });
    expect(parseMoneyToCents(" 14,500 ")).toEqual({
      cents: 1_450_000,
      wasNormalized: true,
    });
  });

  it("parses Australian DD/MM/YYYY dates and detects DD/MM vs MM/DD swaps", () => {
    expect(parseAuDate("02/11/2026", "2026-11")).toEqual({
      isoDate: "2026-11-02",
      suspectedSwapIsoDate: null,
    });
    expect(parseAuDate("11/02/2026", "2026-11")).toEqual({
      isoDate: "2026-02-11",
      suspectedSwapIsoDate: "2026-11-02",
    });
  });

  it("resolves CRM rep aliases to canonical sales reps", () => {
    const { reps } = loadMockSources();
    expect(resolveRepAlias("Sam Lee", reps)).toEqual({
      rep: expect.objectContaining({ staffId: "REP-01", payrollName: "Samuel Lee" }),
      wasAlias: true,
    });
    expect(resolveRepAlias("Lee, Sam", reps)).toEqual({
      rep: expect.objectContaining({ staffId: "REP-01", payrollName: "Samuel Lee" }),
      wasAlias: true,
    });
    expect(resolveRepAlias("Samuel Lee", reps)).toEqual({
      rep: expect.objectContaining({ staffId: "REP-01", payrollName: "Samuel Lee" }),
      wasAlias: false,
    });
  });
});

describe("ingestMonthlySources on verbatim Brightline Nov 2026 data", () => {
  it("classifies blockers, warnings, auto-cleaned records, deals, and invoices accurately", () => {
    const { policy } = loadPolicyFromFile();
    const result = ingestMonthlySources(loadMockSources(), policy);

    const blockers = result.exceptions.filter((e) => e.severity === "BLOCKER");
    expect(blockers).toHaveLength(2);
    expect(blockers.map((b) => b.type).sort()).toEqual([
      "MISSING_DEAL_ID",
      "MISSING_OWNER",
    ]);

    const missingOwner = blockers.find((b) => b.type === "MISSING_OWNER")!;
    expect(missingOwner.dealId).toBe("BL-1050");
    expect(missingOwner.rawPayload).toMatchObject({
      dealId: "BL-1050",
      clientName: "Metro Physio",
      valueCents: 750_000,
      invoice: expect.objectContaining({ status: "Paid", dealId: "BL-1050" }),
    });

    const missingDealId = blockers.find((b) => b.type === "MISSING_DEAL_ID")!;
    expect(missingDealId.dealId).toBeNull();
    expect(missingDealId.sourceRowRef).toBe("hubspot_nov_2026.csv:row-16");
    expect(missingDealId.rawPayload).toMatchObject({
      clientName: "Waratah Print & Design",
      ownerStaffId: "REP-05",
      valueCents: 1_120_000,
      invoice: expect.objectContaining({ status: "Paid", totalAmountCents: 1_120_000 }),
    });

    // Neither quarantined row appears in deals
    expect(result.deals.find((d) => d.dealId === "BL-1050")).toBeUndefined();
    expect(
      result.deals.find((d) => d.clientName === "Waratah Print & Design"),
    ).toBeUndefined();

    // 5 warnings
    const warnings = result.exceptions.filter((e) => e.severity === "WARNING");
    expect(warnings).toHaveLength(5);
    expect(warnings.map((w) => w.type).sort()).toEqual([
      "CLAWBACK_RATE_CHECK",
      "DATE_SWAP",
      "SUSPECTED_DUPLICATE",
      "UNCONFIRMED_SPLIT",
      "UNCONFIRMED_SPLIT",
    ]);

    const dup = warnings.find((w) => w.type === "SUSPECTED_DUPLICATE")!;
    expect(dup.dealId).toBe("BL-1046");
    expect(dup.rawPayload).toMatchObject({ duplicateOfDealId: "BL-1045" });

    const dateSwap = warnings.find((w) => w.type === "DATE_SWAP")!;
    expect(dateSwap.dealId).toBe("BL-1056");
    expect(dateSwap.rawPayload).toMatchObject({
      isoDate: "2026-02-11",
      suggestedDate: "2026-11-02",
    });

    const unconfirmedSplits = warnings
      .filter((w) => w.type === "UNCONFIRMED_SPLIT")
      .map((w) => w.dealId)
      .sort();
    expect(unconfirmedSplits).toEqual(["BL-1042", "BL-1063"]);

    const clawbackWarn = warnings.find((w) => w.type === "CLAWBACK_RATE_CHECK")!;
    expect(clawbackWarn.dealId).toBe("BL-0987");
    expect(clawbackWarn.rawPayload).toMatchObject({ daysSinceClose: 79 });

    // Auto-cleaned audit entries
    const autoCleaned = result.exceptions.filter(
      (e) => e.severity === "AUTO_CLEANED",
    );
    expect(
      autoCleaned.filter((e) => e.type === "ALIAS_RESOLVED").map((e) => e.dealId).sort(),
    ).toEqual(["BL-1041", "BL-1053", "BL-1055"]);
    expect(
      autoCleaned.find((e) => e.type === "VALUE_NORMALIZED")?.dealId,
    ).toBe("BL-1059");
    expect(
      autoCleaned.find((e) => e.type === "CLOSED_LOST_EXCLUDED")?.dealId,
    ).toBe("BL-1052");
    expect(
      autoCleaned.find((e) => e.type === "SLACK_SPLIT_APPLIED")?.dealId,
    ).toBe("BL-1051");

    // Deals & invoices count
    expect(result.deals).toHaveLength(27);
    expect(result.invoices).toHaveLength(26);

    const bl1051 = result.deals.find((d) => d.dealId === "BL-1051")!;
    expect(bl1051.ownerSplitPct).toBe(60);
    expect(bl1051.splitConfirmed).toBe(true);
    expect(bl1051.splitNote).toContain("60/40");
  });
});
