import { z } from "zod";
import { CHAIN_BY_KEY } from "@/lib/chains";
import { fetchJson, type CacheStore, type SlotLimiter } from "./core";

/**
 * Etherscan API V2 adapter. The single V2 endpoint, `chainid` routing, V2
 * response envelope, pagination and rate limits were read from the official
 * docs on 2026-11-27:
 *   https://docs.etherscan.io/etherscan-v2
 *   https://docs.etherscan.io/make-your-first-call.md
 *   https://docs.etherscan.io/rate-limits.md
 *   https://docs.etherscan.io/api-reference/endpoint/getsourcecode.md
 *   https://docs.etherscan.io/api-reference/endpoint/txlist.md
 *   https://docs.etherscan.io/api-reference/endpoint/tokentx.md
 *   https://docs.etherscan.io/api-reference/endpoint/getblocknobytime.md
 *   https://docs.etherscan.io/openapi/api-reference/endpoint/txlist.json
 *
 * Free-tier rate limits are 3 calls/second, so the default here is 2/second.
 * The key is server-only and redacted from every stored source URL.
 */

const envelopeSchema = z.object({
  status: z.string(),
  message: z.string(),
  result: z.unknown().optional(),
}).passthrough();

const sourceSchema = z.object({
  SourceCode: z.string().nullish(),
  ABI: z.string().nullish(),
  ContractName: z.string().nullish(),
  CompilerVersion: z.string().nullish(),
  OptimizationUsed: z.string().nullish(),
  Runs: z.string().nullish(),
  LicenseType: z.string().nullish(),
  Proxy: z.string().nullish(),
  Implementation: z.string().nullish(),
}).passthrough();

const transactionSchema = z.object({
  blockNumber: z.string().nullish(),
  timeStamp: z.string().nullish(),
  hash: z.string().nullish(),
  from: z.string().nullish(),
  to: z.string().nullish(),
  value: z.string().nullish(),
  contractAddress: z.string().nullish(),
  tokenName: z.string().nullish(),
  tokenSymbol: z.string().nullish(),
  tokenDecimal: z.string().nullish(),
}).passthrough();

export type EtherscanTransaction = z.infer<typeof transactionSchema>;

export interface EtherscanOptions {
  apiKey?: string;
  baseUrl?: string;
  cache?: CacheStore;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  limiter?: SlotLimiter;
  rps?: number;
  retries?: number;
  ttlMs?: number;
}

export class EtherscanError extends Error {
  constructor(
    message: string,
    readonly rateLimited = false,
    readonly envelopeStatus: number = 0,
  ) {
    super(message);
    this.name = "EtherscanError";
  }
}

interface EtherscanCallResult<T> {
  data: T | null;
  message: string;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
  attempts: number;
}

function redactKey(url: string): string {
  return url.replace(/([?&]apikey=)[^&]*/i, "$1[redacted]");
}

function buildUrl(
  chainKey: string,
  params: Record<string, string | number | undefined>,
  options: EtherscanOptions,
): { url: string; displayUrl: string } {
  const chain = CHAIN_BY_KEY.get(chainKey);
  if (!chain?.chainId) throw new EtherscanError(`Unsupported chain: ${chainKey}`);
  const apiKey = options.apiKey ?? process.env.ETHERSCAN_API_KEY;
  if (!apiKey) throw new EtherscanError("ETHERSCAN_API_KEY is not configured");

  const url = new URL(options.baseUrl ?? chain.explorerApiBase ?? "https://api.etherscan.io/v2/api");
  url.searchParams.set("chainid", String(chain.chainId));
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  url.searchParams.set("apikey", apiKey);
  const displayUrl = redactKey(url.toString());
  return { url: url.toString(), displayUrl };
}

function isRateLimitMessage(text: string): boolean {
  return /rate limit|too many requests|max rate/i.test(text);
}

function isNoDataMessage(text: string): boolean {
  return /no transactions found|no token transfers found|no record found|not verified|invalid address/i.test(text);
}

async function callEtherscan<T>(
  chainKey: string,
  params: Record<string, string | number | undefined>,
  schema: z.ZodType<T>,
  options: EtherscanOptions = {},
): Promise<EtherscanCallResult<T>> {
  const { url, displayUrl } = buildUrl(chainKey, params, options);
  const retries = options.retries ?? 1;
  const sleep = options.sleep ?? (async () => {});
  let lastRateLimit: EtherscanError | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result = await fetchJson(url, {
        adapter: "etherscan:v2",
        cache: options.cache,
        fetchImpl: options.fetchImpl,
        now: options.now,
        sleep: options.sleep,
        limiter: options.limiter,
        rps: options.rps ?? Number(process.env.ETHERSCAN_RPS ?? 2),
        retries: 0,
        ttlMs: options.ttlMs,
        forceRefresh: attempt > 0,
        // Etherscan reports many failures inside HTTP 200 envelopes. Never
        // cache those; a rate-limit response must not poison later reports.
        cacheable: (envelope: z.infer<typeof envelopeSchema>) => envelope.status === "1",
        schema: envelopeSchema,
      });
      const envelope = result.data;
      const text = `${envelope.message} ${typeof envelope.result === "string" ? envelope.result : ""}`;
      if (envelope.status !== "1") {
        if (isRateLimitMessage(text)) {
          lastRateLimit = new EtherscanError(`Etherscan rate limit: ${text.trim()}`, true);
          if (attempt < retries) {
            await sleep(Math.min(1000 * 2 ** attempt, 8000));
            continue;
          }
          throw lastRateLimit;
        }
        if (isNoDataMessage(text)) {
          return {
            data: null,
            message: text.trim(),
            sourceUrl: displayUrl,
            fetchedAt: result.fetchedAt,
            fromCache: result.fromCache,
            attempts: result.attempts,
          };
        }
        throw new EtherscanError(`Etherscan error: ${text.trim() || "unknown error"}`);
      }
      return {
        data: schema.parse(envelope.result),
        message: envelope.message,
        sourceUrl: displayUrl,
        fetchedAt: result.fetchedAt,
        fromCache: result.fromCache,
        attempts: result.attempts,
      };
    } catch (error) {
      if (error instanceof EtherscanError && error.rateLimited) {
        lastRateLimit = error;
        if (attempt < retries) {
          await sleep(Math.min(1000 * 2 ** attempt, 8000));
          continue;
        }
        throw error;
      }
      throw error;
    }
  }
  throw lastRateLimit ?? new EtherscanError("Etherscan request failed");
}

export interface EtherscanSourceResult {
  verified: boolean;
  contractName: string | null;
  compiler: string | null;
  optimizationUsed: string | null;
  runs: string | null;
  license: string | null;
  proxy: string | null;
  implementation: string | null;
  sourceCodeAvailable: boolean;
  abiAvailable: boolean;
  message: string | null;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** `contract getsourcecode`: verification metadata, never the whole source blob. */
export async function fetchContractSource(
  chainKey: string,
  address: string,
  options: EtherscanOptions = {},
): Promise<EtherscanSourceResult> {
  const result = await callEtherscan(
    chainKey,
    { module: "contract", action: "getsourcecode", address },
    z.array(sourceSchema),
    options,
  );
  const source = Array.isArray(result.data) ? result.data[0] : undefined;
  return {
    verified: Boolean(source && textOrNull(source.SourceCode) && textOrNull(source.ABI)),
    contractName: textOrNull(source?.ContractName),
    compiler: textOrNull(source?.CompilerVersion),
    optimizationUsed: textOrNull(source?.OptimizationUsed),
    runs: textOrNull(source?.Runs),
    license: textOrNull(source?.LicenseType),
    proxy: textOrNull(source?.Proxy),
    implementation: textOrNull(source?.Implementation),
    sourceCodeAvailable: Boolean(source && textOrNull(source.SourceCode)),
    abiAvailable: Boolean(source && textOrNull(source.ABI)),
    message: result.message || null,
    sourceUrl: result.sourceUrl,
    fetchedAt: result.fetchedAt,
    fromCache: result.fromCache,
  };
}

export interface EtherscanActivityResult {
  action: "txlist" | "tokentx";
  items: EtherscanTransaction[];
  pagesFetched: number;
  truncated: boolean;
  message: string | null;
  sourceUrls: string[];
  fetchedAt: number;
  fromCache: boolean;
}

/**
 * Bounded pagination over the documented `page`/`offset` parameters. This is a
 * sample, not a claim about full historical activity; `truncated` says so.
 */
export async function fetchAddressActivity(
  chainKey: string,
  address: string,
  action: "txlist" | "tokentx",
  options: EtherscanOptions & {
    contractAddress?: string;
    fromBlock?: number | null;
    toBlock?: number | null;
    maxPages?: number;
    pageSize?: number;
  } = {},
): Promise<EtherscanActivityResult> {
  const configuredMax = Number(process.env.ONCHAIN_TX_PAGES ?? 3);
  const configuredSize = Number(process.env.ONCHAIN_PAGE_SIZE ?? 100);
  const maxPages = Math.min(Math.max(options.maxPages ?? configuredMax, 1), 10);
  const pageSize = Math.min(Math.max(options.pageSize ?? configuredSize, 1), 100);
  const items: EtherscanTransaction[] = [];
  const sourceUrls: string[] = [];
  let pagesFetched = 0;
  let truncated = false;
  let fetchedAt = Date.now();
  let fromCache = false;
  let message: string | null = null;

  for (let page = 1; page <= maxPages; page++) {
    const result = await callEtherscan(
      chainKey,
      {
        module: "account",
        action,
        address,
        contractaddress: options.contractAddress,
        startblock: options.fromBlock ?? undefined,
        endblock: options.toBlock ?? undefined,
        page,
        offset: pageSize,
        sort: "desc",
      },
      z.array(transactionSchema),
      options,
    );
    pagesFetched++;
    sourceUrls.push(result.sourceUrl);
    fetchedAt = result.fetchedAt;
    fromCache = result.fromCache || fromCache;
    message = result.message || message;
    if (!result.data) break;
    items.push(...result.data);
    if (result.data.length < pageSize) break;
    if (page === maxPages) truncated = true;
  }

  return { action, items, pagesFetched, truncated, message, sourceUrls, fetchedAt, fromCache };
}

export interface EtherscanBlockResult {
  blockNumber: number | null;
  message: string | null;
  sourceUrl: string;
  fetchedAt: number;
  fromCache: boolean;
}

/** `block getblocknobytime` with closest=before, per the official OpenAPI spec. */
export async function fetchBlockByTimestamp(
  chainKey: string,
  timestampSeconds: number,
  options: EtherscanOptions = {},
): Promise<EtherscanBlockResult> {
  const result = await callEtherscan(
    chainKey,
    {
      module: "block",
      action: "getblocknobytime",
      timestamp: Math.floor(timestampSeconds),
      closest: "before",
    },
    z.string(),
    options,
  );
  const parsed = result.data ? Number(result.data) : Number.NaN;
  return {
    blockNumber: Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null,
    message: result.message || null,
    sourceUrl: result.sourceUrl,
    fetchedAt: result.fetchedAt,
    fromCache: result.fromCache,
  };
}

export function isEtherscanConfigured(): boolean {
  return Boolean(process.env.ETHERSCAN_API_KEY);
}
