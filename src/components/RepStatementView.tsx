"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  ReceiptText,
  TrendingDown,
  UserCheck,
} from "lucide-react";
import type { CalcLogEntry } from "@/domain/types";
import type { RunView } from "@/services/commission-service";
import { formatAud, formatRatePct, formatWholeAud } from "./format";

interface RepStatementViewProps {
  view: RunView;
}

export function RepStatementView({ view }: RepStatementViewProps) {
  const defaultStaffId =
    view.reps.find((r) => r.payrollName === "Mei Tan")?.staffId ??
    view.reps[0]?.staffId ??
    "";
  const [selectedStaffId, setSelectedStaffId] = useState<string>(defaultStaffId);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  if (!view.run) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-700">
          No November 2026 statement generated yet.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Switch to <strong>Karen (Finance)</strong> and click{" "}
          <strong>Run Monthly Sync</strong> first.
        </p>
      </div>
    );
  }

  const activeStaffId =
    view.summaries.find((s) => s.staffId === selectedStaffId)?.staffId ??
    view.summaries[0]?.staffId ??
    "";
  const summary = view.summaries.find((s) => s.staffId === activeStaffId);
  const repLogs = view.logs.filter((l) => l.staffId === activeStaffId);

  if (!summary) return null;

  const includedLogs = repLogs.filter((l) => l.outcome === "INCLUDED");
  const rolledLogs = repLogs.filter((l) => l.outcome === "ROLLED_OVER");
  const clawbackLogs = repLogs.filter((l) => l.outcome === "CLAWBACK");
  const excludedLogs = repLogs.filter((l) => l.outcome === "EXCLUDED");

  const progressBarPct = Math.min(100, summary.attainmentPct);

  return (
    <div className="space-y-6">
      {/* Rep selector & Target Progress Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <label
                htmlFor="rep-selector"
                className="block text-xs font-medium text-slate-500"
              >
                Viewing Itemised Statement For
              </label>
              <select
                id="rep-selector"
                value={activeStaffId}
                onChange={(e) => {
                  setSelectedStaffId(e.target.value);
                  setExpandedLogId(null);
                }}
                className="mt-0.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-sm font-semibold text-slate-900"
              >
                {view.summaries.map((s) => (
                  <option key={s.staffId} value={s.staffId}>
                    {s.payrollName} ({s.team})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-right">
            <p className="text-xs font-medium text-slate-500">
              November 2026 Net Commission
            </p>
            <p
              className={`text-3xl font-bold tabular-nums ${
                summary.netPayoutCents < 0
                  ? "text-rose-700"
                  : "text-emerald-700"
              }`}
            >
              {formatAud(summary.netPayoutCents)}
            </p>
            {summary.carryForwardClawbackCents > 0 && (
              <p className="text-xs font-medium text-rose-600 tabular-nums">
                Xero payout $0.00 ·{" "}
                {formatAud(-summary.carryForwardClawbackCents)} carried to Dec
              </p>
            )}
          </div>
        </div>

        {/* Target Progress Bar */}
        <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800">
                Monthly Target Progress ({summary.team})
              </span>
              {summary.targetNote && (
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                  {summary.targetNote}
                </span>
              )}
            </div>
            <span className="font-semibold tabular-nums text-slate-800">
              {formatWholeAud(summary.creditedValueCents)} /{" "}
              {formatWholeAud(summary.monthlyTargetCents)} (
              {summary.attainmentPct}%)
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-all ${
                summary.attainmentPct >= 100 ? "bg-emerald-500" : "bg-indigo-600"
              }`}
              style={{ width: `${progressBarPct}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Base tier ({formatRatePct(view.policy.rates.base)}):{" "}
              <strong className="tabular-nums text-slate-700">
                {formatAud(summary.baseCommissionCents)}
              </strong>
            </span>
            <span>
              Accelerator tier ({formatRatePct(view.policy.rates.accelerator)}):{" "}
              <strong className="tabular-nums text-indigo-700">
                {formatAud(summary.accelCommissionCents)}
              </strong>
            </span>
            <span>
              Clawbacks:{" "}
              <strong className="tabular-nums text-rose-600">
                {summary.clawbackCents !== 0
                  ? formatAud(summary.clawbackCents)
                  : "$0.00"}
              </strong>
            </span>
          </div>
        </div>
      </section>

      {/* Paid This Month */}
      <StatementGroup
        title={`Paid This Month (${includedLogs.length})`}
        subtitle="Click any deal to expand the exact tier calculation snapshot."
        icon={<ReceiptText className="h-4 w-4 text-emerald-600" />}
        logs={includedLogs}
        expandedLogId={expandedLogId}
        onToggle={(id) => setExpandedLogId(expandedLogId === id ? null : id)}
        emptyText="No paid deals credited this month."
      />

      {/* Rolled Over */}
      {rolledLogs.length > 0 && (
        <StatementGroup
          title={`Rolled Over to Next Month (${rolledLogs.length})`}
          subtitle="Automatically tracked in the ledger — pays in the month Xero marks the invoice Paid in full."
          icon={<Clock className="h-4 w-4 text-sky-600" />}
          logs={rolledLogs}
          expandedLogId={expandedLogId}
          onToggle={(id) => setExpandedLogId(expandedLogId === id ? null : id)}
          emptyText=""
        />
      )}

      {/* Clawbacks */}
      {clawbackLogs.length > 0 && (
        <StatementGroup
          title={`Clawbacks & Adjustments (${clawbackLogs.length})`}
          subtitle="Client cancellations within 90 days of close date per FY27 Section 5."
          icon={<TrendingDown className="h-4 w-4 text-rose-600" />}
          logs={clawbackLogs}
          expandedLogId={expandedLogId}
          onToggle={(id) => setExpandedLogId(expandedLogId === id ? null : id)}
          emptyText=""
        />
      )}

      {/* Excluded */}
      {excludedLogs.length > 0 && (
        <StatementGroup
          title={`Excluded from November Run (${excludedLogs.length})`}
          subtitle="Logged for full transparency so there are no mystery missing deals."
          icon={<Info className="h-4 w-4 text-slate-500" />}
          logs={excludedLogs}
          expandedLogId={expandedLogId}
          onToggle={(id) => setExpandedLogId(expandedLogId === id ? null : id)}
          emptyText=""
        />
      )}
    </div>
  );
}

function StatementGroup({
  title,
  subtitle,
  icon,
  logs,
  expandedLogId,
  onToggle,
  emptyText,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  logs: CalcLogEntry[];
  expandedLogId: string | null;
  onToggle: (id: string) => void;
  emptyText: string;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-3.5">
        {icon}
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
      </div>

      {logs.length === 0 ? (
        <p className="px-5 py-4 text-xs text-slate-500">{emptyText}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {logs.map((log) => {
            const open = expandedLogId === log.logId;
            return (
              <div key={log.logId} className="px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => onToggle(log.logId)}
                  className="flex w-full items-start justify-between gap-4 text-left"
                >
                  <div className="flex items-start gap-2">
                    {open ? (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-800">
                          {log.dealId}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {log.clientName}
                        </span>
                        {log.splitPctApplied < 100 && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                            {log.splitPctApplied}% split
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {log.ruleReason}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <div
                      className={`text-sm font-bold ${
                        log.commissionAmountCents < 0
                          ? "text-rose-600"
                          : log.commissionAmountCents > 0
                            ? "text-emerald-700"
                            : "text-slate-400"
                      }`}
                    >
                      {formatAud(log.commissionAmountCents)}
                    </div>
                    {log.creditedValueCents > 0 && (
                      <div className="text-[11px] text-slate-500">
                        on {formatWholeAud(log.creditedValueCents)}
                      </div>
                    )}
                  </div>
                </button>

                {open && (
                  <div className="mt-3 ml-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div>
                        <span className="text-slate-400">Policy</span>
                        <p className="font-mono font-semibold">
                          {log.calcSnapshot.policyVersion}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Close Date</span>
                        <p className="font-mono">{log.closeDate}</p>
                      </div>
                      <div>
                        <span className="text-slate-400">Invoice Status</span>
                        <p className="font-semibold">
                          {log.calcSnapshot.invoiceStatus ?? "None"}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Cum. Sales After</span>
                        <p className="font-semibold tabular-nums">
                          {formatWholeAud(log.calcSnapshot.cumAfterCents)} /{" "}
                          {formatWholeAud(log.calcSnapshot.targetCents)}
                        </p>
                      </div>
                    </div>
                    {log.outcome === "INCLUDED" && (
                      <div className="mt-2.5 border-t border-slate-200 pt-2 font-mono text-[11px] text-slate-600">
                        Base:{" "}
                        {formatWholeAud(log.calcSnapshot.basePortionCents)} ×{" "}
                        {formatRatePct(log.calcSnapshot.baseRate)} ={" "}
                        {formatAud(log.calcSnapshot.baseCommissionCents)} ·
                        Accel:{" "}
                        {formatWholeAud(log.calcSnapshot.accelPortionCents)} ×{" "}
                        {formatRatePct(log.calcSnapshot.accelRate)} ={" "}
                        {formatAud(log.calcSnapshot.accelCommissionCents)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
