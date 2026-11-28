import { and, eq, inArray, sql } from "drizzle-orm";
import { CHAINS } from "@/lib/chains";
import { db } from "@/lib/db";
import {
  alerts,
  metricObservations,
  notes,
  onchainReports,
  pipelineLeads,
  protocols,
  scoreSnapshots,
  syncState,
  tvlHistory,
} from "@/lib/db/schema";
import {
  fetchOverview,
  fetchProtocolDetail,
  fetchProtocols,
  fetchStablecoins,
  type OverviewSnapshot,
} from "@/lib/adapters/defillama";
import {
  compareStablecoinsByUsdValue,
  sameDefiLlamaIdentity,
  suppliedMethodologyUrl,
} from "@/lib/services/data-rules";

const CONFIGURED_CHAIN_NAMES = new Set(CHAINS.map((c) => c.name));
const CHUNK_SIZE = 150;

function chunks<T>(items: T[], size = CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 1000);
  return String(error).slice(0, 1000);
}

export async function recordSync(
  key: string,
  adapter: string,
  status: "ok" | "degraded" | "failed",
  options: { fetchedAt?: number; error?: unknown; itemCount?: number; metadata?: Record<string, unknown> } = {},
) {
  const lastSuccessAt = status === "ok" || status === "degraded" ? (options.fetchedAt ?? Date.now()) : null;
  await db.insert(syncState).values({
    key,
    adapter,
    status,
    lastAttemptAt: Date.now(),
    lastSuccessAt,
    lastError: options.error ? errorText(options.error) : null,
    itemCount: options.itemCount ?? null,
    metadata: options.metadata ? JSON.stringify(options.metadata) : null,
  }).onConflictDoUpdate({
    target: syncState.key,
    set: {
      adapter,
      status,
      lastAttemptAt: Date.now(),
      // A failed refresh must not erase the timestamp of the last good data.
      lastSuccessAt: lastSuccessAt ?? sql`${syncState.lastSuccessAt}`,
      lastError: options.error ? errorText(options.error) : null,
      itemCount: options.itemCount ?? null,
      metadata: options.metadata ? JSON.stringify(options.metadata) : null,
    },
  });
}

function metricRow(
  slug: string,
  kind: string,
  value: number | null,
  unit: string,
  source: string,
  sourceUrl: string | null,
  observedAt: number,
  chain = "all",
  extra: Partial<{ chainId: number; blockNumber: number; window: string; valueText: string }> = {},
) {
  return {
    protocolSlug: slug,
    kind,
    value,
    valueText: extra.valueText ?? null,
    unit,
    chain,
    chainId: extra.chainId ?? null,
    blockNumber: extra.blockNumber ?? null,
    window: extra.window ?? null,
    source,
    sourceUrl,
    observedAt,
  };
}

/**
 * Removing a candidate must not orphan derived rows or destroy manual work.
 * Derived rows are deleted; candidates with notes/alerts/leads/reports are kept.
 */
async function removeProtocolsSafely(slugs: string[]) {
  for (const group of chunks(slugs)) {
    if (!group.length) continue;
    db.transaction((tx) => {
      const manual = new Set([
        ...tx.select({ slug: notes.protocolSlug }).from(notes).where(inArray(notes.protocolSlug, group)).all().map((row) => row.slug),
        ...tx.select({ slug: alerts.protocolSlug }).from(alerts).where(inArray(alerts.protocolSlug, group)).all().map((row) => row.slug),
        ...tx.select({ slug: pipelineLeads.protocolSlug }).from(pipelineLeads).where(inArray(pipelineLeads.protocolSlug, group)).all().map((row) => row.slug),
        ...tx.select({ slug: onchainReports.protocolSlug }).from(onchainReports).where(inArray(onchainReports.protocolSlug, group)).all().map((row) => row.slug),
      ]);
      const deletable = group.filter((slug) => !manual.has(slug));
      if (!deletable.length) return;
      // Only remove provenance for candidates that are actually being removed.
      // A retained manual-work candidate keeps its sourced observations.
      tx.delete(scoreSnapshots).where(inArray(scoreSnapshots.protocolSlug, deletable)).run();
      tx.delete(tvlHistory).where(inArray(tvlHistory.protocolSlug, deletable)).run();
      tx.delete(metricObservations).where(inArray(metricObservations.protocolSlug, deletable)).run();
      tx.delete(protocols).where(inArray(protocols.slug, deletable)).run();
    });
  }
}

export interface SyncReport {
  startedAt: number;
  finishedAt: number;
  results: Array<{ key: string; status: "ok" | "degraded" | "failed"; itemCount?: number; error?: string }>;
}

/** Refresh the cheap list endpoints used by Discover. Each source is independent. */
export async function syncCatalog(): Promise<SyncReport> {
  const startedAt = Date.now();
  const [protocolResult, feeResult, dexResult, stableResult] = await Promise.allSettled([
    fetchProtocols(),
    fetchOverview("fees"),
    fetchOverview("dexs"),
    fetchStablecoins(),
  ]);
  const results: SyncReport["results"] = [];

  if (protocolResult.status === "fulfilled") {
    const { protocols: list, meta } = protocolResult.value;
    // Remove stale rows only after a successful list fetch: a failed sync never empties the UI.
    const keepSlugs = new Set(list.map((p) => p.slug));
    const existing = await db.select({ slug: protocols.slug }).from(protocols);
    const remove = existing
      .filter((p) => !keepSlugs.has(p.slug) && !p.slug.startsWith("stablecoin:"))
      .map((p) => p.slug);
    await removeProtocolsSafely(remove);

    for (const group of chunks(list)) {
      db.transaction((tx) => {
        const slugs = group.map((p) => p.slug);
        tx.delete(metricObservations).where(
          and(
            inArray(metricObservations.protocolSlug, slugs),
            eq(metricObservations.kind, "tvl"),
            eq(metricObservations.source, "defillama:protocols"),
          ),
        ).run();
        for (const p of group) {
          const row = {
            defillamaId: p.defillamaId,
            name: p.name,
            displayName: p.displayName,
            symbol: p.symbol,
            category: p.category,
            description: p.description,
            url: p.url,
            logo: p.logo,
            twitter: p.twitter,
            github: JSON.stringify(p.github),
            chains: JSON.stringify(p.chains),
            audits: p.audits,
            tvl: p.tvl,
            change1d: p.change1d,
            change7d: p.change7d,
            source: "defillama:protocols",
            sourceUrl: p.sourceUrl,
            observedAt: p.fetchedAt,
          };
          tx.insert(protocols).values({ slug: p.slug, ...row }).onConflictDoUpdate({
            target: protocols.slug,
            set: row,
          }).run();
          for (const [chain, value] of Object.entries(p.chainTvls)) {
            if (!CONFIGURED_CHAIN_NAMES.has(chain) || value === null) continue;
            tx.insert(metricObservations).values(
              metricRow(p.slug, "tvl", value, "USD", "defillama:protocols", p.sourceUrl, p.fetchedAt, chain),
            ).run();
          }
        }
      });
    }
    await recordSync("catalog:protocols", "defillama", "ok", {
      fetchedAt: meta.fetchedAt,
      itemCount: list.length,
      metadata: { fromCache: meta.fromCache, sourceUrl: meta.url },
    });
    results.push({ key: "catalog:protocols", status: "ok", itemCount: list.length });
  } else {
    await recordSync("catalog:protocols", "defillama", "failed", { error: protocolResult.reason });
    results.push({ key: "catalog:protocols", status: "failed", error: errorText(protocolResult.reason) });
  }

  await syncOverview("fees", feeResult, results);
  await syncOverview("dexs", dexResult, results);
  await syncStablecoins(stableResult, results);

  return { startedAt, finishedAt: Date.now(), results };
}

type OverviewResult = { protocols: OverviewSnapshot[]; meta: { fetchedAt: number; fromCache: boolean; url: string } };

async function syncOverview(
  kind: "fees" | "dexs",
  result: PromiseSettledResult<OverviewResult>,
  results: SyncReport["results"],
) {
  const key = `catalog:${kind}`;
  if (result.status !== "fulfilled") {
    await recordSync(key, "defillama", "failed", { error: result.reason });
    results.push({ key, status: "failed", error: errorText(result.reason) });
    return;
  }
  const { protocols: fetched, meta } = result.value;
  // Some overview rows are child/aggregate records whose slug collides with a
  // catalog protocol. Never attach metrics by slug unless the DefiLlama ids agree.
  const catalogRows = await db.select({ slug: protocols.slug, defillamaId: protocols.defillamaId }).from(protocols);
  const catalogById = new Map(catalogRows.map((row) => [row.slug, row.defillamaId]));
  const list = fetched.filter((p) => sameDefiLlamaIdentity(catalogById.get(p.slug), p.defillamaId));
  const skipped = fetched.length - list.length;
  const prefix = kind === "fees" ? "fees" : "dex_volume";
  const primaryKind = `${prefix}_24h`;
  const kinds = [primaryKind, `${prefix}_7d`, `${prefix}_30d`, `${prefix}_change_7d`, "methodology_url"];
  const source = `defillama:${kind}`;
  const known = new Set(list.map((p) => p.slug));
  const existingSlugs = await db
    .selectDistinct({ slug: metricObservations.protocolSlug })
    .from(metricObservations)
    .where(and(inArray(metricObservations.kind, kinds), eq(metricObservations.source, source)));
  const remove = existingSlugs.map((r) => r.slug).filter((slug) => !known.has(slug));
  for (const group of chunks(remove)) {
    if (group.length) {
      await db.delete(metricObservations).where(
        and(
          inArray(metricObservations.protocolSlug, group),
          inArray(metricObservations.kind, kinds),
          eq(metricObservations.source, source),
        ),
      );
    }
  }

  for (const group of chunks(list)) {
    db.transaction((tx) => {
      tx.delete(metricObservations).where(
        and(
          inArray(metricObservations.protocolSlug, group.map((p) => p.slug)),
          inArray(metricObservations.kind, kinds),
          eq(metricObservations.source, source),
        ),
      ).run();
      for (const p of group) {
        const values = [
          metricRow(p.slug, primaryKind, p.total24h, "USD", source, p.sourceUrl, p.fetchedAt),
          metricRow(p.slug, `${prefix}_7d`, p.total7d, "USD", source, p.sourceUrl, p.fetchedAt, "all", { window: "7d" }),
          metricRow(p.slug, `${prefix}_30d`, p.total30d, "USD", source, p.sourceUrl, p.fetchedAt, "all", { window: "30d" }),
          metricRow(p.slug, `${prefix}_change_7d`, p.change7d, "%", source, p.sourceUrl, p.fetchedAt, "all", { window: "7d" }),
        ];
        const methodology = suppliedMethodologyUrl(p.methodologyUrl);
        if (methodology) {
          values.push(metricRow(p.slug, "methodology_url", null, "url", source, methodology, p.fetchedAt, "all", {
            valueText: methodology,
          }));
        }
        tx.insert(metricObservations).values(values).run();
      }
    });
  }
  await recordSync(key, "defillama", "ok", {
    fetchedAt: meta.fetchedAt,
    itemCount: list.length,
    metadata: { fromCache: meta.fromCache, sourceUrl: meta.url, skippedIdentityMismatches: skipped },
  });
  results.push({ key, status: "ok", itemCount: list.length });
}

async function syncStablecoins(
  result: PromiseSettledResult<Awaited<ReturnType<typeof fetchStablecoins>>>,
  results: SyncReport["results"],
) {
  const key = "catalog:stablecoins";
  if (result.status !== "fulfilled") {
    await recordSync(key, "defillama", "failed", { error: result.reason });
    results.push({ key, status: "failed", error: errorText(result.reason) });
    return;
  }
  const { stablecoins, meta, logoConfig } = result.value;
  const limit = Number(process.env.STABLECOIN_LIMIT ?? 500);
  const selected = [...stablecoins]
    .sort(compareStablecoinsByUsdValue)
    .slice(0, limit);
  const slugs = selected.map((s) => `stablecoin:${s.id}`);
  if (slugs.length) {
    // The icon slug map is auxiliary. If it fails, keep the last sourced CDN
    // URL instead of erasing a working mark with null.
    const existingRows = await db
      .select({ slug: protocols.slug, logo: protocols.logo })
      .from(protocols)
      .where(inArray(protocols.slug, slugs));
    const previousLogoBySlug = new Map(existingRows.map((row) => [row.slug, row.logo]));
    await removeProtocolsSafely(slugs);
    db.transaction((tx) => {
      for (const group of chunks(selected)) {
        tx.delete(metricObservations).where(
          and(
            inArray(metricObservations.protocolSlug, group.map((s) => `stablecoin:${s.id}`)),
            inArray(metricObservations.kind, ["stablecoin_circulating", "stablecoin_price_usd", "stablecoin_usd_value"]),
          ),
        ).run();
        for (const s of group) {
          const slug = `stablecoin:${s.id}`;
          const logo = s.logo ?? previousLogoBySlug.get(slug) ?? null;
          tx.insert(protocols).values({
            slug,
            defillamaId: s.id,
            name: s.name,
            displayName: s.symbol,
            symbol: s.symbol,
            category: "Stablecoin",
            protocolType: "stablecoin",
            logo,
            description: `${s.symbol} is a ${s.pegMechanism ?? "stable"} asset pegged to ${s.pegType.replace("pegged", "") || "unknown"}.`,
            chains: JSON.stringify(s.chains),
            tvl: s.usdValue,
            source: "defillama:stablecoins",
            sourceUrl: s.sourceUrl,
            observedAt: s.fetchedAt,
          }).onConflictDoUpdate({
            target: protocols.slug,
            set: {
              name: s.name,
              displayName: s.symbol,
              symbol: s.symbol,
              category: "Stablecoin",
              protocolType: "stablecoin",
              logo,
              chains: JSON.stringify(s.chains),
              tvl: s.usdValue,
              source: "defillama:stablecoins",
              sourceUrl: s.sourceUrl,
              observedAt: s.fetchedAt,
            },
          }).run();
          tx.insert(metricObservations).values([
            metricRow(slug, "stablecoin_circulating", s.circulating, s.pegType, "defillama:stablecoins", s.sourceUrl, s.fetchedAt, "all", {
              valueText: s.circulating === null ? "unknown" : undefined,
            }),
            metricRow(slug, "stablecoin_price_usd", s.price, "USD", "defillama:stablecoins", s.sourceUrl, s.fetchedAt),
            metricRow(slug, "stablecoin_usd_value", s.usdValue, "USD", "defillama:stablecoins", s.sourceUrl, s.fetchedAt, "all", {
              valueText: s.usdValue === null ? "unknown: no numeric price from source" : undefined,
            }),
          ]).run();
        }
      }
    });
  }
  const status: SyncReport["results"][number]["status"] = logoConfig.ok ? "ok" : "degraded";
  await recordSync(key, "defillama", status, {
    fetchedAt: meta.fetchedAt,
    error: logoConfig.error,
    itemCount: selected.length,
    metadata: {
      fromCache: meta.fromCache,
      stablecoinAssets: stablecoins.length,
      logoConfig: { url: logoConfig.url, ok: logoConfig.ok },
    },
  });
  results.push({ key, status, itemCount: selected.length, error: logoConfig.error ?? undefined });
}

/** On-demand detail fetch for the Protocol page. Stores incremental TVL history. */
export async function syncProtocolDetail(slug: string) {
  let detail: Awaited<ReturnType<typeof fetchProtocolDetail>>["detail"];
  let meta: Awaited<ReturnType<typeof fetchProtocolDetail>>["meta"];
  try {
    ({ detail, meta } = await fetchProtocolDetail(slug));
  } catch (error) {
    await recordSync(`protocol:${slug}`, "defillama", "failed", { error });
    throw error;
  }
  const existing = await db.select({ slug: protocols.slug }).from(protocols).where(eq(protocols.slug, slug));
  if (!existing.length) {
    await db.insert(protocols).values({
      slug,
      name: detail.name ?? slug,
      category: detail.category,
      chains: JSON.stringify(detail.chains),
      audits: detail.audits,
      source: "defillama:protocol",
      sourceUrl: detail.sourceUrl,
      observedAt: detail.fetchedAt,
    }).onConflictDoNothing();
  } else {
    await db.update(protocols).set({
      auditLinks: JSON.stringify(detail.auditLinks),
      audits: detail.audits,
      observedAt: detail.fetchedAt,
      sourceUrl: detail.sourceUrl,
    }).where(eq(protocols.slug, slug));
  }
  for (const group of chunks(detail.history)) {
    db.transaction((tx) => {
      for (const point of group) {
        tx.insert(tvlHistory).values({
          protocolSlug: slug,
          chain: point.chain,
          date: point.date,
          tvl: point.tvl,
          source: "defillama:protocol",
          sourceUrl: detail.sourceUrl,
          observedAt: detail.fetchedAt,
        }).onConflictDoUpdate({
          target: [tvlHistory.protocolSlug, tvlHistory.chain, tvlHistory.date],
          set: {
            tvl: point.tvl,
            source: "defillama:protocol",
            sourceUrl: detail.sourceUrl,
            observedAt: detail.fetchedAt,
          },
          // A later fetch may revise an earlier daily point; an older cached
          // fetch must never overwrite it.
          setWhere: sql`${tvlHistory.observedAt} < ${detail.fetchedAt}`,
        }).run();
      }
    });
  }
  await recordSync(`protocol:${slug}`, "defillama", "ok", {
    fetchedAt: meta.fetchedAt,
    itemCount: detail.history.length,
    metadata: { fromCache: meta.fromCache, sourceUrl: meta.url },
  });
  return detail;
}
