import { NextResponse } from "next/server";
import { getSyncStatuses } from "@/lib/services/catalog";
import { syncCatalog } from "@/lib/services/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let inFlight: Promise<unknown> | null = null;

export async function GET() {
  return NextResponse.json({ statuses: await getSyncStatuses() });
}

export async function POST() {
  if (inFlight) {
    return NextResponse.json({ error: "A sync is already running" }, { status: 409 });
  }
  const task = syncCatalog();
  inFlight = task;
  try {
    const report = await task;
    return NextResponse.json(report);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  } finally {
    inFlight = null;
  }
}
