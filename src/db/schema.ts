import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const salesReps = sqliteTable("sales_reps", {
  staffId: text("staff_id").primaryKey(),
  workEmail: text("work_email").notNull().unique(),
  payrollName: text("payroll_name").notNull(),
  aliasesJson: text("aliases_json").notNull(),
  hubspotOwnerId: text("hubspot_owner_id").notNull().unique(),
  xeroEmployeeId: text("xero_employee_id").notNull().unique(),
  slackUserId: text("slack_user_id").notNull().unique(),
});

export const repTargets = sqliteTable("rep_targets", {
  targetId: text("target_id").primaryKey(),
  staffId: text("staff_id")
    .notNull()
    .references(() => salesReps.staffId),
  team: text("team").notNull(),
  monthlyTargetCents: integer("monthly_target_cents").notNull(),
  effectiveFrom: text("effective_from").notNull(),
  effectiveTo: text("effective_to"),
  note: text("note"),
});

export const deals = sqliteTable("deals", {
  dealId: text("deal_id").primaryKey(),
  clientName: text("client_name").notNull(),
  ownerStaffId: text("owner_staff_id")
    .notNull()
    .references(() => salesReps.staffId),
  coOwnerStaffId: text("co_owner_staff_id").references(() => salesReps.staffId),
  ownerSplitPct: integer("owner_split_pct").notNull().default(50),
  splitConfirmed: integer("split_confirmed").notNull().default(0),
  splitNote: text("split_note"),
  closeDate: text("close_date").notNull(),
  valueCents: integer("value_cents").notNull(),
  stage: text("stage").notNull(),
  cancelledDate: text("cancelled_date"),
  clawbackRateOverride: real("clawback_rate_override"),
  isExcluded: integer("is_excluded").notNull().default(0),
  exclusionReason: text("exclusion_reason"),
});

export const invoices = sqliteTable("invoices", {
  invoiceId: text("invoice_id").primaryKey(),
  xeroInvoiceId: text("xero_invoice_id").notNull().unique(),
  dealId: text("deal_id")
    .notNull()
    .references(() => deals.dealId),
  status: text("status").notNull(),
  totalAmountCents: integer("total_amount_cents").notNull(),
  amountPaidCents: integer("amount_paid_cents").notNull(),
  amountDueCents: integer("amount_due_cents").notNull(),
  fullyPaidDate: text("fully_paid_date"),
});

export const payoutRuns = sqliteTable("payout_runs", {
  runId: text("run_id").primaryKey(),
  periodMonth: text("period_month").notNull(),
  policyVersion: text("policy_version").notNull(),
  status: text("status").notNull(),
  markFeedback: text("mark_feedback"),
  approvedByMark: text("approved_by_mark"),
  approvedByKaren: text("approved_by_karen"),
  createdAt: text("created_at").notNull(),
});

export const commissionCalcLog = sqliteTable("commission_calc_log", {
  logId: text("log_id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => payoutRuns.runId),
  staffId: text("staff_id")
    .notNull()
    .references(() => salesReps.staffId),
  dealId: text("deal_id")
    .notNull()
    .references(() => deals.dealId),
  outcome: text("outcome").notNull(),
  splitPctApplied: integer("split_pct_applied").notNull(),
  creditedValueCents: integer("credited_value_cents").notNull(),
  appliedRate: real("applied_rate").notNull(),
  commissionAmountCents: integer("commission_amount_cents").notNull(),
  ruleReason: text("rule_reason").notNull(),
  calcSnapshotJson: text("calc_snapshot_json").notNull(),
});

export const runExceptions = sqliteTable("run_exceptions", {
  exceptionId: text("exception_id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => payoutRuns.runId),
  severity: text("severity").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  dealId: text("deal_id"),
  sourceRowRef: text("source_row_ref").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  rawPayloadJson: text("raw_payload_json").notNull(),
  resolutionAction: text("resolution_action"),
  resolutionNote: text("resolution_note"),
  syncBackToSource: integer("sync_back_to_source").notNull().default(0),
  resolvedAt: text("resolved_at"),
});
