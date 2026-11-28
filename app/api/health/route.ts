import { NextResponse } from "next/server";
import { sqlite } from "@/lib/db";
import { getSyncStatuses } from "@/lib/services/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const statuses = await getSyncStatuses();
  const failed = statuses.filter((s) => s.status === "failed").map((s) => s.key);
  return NextResponse.json({
    ok: true,
    database: sqlite.open ? "open" : "closed",
    protocolRows: Number(
      (sqlite.prepare("SELECT count(*) as count FROM protocols").get() as { count: number }).count,
    ),
    failedSources: failed,
  });
}
