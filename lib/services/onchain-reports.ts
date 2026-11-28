import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { onchainReports, syncState } from "@/lib/db/schema";
import type { OnchainReport } from "./onchain";

/** Persists the complete, provenance-rich report and mirrors its health in sync_state. */
export async function saveOnchainReport(report: OnchainReport): Promise<void> {
  await db.insert(onchainReports).values({
    id: report.id,
    protocolSlug: report.protocolSlug,
    chain: report.chainKey,
    address: report.address,
    kind: "full",
    fromBlock: report.blockRange.fromBlock,
    toBlock: report.blockRange.toBlock,
    payload: JSON.stringify(report),
    source: "etherscan-v2+rpc",
    sourceUrl: report.explorer?.sourceUrl ?? null,
    createdAt: report.createdAt,
  }).run();

  await db.insert(syncState).values({
    key: `onchain:${report.chainKey}:${report.address}`,
    adapter: "onchain",
    status: report.warnings.length ? "degraded" : "ok",
    lastAttemptAt: report.createdAt,
    lastSuccessAt: report.createdAt,
    lastError: report.warnings.length ? report.warnings.join(" | ").slice(0, 1000) : null,
    itemCount: report.sources.length,
    metadata: JSON.stringify(report.blockRange),
  }).onConflictDoUpdate({
    target: syncState.key,
    set: {
      status: report.warnings.length ? "degraded" : "ok",
      lastAttemptAt: report.createdAt,
      lastSuccessAt: report.createdAt,
      lastError: report.warnings.length ? report.warnings.join(" | ").slice(0, 1000) : null,
      itemCount: report.sources.length,
      metadata: JSON.stringify(report.blockRange),
    },
  }).run();
}

export interface OnchainReportRow {
  id: string;
  chain: string;
  address: string;
  fromBlock: number | null;
  toBlock: number | null;
  createdAt: number;
  report: OnchainReport;
}

export async function listOnchainReports(filters: {
  protocolSlug?: string;
  chain?: string;
  address?: string;
  limit?: number;
} = {}): Promise<OnchainReportRow[]> {
  const conditions = [];
  if (filters.protocolSlug) conditions.push(eq(onchainReports.protocolSlug, filters.protocolSlug));
  if (filters.chain) conditions.push(eq(onchainReports.chain, filters.chain));
  if (filters.address) conditions.push(eq(onchainReports.address, filters.address));
  const where = conditions.length ? and(...conditions) : undefined;
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
  const rows = await db
    .select()
    .from(onchainReports)
    .where(where)
    .orderBy(desc(onchainReports.createdAt))
    .limit(limit);
  return rows.flatMap((row) => {
    try {
      return [{
        id: row.id,
        chain: row.chain,
        address: row.address,
        fromBlock: row.fromBlock,
        toBlock: row.toBlock,
        createdAt: row.createdAt,
        report: JSON.parse(row.payload) as OnchainReport,
      }];
    } catch {
      return [];
    }
  });
}
