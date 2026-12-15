import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import type { InvoiceStatus, PolicyConfig } from "./types";

const InvoiceStatusSchema = z.enum(["Paid", "Unpaid", "Part paid", "Not sent"]);

const RawPolicySchema = z.object({
  version: z.string().min(1),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.string().min(1),
  rates: z.object({
    base: z.number().gt(0).lt(1),
    accelerator: z.number().gt(0).lt(1),
  }),
  team_targets_dollars: z.object({
    SMB: z.number().positive(),
    Enterprise: z.number().positive(),
  }),
  splits: z.object({
    default_owner_pct: z.number().int().min(0).max(100),
    warn_when_unconfirmed: z.boolean(),
  }),
  payment: z.object({
    eligible_invoice_statuses: z.array(InvoiceStatusSchema).min(1),
    rollover_attainment: z.literal("cash_basis"),
  }),
  clawback: z.object({
    window_days: z.number().int().positive(),
    default_rate: z.number().gt(0).lt(1),
    reduce_attainment: z.boolean(),
  }),
  validation: z.object({
    detect_duplicates: z.boolean(),
    detect_date_swap: z.boolean(),
  }),
});

export function parsePolicyYaml(yamlText: string): PolicyConfig {
  const parsed = YAML.parse(yamlText);
  const raw = RawPolicySchema.parse(parsed);

  return {
    version: raw.version,
    effectiveFrom: raw.effective_from,
    currency: raw.currency,
    rates: {
      base: raw.rates.base,
      accelerator: raw.rates.accelerator,
    },
    teamTargetsCents: {
      SMB: Math.round(raw.team_targets_dollars.SMB * 100),
      Enterprise: Math.round(raw.team_targets_dollars.Enterprise * 100),
    },
    splits: {
      defaultOwnerPct: raw.splits.default_owner_pct,
      warnWhenUnconfirmed: raw.splits.warn_when_unconfirmed,
    },
    payment: {
      eligibleInvoiceStatuses: raw.payment.eligible_invoice_statuses as InvoiceStatus[],
      rolloverAttainment: raw.payment.rollover_attainment,
    },
    clawback: {
      windowDays: raw.clawback.window_days,
      defaultRate: raw.clawback.default_rate,
      reduceAttainment: raw.clawback.reduce_attainment,
    },
    validation: {
      detectDuplicates: raw.validation.detect_duplicates,
      detectDateSwap: raw.validation.detect_date_swap,
    },
  };
}

export function loadPolicyFromFile(filePath?: string): {
  policy: PolicyConfig;
  rawYaml: string;
} {
  const resolved = filePath ?? path.join(process.cwd(), "config", "policy.yaml");
  const rawYaml = fs.readFileSync(resolved, "utf8");
  return {
    policy: parsePolicyYaml(rawYaml),
    rawYaml,
  };
}
