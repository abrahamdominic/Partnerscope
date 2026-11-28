import { NextResponse } from "next/server";
import { z } from "zod";
import { parseProfile } from "@/lib/profiles";
import { getSyncStatuses } from "@/lib/services/catalog";
import { scoreProtocol } from "@/lib/services/shortlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  slug: z.string().min(1),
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
    const result = await scoreProtocol(decodeURIComponent(body.slug), profile);
    if (!result) return NextResponse.json({ error: "Protocol not found" }, { status: 404 });
    const statuses = await getSyncStatuses();
    return NextResponse.json({
      result,
      warnings: statuses
        .filter((status) => status.status !== "ok")
        .map((status) => ({ key: status.key, status: status.status, error: status.lastError })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
