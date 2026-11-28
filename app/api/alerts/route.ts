import { NextResponse } from "next/server";
import { z } from "zod";
import { manualAlertSchema } from "@/lib/alerts";
import { createManualAlert, listAlerts, setAlertRead } from "@/lib/services/alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listSchema = z.object({
  kind: z.enum(["tvl_move", "admin_change", "incident"]).optional(),
  severity: z.enum(["info", "warning", "critical"]).optional(),
  unreadOnly: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const patchSchema = z.object({
  id: z.string().min(1),
  read: z.boolean(),
});

function query(request: Request) {
  return listSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

export async function GET(request: Request) {
  try {
    const filters = query(request);
    const alerts = await listAlerts({
      kind: filters.kind,
      severity: filters.severity,
      unreadOnly: filters.unreadOnly === "true",
      limit: filters.limit,
    });
    return NextResponse.json({ alerts });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid filters: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const alert = await createManualAlert(manualAlertSchema.parse(await request.json()));
    return NextResponse.json({ alert }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid alert: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = patchSchema.parse(await request.json());
    const updated = await setAlertRead(body.id, body.read);
    if (!updated) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid update: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
