"use client";

import { useState } from "react";
import {
  AlertCircle,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { XeroPayRunPreview } from "@/domain/types";
import type {
  ResolveExceptionInput,
  RunView,
  UpdateDealSplitInput,
} from "@/services/commission-service";
import { KarenView } from "./KarenView";
import { MarkView } from "./MarkView";
import { PolicyModal } from "./PolicyModal";
import { RepStatementView } from "./RepStatementView";
import { XeroPreviewModal } from "./XeroPreviewModal";

type ActiveRole = "karen" | "mark" | "rep";

const STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-amber-100 text-amber-900 ring-amber-300",
  PENDING_MARK: "bg-indigo-100 text-indigo-900 ring-indigo-300",
  APPROVED: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  PAID: "bg-slate-900 text-white ring-slate-900",
};

export function CommissionDashboard({
  initialView,
}: {
  initialView: RunView;
}) {
  const [view, setView] = useState<RunView>(initialView);
  const [role, setRole] = useState<ActiveRole>("karen");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [xeroOpen, setXeroOpen] = useState(false);
  const [xeroPreview, setXeroPreview] = useState<XeroPayRunPreview | null>(
    null,
  );

  async function callApi(url: string, init?: RequestInit): Promise<RunView | null> {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          "content-type": "application/json",
          ...(init?.headers ?? {}),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? `Request failed (${res.status})`);
        return null;
      }
      setView(data as RunView);
      return data as RunView;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenXeroPreview() {
    if (!view.run) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/runs/${view.run.runId}/export?format=json`);
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? "Failed to load Xero preview");
        return;
      }
      setXeroPreview(data as XeroPayRunPreview);
      setXeroOpen(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen pb-16">
      {/* Global Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
                BL
              </div>
              <div>
                <h1 className="text-sm font-bold leading-tight text-slate-900">
                  Brightline Commission Hub
                </h1>
                <p className="text-[11px] text-slate-500">
                  Deterministic Finance Ledger · SQLite + Drizzle
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                view.run
                  ? STATUS_BADGE[view.run.status] ?? ""
                  : "bg-slate-100 text-slate-600 ring-slate-200"
              }`}
            >
              Nov 2026 · {view.run ? view.run.status : "NOT SYNCED"}
            </span>

            <button
              type="button"
              onClick={() => setPolicyOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Policy: {view.policy.version}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Role Switcher */}
            <div
              role="tablist"
              aria-label="Switch dashboard role"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs"
            >
              {(
                [
                  { id: "karen", label: "Karen (Finance)" },
                  { id: "mark", label: "Mark (Director)" },
                  { id: "rep", label: "Sales Rep" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={role === tab.id}
                  onClick={() => setRole(tab.id)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    role === tab.id
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setXeroOpen(false);
                setXeroPreview(null);
                await callApi("/api/demo/reset", { method: "POST" });
                setRole("karen");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setErrorMsg(null)}
              className="rounded p-1 text-rose-500 hover:bg-rose-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {role === "karen" && (
          <KarenView
            view={view}
            busy={busy}
            onSync={async () => {
              await callApi("/api/runs/sync", { method: "POST" });
            }}
            onRecalculate={async () => {
              if (!view.run) return;
              await callApi(`/api/runs/${view.run.runId}/recalculate`, {
                method: "POST",
              });
            }}
            onResolveException={async (
              exceptionId: string,
              payload: ResolveExceptionInput,
            ) => {
              await callApi(`/api/exceptions/${exceptionId}`, {
                method: "PATCH",
                body: JSON.stringify(payload),
              });
            }}
            onUpdateDealSplit={async (
              dealId: string,
              payload: UpdateDealSplitInput,
            ) => {
              return (
                (await callApi(`/api/deals/${dealId}/split`, {
                  method: "PATCH",
                  body: JSON.stringify(payload),
                })) !== null
              );
            }}
            onSubmitToMark={async () => {
              if (!view.run) return;
              await callApi(`/api/runs/${view.run.runId}/status`, {
                method: "POST",
                body: JSON.stringify({ action: "SUBMIT_TO_MARK" }),
              });
            }}
            onOpenXeroPreview={handleOpenXeroPreview}
          />
        )}

        {role === "mark" && (
          <MarkView
            view={view}
            busy={busy}
            onApprove={async () => {
              if (!view.run) return;
              await callApi(`/api/runs/${view.run.runId}/status`, {
                method: "POST",
                body: JSON.stringify({ action: "MARK_APPROVE" }),
              });
            }}
            onRequestUpdate={async (feedback: string) => {
              if (!view.run) return;
              const updated = await callApi(
                `/api/runs/${view.run.runId}/status`,
                {
                  method: "POST",
                  body: JSON.stringify({
                    action: "MARK_REQUEST_UPDATE",
                    feedback,
                  }),
                },
              );
              if (updated) setRole("karen");
            }}
          />
        )}

        {role === "rep" && <RepStatementView view={view} />}
      </main>

      <PolicyModal
        open={policyOpen}
        onClose={() => setPolicyOpen(false)}
        policy={view.policy}
        rawYaml={view.rawPolicyYaml}
      />

      <XeroPreviewModal
        open={xeroOpen}
        onClose={() => setXeroOpen(false)}
        preview={xeroPreview}
        canFinalizePaid={view.run?.status === "APPROVED"}
        isPaid={view.run?.status === "PAID"}
        busy={busy}
        onFinalizePaid={async () => {
          if (!view.run) return;
          await callApi(`/api/runs/${view.run.runId}/status`, {
            method: "POST",
            body: JSON.stringify({ action: "KAREN_FINALIZE" }),
          });
        }}
      />
    </div>
  );
}
