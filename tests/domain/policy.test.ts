import { describe, it, expect } from "vitest";
import { loadPolicyFromFile, parsePolicyYaml } from "@/domain/policy";

describe("policy loader", () => {
  it("loads and validates config/policy.yaml", () => {
    const { policy, rawYaml } = loadPolicyFromFile();
    expect(policy.version).toBe("FY27-v1");
    expect(policy.rates).toEqual({ base: 0.05, accelerator: 0.08 });
    expect(policy.teamTargetsCents).toEqual({
      SMB: 4_000_000,
      Enterprise: 8_000_000,
    });
    expect(policy.splits).toEqual({ defaultOwnerPct: 50 });
    expect(policy.payment.eligibleInvoiceStatuses).toEqual(["Paid"]);
    expect(policy.payment.rolloverAttainment).toBe("cash_basis");
    expect(policy.clawback).toEqual({
      windowDays: 90,
      defaultRate: 0.05,
      reduceAttainment: false,
    });
    expect(rawYaml).toContain('version: "FY27-v1"');
  });

  it("rejects invalid rates or missing required fields", () => {
    expect(() =>
      parsePolicyYaml("version: FY27\nrates:\n  base: -0.1\n  accelerator: 0.08\n"),
    ).toThrow();
    expect(() => parsePolicyYaml("version: ''")).toThrow();
  });
});
