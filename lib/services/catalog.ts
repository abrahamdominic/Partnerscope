import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { metricObservations, protocols, syncState } from "@/lib/db/schema";
import type { ProtocolRow } from "@/lib/db/schema";

export interface DiscoveryRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl: number | null;
  change7d: number | null;
  fees24h: number | null;
  volume24h: number | null;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
  logo: string | null;
  url: string | null;
  protocolType: string | null;
}

export interface MetricCandidate {
  kind: string;
  value: number | null;
  observedAt: number;
}

/** Picks the newest sourced observation per metric; null stays unknown. */
export function latestMetricValues(rows: readonly MetricCandidate[]): Map<string, number | null> {
  const best = new Map<string, number | null>();
  const bestAt = new Map<string, number>();
  for (const row of rows) {
    const current = bestAt.get(row.kind);
    if (current === undefined || row.observedAt > current) {
      bestAt.set(row.kind, row.observedAt);
      best.set(row.kind, row.value);
    }
  }
  return best;
}

function parseJsonArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export interface DiscoverFilters {
  q?: string;
  category?: string;
  chain?: string;
  limit?: number;
  showAll?: boolean;
}

function chunk<T>(items: T[], size = 140): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function discoverProtocols(filters: DiscoverFilters): Promise<DiscoveryRow[]> {
  const all = await db.select().from(protocols);
  const q = filters.q?.trim().toLowerCase();
  const filtered = all.filter((row) => {
    if (filters.category && row.category !== filters.category) return false;
    if (filters.chain) {
      const chains = parseJsonArray(row.chains);
      if (!chains.some((c) => c.toLowerCase() === filters.chain!.toLowerCase())) return false;
    }
    if (q) {
      const haystack = `${row.name} ${row.displayName ?? ""} ${row.symbol ?? ""} ${row.description ?? ""} ${row.slug}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const av = a.tvl ?? -Infinity;
    const bv = b.tvl ?? -Infinity;
    if (av !== bv) return bv - av;
    return a.name.localeCompare(b.name);
  });

  const limit = Math.min(Math.max(filters.limit ?? 250, 1), 2000);
  const selected = filtered.slice(0, limit);
  if (!selected.length) return [];

  const metrics = new Map<string, Map<string, number | null>>();
  const kinds = ["fees_24h", "dex_volume_24h"];
  for (const group of chunk(selected.map((p) => p.slug))) {
    const rows = await db
      .select()
      .from(metricObservations)
      .where(
        and(
          inArray(metricObservations.protocolSlug, group),
          inArray(metricObservations.kind, kinds),
          eq(metricObservations.chain, "all"),
        ),
      );
    const grouped = new Map<string, MetricCandidate[]>();
    for (const row of rows) {
      const list = grouped.get(row.protocolSlug) ?? [];
      list.push({ kind: row.kind, value: row.value, observedAt: row.observedAt });
      grouped.set(row.protocolSlug, list);
    }
    for (const [protocolSlug, list] of grouped) {
      const latest = latestMetricValues(list);
      if (latest.size) metrics.set(protocolSlug, latest);
    }
  }

  return selected.map((row) => ({
    slug: row.slug,
    name: row.displayName || row.name,
    category: row.category,
    chains: parseJsonArray(row.chains),
    tvl: row.tvl,
    change7d: row.change7d,
    fees24h: metrics.get(row.slug)?.get("fees_24h") ?? null,
    volume24h: metrics.get(row.slug)?.get("dex_volume_24h") ?? null,
    source: row.source,
    sourceUrl: row.sourceUrl,
    observedAt: row.observedAt,
    logo: row.logo,
    url: row.url,
    protocolType: row.protocolType,
  }));
}

export async function getCategories(): Promise<string[]> {
  const rows = await db.selectDistinct({ category: protocols.category }).from(protocols);
  return rows
    .map((r) => r.category)
    .filter((c): c is string => Boolean(c))
    .sort((a, b) => a.localeCompare(b));
}

export interface SyncStatus {
  key: string;
  adapter: string;
  status: string;
  lastSuccessAt: number | null;
  lastAttemptAt: number | null;
  lastError: string | null;
  itemCount: number | null;
}

export async function getSyncStatuses(): Promise<SyncStatus[]> {
  const rows = await db.select().from(syncState).orderBy(desc(syncState.key));
  return rows.map((r) => ({
    key: r.key,
    adapter: r.adapter,
    status: r.status,
    lastSuccessAt: r.lastSuccessAt,
    lastAttemptAt: r.lastAttemptAt,
    lastError: r.lastError,
    itemCount: r.itemCount,
  }));
}

export async function getProtocolBySlug(slug: string): Promise<ProtocolRow | undefined> {
  const rows = await db.select().from(protocols).where(eq(protocols.slug, slug)).limit(1);
  return rows[0];
}
