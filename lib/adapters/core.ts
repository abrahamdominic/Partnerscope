import { createHash } from "node:crypto";
import type { ZodType } from "zod";

export interface CacheEntry {
  value: string;
  createdAt: number;
  expiresAt: number;
}

export interface CacheStore {
  get(key: string): Promise<CacheEntry | undefined> | CacheEntry | undefined;
  set(key: string, entry: CacheEntry): Promise<void> | void;
}

export class MemoryCache implements CacheStore {
  private entries = new Map<string, CacheEntry>();
  get(key: string) {
    return this.entries.get(key);
  }
  set(key: string, entry: CacheEntry) {
    this.entries.set(key, entry);
  }
  clear() {
    this.entries.clear();
  }
}

/**
 * Serialized slot limiter. The next slot is reserved synchronously, so callers
 * can safely fire parallel requests without exceeding the configured rate.
 */
export class SlotLimiter {
  private nextAt = 0;
  constructor(
    private readonly minIntervalMs: number,
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {}

  async acquire(now: number = Date.now()): Promise<void> {
    const slot = Math.max(now, this.nextAt);
    this.nextAt = slot + this.minIntervalMs;
    const wait = slot - now;
    if (wait > 0) await this.sleep(wait);
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const limiters = new Map<string, SlotLimiter>();

function rpsForHost(host: string): number {
  const envName =
    host.includes("llama.fi")
      ? "DEFILLAMA_RPS"
      : host.includes("etherscan")
        ? "ETHERSCAN_RPS"
        : host.includes("github")
          ? "GITHUB_RPS"
          : host.includes("openai.com")
            ? "OPENAI_RPS"
            : undefined;
  const raw = envName ? process.env[envName] : undefined;
  const parsed = raw ? Number(raw) : 2;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 2;
}

function limiterFor(host: string, rps: number): SlotLimiter {
  const key = `${host}:${rps}`;
  let limiter = limiters.get(key);
  if (!limiter) {
    limiter = new SlotLimiter(Math.ceil(1000 / rps));
    limiters.set(key, limiter);
  }
  return limiter;
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly retryable: boolean,
    readonly body?: string,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export interface FetchJsonResult<T> {
  data: T;
  fetchedAt: number;
  fromCache: boolean;
  attempts: number;
  url: string;
}

export interface FetchJsonOptions<T = unknown> {
  adapter: string;
  cache?: CacheStore;
  schema?: ZodType<T>;
  headers?: Record<string, string>;
  method?: string;
  body?: string;
  rps?: number;
  retries?: number;
  timeoutMs?: number;
  ttlMs?: number;
  forceRefresh?: boolean;
  /** Stats APIs return 202 while computing; retry those statuses when requested. */
  retryStatuses?: number[];
  /** Return null instead of throwing when the upstream responds with an empty body. */
  allowEmpty?: boolean;
  /** Skip caching for responses that represent a transient upstream failure. */
  cacheable?: (data: T) => boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  limiter?: SlotLimiter;
}

function retryDelayMs(attempt: number, retryAfter: string | null, sleep: (ms: number) => Promise<void>) {
  void sleep;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 30_000);
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) return Math.min(Math.max(0, date - Date.now()), 30_000);
  }
  return Math.min(500 * 2 ** attempt, 8_000);
}

/**
 * Shared transport for all adapters: rate limiting, timeout, retry/backoff,
 * small response cache and provenance. Adapters never call fetch directly.
 */
export async function fetchJson<T>(
  url: string,
  options: FetchJsonOptions<T>,
): Promise<FetchJsonResult<T>> {
  const clock = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const cache = options.cache ?? sharedMemoryCache;
  const retries = options.retries ?? 3;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const ttlMs = options.ttlMs ?? Number(process.env.SYNC_CACHE_TTL_MS ?? 900_000);
  const fetchImpl = options.fetchImpl ?? fetch;
  const cacheKey = createHash("sha256")
    .update(`${options.adapter}|${options.method ?? "GET"}|${url}|${options.body ?? ""}|${JSON.stringify(options.headers ?? {})}`)
    .digest("hex");

  if (!options.forceRefresh) {
    const hit = await cache.get(cacheKey);
    if (hit && hit.expiresAt > clock()) {
      const parsed = JSON.parse(hit.value) as T;
      return {
        data: options.schema ? options.schema.parse(parsed) : parsed,
        fetchedAt: hit.createdAt,
        fromCache: true,
        attempts: 0,
        url,
      };
    }
  }

  const host = new URL(url).host;
  const limiter = options.limiter ?? limiterFor(host, options.rps ?? rpsForHost(host));
  let lastError: UpstreamError | undefined;
  let attempts = 0;

  for (let attempt = 0; attempt <= retries; attempt++) {
    attempts = attempt + 1;
    await limiter.acquire(clock());
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: options.method ?? "GET",
        headers: { accept: "application/json", ...options.headers },
        body: options.body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = new UpstreamError(
        `${options.adapter}: network error: ${String(error)}`,
        0,
        url,
        true,
      );
      if (attempt < retries) {
        await sleep(retryDelayMs(attempt, null, sleep));
        continue;
      }
      break;
    }

    if (response.ok && !options.retryStatuses?.includes(response.status)) {
      const text = await response.text();
      let parsed: unknown;
      if (!text.trim() && options.allowEmpty) {
        parsed = null;
      } else {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          lastError = new UpstreamError(`${options.adapter}: invalid JSON from ${url}`, response.status, url, true, text.slice(0, 500));
          if (attempt < retries) {
            await sleep(retryDelayMs(attempt, null, sleep));
            continue;
          }
          throw lastError;
        }
      }
      const data = options.schema ? options.schema.parse(parsed) : (parsed as T);
      const fetchedAt = clock();
      if (!options.cacheable || options.cacheable(data)) {
        await cache.set(cacheKey, {
          value: JSON.stringify(parsed),
          createdAt: fetchedAt,
          // Empty stats responses are unknown, not facts; expire them quickly.
          expiresAt: fetchedAt + (parsed === null ? Math.min(ttlMs, 60_000) : ttlMs),
        });
      }
      return { data, fetchedAt, fromCache: false, attempts, url };
    }

    const body = await response.text().catch(() => "");
    const retryable =
      response.status === 429 || response.status >= 500 || Boolean(options.retryStatuses?.includes(response.status));
    lastError = new UpstreamError(
      `${options.adapter}: HTTP ${response.status} from ${url}`,
      response.status,
      url,
      retryable,
      body.slice(0, 500),
    );
    if (!retryable || attempt === retries) break;
    await sleep(retryDelayMs(attempt, response.headers.get("retry-after"), sleep));
  }

  // Stats endpoints can still be computing after the final retry. Callers that
  // opted into allowEmpty receive unknown, never a fabricated zero.
  if (lastError && options.allowEmpty && options.retryStatuses?.includes(lastError.status)) {
    const fetchedAt = clock();
    return { data: null as T, fetchedAt, fromCache: false, attempts, url };
  }

  throw lastError ?? new UpstreamError(`${options.adapter}: request failed`, 0, url, false);
}

const sharedMemoryCache = new MemoryCache();

/** Escapes a slug for a URL path without silently changing it. */
export function pathSegment(value: string): string {
  return encodeURIComponent(value);
}
