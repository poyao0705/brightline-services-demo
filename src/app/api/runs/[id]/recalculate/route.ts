import { NextRequest, NextResponse } from "next/server";
import { getCommissionService, handleApiError } from "@/app/api/_lib/service";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const view = getCommissionService().recalculateRun(id);
    return NextResponse.json(view);
  } catch (err) {
    return handleApiError(err);
  }
}
