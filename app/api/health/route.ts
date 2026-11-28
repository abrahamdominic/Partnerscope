import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const [{ sqlite, databaseInfo }, { getSyncStatuses }] = await Promise.all([
      import("@/lib/db"),
      import("@/lib/services/catalog"),
    ]);
    const statuses = await getSyncStatuses();
    const failed = statuses.filter((s) => s.status === "failed").map((s) => s.key);

    return NextResponse.json(
      {
        ok: true,
        database: sqlite.open ? "open" : "closed",
        databasePath: databaseInfo.databasePath,
        databaseFallback: databaseInfo.fallbackReason,
        databaseSeeded: databaseInfo.seeded,
        protocolRows: Number(
          (sqlite.prepare("SELECT count(*) as count FROM protocols").get() as { count: number })
            .count,
        ),
        failedSources: failed,
        node: process.version,
      },
      { headers },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: describeError(error),
        stack: error instanceof Error ? error.stack ?? null : null,
        cwd: process.cwd(),
        netlify: Boolean(process.env.NETLIFY),
        node: process.version,
      },
      { status: 500, headers },
    );
  }
}
