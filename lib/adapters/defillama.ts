import { z } from "zod";
import { defillamaPeggedLogoUrl, defillamaProtocolLogoUrl } from "@/lib/logo";
import { fetchJson, pathSegment, type FetchJsonResult } from "./core";
import { sqliteCache } from "./sqlite-cache";

/**
 * DefiLlama adapter. Endpoints and free/pro path mapping were read from the
 * official docs on 2026-11-27: https://api-docs.defillama.com/llms-free.txt
 */

const protocolListSchema = z.array(
  z.object({
    slug: z.string(),
    name: z.string(),
    /** /protocols exposes the id as `id`; overview endpoints use `defillamaId`. */
    id: z.union([z.string(), z.number()]).nullish(),
    defillamaId: z.union([z.string(), z.number()]).nullish(),
    displayName: z.string().nullish(),
    symbol: z.string().nullish(),
    category: z.string().nullish(),
    description: z.string().nullish(),
    url: z.string().nullish(),
    logo: z.string().nullish(),
    twitter: z.string().nullish(),
    github: z.union([z.string(), z.array(z.string())]).nullish(),
    chains: z.array(z.string()).nullish(),
    tvl: z.number().nullish(),
    change_1d: z.number().nullish(),
    change_7d: z.number().nullish(),
    audits: z.union([z.string(), z.number()]).nullish(),
    chainTvls: z.record(z.string(), z.unknown()).nullish(),
  }).passthrough(),
);

const overviewSchema = z.object({
  protocols: z.array(
    z.object({
      slug: z.string(),
      name: z.string().nullish(),
      defillamaId: z.union([z.string(), z.number()]).nullish(),
      total24h: z.number().nullish(),
      total7d: z.number().nullish(),
      total30d: z.number().nullish(),
      total1y: z.number().nullish(),
      totalAllTime: z.number().nullish(),
      change_1d: z.number().nullish(),
      change_7d: z.number().nullish(),
      change_7dover7d: z.number().nullish(),
      change_30dover30d: z.number().nullish(),
      chains: z.array(z.string()).nullish(),
      category: z.string().nullish(),
      protocolType: z.string().nullish(),
      methodologyURL: z.string().nullish(),
    }).passthrough(),
  ),
}).passthrough();

const stablecoinsSchema = z.object({
  peggedAssets: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      name: z.string(),
      symbol: z.string(),
      pegType: z.string().nullish(),
      price: z.number().nullish(),
      circulating: z.record(z.string(), z.number()).nullish(),
      chainCirculating: z.record(z.string(), z.unknown()).nullish(),
      chains: z.array(z.string()).nullish(),
      pegMechanism: z.string().nullish(),
    }).passthrough(),
  ),
}).passthrough();

/** Public slug-to-id map used by DefiLlama's own stablecoin icon URLs. */
const stablecoinConfigSchema = z.record(z.string(), z.string());

const protocolDetailSchema = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  name: z.string().nullish(),
  chains: z.array(z.string()).nullish(),
  category: z.string().nullish(),
  audits: z.union([z.string(), z.number()]).nullish(),
  audit_links: z.array(z.string()).nullish(),
  chainTvls: z.record(z.string(), z.unknown()).nullish(),
  tvl: z.array(z.object({ date: z.number(), totalLiquidityUSD: z.number().nullish() }).passthrough()).nullish(),
  currentChainTvls: z.record(z.string(), z.number()).nullish(),
  hacks: z.array(z.unknown()).nullish(),
  methodology: z.unknown().nullish(),
}).passthrough();

export interface ProtocolSnapshot {
  slug: string;
  name: string;
  defillamaId: string | null;
  displayName: string | null;
  symbol: string | null;
  category: string | null;
  description: string | null;
  url: string | null;
  logo: string | null;
  twitter: string | null;
  github: string[];
  chains: string[];
  tvl: number | null;
  change1d: number | null;
  change7d: number | null;
  audits: string | null;
  chainTvls: Record<string, number | null>;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

export interface OverviewSnapshot {
  slug: string;
  name: string | null;
  defillamaId: string | null;
  total24h: number | null;
  total7d: number | null;
  total30d: number | null;
  total1y: number | null;
  totalAllTime: number | null;
  change1d: number | null;
  change7d: number | null;
  change7dOver7d: number | null;
  change30dOver30d: number | null;
  chains: string[];
  methodologyUrl: string | null;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

export interface StablecoinSnapshot {
  id: string;
  name: string;
  symbol: string;
  pegType: string;
  logo: string | null;
  circulating: number | null;
  price: number | null;
  usdValue: number | null;
  chains: string[];
  pegMechanism: string | null;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

export interface StablecoinFetchResult {
  stablecoins: StablecoinSnapshot[];
  meta: FetchJsonResult<unknown>;
  /** The icon mapping is auxiliary: failure degrades logos, never the metrics. */
  logoConfig: { url: string; ok: boolean; error: string | null };
}

export interface TvlPoint {
  date: number;
  tvl: number | null;
  chain: string;
}

export interface ProtocolDetail {
  slug: string;
  name: string | null;
  category: string | null;
  chains: string[];
  auditLinks: string[];
  audits: string | null;
  currentChainTvls: Record<string, number | null>;
  history: TvlPoint[];
  hacks: unknown[];
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

function groupBase(group: "core" | "stablecoins" | "yields"): string {
  const key = process.env.DEFILLAMA_API_KEY;
  if (key) return `https://pro-api.llama.fi/${encodeURIComponent(key)}`;
  if (group === "stablecoins") return "https://stablecoins.llama.fi";
  if (group === "yields") return "https://yields.llama.fi";
  return "https://api.llama.fi";
}

function proPath(freePath: string): string {
  const key = process.env.DEFILLAMA_API_KEY;
  if (!key) return freePath;
  if (freePath.startsWith("/stablecoins")) return `/stablecoins${freePath}`;
  if (freePath === "/pools" || freePath.startsWith("/chart/")) return `/yields/v1${freePath}`;
  if (freePath.startsWith("/prices") || freePath.startsWith("/coins")) return `/coins${freePath}`;
  return `/api${freePath}`;
}

function urlFor(group: "core" | "stablecoins" | "yields", freePath: string, query?: URLSearchParams): string {
  const url = `${groupBase(group)}${proPath(freePath)}`;
  return query?.toString() ? `${url}?${query.toString()}` : url;
}

function textOrNull(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const cache = sqliteCache;

export async function fetchProtocols(): Promise<{ protocols: ProtocolSnapshot[]; meta: FetchJsonResult<unknown> }> {
  const url = urlFor("core", "/protocols");
  const result = await fetchJson(url, { adapter: "defillama:protocols", schema: protocolListSchema, cache });
  const protocols = result.data.map((p) => ({
    slug: p.slug,
    name: p.name,
    defillamaId: textOrNull(p.defillamaId ?? p.id),
    displayName: textOrNull(p.displayName),
    symbol: textOrNull(p.symbol),
    category: textOrNull(p.category),
    description: textOrNull(p.description),
    url: textOrNull(p.url),
    // A few catalog rows omit the logo field even though the CDN has a mark
    // under the canonical slug; derive that allowlisted URL when needed.
    logo: textOrNull(p.logo) ?? defillamaProtocolLogoUrl(p.slug),
    twitter: textOrNull(p.twitter),
    github: stringArray(p.github),
    chains: stringArray(p.chains),
    tvl: numberOrNull(p.tvl),
    change1d: numberOrNull(p.change_1d),
    change7d: numberOrNull(p.change_7d),
    audits: textOrNull(p.audits),
    chainTvls: Object.fromEntries(
      Object.entries(p.chainTvls ?? {}).map(([chain, value]) => [chain, numberOrNull(value)]),
    ),
    sourceUrl: url,
    fetchedAt: result.fetchedAt,
    fromCache: result.fromCache,
  }));
  return { protocols, meta: result };
}

export async function fetchOverview(kind: "fees" | "dexs"): Promise<{ protocols: OverviewSnapshot[]; meta: FetchJsonResult<unknown> }> {
  const url = urlFor("core", `/overview/${kind}`, new URLSearchParams({
    excludeTotalDataChart: "true",
    excludeTotalDataChartBreakdown: "true",
  }));
  const result = await fetchJson(url, { adapter: `defillama:${kind}`, schema: overviewSchema, cache });
  const protocols = result.data.protocols.map((p) => ({
    slug: p.slug,
    name: textOrNull(p.name),
    defillamaId: textOrNull(p.defillamaId),
    total24h: numberOrNull(p.total24h),
    total7d: numberOrNull(p.total7d),
    total30d: numberOrNull(p.total30d),
    total1y: numberOrNull(p.total1y),
    totalAllTime: numberOrNull(p.totalAllTime),
    change1d: numberOrNull(p.change_1d),
    change7d: numberOrNull(p.change_7d),
    change7dOver7d: numberOrNull(p.change_7dover7d),
    change30dOver30d: numberOrNull(p.change_30dover30d),
    chains: stringArray(p.chains),
    methodologyUrl: textOrNull(p.methodologyURL),
    sourceUrl: url,
    fetchedAt: result.fetchedAt,
    fromCache: result.fromCache,
  }));
  return { protocols, meta: result };
}

export async function fetchStablecoins(): Promise<StablecoinFetchResult> {
  const url = urlFor("stablecoins", "/stablecoins", new URLSearchParams({ includePrices: "true" }));
  // DefiLlama's own stablecoin page resolves icons through `/icons/pegged/{slug}`,
  // where the slug comes from the public config map keyed by stablecoin id.
  const configUrl = urlFor("stablecoins", "/config");
  const [result, config] = await Promise.all([
    fetchJson(url, { adapter: "defillama:stablecoins", schema: stablecoinsSchema, cache }),
    fetchJson(configUrl, { adapter: "defillama:stablecoins-config", schema: stablecoinConfigSchema, cache })
      .then((configResult) => ({ data: configResult.data, error: null as string | null }))
      .catch((error: unknown) => ({
        data: {} as Record<string, string>,
        error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
      })),
  ]);
  const iconSlugById = new Map(Object.entries(config.data).map(([slug, id]) => [String(id), slug]));
  const stablecoins = result.data.peggedAssets.map((asset) => {
    const pegType = asset.pegType ?? "unknown";
    const circulating = numberOrNull(asset.circulating?.[pegType]);
    const price = numberOrNull(asset.price);
    return {
      id: String(asset.id),
      name: asset.name,
      symbol: asset.symbol,
      pegType,
      logo: defillamaPeggedLogoUrl(iconSlugById.get(String(asset.id))),
      circulating,
      price,
      // USD value only exists when both the amount and a numeric price exist.
      usdValue: circulating !== null && price !== null ? circulating * price : null,
      chains: stringArray(asset.chains),
      pegMechanism: textOrNull(asset.pegMechanism),
      sourceUrl: url,
      fetchedAt: result.fetchedAt,
      fromCache: result.fromCache,
    };
  });
  return {
    stablecoins,
    meta: result,
    logoConfig: { url: configUrl, ok: config.error === null, error: config.error },
  };
}

export async function fetchProtocolDetail(slug: string): Promise<{ detail: ProtocolDetail; meta: FetchJsonResult<unknown> }> {
  const url = urlFor("core", `/protocol/${pathSegment(slug)}`);
  const result = await fetchJson(url, { adapter: "defillama:protocol", schema: protocolDetailSchema, cache });
  const data = result.data;
  const history: TvlPoint[] = [];
  const pushSeries = (chain: string, series: unknown) => {
    if (!Array.isArray(series)) return;
    for (const point of series) {
      if (!point || typeof point !== "object") continue;
      const row = point as Record<string, unknown>;
      const date = numberOrNull(row.date);
      if (date === null) continue;
      history.push({ date, tvl: numberOrNull(row.totalLiquidityUSD), chain });
    }
  };
  for (const [chain, value] of Object.entries(data.chainTvls ?? {})) {
    if (value && typeof value === "object" && "tvl" in value) {
      pushSeries(chain, (value as Record<string, unknown>).tvl);
    }
  }
  pushSeries("all", data.tvl);
  return {
    detail: {
      slug,
      name: textOrNull(data.name),
      category: textOrNull(data.category),
      chains: stringArray(data.chains),
      auditLinks: stringArray(data.audit_links),
      audits: textOrNull(data.audits),
      currentChainTvls: Object.fromEntries(
        Object.entries(data.currentChainTvls ?? {}).map(([chain, value]) => [chain, numberOrNull(value)]),
      ),
      history,
      hacks: Array.isArray(data.hacks) ? data.hacks : [],
      sourceUrl: url,
      fetchedAt: result.fetchedAt,
      fromCache: result.fromCache,
    },
    meta: result,
  };
}

/** Yields endpoint is deprecated on the free host; callers must handle failure as degraded. */
export async function fetchYieldPools(): Promise<FetchJsonResult<unknown>> {
  const url = urlFor("yields", "/pools");
  return fetchJson(url, {
    adapter: "defillama:yields",
    cache,
    retries: 1,
    ttlMs: 30 * 60_000,
  });
}
