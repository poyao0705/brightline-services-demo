import type {
  DealRecord,
  DealStage,
  InvoiceRecord,
  InvoiceStatus,
  PolicyConfig,
  RunExceptionDraft,
  SalesRep,
} from "./types";

export interface RawXeroInvoice {
  invoiceId: string;
  xeroInvoiceId: string;
  dealId: string | null;
  matchClientName?: string;
  status: InvoiceStatus;
  totalAmountCents: number;
  amountPaidCents: number;
  amountDueCents: number;
  fullyPaidDate: string | null;
}

export interface RawOctoberRollover {
  dealId: string;
  clientName: string;
  ownerName: string;
  closeDate: string;
  valueDollars: string;
  fullyPaidDate: string;
  detail: string;
}

export interface RawOpsCancellation {
  dealId: string;
  clientName: string;
  ownerName: string;
  closeDate: string;
  valueDollars: string;
  cancelledDate: string;
  detail: string;
}

export interface RawSlackSplit {
  dealId: string;
  clientName: string;
  ownerSplitPct: number;
  note: string;
}

export interface RawMonthlySources {
  periodMonth: string;
  hubspotCsv: string;
  xeroInvoices: RawXeroInvoice[];
  reps: SalesRep[];
  octoberRollovers: RawOctoberRollover[];
  opsCancellations: RawOpsCancellation[];
  slackSplits: RawSlackSplit[];
}

export interface IngestionResult {
  deals: DealRecord[];
  invoices: InvoiceRecord[];
  exceptions: RunExceptionDraft[];
}

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

export function parseMoneyToCents(raw: string): {
  cents: number;
  wasNormalized: boolean;
} {
  const hasDirtyWhitespaceOrMissingDollar =
    raw !== raw.trim() || !raw.trim().startsWith("$");
  const cleaned = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid money string: "${raw}"`);
  }
  return {
    cents: Math.round(parsed * 100),
    wasNormalized: hasDirtyWhitespaceOrMissingDollar,
  };
}

export function parseAuDate(
  raw: string,
  periodMonth: string,
): {
  isoDate: string;
  suspectedSwapIsoDate: string | null;
} {
  const match = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) {
    throw new Error(`Invalid AU date string: "${raw}"`);
  }
  const [, ddStr, mmStr, yyyyStr] = match;
  const dd = Number(ddStr);
  const mm = Number(mmStr);
  const isoDate = `${yyyyStr}-${mmStr}-${ddStr}`;

  let suspectedSwapIsoDate: string | null = null;
  if (!isoDate.startsWith(periodMonth) && dd >= 1 && dd <= 12 && mm >= 1 && mm <= 31) {
    const swapped = `${yyyyStr}-${ddStr}-${mmStr}`;
    if (swapped.startsWith(periodMonth)) {
      suspectedSwapIsoDate = swapped;
    }
  }

  return { isoDate, suspectedSwapIsoDate };
}

export function resolveRepAlias(
  rawName: string,
  reps: SalesRep[],
): { rep: SalesRep | null; wasAlias: boolean } {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { rep: null, wasAlias: false };
  }
  const lower = trimmed.toLowerCase();

  for (const rep of reps) {
    if (rep.payrollName.toLowerCase() === lower) {
      return { rep, wasAlias: false };
    }
  }
  for (const rep of reps) {
    if (rep.aliases.some((alias) => alias.toLowerCase() === lower)) {
      return { rep, wasAlias: true };
    }
  }
  return { rep: null, wasAlias: false };
}

function daysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export function ingestMonthlySources(
  input: RawMonthlySources,
  policy: PolicyConfig,
): IngestionResult {
  const deals: DealRecord[] = [];
  const invoices: InvoiceRecord[] = [];
  const exceptions: RunExceptionDraft[] = [];

  const invoiceByDealId = new Map<string, RawXeroInvoice>();
  const unmatchedInvoices: RawXeroInvoice[] = [];
  for (const inv of input.xeroInvoices) {
    if (inv.dealId) {
      invoiceByDealId.set(inv.dealId, inv);
    } else {
      unmatchedInvoices.push(inv);
    }
  }

  const slackSplitByDealId = new Map<string, RawSlackSplit>();
  for (const s of input.slackSplits) {
    slackSplitByDealId.set(s.dealId, s);
  }

  const seenDealKeys = new Map<string, string>();
  let exceptionCounter = 1;
  const nextExId = (prefix: string) =>
    `${prefix}-${String(exceptionCounter++).padStart(3, "0")}`;

  const lines = input.hubspotCsv
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);

  // Skip CSV header (row 1); data rows start at row 2 matching spreadsheet row numbers
  for (let i = 1; i < lines.length; i++) {
    const sheetRowNum = i + 1;
    const sourceRowRef = `hubspot_nov_2026.csv:row-${sheetRowNum}`;
    const [rawDealId, rawClient, rawOwner, rawCoOwner, rawCloseDate, rawValue, rawStage] =
      parseCsvLine(lines[i]);

    const dealId = (rawDealId ?? "").trim();
    const clientName = (rawClient ?? "").trim();
    const ownerName = (rawOwner ?? "").trim();
    const coOwnerName = (rawCoOwner ?? "").trim();
    const stage = (rawStage ?? "").trim() as DealStage;

    const { cents: valueCents, wasNormalized: valueWasNormalized } =
      parseMoneyToCents(rawValue ?? "0");
    const { isoDate: closeDate, suspectedSwapIsoDate } = parseAuDate(
      rawCloseDate ?? "",
      input.periodMonth,
    );

    const ownerMatch = resolveRepAlias(ownerName, input.reps);
    const coOwnerMatch = coOwnerName
      ? resolveRepAlias(coOwnerName, input.reps)
      : { rep: null, wasAlias: false };

    const matchedInvoice = dealId
      ? invoiceByDealId.get(dealId) ?? null
      : unmatchedInvoices.find(
          (inv) =>
            inv.matchClientName?.toLowerCase() === clientName.toLowerCase() &&
            inv.totalAmountCents === valueCents,
        ) ?? null;

    // 1. Quarantine missing Deal ID
    if (!dealId) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "BLOCKER",
        type: "MISSING_DEAL_ID",
        status: "OPEN",
        dealId: null,
        sourceRowRef,
        title: `Missing Deal ID — ${clientName}`,
        description: `Row ${sheetRowNum} (${clientName}, $${(valueCents / 100).toLocaleString("en-AU")}, ${ownerMatch.rep?.payrollName ?? ownerName}) has no HubSpot Deal ID. Assign a unique Deal ID to include it or exclude the row.`,
        rawPayload: {
          clientName,
          ownerStaffId: ownerMatch.rep?.staffId ?? null,
          ownerName: ownerMatch.rep?.payrollName ?? ownerName,
          coOwnerStaffId: coOwnerMatch.rep?.staffId ?? null,
          closeDate,
          valueCents,
          stage,
          suggestedDealId: "BL-1064",
          invoice: matchedInvoice,
        },
      });
      continue;
    }

    // 2. Quarantine missing Owner
    if (!ownerMatch.rep) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "BLOCKER",
        type: "MISSING_OWNER",
        status: "OPEN",
        dealId,
        sourceRowRef,
        title: `Missing Owner — ${dealId} (${clientName})`,
        description: `${dealId} (${clientName}, $${(valueCents / 100).toLocaleString("en-AU")}, ${matchedInvoice?.status ?? "Unknown invoice"}) has no assigned Sales Rep in HubSpot. Assign a rep or exclude as house deal.`,
        rawPayload: {
          dealId,
          clientName,
          rawOwner: ownerName,
          coOwnerStaffId: coOwnerMatch.rep?.staffId ?? null,
          closeDate,
          valueCents,
          stage,
          invoice: matchedInvoice,
        },
      });
      continue;
    }

    // Auto-cleaned audit entries
    if (ownerMatch.wasAlias) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "AUTO_CLEANED",
        type: "ALIAS_RESOLVED",
        status: "RESOLVED",
        dealId,
        sourceRowRef,
        title: `Rep alias resolved — ${dealId}`,
        description: `Mapped HubSpot owner "${ownerName}" to canonical payroll rep "${ownerMatch.rep.payrollName}" (${ownerMatch.rep.staffId}).`,
        rawPayload: {
          rawName: ownerName,
          resolvedStaffId: ownerMatch.rep.staffId,
          payrollName: ownerMatch.rep.payrollName,
        },
      });
    }

    if (valueWasNormalized) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "AUTO_CLEANED",
        type: "VALUE_NORMALIZED",
        status: "RESOLVED",
        dealId,
        sourceRowRef,
        title: `Currency string normalised — ${dealId}`,
        description: `Cleaned raw HubSpot value "${rawValue}" to $${(valueCents / 100).toLocaleString("en-AU")}.`,
        rawPayload: { rawValue, valueCents },
      });
    }

    if (stage === "Closed Lost") {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "AUTO_CLEANED",
        type: "CLOSED_LOST_EXCLUDED",
        status: "RESOLVED",
        dealId,
        sourceRowRef,
        title: `Closed Lost deal excluded — ${dealId}`,
        description: `${dealId} (${clientName}) has stage "Closed Lost" and was automatically excluded from commission calculations.`,
        rawPayload: { dealId, clientName, stage },
      });
    }

    // Split handling
    const hasCoOwner = Boolean(coOwnerMatch.rep);
    const slackSplit = slackSplitByDealId.get(dealId);
    let ownerSplitPct = hasCoOwner ? policy.splits.defaultOwnerPct : 100;
    let splitConfirmed = !hasCoOwner;
    let splitNote: string | null = null;

    if (hasCoOwner && slackSplit) {
      ownerSplitPct = slackSplit.ownerSplitPct;
      splitConfirmed = true;
      splitNote = slackSplit.note;
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "AUTO_CLEANED",
        type: "SLACK_SPLIT_APPLIED",
        status: "RESOLVED",
        dealId,
        sourceRowRef,
        title: `Slack split override applied — ${dealId}`,
        description: `Applied ${ownerSplitPct}/${100 - ownerSplitPct} split to ${dealId} (${clientName}) from Slack log: ${slackSplit.note}`,
        rawPayload: {
          dealId,
          ownerStaffId: ownerMatch.rep.staffId,
          coOwnerStaffId: coOwnerMatch.rep!.staffId,
          ownerSplitPct,
          note: slackSplit.note,
        },
      });
    } else if (hasCoOwner && policy.splits.warnWhenUnconfirmed) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "WARNING",
        type: "UNCONFIRMED_SPLIT",
        status: "OPEN",
        dealId,
        sourceRowRef,
        title: `Unconfirmed split ratio — ${dealId} (${clientName})`,
        description: `Co-owned by ${ownerMatch.rep.payrollName} and ${coOwnerMatch.rep!.payrollName}. Defaulting to ${ownerSplitPct}/${100 - ownerSplitPct} per ${policy.version} — confirm or override to 60/40 if Mark requested a custom split.`,
        rawPayload: {
          dealId,
          clientName,
          ownerStaffId: ownerMatch.rep.staffId,
          ownerName: ownerMatch.rep.payrollName,
          coOwnerStaffId: coOwnerMatch.rep!.staffId,
          coOwnerName: coOwnerMatch.rep!.payrollName,
          currentOwnerSplitPct: ownerSplitPct,
        },
      });
    }

    // Duplicate detection
    if (policy.validation.detectDuplicates && stage === "Closed Won") {
      const dupKey = `${clientName.toLowerCase()}|${ownerMatch.rep.staffId}|${closeDate}|${valueCents}`;
      const existingDealId = seenDealKeys.get(dupKey);
      if (existingDealId) {
        exceptions.push({
          exceptionId: nextExId("EXC"),
          severity: "WARNING",
          type: "SUSPECTED_DUPLICATE",
          status: "OPEN",
          dealId,
          sourceRowRef,
          title: `Suspected duplicate deal — ${dealId} matches ${existingDealId}`,
          description: `${dealId} and ${existingDealId} share identical client (${clientName}), rep (${ownerMatch.rep.payrollName}), close date (${closeDate}), and value ($${(valueCents / 100).toLocaleString("en-AU")}).`,
          rawPayload: {
            dealId,
            duplicateOfDealId: existingDealId,
            clientName,
            ownerStaffId: ownerMatch.rep.staffId,
            closeDate,
            valueCents,
          },
        });
      } else {
        seenDealKeys.set(dupKey, dealId);
      }
    }

    // Date swap detection — hold out of payouts until Finance verifies date
    const heldForDateSwap = Boolean(
      policy.validation.detectDateSwap && suspectedSwapIsoDate,
    );
    if (heldForDateSwap) {
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "WARNING",
        type: "DATE_SWAP",
        status: "OPEN",
        dealId,
        sourceRowRef,
        title: `Suspected DD/MM date swap — ${dealId} (${clientName})`,
        description: `Raw close date "${rawCloseDate}" parsed as ${closeDate} (outside ${input.periodMonth}), currently held out of payouts. Swapping day/month yields ${suspectedSwapIsoDate}.`,
        rawPayload: {
          dealId,
          clientName,
          rawCloseDate,
          isoDate: closeDate,
          suggestedDate: suspectedSwapIsoDate,
          valueCents,
        },
      });
    }

    deals.push({
      dealId,
      clientName,
      ownerStaffId: ownerMatch.rep.staffId,
      coOwnerStaffId: coOwnerMatch.rep?.staffId ?? null,
      ownerSplitPct,
      splitConfirmed,
      splitNote,
      closeDate,
      valueCents,
      stage,
      cancelledDate: null,
      clawbackRateOverride: null,
      isExcluded: heldForDateSwap,
      exclusionReason: heldForDateSwap
        ? `Close date ${closeDate} flagged as suspected DD/MM date swap — held pending Finance verification`
        : null,
    });

    if (matchedInvoice && stage === "Closed Won") {
      invoices.push({
        invoiceId: matchedInvoice.invoiceId,
        xeroInvoiceId: matchedInvoice.xeroInvoiceId,
        dealId,
        status: matchedInvoice.status,
        totalAmountCents: matchedInvoice.totalAmountCents,
        amountPaidCents: matchedInvoice.amountPaidCents,
        amountDueCents: matchedInvoice.amountDueCents,
        fullyPaidDate: matchedInvoice.fullyPaidDate,
      });
    }
  }

  // Merge October rollovers paid in periodMonth
  for (const roll of input.octoberRollovers) {
    const ownerMatch = resolveRepAlias(roll.ownerName, input.reps);
    if (!ownerMatch.rep) continue;
    const { cents: valueCents } = parseMoneyToCents(roll.valueDollars);
    const { isoDate: closeDate } = parseAuDate(roll.closeDate, input.periodMonth);

    deals.push({
      dealId: roll.dealId,
      clientName: roll.clientName,
      ownerStaffId: ownerMatch.rep.staffId,
      coOwnerStaffId: null,
      ownerSplitPct: 100,
      splitConfirmed: true,
      splitNote: null,
      closeDate,
      valueCents,
      stage: "Closed Won",
      cancelledDate: null,
      clawbackRateOverride: null,
      isExcluded: false,
      exclusionReason: null,
    });

    const inv = invoiceByDealId.get(roll.dealId);
    invoices.push({
      invoiceId: inv?.invoiceId ?? `INV-${roll.dealId}`,
      xeroInvoiceId: inv?.xeroInvoiceId ?? `xero-inv-${roll.dealId}`,
      dealId: roll.dealId,
      status: inv?.status ?? "Paid",
      totalAmountCents: inv?.totalAmountCents ?? valueCents,
      amountPaidCents: inv?.amountPaidCents ?? valueCents,
      amountDueCents: inv?.amountDueCents ?? 0,
      fullyPaidDate: inv?.fullyPaidDate ?? roll.fullyPaidDate,
    });
  }

  // Merge Ops cancellations (90-day clawback check)
  for (const cancel of input.opsCancellations) {
    const ownerMatch = resolveRepAlias(cancel.ownerName, input.reps);
    if (!ownerMatch.rep) continue;
    const { cents: valueCents } = parseMoneyToCents(cancel.valueDollars);
    const { isoDate: closeDate } = parseAuDate(cancel.closeDate, input.periodMonth);
    const daysSinceClose = daysBetween(closeDate, cancel.cancelledDate);

    deals.push({
      dealId: cancel.dealId,
      clientName: cancel.clientName,
      ownerStaffId: ownerMatch.rep.staffId,
      coOwnerStaffId: null,
      ownerSplitPct: 100,
      splitConfirmed: true,
      splitNote: null,
      closeDate,
      valueCents,
      stage: "Closed Won",
      cancelledDate: cancel.cancelledDate,
      clawbackRateOverride: null,
      isExcluded: false,
      exclusionReason: null,
    });

    const inv = invoiceByDealId.get(cancel.dealId);
    invoices.push({
      invoiceId: inv?.invoiceId ?? `INV-${cancel.dealId}`,
      xeroInvoiceId: inv?.xeroInvoiceId ?? `xero-inv-${cancel.dealId}`,
      dealId: cancel.dealId,
      status: inv?.status ?? "Paid",
      totalAmountCents: inv?.totalAmountCents ?? valueCents,
      amountPaidCents: inv?.amountPaidCents ?? valueCents,
      amountDueCents: inv?.amountDueCents ?? 0,
      fullyPaidDate: inv?.fullyPaidDate ?? closeDate,
    });

    if (daysSinceClose <= policy.clawback.windowDays) {
      const defaultDeduction = Math.round(valueCents * policy.clawback.defaultRate);
      const accelDeduction = Math.round(valueCents * policy.rates.accelerator);
      exceptions.push({
        exceptionId: nextExId("EXC"),
        severity: "WARNING",
        type: "CLAWBACK_RATE_CHECK",
        status: "OPEN",
        dealId: cancel.dealId,
        sourceRowRef: `ops_cancellations.json:${cancel.dealId}`,
        title: `Verify clawback rate — ${cancel.dealId} (${cancel.clientName})`,
        description: `Cancelled ${daysSinceClose} days after close (within ${policy.clawback.windowDays}-day window). Defaulting to -${policy.clawback.defaultRate * 100}% (-$${(defaultDeduction / 100).toLocaleString("en-AU")}); override to -${policy.rates.accelerator * 100}% (-$${(accelDeduction / 100).toLocaleString("en-AU")}) if ${ownerMatch.rep.payrollName} earned accelerator in the close month.`,
        rawPayload: {
          dealId: cancel.dealId,
          clientName: cancel.clientName,
          ownerStaffId: ownerMatch.rep.staffId,
          ownerName: ownerMatch.rep.payrollName,
          closeDate,
          cancelledDate: cancel.cancelledDate,
          daysSinceClose,
          valueCents,
          defaultRate: policy.clawback.defaultRate,
          acceleratorRate: policy.rates.accelerator,
        },
      });
    }
  }

  return { deals, invoices, exceptions };
}
