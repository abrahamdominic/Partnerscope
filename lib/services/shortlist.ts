import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { metricObservations, protocols, scoreSnapshots, tvlHistory } from "@/lib/db/schema";
import type { ProtocolRow } from "@/lib/db/schema";
import type { PartnerProfile } from "@/lib/profiles";
import {
  scoreCandidates,
  type Observation,
  type ScoreCandidate,
  type ScoreResult,
} from "@/lib/services/scoring";
import { GITHUB_METRIC_KINDS } from "@/lib/services/github-signals";

const SCORING_METRIC_KINDS = [
  "tvl",
  "fees_24h",
  "fees_7d",
  "fees_30d",
  "fees_change_7d",
  "dex_volume_24h",
  "dex_volume_change_7d",
  "methodology_url",
  "stablecoin_circulating",
  "stablecoin_price_usd",
  "stablecoin_usd_value",
  ...GITHUB_METRIC_KINDS,
];

export interface CandidateFilters {
  q?: string;
  category?: string;
  chain?: string;
  slugs?: string[];
  limit?: number;
}

function chunks<T>(items: T[], size = 140): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function jsonStringArrayOrNull(value: string | null): string[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : null;
  } catch {
    return null;
  }
}

function toObservation(row: typeof metricObservations.$inferSelect): Observation {
  return {
    kind: row.kind,
    value: row.value,
    valueText: row.valueText,
    unit: row.unit,
    chain: row.chain,
    chainId: row.chainId,
    blockNumber: row.blockNumber,
    window: row.window,
    source: row.source,
    sourceUrl: row.sourceUrl,
    observedAt: row.observedAt,
  };
}

async function attachMetrics(rows: ProtocolRow[]): Promise<Map<string, Observation[]>> {
  const bySlug = new Map<string, Observation[]>();
  for (const slug of rows.map((row) => row.slug)) bySlug.set(slug, []);
  for (const group of chunks(rows)) {
    const found = await db
      .select()
      .from(metricObservations)
      .where(
        and(
          inArray(metricObservations.protocolSlug, group.map((row) => row.slug)),
          inArray(metricObservations.kind, SCORING_METRIC_KINDS),
        ),
      )
      .orderBy(desc(metricObservations.observedAt));
    for (const row of found) {
      const list = bySlug.get(row.protocolSlug);
      if (list) list.push(toObservation(row));
    }
  }
  return bySlug;
}

function toCandidate(row: ProtocolRow, metrics: Observation[]): ScoreCandidate {
  return {
    slug: row.slug,
    name: row.displayName || row.name,
    category: row.category,
    protocolType: row.protocolType,
    description: row.description,
    url: row.url,
    logo: row.logo,
    chains: jsonStringArrayOrNull(row.chains),
    tvl: row.tvl,
    change7d: row.change7d,
    audits: row.audits,
    auditLinks: jsonStringArrayOrNull(row.auditLinks),
    source: row.source,
    sourceUrl: row.sourceUrl,
    observedAt: row.observedAt,
    metrics,
  };
}

/** Loads a bounded candidate set with every observation the scoring engine uses. */
export async function loadScoreCandidates(filters: CandidateFilters = {}): Promise<ScoreCandidate[]> {
  const all = await db.select().from(protocols);
  const q = filters.q?.trim().toLowerCase();
  const slugs = filters.slugs ? new Set(filters.slugs) : null;
  const filtered = all.filter((row) => {
    if (slugs && !slugs.has(row.slug)) return false;
    if (filters.category && row.category !== filters.category) return false;
    if (filters.chain) {
      const chains = jsonStringArrayOrNull(row.chains) ?? [];
      if (!chains.some((chain) => chain.toLowerCase() === filters.chain!.toLowerCase())) return false;
    }
    if (q) {
      const haystack = `${row.name} ${row.displayName ?? ""} ${row.symbol ?? ""} ${row.description ?? ""} ${row.slug}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
  filtered.sort((a, b) => (b.tvl ?? -Infinity) - (a.tvl ?? -Infinity) || a.name.localeCompare(b.name));
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  const selected = filtered.slice(0, limit);
  if (!selected.length) return [];
  const metrics = await attachMetrics(selected);
  return selected.map((row) => toCandidate(row, metrics.get(row.slug) ?? []));
}

export type MinTvlStatus = "not-configured" | "met" | "below" | "unknown";

export interface ShortlistEntry {
  candidate: ScoreCandidate;
  score: ScoreResult;
  minTvlStatus: MinTvlStatus;
}

function minTvlStatus(candidate: ScoreCandidate, profile: PartnerProfile): MinTvlStatus {
  if (profile.minTvlUsd === null || profile.minTvlUsd === undefined) return "not-configured";
  if (candidate.tvl === null) return "unknown";
  return candidate.tvl >= profile.minTvlUsd ? "met" : "below";
}

/** Profile → ranked shortlist. The `below` filter never treats unknown TVL as zero. */
export async function buildShortlist(
  profile: PartnerProfile,
  filters: CandidateFilters = {},
  options: { now?: number } = {},
): Promise<ShortlistEntry[]> {
  const candidates = await loadScoreCandidates(filters);
  const results = scoreCandidates(candidates, profile, options);
  return results
    .map((result) => ({
      candidate: candidates.find((item) => item.slug === result.protocolSlug)!,
      score: result,
      minTvlStatus: minTvlStatus(candidates.find((item) => item.slug === result.protocolSlug)!, profile),
    }))
    .filter((entry) => entry.minTvlStatus !== "below")
    .sort((a, b) => {
      const av = a.score.score;
      const bv = b.score.score;
      if (av === null && bv === null) return (b.candidate.tvl ?? -Infinity) - (a.candidate.tvl ?? -Infinity);
      if (av === null) return 1;
      if (bv === null) return -1;
      return bv - av || b.score.confidence - a.score.confidence || (b.candidate.tvl ?? -Infinity) - (a.candidate.tvl ?? -Infinity);
    });
}

export async function scoreProtocol(
  slug: string,
  profile: PartnerProfile,
  options: { now?: number } = {},
): Promise<ScoreResult | undefined> {
  const row = (await db.select().from(protocols).where(eq(protocols.slug, slug)).limit(1))[0];
  if (!row) return undefined;
  const peers = await loadScoreCandidates({ category: row.category ?? undefined, limit: 200 });
  let own = peers.find((candidate) => candidate.slug === slug);
  if (!own) {
    const only = await loadScoreCandidates({ slugs: [slug], limit: 1 });
    own = only[0];
    if (!own) return undefined;
    peers.push(own);
  }
  return scoreCandidates(peers, profile, options).find((result) => result.protocolSlug === slug);
}

export async function saveScoreSnapshots(entries: ShortlistEntry[]): Promise<number> {
  const values = entries
    .filter((entry) => entry.score.score !== null && !entry.score.excluded)
    .map((entry) => ({
      protocolSlug: entry.candidate.slug,
      profileId: entry.score.profileId,
      score: entry.score.score!,
      breakdown: JSON.stringify({
        criteria: entry.score.criteria,
        peer: entry.score.peer,
        missing: entry.score.missing,
        coverage: entry.score.coverage,
        evidenceFactor: entry.score.evidenceFactor,
        reason: entry.score.reason,
      }),
      confidence: entry.score.confidenceLabel,
      createdAt: entry.score.computedAt,
    }));
  if (!values.length) return 0;
  await db.insert(scoreSnapshots).values(values).onConflictDoUpdate({
    target: [scoreSnapshots.protocolSlug, scoreSnapshots.profileId],
    set: {
      score: sql`excluded.score`,
      breakdown: sql`excluded.breakdown`,
      confidence: sql`excluded.confidence`,
      createdAt: sql`excluded.created_at`,
    },
  }).run();
  return values.length;
}

export async function getScoreSnapshots(profileId: string) {
  return db.select().from(scoreSnapshots).where(eq(scoreSnapshots.profileId, profileId)).orderBy(desc(scoreSnapshots.score));
}

export interface TvlChartPoint {
  date: string;
  [chain: string]: string | number | null;
}

export async function getProtocolReport(slug: string) {
  const candidate = (await loadScoreCandidates({ slugs: [slug], limit: 1 }))[0];
  const history = await db
    .select()
    .from(tvlHistory)
    .where(eq(tvlHistory.protocolSlug, slug))
    .orderBy(desc(tvlHistory.date));

  const byDate = new Map<number, TvlChartPoint>();
  for (const point of history) {
    const key = point.date * 1000;
    const row = byDate.get(key) ?? {
      date: new Date(key).toISOString().slice(0, 10),
      all: null,
    };
    row[point.chain] = point.tvl;
    byDate.set(key, row);
  }
  const chart = [...byDate.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row);
  const chains = [...new Set(["all", ...history.map((point) => point.chain)])];
  return { candidate, history, chart, chains };
}
