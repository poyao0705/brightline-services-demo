import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import type Database from "better-sqlite3";
import { createDb } from "@/db";
import { createCommissionService } from "@/services/commission-service";
import { setCommissionServiceForTests } from "@/app/api/_lib/service";
import { GET as getCurrent } from "@/app/api/runs/current/route";
import { POST as postSync } from "@/app/api/runs/sync/route";
import { PATCH as patchException } from "@/app/api/exceptions/[id]/route";
import { PATCH as patchDealSplit } from "@/app/api/deals/[id]/split/route";
import { POST as postRecalculate } from "@/app/api/runs/[id]/recalculate/route";
import { POST as postStatus } from "@/app/api/runs/[id]/status/route";
import { GET as getExport } from "@/app/api/runs/[id]/export/route";
import { POST as postReset } from "@/app/api/demo/reset/route";

function jsonReq(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("Next.js REST API routes", () => {
  let sqlite: Database.Database;

  beforeEach(() => {
    const conn = createDb(":memory:");
    sqlite = conn.sqlite;
    setCommissionServiceForTests(createCommissionService(conn.db));
  });

  afterEach(() => {
    setCommissionServiceForTests(null);
    sqlite.close();
  });

  it("handles sync, validation errors, blocker gate 409, locked-run 409, CSV download, and reset", async () => {
    // 1. Pre-sync current
    const r0 = await getCurrent();
    expect(r0.status).toBe(200);
    const body0 = await r0.json();
    expect(body0.run).toBeNull();
    expect(body0.policy.version).toBe("FY27-v1");

    // 2. Sync
    const rSync = await postSync();
    expect(rSync.status).toBe(200);
    const synced = await rSync.json();
    expect(synced.run.runId).toBe("RUN-2026-11");
    expect(synced.openBlockerCount).toBe(2);
    expect(synced.openWarningCount).toBe(3);

    // 3. Blocker gate -> 409; Xero export while DRAFT -> 409
    const rDraftExport = await getExport(
      jsonReq("http://localhost/api/runs/RUN-2026-11/export?format=csv", "GET"),
      { params: Promise.resolve({ id: "RUN-2026-11" }) },
    );
    expect(rDraftExport.status).toBe(409);

    const rBlocked = await postStatus(
      jsonReq("http://localhost/api/runs/RUN-2026-11/status", "POST", {
        action: "SUBMIT_TO_MARK",
      }),
      { params: Promise.resolve({ id: "RUN-2026-11" }) },
    );
    expect(rBlocked.status).toBe(409);

    const waratah = synced.exceptions.find(
      (e: { type: string }) => e.type === "MISSING_DEAL_ID",
    );
    const bl1050 = synced.exceptions.find(
      (e: { type: string }) => e.type === "MISSING_OWNER",
    );
    const clawbackWarn = synced.exceptions.find(
      (e: { type: string }) => e.type === "CLAWBACK_RATE_CHECK",
    );

    // 4. Duplicate Deal ID -> 409; invalid payload -> 400
    const rDup = await patchException(
      jsonReq(`http://localhost/api/exceptions/${waratah.exceptionId}`, "PATCH", {
        action: "ASSIGN_DEAL_ID",
        dealId: "BL-1038",
      }),
      { params: Promise.resolve({ id: waratah.exceptionId }) },
    );
    expect(rDup.status).toBe(409);

    const rBad = await patchException(
      jsonReq(`http://localhost/api/exceptions/${waratah.exceptionId}`, "PATCH", {}),
      { params: Promise.resolve({ id: waratah.exceptionId }) },
    );
    expect(rBad.status).toBe(400);

    // 5. Resolve blockers, recalculate, submit, verify locked mutation -> 409, approve, export CSV
    expect(
      (
        await patchException(
          jsonReq(`http://localhost/api/exceptions/${waratah.exceptionId}`, "PATCH", {
            action: "ASSIGN_DEAL_ID",
            dealId: "BL-1064",
          }),
          { params: Promise.resolve({ id: waratah.exceptionId }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await patchException(
          jsonReq(`http://localhost/api/exceptions/${bl1050.exceptionId}`, "PATCH", {
            action: "ASSIGN_OWNER",
            staffId: "REP-05",
          }),
          { params: Promise.resolve({ id: bl1050.exceptionId }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await patchDealSplit(
          jsonReq("http://localhost/api/deals/BL-1051/split", "PATCH", {
            ownerSplitPct: 60,
            note: "Karen manual override",
          }),
          { params: Promise.resolve({ id: "BL-1051" }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await postRecalculate(
          jsonReq("http://localhost/api/runs/RUN-2026-11/recalculate", "POST"),
          { params: Promise.resolve({ id: "RUN-2026-11" }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await postStatus(
          jsonReq("http://localhost/api/runs/RUN-2026-11/status", "POST", {
            action: "SUBMIT_TO_MARK",
          }),
          { params: Promise.resolve({ id: "RUN-2026-11" }) },
        )
      ).status,
    ).toBe(200);

    // Locked exception resolution & split edit -> 409
    expect(
      (
        await patchDealSplit(
          jsonReq("http://localhost/api/deals/BL-1051/split", "PATCH", {
            ownerSplitPct: 50,
          }),
          { params: Promise.resolve({ id: "BL-1051" }) },
        )
      ).status,
    ).toBe(409);

    expect(
      (
        await patchException(
          jsonReq(`http://localhost/api/exceptions/${clawbackWarn.exceptionId}`, "PATCH", {
            action: "SET_CLAWBACK_RATE",
            rate: 0.08,
          }),
          { params: Promise.resolve({ id: clawbackWarn.exceptionId }) },
        )
      ).status,
    ).toBe(409);

    expect(
      (
        await postStatus(
          jsonReq("http://localhost/api/runs/RUN-2026-11/status", "POST", {
            action: "MARK_APPROVE",
          }),
          { params: Promise.resolve({ id: "RUN-2026-11" }) },
        )
      ).status,
    ).toBe(200);

    const rCsv = await getExport(
      jsonReq("http://localhost/api/runs/RUN-2026-11/export?format=csv", "GET"),
      { params: Promise.resolve({ id: "RUN-2026-11" }) },
    );
    expect(rCsv.status).toBe(200);
    expect(rCsv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(rCsv.headers.get("content-disposition")).toBe(
      'attachment; filename="brightline-xero-payroll-2026-11.csv"',
    );
    const csvText = await rCsv.text();
    expect(csvText).toContain("Samuel Lee");
    expect(csvText).not.toContain("Sam Lee");

    // 6. Reset demo
    const rReset = await postReset();
    expect(rReset.status).toBe(200);
    const rAfter = await getCurrent();
    expect((await rAfter.json()).run).toBeNull();
  });
});
