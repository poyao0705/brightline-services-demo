import { NextRequest, NextResponse } from "next/server";
import { getCommissionService, handleApiError } from "@/app/api/_lib/service";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const view = getCommissionService().transitionRunStatus(id, body);
    return NextResponse.json(view);
  } catch (err) {
    return handleApiError(err);
  }
}
