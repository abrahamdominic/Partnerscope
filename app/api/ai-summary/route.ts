import { NextResponse } from "next/server";
import { z } from "zod";
import { parseProfile } from "@/lib/profiles";
import { generateProtocolSummary } from "@/lib/services/ai-summary";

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
    return NextResponse.json(await generateProtocolSummary(body.slug, profile));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}
