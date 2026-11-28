import { NextResponse } from "next/server";
import { z } from "zod";
import { parseManualCsv } from "@/lib/adapters/manual";
import { applyManualRows } from "@/lib/services/manual";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  csv: z.string().min(1).max(100_000),
});

export async function POST(request: Request) {
  try {
    const body = requestSchema.parse(await request.json());
    const { rows, errors } = parseManualCsv(body.csv);
    if (!rows.length && errors.length) {
      return NextResponse.json({ applied: 0, skipped: [], errors }, { status: 400 });
    }
    const result = await applyManualRows(rows);
    return NextResponse.json({ ...result, errors, parsedRows: rows.length });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid CSV input: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
