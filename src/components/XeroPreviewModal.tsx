"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, CheckCircle2, Download, X } from "lucide-react";
import type { XeroPayRunPreview } from "@/domain/types";
import { formatAud } from "./format";

interface XeroPreviewModalProps {
  open: boolean;
  onClose: () => void;
  preview: XeroPayRunPreview | null;
  onFinalizePaid?: () => void;
  canFinalizePaid: boolean;
  isPaid: boolean;
  busy: boolean;
}

export function XeroPreviewModal({
  open,
  onClose,
  preview,
  onFinalizePaid,
  canFinalizePaid,
  isPaid,
  busy,
}: XeroPreviewModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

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
      className="m-auto w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl open:flex open:flex-col"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div>
          <h1 id={titleId} className="text-base font-semibold text-slate-900">
            Xero Payroll Draft Pay Run Preview
          </h1>
          {preview && (
            <p className="text-xs text-slate-500">
              Run <code className="font-mono">{preview.runId}</code> · Period{" "}
              {preview.periodMonth} · Policy {preview.policyVersion}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close Xero preview modal"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="max-h-[65vh] space-y-4 overflow-y-auto px-6 py-5">
        {!preview ? (
          <p className="text-sm text-slate-500">Loading Xero Pay Run preview…</p>
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-label="Xero Payroll Draft Pay Run rows"
              className="overflow-x-auto rounded-xl border border-slate-200"
            >
              <table className="w-full border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Xero Employee ID
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Canonical Payroll Name
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Earnings Line
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right">
                      Amount (AUD)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((row) => (
                    <tr key={row.employeeId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                        {row.employeeId}
                      </td>
                      <th
                        scope="row"
                        className="px-4 py-2.5 font-medium text-slate-900"
                      >
                        {row.payrollName}
                      </th>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {row.description}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                        {formatAud(row.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <tr>
                    <td colSpan={3} className="px-4 py-2.5 text-right text-xs uppercase text-slate-600">
                      Total Xero Payable ({preview.rows.length} reps)
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">
                      {formatAud(preview.totalPayableCents)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {preview.omittedReps.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-800">
                  <AlertTriangle className="h-4 w-4" />
                  Omitted from Xero CSV ({preview.omittedReps.length})
                </div>
                <ul className="mt-2 space-y-1 text-xs text-amber-900">
                  {preview.omittedReps.map((rep) => (
                    <li key={rep.staffId}>
                      <strong>{rep.payrollName}</strong>: {rep.reason}
                      {rep.carryForwardCents > 0 && (
                        <>
                          {" "}
                          (carry-forward balance:{" "}
                          <strong className="tabular-nums">
                            {formatAud(-rep.carryForwardCents)}
                          </strong>
                          )
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
        {preview && (
          <a
            href={`/api/runs/${preview.runId}/export?format=csv`}
            download={`brightline-xero-payroll-${preview.periodMonth}.csv`}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-100"
          >
            <Download className="h-4 w-4" />
            Download Xero Payroll CSV
          </a>
        )}
        <div className="flex items-center gap-2">
          {canFinalizePaid && onFinalizePaid && (
            <button
              type="button"
              disabled={busy}
              onClick={onFinalizePaid}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Confirm &amp; Mark Run Paid
            </button>
          )}
          {isPaid && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              Marked Paid in Xero
            </span>
          )}
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
