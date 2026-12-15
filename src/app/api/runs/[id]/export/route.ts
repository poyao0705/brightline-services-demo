import { NextRequest, NextResponse } from "next/server";
import { getCommissionService, handleApiError } from "@/app/api/_lib/service";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const preview = getCommissionService().exportXeroRun(id);
    const format = req.nextUrl.searchParams.get("format");

    if (format === "csv") {
      return new NextResponse(preview.csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="brightline-xero-payroll-${preview.periodMonth}.csv"`,
        },
      });
    }

    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
