import { NextResponse } from "next/server";
import { getCommissionService, handleApiError } from "@/app/api/_lib/service";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const view = getCommissionService().syncMonthlyRun();
    return NextResponse.json(view);
  } catch (err) {
    return handleApiError(err);
  }
}
