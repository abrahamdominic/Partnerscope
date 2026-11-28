import { NextResponse } from "next/server";
import { z } from "zod";
import { parseProfile } from "@/lib/profiles";
import { buildCompareRows } from "@/lib/compare-view";
import { getSyncStatuses } from "@/lib/services/catalog";
import { buildComparison } from "@/lib/services/compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  slugs: z.array(z.string().min(1)).min(1).max(4),
  profile: z.unknown(),
});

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
    const { columns, missingSlugs } = await buildComparison(body.slugs, profile);
    const statuses = await getSyncStatuses();
    return NextResponse.json({
      profileId: profile.id,
      columns: columns.map((column) => ({
        slug: column.candidate.slug,
        name: column.candidate.name,
        category: column.candidate.category,
        logo: column.candidate.logo ?? null,
        score: column.score.score,
        confidenceLabel: column.score.confidenceLabel,
      })),
      rows: buildCompareRows(columns),
      missingSlugs,
      warnings: statuses
        .filter((status) => status.status !== "ok")
        .map((status) => ({ key: status.key, status: status.status, error: status.lastError })),
      generatedAt: Date.now(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
