export type TeamName = "SMB" | "Enterprise";

export type InvoiceStatus = "Paid" | "Unpaid" | "Part paid" | "Not sent";

export type DealStage = "Closed Won" | "Closed Lost";

export type RunStatus = "DRAFT" | "PENDING_MARK" | "APPROVED" | "PAID";

export type ExceptionSeverity = "BLOCKER" | "WARNING" | "AUTO_CLEANED";

export type ExceptionStatus = "OPEN" | "RESOLVED" | "ACKNOWLEDGED";

export type ExceptionType =
  | "MISSING_OWNER"
  | "MISSING_DEAL_ID"
  | "SUSPECTED_DUPLICATE"
  | "DATE_SWAP"
  | "UNCONFIRMED_SPLIT"
  | "CLAWBACK_RATE_CHECK"
  | "ALIAS_RESOLVED"
  | "VALUE_NORMALIZED"
  | "CLOSED_LOST_EXCLUDED"
  | "SLACK_SPLIT_APPLIED";

export type CalcOutcome = "INCLUDED" | "ROLLED_OVER" | "CLAWBACK" | "EXCLUDED";

export interface PolicyConfig {
  version: string;
  effectiveFrom: string;
  currency: string;
  rates: {
    base: number;
    accelerator: number;
  };
  teamTargetsCents: Record<TeamName, number>;
  splits: {
    defaultOwnerPct: number;
    warnWhenUnconfirmed: boolean;
  };
  payment: {
    eligibleInvoiceStatuses: InvoiceStatus[];
    rolloverAttainment: "cash_basis";
  };
  clawback: {
    windowDays: number;
    defaultRate: number;
    reduceAttainment: boolean;
  };
  validation: {
    detectDuplicates: boolean;
    detectDateSwap: boolean;
  };
}

export interface SalesRep {
  staffId: string;
  workEmail: string;
  payrollName: string;
  aliases: string[];
  hubspotOwnerId: string;
  xeroEmployeeId: string;
  slackUserId: string;
}

export interface RepTarget {
  targetId: string;
  staffId: string;
  team: TeamName;
  monthlyTargetCents: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
}

export interface DealRecord {
  dealId: string;
  clientName: string;
  ownerStaffId: string;
  coOwnerStaffId: string | null;
  ownerSplitPct: number;
  splitConfirmed: boolean;
  splitNote: string | null;
  closeDate: string;
  valueCents: number;
  stage: DealStage;
  cancelledDate: string | null;
  clawbackRateOverride: number | null;
  isExcluded: boolean;
  exclusionReason: string | null;
}

export interface InvoiceRecord {
  invoiceId: string;
  xeroInvoiceId: string;
  dealId: string;
  status: InvoiceStatus;
  totalAmountCents: number;
  amountPaidCents: number;
  amountDueCents: number;
  fullyPaidDate: string | null;
}

export interface RunExceptionDraft {
  exceptionId: string;
  severity: ExceptionSeverity;
  type: ExceptionType;
  status: ExceptionStatus;
  dealId: string | null;
  sourceRowRef: string;
  title: string;
  description: string;
  rawPayload: Record<string, unknown>;
}

export interface RunExceptionRecord extends RunExceptionDraft {
  runId: string;
  resolutionAction: string | null;
  resolutionNote: string | null;
  syncBackToSource: boolean;
  resolvedAt: string | null;
}

export interface CalcSnapshot {
  policyVersion: string;
  targetCents: number;
  team: TeamName;
  targetNote: string | null;
  cumBeforeCents: number;
  cumAfterCents: number;
  basePortionCents: number;
  baseCommissionCents: number;
  accelPortionCents: number;
  accelCommissionCents: number;
  baseRate: number;
  accelRate: number;
  invoiceStatus: InvoiceStatus | null;
  sortDate: string | null;
  isRolloverFromPriorMonth: boolean;
  clawbackDays?: number;
  clawbackRate?: number;
}

export interface CalcLogEntry {
  logId: string;
  runId: string;
  staffId: string;
  dealId: string;
  clientName: string;
  closeDate: string;
  outcome: CalcOutcome;
  splitPctApplied: number;
  creditedValueCents: number;
  appliedRate: number;
  commissionAmountCents: number;
  ruleReason: string;
  calcSnapshot: CalcSnapshot;
}

export interface RepPayoutSummary {
  staffId: string;
  payrollName: string;
  team: TeamName;
  monthlyTargetCents: number;
  targetNote: string | null;
  creditedValueCents: number;
  attainmentPct: number;
  baseCommissionCents: number;
  accelCommissionCents: number;
  clawbackCents: number;
  netPayoutCents: number;
  xeroPayableCents: number;
  carryForwardClawbackCents: number;
  includedDealCount: number;
  rolledOverDealCount: number;
  clawbackCount: number;
}

export interface XeroExportRow {
  employeeId: string;
  payrollName: string;
  payPeriod: string;
  earningsType: string;
  description: string;
  amountCents: number;
  amountAud: string;
}

export interface XeroOmittedRep {
  staffId: string;
  payrollName: string;
  netPayoutCents: number;
  carryForwardCents: number;
  reason: string;
}

export interface XeroPayRunPreview {
  runId: string;
  periodMonth: string;
  policyVersion: string;
  totalPayableCents: number;
  rows: XeroExportRow[];
  omittedReps: XeroOmittedRep[];
  csv: string;
}
