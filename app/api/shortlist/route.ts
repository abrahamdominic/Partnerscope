import { NextResponse } from "next/server";
import { z } from "zod";
import { parseProfile } from "@/lib/profiles";
import { getSyncStatuses } from "@/lib/services/catalog";
import { buildShortlist, saveScoreSnapshots } from "@/lib/services/shortlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  profile: z.unknown(),
  q: z.string().optional(),
  category: z.string().optional(),
  chain: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

function statusWarnings(statuses: Awaited<ReturnType<typeof getSyncStatuses>>) {
  return statuses
    .filter((status) => status.status !== "ok")
    .map((status) => ({
      key: status.key,
      status: status.status,
      error: status.lastError ?? "Source is stale or degraded",
    }));
}

export async function POST(request: Request) {
  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json({ error: `Invalid request: ${String(error)}` }, { status: 400 });
  }

  let profile;
  try {
    profile = parseProfile(body.profile);
  } catch (error) {
    return NextResponse.json({ error: `Invalid profile: ${String(error)}` }, { status: 400 });
  }

  try {
    const entries = await buildShortlist(profile, {
      q: body.q,
      category: body.category,
      chain: body.chain,
      limit: body.limit ?? 100,
    });
    const saved = await saveScoreSnapshots(entries);
    const statuses = await getSyncStatuses();
    return NextResponse.json({
      profileId: profile.id,
      entries,
      savedSnapshots: saved,
      warnings: statusWarnings(statuses),
      generatedAt: Date.now(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
