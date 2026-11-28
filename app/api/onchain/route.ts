import { NextResponse } from "next/server";
import { z } from "zod";
import { CHAIN_BY_KEY } from "@/lib/chains";
import { normalizeAddress } from "@/lib/adapters/rpc";
import { getProtocolBySlug } from "@/lib/services/catalog";
import { listOnchainReports, saveOnchainReport } from "@/lib/services/onchain-reports";
import { buildOnchainReport } from "@/lib/services/onchain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  chain: z.string().min(1),
  address: z.string().min(1),
  protocolSlug: z.string().min(1).nullish(),
  lookbackDays: z.number().int().min(1).max(90).optional(),
  maxPages: z.number().int().min(1).max(10).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

export async function POST(request: Request) {
  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json({ error: `Invalid request: ${String(error)}` }, { status: 400 });
  }

  if (!CHAIN_BY_KEY.has(body.chain)) {
    return NextResponse.json({ error: `Unsupported chain: ${body.chain}` }, { status: 400 });
  }
  const address = normalizeAddress(body.address);
  if (!address) return NextResponse.json({ error: "Invalid EVM address" }, { status: 400 });
  if (body.protocolSlug && !(await getProtocolBySlug(body.protocolSlug))) {
    return NextResponse.json({ error: "Protocol not found" }, { status: 404 });
  }

  try {
    const report = await buildOnchainReport({
      chainKey: body.chain,
      address,
      protocolSlug: body.protocolSlug ?? null,
      lookbackDays: body.lookbackDays,
      maxPages: body.maxPages,
      pageSize: body.pageSize,
    });
    let saved = true;
    let saveError: string | null = null;
    try {
      await saveOnchainReport(report);
    } catch (error) {
      saved = false;
      saveError = error instanceof Error ? error.message : String(error);
    }
    return NextResponse.json({ report, saved, saveError });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const protocolSlug = url.searchParams.get("protocolSlug") ?? undefined;
  const chain = url.searchParams.get("chain") ?? undefined;
  const address = url.searchParams.get("address") ?? undefined;
  const reports = await listOnchainReports({ protocolSlug, chain, address });
  return NextResponse.json({ reports });
}
