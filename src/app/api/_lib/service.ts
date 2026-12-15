import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getDb } from "@/db";
import {
  CommissionServiceError,
  createCommissionService,
  type CommissionService,
} from "@/services/commission-service";

let testOverride: CommissionService | null = null;
let defaultService: CommissionService | null = null;

export function setCommissionServiceForTests(
  service: CommissionService | null,
): void {
  testOverride = service;
}

export function getCommissionService(): CommissionService {
  if (testOverride) return testOverride;
  if (!defaultService) {
    defaultService = createCommissionService(getDb());
  }
  return defaultService;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof CommissionServiceError) {
    return NextResponse.json(
      { error: err.message },
      { status: err.statusCode },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Invalid request payload",
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json({ error: "Malformed JSON body" }, { status: 400 });
  }
  const message =
    err instanceof Error ? err.message : "Unexpected server error";
  return NextResponse.json({ error: message }, { status: 500 });
}
