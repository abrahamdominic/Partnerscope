import { NextResponse } from "next/server";
import { z } from "zod";
import { syncGitHubSignals } from "@/lib/services/github-signals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  slugs: z.array(z.string().min(1)).min(1).max(500),
});

let inFlight: Promise<unknown> | null = null;

export async function POST(request: Request) {
  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json({ error: `Invalid request: ${String(error)}` }, { status: 400 });
  }
  if (inFlight) {
    return NextResponse.json({ error: "A GitHub sync is already running" }, { status: 409 });
  }
  const task = syncGitHubSignals(body.slugs);
  inFlight = task;
  try {
    return NextResponse.json(await task);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  } finally {
    inFlight = null;
  }
}
