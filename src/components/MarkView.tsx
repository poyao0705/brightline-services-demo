"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareReply,
  TrendingUp,
} from "lucide-react";
import type { RunView } from "@/services/commission-service";
import { formatAud, formatWholeAud } from "./format";

interface MarkViewProps {
  view: RunView;
  busy: boolean;
  onApprove: () => Promise<void>;
  onRequestUpdate: (feedback: string) => Promise<void>;
}

const PRESET_FEEDBACK =
  "Jack hit accelerator in September — please set BL-0987 Westend Gyms clawback to 8% (-$1,280).";

export function MarkView({
  view,
  busy,
  onApprove,
  onRequestUpdate,
}: MarkViewProps) {
  const [feedback, setFeedback] = useState("");
  const [showRequestForm, setShowRequestForm] = useState(false);

  if (!view.run) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-700">
          No November 2026 payout run synced yet.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Switch to <strong>Karen (Finance)</strong> and click{" "}
          <strong>Run Monthly Sync</strong> first.
        </p>
      </div>
    );
  }

  const totalCreditedCents = view.summaries.reduce(
    (sum, s) => sum + s.creditedValueCents,
    0,
  );
  const totalTargetCents = view.summaries.reduce(
    (sum, s) => sum + s.monthlyTargetCents,
    0,
  );
  const teamAttainment =
    totalTargetCents > 0
      ? Math.round((totalCreditedCents / totalTargetCents) * 1000) / 10
      : 0;
  const repsInAccelerator = view.summaries.filter(
    (s) => s.accelCommissionCents > 0,
  ).length;

  const splitDeals = view.deals.filter((d) => Boolean(d.coOwnerStaffId));
  const clawbackDeals = view.deals.filter((d) => d.cancelledDate);
  const openOrAckWarnings = view.exceptions.filter(
    (e) => e.severity === "WARNING",
  );
  const canAct = view.run.status === "PENDING_MARK";

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      {view.run.status === "DRAFT" && (
        <div className="rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-xs text-slate-700">
          <strong>Preview only ({view.run.status}):</strong> Karen is still
          reconciling exceptions. Approval buttons unlock once Karen submits the
          run.
        </div>
      )}
      {view.run.status === "APPROVED" && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          Approved ({view.run.approvedByMark}). Karen can now export the Xero
          Payroll CSV and mark the run paid.
        </div>
      )}
      {view.run.status === "PAID" && (
        <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-800">
          <CheckCircle2 className="h-4 w-4" />
          Finalised &amp; Paid ({view.run.approvedByKaren}).
        </div>
      )}

      {/* Executive KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Total Commission Liability
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {formatAud(view.totals.totalXeroPayableCents)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Policy {view.run.policyVersion}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Team Attainment</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-indigo-700">
            {teamAttainment}%
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-slate-500">
            {formatWholeAud(totalCreditedCents)} /{" "}
            {formatWholeAud(totalTargetCents)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Reps in Accelerator (8%)
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold tabular-nums text-emerald-700">
            <TrendingUp className="h-5 w-5" />
            {repsInAccelerator} / {view.summaries.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Exceeded monthly target
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">
            Split Deals &amp; Clawbacks
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">
            {splitDeals.length + clawbackDeals.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {splitDeals.length} policy {view.policy.splits.defaultOwnerPct}/
            {100 - view.policy.splits.defaultOwnerPct} splits ·{" "}
            {clawbackDeals.length} clawback(s)
          </p>
        </div>
      </div>

      {/* 6-Rep Executive Review Table */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            November 2026 Sales Director Review
          </h2>
          <p className="text-xs text-slate-500">
            Effective-dated targets applied automatically (Priya Shah moved to
            Enterprise $80k on 1 Oct).
          </p>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label="Mark Ellis executive commission review"
          className="overflow-x-auto"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Rep
                </th>
                <th scope="col" className="px-4 py-3">
                  Target
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Credited Sales
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Attainment
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Rolled Over
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Net Payout
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {view.summaries.map((rep) => (
                <tr key={rep.staffId} className="hover:bg-slate-50/70">
                  <th scope="row" className="px-5 py-3 font-semibold text-slate-900">
                    {rep.payrollName}
                    {rep.targetNote && (
                      <span className="ml-2 inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {rep.targetNote}
                      </span>
                    )}
                  </th>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                    {rep.team} · {formatWholeAud(rep.monthlyTargetCents)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-800">
                    {formatWholeAud(rep.creditedValueCents)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        rep.attainmentPct >= 100
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {rep.attainmentPct}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs text-sky-700">
                    {rep.rolledOverDealCount > 0
                      ? `${rep.rolledOverDealCount} deal(s)`
                      : "—"}
                  </td>
                  <td className="px-5 py-3 text-right font-bold tabular-nums text-slate-900">
                    {formatAud(rep.netPayoutCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Policy Splits & Exceptions Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <h3 className="text-sm font-semibold text-slate-900">
          Policy-Enforced Splits, Clawbacks &amp; Finance Decisions
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Policy Splits ({view.policy.version}) &amp; Clawbacks
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {splitDeals.map((d) => {
                const effectivePct =
                  d.splitNote !== null
                    ? d.ownerSplitPct
                    : view.policy.splits.defaultOwnerPct;
                return (
                  <li key={d.dealId}>
                    <span className="font-mono font-semibold">{d.dealId}</span>{" "}
                    ({d.clientName}):{" "}
                    <strong>
                      {effectivePct}/{100 - effectivePct}
                    </strong>{" "}
                    —{" "}
                    {d.splitNote !== null ? (
                      <span className="text-amber-800">
                        Manual Finance override ({d.splitNote})
                      </span>
                    ) : (
                      <>
                        enforced by <code className="font-mono">policy.yaml</code>
                      </>
                    )}
                  </li>
                );
              })}
              {clawbackDeals.map((d) => (
                <li key={d.dealId} className="text-rose-800">
                  <span className="font-mono font-semibold">{d.dealId}</span>{" "}
                  ({d.clientName}): 90-day clawback at{" "}
                  <strong>
                    {((d.clawbackRateOverride ?? view.policy.clawback.defaultRate) * 100).toFixed(0)}%
                  </strong>{" "}
                  (cancelled {d.cancelledDate})
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Warning Audit Status ({openOrAckWarnings.length})
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {openOrAckWarnings.map((w) => (
                <li key={w.exceptionId} className="flex items-start gap-1.5">
                  {w.status === "OPEN" ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  )}
                  <span>
                    <strong>{w.dealId}:</strong>{" "}
                    {w.resolutionNote ?? w.title}{" "}
                    <span className="text-slate-400">({w.status})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Mark Decision Bar */}
      {canAct && (
        <section className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Ready for Sales Director Sign-off
              </h3>
              <p className="text-xs text-slate-500">
                Approve to unlock Xero Payroll CSV export for Karen, or request
                an adjustment.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowRequestForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <MessageSquareReply className="h-4 w-4" />
                Request Update
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onApprove}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                <ClipboardCheck className="h-4 w-4" />
                Approve Run
              </button>
            </div>
          </div>

          {showRequestForm && (
            <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">Quick preset:</span>
                <button
                  type="button"
                  onClick={() => setFeedback(PRESET_FEEDBACK)}
                  className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                >
                  &ldquo;Set BL-0987 Westend Gyms clawback to 8% (-$1,280)&rdquo;
                </button>
              </div>
              <textarea
                rows={2}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Describe the change Karen should make before re-submitting..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRequestForm(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !feedback.trim()}
                  onClick={async () => {
                    await onRequestUpdate(feedback.trim());
                    setShowRequestForm(false);
                    setFeedback("");
                  }}
                  className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  Send Back to Karen (DRAFT)
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
