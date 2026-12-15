"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FileCode2, ShieldCheck, X } from "lucide-react";
import type { PolicyConfig } from "@/domain/types";
import { formatRatePct, formatWholeAud } from "./format";

interface PolicyModalProps {
  open: boolean;
  onClose: () => void;
  policy: PolicyConfig;
  rawYaml: string;
}

export function PolicyModal({
  open,
  onClose,
  policy,
  rawYaml,
}: PolicyModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [tab, setTab] = useState<"summary" | "yaml">("summary");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      onClick={(e) => {
        if (e.detail === 0) return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) dialog.close();
      }}
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl open:flex open:flex-col"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-semibold text-slate-900">
              Active Policy Config · {policy.version}
            </h1>
            <p className="text-xs text-slate-500">
              Source: <code className="font-mono">config/policy.yaml</code> ·
              Effective {policy.effectiveFrom} ({policy.currency})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close policy modal"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex gap-2 border-b border-slate-100 bg-slate-50/70 px-6 py-2">
        <button
          type="button"
          onClick={() => setTab("summary")}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
            tab === "summary"
              ? "bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Structured Rules
        </button>
        <button
          type="button"
          onClick={() => setTab("yaml")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            tab === "yaml"
              ? "bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Raw policy.yaml
        </button>
      </div>

      <div className="max-h-[65vh] overflow-y-auto px-6 py-5">
        {tab === "summary" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Commission Rates
              </p>
              <p className="mt-1.5 text-sm text-slate-800">
                <strong>{formatRatePct(policy.rates.base)}</strong> base up to
                monthly target
              </p>
              <p className="text-sm text-slate-800">
                <strong>{formatRatePct(policy.rates.accelerator)}</strong>{" "}
                accelerator above target (marginal split)
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Default Team Targets
              </p>
              <p className="mt-1.5 text-sm tabular-nums text-slate-800">
                SMB: <strong>{formatWholeAud(policy.teamTargetsCents.SMB)}</strong>{" "}
                / mo
              </p>
              <p className="text-sm tabular-nums text-slate-800">
                Enterprise:{" "}
                <strong>{formatWholeAud(policy.teamTargetsCents.Enterprise)}</strong>{" "}
                / mo
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Payment &amp; Rollover Trigger
              </p>
              <p className="mt-1.5 text-sm text-slate-800">
                Eligible invoices:{" "}
                <strong>{policy.payment.eligibleInvoiceStatuses.join(", ")}</strong>
              </p>
              <p className="text-xs text-slate-600">
                Unpaid / Part paid / Not sent roll over. Rollover attainment:{" "}
                <code className="font-mono">{policy.payment.rolloverAttainment}</code>.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Splits &amp; 90-Day Clawbacks
              </p>
              <p className="mt-1.5 text-sm text-slate-800">
                Co-owned split:{" "}
                <strong>
                  {policy.splits.defaultOwnerPct}/
                  {100 - policy.splits.defaultOwnerPct}
                </strong>{" "}
                (strictly enforced by policy.yaml)
              </p>
              <p className="text-sm text-slate-800">
                Clawback: <strong>{policy.clawback.windowDays} days</strong> ·
                default{" "}
                <strong>-{formatRatePct(policy.clawback.defaultRate)}</strong>
              </p>
            </div>
          </div>
        ) : (
          <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
            {rawYaml}
          </pre>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3">
        <p className="text-xs text-slate-500">
          Every payout line freezes this policy version in{" "}
          <code className="font-mono">calc_snapshot_json</code>.
        </p>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
