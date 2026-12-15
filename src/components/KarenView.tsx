"use client";

import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FileSpreadsheet,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import type {
  DealRecord,
  RunExceptionRecord,
  SalesRep,
} from "@/domain/types";
import type {
  ResolveExceptionInput,
  RunView,
  UpdateDealSplitInput,
} from "@/services/commission-service";
import { formatAud, formatRatePct, formatWholeAud } from "./format";

interface KarenViewProps {
  view: RunView;
  busy: boolean;
  onSync: () => Promise<void>;
  onRecalculate: () => Promise<void>;
  onResolveException: (
    exceptionId: string,
    payload: ResolveExceptionInput,
  ) => Promise<void>;
  onUpdateDealSplit: (
    dealId: string,
    payload: UpdateDealSplitInput,
  ) => Promise<void>;
  onSubmitToMark: () => Promise<void>;
  onOpenXeroPreview: () => Promise<void>;
}

const OUTCOME_BADGES: Record<string, string> = {
  INCLUDED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ROLLED_OVER: "bg-sky-50 text-sky-700 ring-sky-200",
  CLAWBACK: "bg-rose-50 text-rose-700 ring-rose-200",
  EXCLUDED: "bg-slate-100 text-slate-600 ring-slate-200",
};

function ExceptionCard({
  ex,
  reps,
  isDraft,
  busy,
  onResolve,
}: {
  ex: RunExceptionRecord;
  reps: SalesRep[];
  isDraft: boolean;
  busy: boolean;
  onResolve: (id: string, payload: ResolveExceptionInput) => Promise<void>;
}) {
  const [selectedStaffId, setSelectedStaffId] = useState<string>(
    reps[4]?.staffId ?? reps[0]?.staffId ?? "",
  );
  const [dealIdInput, setDealIdInput] = useState<string>(
    String(ex.rawPayload.suggestedDealId ?? "BL-1064"),
  );
  const [note, setNote] = useState<string>("");

  const isBlocker = ex.severity === "BLOCKER";
  const borderClass = isBlocker
    ? "border-rose-200 bg-rose-50/40"
    : "border-amber-200 bg-amber-50/40";
  const pillClass = isBlocker
    ? "bg-rose-100 text-rose-800"
    : "bg-amber-100 text-amber-800";

  return (
    <div className={`rounded-xl border p-4 ${borderClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${pillClass}`}
            >
              {isBlocker ? (
                <AlertOctagon className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
              {ex.severity}
            </span>
            <span className="font-mono text-xs text-slate-500">
              {ex.sourceRowRef}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900">{ex.title}</h3>
          <p className="text-xs leading-relaxed text-slate-600">
            {ex.description}
          </p>
        </div>
      </div>

      {isDraft && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3">
          {ex.type === "MISSING_OWNER" && (
            <>
              <select
                aria-label="Select sales rep"
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                {reps.map((r) => (
                  <option key={r.staffId} value={r.staffId}>
                    {r.payrollName} ({r.staffId})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional audit note"
                className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "ASSIGN_OWNER",
                    staffId: selectedStaffId,
                    note: note.trim() || undefined,
                  })
                }
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Assign Rep &amp; Recalculate
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "EXCLUDE_ROW",
                    note: note.trim() || "Marked house deal / excluded",
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Exclude as House Deal
              </button>
            </>
          )}

          {ex.type === "MISSING_DEAL_ID" && (
            <>
              <input
                type="text"
                aria-label="Assign HubSpot Deal ID"
                value={dealIdInput}
                onChange={(e) => setDealIdInput(e.target.value)}
                placeholder="e.g. BL-1064"
                className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900"
              />
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional audit note"
                className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
              />
              <button
                type="button"
                disabled={busy || !dealIdInput.trim()}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "ASSIGN_DEAL_ID",
                    dealId: dealIdInput.trim(),
                    note: note.trim() || undefined,
                  })
                }
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Assign Deal ID &amp; Recalculate
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "EXCLUDE_ROW",
                    note: note.trim() || "Excluded invalid HubSpot row",
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Exclude Row
              </button>
            </>
          )}

          {ex.type === "SUSPECTED_DUPLICATE" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "EXCLUDE_DUPLICATE",
                    note: `Confirmed duplicate of ${String(ex.rawPayload.duplicateOfDealId ?? "existing deal")}`,
                  })
                }
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                Exclude {ex.dealId} as Duplicate
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "KEEP_BOTH",
                    note: "Confirmed two distinct contracts",
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Keep Both Deals
              </button>
            </>
          )}

          {ex.type === "DATE_SWAP" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "FIX_DATE",
                    fixedDate: String(ex.rawPayload.suggestedDate ?? "2026-11-02"),
                    note: `Fixed DD/MM swap (${String(ex.rawPayload.rawCloseDate)} -> ${String(ex.rawPayload.suggestedDate)})`,
                  })
                }
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                Fix Date to 02/11/2026 &amp; Include
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "CONFIRM_OUT_OF_PERIOD",
                    note: "Verified Feb 2026 deal — keep excluded from Nov",
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Confirm Feb 2026 (Exclude)
              </button>
            </>
          )}

          {ex.type === "UNCONFIRMED_SPLIT" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "SET_SPLIT",
                    ownerSplitPct: 50,
                    note: "Confirmed standard 50/50 split",
                  })
                }
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Confirm 50/50
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "SET_SPLIT",
                    ownerSplitPct: 60,
                    note: `Override 60/40 (${String(ex.rawPayload.ownerName)} sourced)`,
                  })
                }
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
              >
                Override 60/40 ({String(ex.rawPayload.ownerName)})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "SET_SPLIT",
                    ownerSplitPct: 40,
                    note: `Override 40/60 (${String(ex.rawPayload.coOwnerName)} sourced)`,
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Override 40/60 ({String(ex.rawPayload.coOwnerName)})
              </button>
            </>
          )}

          {ex.type === "CLAWBACK_RATE_CHECK" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "SET_CLAWBACK_RATE",
                    rate: Number(ex.rawPayload.defaultRate ?? 0.05),
                    note: "Confirmed 5% base rate clawback",
                  })
                }
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Confirm 5% (-$800)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onResolve(ex.exceptionId, {
                    action: "SET_CLAWBACK_RATE",
                    rate: Number(ex.rawPayload.acceleratorRate ?? 0.08),
                    note: "Rep earned 8% accelerator in Sep — overridden to 8% clawback",
                  })
                }
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
              >
                Override to 8% (-$1,280)
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function KarenView({
  view,
  busy,
  onSync,
  onRecalculate,
  onResolveException,
  onUpdateDealSplit,
  onSubmitToMark,
  onOpenXeroPreview,
}: KarenViewProps) {
  const [expandedStaffId, setExpandedStaffId] = useState<string | null>(null);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [editingSplitDealId, setEditingSplitDealId] = useState<string | null>(
    null,
  );
  const [splitPctDraft, setSplitPctDraft] = useState<number>(60);
  const [splitNoteDraft, setSplitNoteDraft] = useState<string>("");

  if (!view.run) {
    return (
      <div className="mx-auto max-w-3xl py-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                November 2026 Commission Run — Ready to Sync
              </h2>
              <p className="text-sm text-slate-500">
                Ingest Brightline&apos;s 4 monthly sources into SQLite, apply{" "}
                <code className="font-mono text-indigo-700">
                  {view.policy.version}
                </code>{" "}
                rules, and isolate data anomalies before calculation.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                name: "HubSpot CRM (Nov 2026 CSV)",
                detail: "27 deals · aliases, duplicates, missing fields",
              },
              {
                name: "Xero Accounting Invoices",
                detail: "Paid, Unpaid, Part paid, Not sent + Oct rollover",
              },
              {
                name: "Ops Cancellations Sheet",
                detail: "90-day clawback check (BL-0987 Westend Gyms)",
              },
              {
                name: "Slack Split Overrides",
                detail: "Ad-hoc Mark split instructions (BL-1051 60/40)",
              },
            ].map((src) => (
              <div
                key={src.name}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    {src.name}
                  </p>
                  <p className="text-xs text-slate-500">{src.detail}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
            <p className="text-xs text-slate-500">
              Deterministic integer-cent engine · Local SQLite ledger
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={onSync}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              Run Monthly Sync
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isDraft = view.run.status === "DRAFT";
  const openBlockers = view.exceptions.filter(
    (e) => e.severity === "BLOCKER" && e.status === "OPEN",
  );
  const openWarnings = view.exceptions.filter(
    (e) => e.severity === "WARNING" && e.status === "OPEN",
  );
  const auditItems = view.exceptions.filter(
    (e) => e.severity === "AUTO_CLEANED" || e.status !== "OPEN",
  );
  const dealById = new Map<string, DealRecord>(
    view.deals.map((d) => [d.dealId, d]),
  );

  return (
    <div className="space-y-6">
      {/* Mark Request Update Banner */}
      {view.run.markFeedback && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-start gap-3">
            <MessageSquareWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                Returned by Mark Ellis (Sales Director) — Update Requested
              </p>
              <p className="mt-1 text-sm font-medium text-amber-950">
                &ldquo;{view.run.markFeedback}&rdquo;
              </p>
              <p className="mt-1 text-xs text-amber-800">
                Expand the relevant rep below to adjust a split inline, then
                resubmit to Mark.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Total Xero Payable
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {formatAud(view.totals.totalXeroPayableCents)}
          </p>
          {view.totals.totalCarryForwardCents > 0 ? (
            <p className="mt-0.5 text-xs font-medium text-rose-600 tabular-nums">
              {formatAud(-view.totals.totalCarryForwardCents)} clawback carry-forward
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-500">
              6 reps · Policy {view.run.policyVersion}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Included Deals</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
            {view.totals.includedCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {view.totals.clawbackCount} clawback · {view.totals.excludedCount}{" "}
            excluded
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Rolled Over to Dec
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-sky-700">
            {view.totals.rolledOverCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Unpaid, Part paid &amp; Not sent
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Exceptions Queue
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${
                openBlockers.length > 0 ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {openBlockers.length}
            </span>
            <span className="text-xs font-medium text-slate-600">
              blockers
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-lg font-bold tabular-nums text-amber-600">
              {openWarnings.length}
            </span>
            <span className="text-xs font-medium text-slate-600">
              warnings
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {openBlockers.length > 0
              ? "Submission locked until blockers clear"
              : "All blockers resolved — ready for Mark"}
          </p>
        </div>
      </div>

      {/* Exceptions Queue */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Exceptions &amp; Data Hygiene Queue
            </h2>
            <p className="text-xs text-slate-500">
              Quarantined rows never corrupt the SQLite ledger. Resolve Blockers
              inline to unlock submission to Mark.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAuditLog((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            {showAuditLog ? "Hide" : "Show"} Resolved &amp; Auto-Cleaned (
            {auditItems.length})
          </button>
        </div>

        {openBlockers.length === 0 && openWarnings.length === 0 ? (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            All blockers and warnings resolved for November 2026.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {openBlockers.map((ex) => (
              <ExceptionCard
                key={ex.exceptionId}
                ex={ex}
                reps={view.reps}
                isDraft={isDraft}
                busy={busy}
                onResolve={onResolveException}
              />
            ))}
            {openWarnings.map((ex) => (
              <ExceptionCard
                key={ex.exceptionId}
                ex={ex}
                reps={view.reps}
                isDraft={isDraft}
                busy={busy}
                onResolve={onResolveException}
              />
            ))}
          </div>
        )}

        {showAuditLog && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Audit Trail — Auto-Cleaned &amp; Resolved ({auditItems.length})
            </h3>
            <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
              {auditItems.map((item) => (
                <li
                  key={item.exceptionId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-800">
                      {item.title}
                    </span>
                    <p className="text-slate-600">
                      {item.resolutionNote ?? item.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.syncBackToSource && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200">
                        <UploadCloud className="h-3 w-3" />
                        Flagged for HubSpot sync
                      </span>
                    )}
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {item.severity === "AUTO_CLEANED"
                        ? "AUTO-CLEANED"
                        : item.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Rep Payout Summary Table */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Rep Payout Summary — November 2026
            </h2>
            <p className="text-xs text-slate-500">
              Click any rep row to inspect their immutable{" "}
              <code className="font-mono">COMMISSION_CALC_LOG</code> breakdown
              or override deal splits.
            </p>
          </div>
          {isDraft && (
            <button
              type="button"
              disabled={busy}
              onClick={onRecalculate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              Recalculate
            </button>
          )}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Sales rep commission payout summary"
          className="overflow-x-auto"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Sales Rep
                </th>
                <th scope="col" className="px-4 py-3">
                  Team &amp; Target
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Credited Value
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Base (5%)
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Accel (8%)
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Clawback
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Net Payout
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {view.summaries.map((rep) => {
                const isExpanded = expandedStaffId === rep.staffId;
                const repLogs = view.logs.filter(
                  (l) => l.staffId === rep.staffId,
                );
                return (
                  <FragmentRow
                    key={rep.staffId}
                    rep={rep}
                    isExpanded={isExpanded}
                    onToggle={() =>
                      setExpandedStaffId(isExpanded ? null : rep.staffId)
                    }
                    repLogs={repLogs}
                    dealById={dealById}
                    isDraft={isDraft}
                    busy={busy}
                    editingSplitDealId={editingSplitDealId}
                    setEditingSplitDealId={(dealId, currentPct, currentNote) => {
                      setEditingSplitDealId(dealId);
                      setSplitPctDraft(currentPct);
                      setSplitNoteDraft(currentNote ?? "");
                    }}
                    splitPctDraft={splitPctDraft}
                    setSplitPctDraft={setSplitPctDraft}
                    splitNoteDraft={splitNoteDraft}
                    setSplitNoteDraft={setSplitNoteDraft}
                    onSaveSplit={async (dealId) => {
                      await onUpdateDealSplit(dealId, {
                        ownerSplitPct: splitPctDraft,
                        note:
                          splitNoteDraft.trim() ||
                          `Updated to ${splitPctDraft}/${100 - splitPctDraft} by Karen`,
                      });
                      setEditingSplitDealId(null);
                    }}
                    onCancelSplit={() => setEditingSplitDealId(null)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div className="text-xs text-slate-600">
          Run status:{" "}
          <span className="font-semibold text-slate-900">{view.run.status}</span>
          {view.run.approvedByMark && (
            <span className="ml-2 text-emerald-700">
              · Approved by {view.run.approvedByMark.split("@")[0].trim()}
            </span>
          )}
          {view.run.approvedByKaren && (
            <span className="ml-2 text-indigo-700">
              · Finalised by {view.run.approvedByKaren.split("@")[0].trim()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isDraft && (
            <button
              type="button"
              disabled={busy || openBlockers.length > 0}
              onClick={onSubmitToMark}
              title={
                openBlockers.length > 0
                  ? `Resolve ${openBlockers.length} open blocker(s) first`
                  : "Send November run to Mark for approval"
              }
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              {openBlockers.length > 0 ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  Submit to Mark ({openBlockers.length} Blockers Open)
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Submit to Mark for Approval
                </>
              )}
            </button>
          )}

          {view.run.status === "PENDING_MARK" && (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-900">
              Awaiting Mark Ellis&apos;s approval — switch role to Mark above
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          )}

          {(view.run.status === "APPROVED" || view.run.status === "PAID") && (
            <button
              type="button"
              disabled={busy}
              onClick={onOpenXeroPreview}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {view.run.status === "PAID"
                ? "View Xero Payroll Export"
                : "Preview Draft Pay Run & Export Xero CSV"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function FragmentRow({
  rep,
  isExpanded,
  onToggle,
  repLogs,
  dealById,
  isDraft,
  busy,
  editingSplitDealId,
  setEditingSplitDealId,
  splitPctDraft,
  setSplitPctDraft,
  splitNoteDraft,
  setSplitNoteDraft,
  onSaveSplit,
  onCancelSplit,
}: {
  rep: RunView["summaries"][number];
  isExpanded: boolean;
  onToggle: () => void;
  repLogs: RunView["logs"];
  dealById: Map<string, DealRecord>;
  isDraft: boolean;
  busy: boolean;
  editingSplitDealId: string | null;
  setEditingSplitDealId: (
    dealId: string,
    currentPct: number,
    currentNote: string | null,
  ) => void;
  splitPctDraft: number;
  setSplitPctDraft: (v: number) => void;
  splitNoteDraft: string;
  setSplitNoteDraft: (v: string) => void;
  onSaveSplit: (dealId: string) => Promise<void>;
  onCancelSplit: () => void;
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="cursor-pointer transition hover:bg-slate-50/90"
      >
        <th scope="row" className="px-5 py-3.5 font-semibold text-slate-900">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="flex w-full items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-md"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-400" />
            )}
            <div>
              <span>{rep.payrollName}</span>
              <span className="ml-2 font-mono text-[11px] font-normal text-slate-400">
                {rep.staffId}
              </span>
            </div>
          </button>
        </th>
        <td className="px-4 py-3.5">
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            {rep.team} · {formatWholeAud(rep.monthlyTargetCents)}
          </span>
          {rep.targetNote && (
            <p className="mt-0.5 text-[11px] text-indigo-700">{rep.targetNote}</p>
          )}
        </td>
        <td className="px-4 py-3.5 text-right tabular-nums">
          <div className="font-medium text-slate-900">
            {formatWholeAud(rep.creditedValueCents)}
          </div>
          <div className="text-[11px] text-slate-500">
            {rep.attainmentPct}% of target
          </div>
        </td>
        <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
          {formatAud(rep.baseCommissionCents)}
        </td>
        <td className="px-4 py-3.5 text-right tabular-nums font-medium text-indigo-700">
          {formatAud(rep.accelCommissionCents)}
        </td>
        <td className="px-4 py-3.5 text-right tabular-nums text-rose-600">
          {rep.clawbackCents !== 0 ? formatAud(rep.clawbackCents) : "—"}
        </td>
        <td className="px-5 py-3.5 text-right tabular-nums">
          <span
            className={`font-bold ${
              rep.netPayoutCents < 0 ? "text-rose-700" : "text-slate-900"
            }`}
          >
            {formatAud(rep.netPayoutCents)}
          </span>
          {rep.carryForwardClawbackCents > 0 && (
            <div className="text-[11px] font-medium text-rose-600">
              Xero $0 · carry {formatAud(-rep.carryForwardClawbackCents)}
            </div>
          )}
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/80">
          <td colSpan={7} className="px-6 py-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                COMMISSION_CALC_LOG ({repLogs.length} lines for {rep.payrollName})
              </p>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        Deal
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Outcome
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Split
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Credited
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Rate
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        Commission
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Audit Reason
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {repLogs.map((log) => {
                      const deal = dealById.get(log.dealId);
                      const isSplitDeal = Boolean(deal?.coOwnerStaffId);
                      const isEditingThis = editingSplitDealId === log.dealId;
                      return (
                        <tr key={log.logId}>
                          <td className="px-3 py-2">
                            <span className="font-mono font-semibold text-slate-800">
                              {log.dealId}
                            </span>{" "}
                            <span className="text-slate-600">
                              {log.clientName}
                            </span>
                            <div className="text-[11px] text-slate-400">
                              Closed {log.closeDate}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                                OUTCOME_BADGES[log.outcome] ?? ""
                              }`}
                            >
                              {log.outcome}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {log.splitPctApplied}%
                            {isDraft && isSplitDeal && !isEditingThis && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingSplitDealId(
                                    log.dealId,
                                    deal!.ownerSplitPct,
                                    deal!.splitNote,
                                  );
                                }}
                                className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-indigo-600 hover:underline"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                Edit
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                            {log.creditedValueCents > 0
                              ? formatWholeAud(log.creditedValueCents)
                              : "—"}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                            {log.appliedRate > 0
                              ? formatRatePct(log.appliedRate)
                              : "—"}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-semibold tabular-nums ${
                              log.commissionAmountCents < 0
                                ? "text-rose-600"
                                : log.commissionAmountCents > 0
                                  ? "text-emerald-700"
                                  : "text-slate-400"
                            }`}
                          >
                            {log.commissionAmountCents !== 0
                              ? formatAud(log.commissionAmountCents, {
                                  showSign: log.commissionAmountCents < 0,
                                })
                              : "$0.00"}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {log.ruleReason}
                            {isEditingThis && deal && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2"
                              >
                                <label className="text-[11px] font-medium text-indigo-900">
                                  Owner split %:
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={splitPctDraft}
                                    onChange={(e) =>
                                      setSplitPctDraft(Number(e.target.value))
                                    }
                                    className="ml-1.5 w-16 rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-xs font-semibold"
                                  />
                                </label>
                                <input
                                  type="text"
                                  value={splitNoteDraft}
                                  onChange={(e) =>
                                    setSplitNoteDraft(e.target.value)
                                  }
                                  placeholder="Reason (e.g. Mark requested 60/40)"
                                  className="w-48 rounded border border-indigo-300 bg-white px-2 py-0.5 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => onSaveSplit(deal.dealId)}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                                >
                                  Save &amp; Recalc
                                </button>
                                <button
                                  type="button"
                                  onClick={onCancelSplit}
                                  className="rounded px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200/70"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
