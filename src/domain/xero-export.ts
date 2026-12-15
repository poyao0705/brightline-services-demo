import type {
  RepPayoutSummary,
  SalesRep,
  XeroExportRow,
  XeroOmittedRep,
  XeroPayRunPreview,
} from "./types";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatPeriodLabel(periodMonth: string): string {
  const [year, monthStr] = periodMonth.split("-");
  const monthIdx = Number(monthStr) - 1;
  const monthName = MONTH_NAMES[monthIdx] ?? monthStr;
  return `${monthName} ${year}`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCentsToAud(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function buildXeroPayRun(input: {
  runId: string;
  periodMonth: string;
  policyVersion: string;
  reps: SalesRep[];
  summaries: RepPayoutSummary[];
}): XeroPayRunPreview {
  const repById = new Map<string, SalesRep>();
  for (const rep of input.reps) {
    repById.set(rep.staffId, rep);
  }

  const periodLabel = formatPeriodLabel(input.periodMonth);
  const rows: XeroExportRow[] = [];
  const omittedReps: XeroOmittedRep[] = [];

  for (const summary of input.summaries) {
    const rep = repById.get(summary.staffId);
    const payrollName = rep?.payrollName ?? summary.payrollName;
    const employeeId = rep?.xeroEmployeeId ?? summary.staffId;

    if (summary.netPayoutCents < 0) {
      omittedReps.push({
        staffId: summary.staffId,
        payrollName,
        netPayoutCents: summary.netPayoutCents,
        carryForwardCents: Math.abs(summary.netPayoutCents),
        reason: "Negative net payout — clawback carried forward",
      });
      continue;
    }

    if (summary.xeroPayableCents === 0) {
      omittedReps.push({
        staffId: summary.staffId,
        payrollName,
        netPayoutCents: 0,
        carryForwardCents: 0,
        reason: "Zero net payout",
      });
      continue;
    }

    rows.push({
      employeeId,
      payrollName,
      payPeriod: input.periodMonth,
      earningsType: "Sales Commission",
      description: `${periodLabel} Sales Commission (${input.runId} / ${input.policyVersion})`,
      amountCents: summary.xeroPayableCents,
      amountAud: formatCentsToAud(summary.xeroPayableCents),
    });
  }

  const header =
    "EmployeeID,PayrollName,PayPeriod,EarningsType,Description,AmountAUD";
  const csvLines = [
    header,
    ...rows.map((r) =>
      [
        r.employeeId,
        r.payrollName,
        r.payPeriod,
        r.earningsType,
        r.description,
        r.amountAud,
      ]
        .map(escapeCsvCell)
        .join(","),
    ),
  ];

  const totalPayableCents = rows.reduce((sum, r) => sum + r.amountCents, 0);

  return {
    runId: input.runId,
    periodMonth: input.periodMonth,
    policyVersion: input.policyVersion,
    totalPayableCents,
    rows,
    omittedReps,
    csv: `${csvLines.join("\n")}\n`,
  };
}
