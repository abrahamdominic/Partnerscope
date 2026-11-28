import { z } from "zod";
import {
  createPublicClient,
  custom,
  formatUnits,
  getAddress,
  isAddress,
  type Address,
} from "viem";
import { arbitrum, arbitrumSepolia, base, mainnet } from "viem/chains";
import { CHAIN_BY_KEY, rpcUrlFor } from "@/lib/chains";
import { fetchJson, type CacheStore, type SlotLimiter } from "./core";

/**
 * Read-only JSON-RPC adapter built on viem's documented `custom` transport:
 *   https://viem.sh/docs/clients/transports/custom
 *   https://viem.sh/docs/actions/public/getBlockNumber
 *   https://viem.sh/docs/actions/public/getBlock
 *   https://viem.sh/docs/actions/public/getBalance
 *   https://viem.sh/docs/contract/getCode
 *   https://viem.sh/docs/contract/readContract
 *
 * The ERC-20 read functions come from the official EIP-20 interface:
 *   https://eips.ethereum.org/EIPS/eip-20
 * No wallet client, signer or state-changing method is ever created.
 */

const VIEM_CHAINS = {
  ethereum: mainnet,
  arbitrum,
  base,
  "arbitrum-sepolia": arbitrumSepolia,
} as const;

const rpcResponseSchema = z.object({
  jsonrpc: z.string().optional(),
  id: z.union([z.string(), z.number()]).nullish(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).nullish(),
}).passthrough();

export interface RpcOptions {
  rpcUrl?: string;
  cache?: CacheStore;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  limiter?: SlotLimiter;
  rps?: number;
  retries?: number;
  ttlMs?: number;
}

export interface RpcProvenance {
  method: string;
  url: string;
  fetchedAt: number;
  fromCache: boolean;
  attempts: number;
}

/** Removes credentials, query strings and path tokens from stored URLs. */
export function redactRpcUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    // RPC providers commonly put credentials in path segments; redact the whole
    // path rather than guessing which segment is secret.
    if (url.pathname !== "/") url.pathname = "/[redacted]";
    return url.toString();
  } catch {
    return "[invalid rpc url]";
  }
}

/**
 * Creates a viem Public Client whose requests still pass through the shared
 * adapter transport: per-host rate limiting, retry/backoff, timeout and cache.
 */
export function createCachedPublicClient(chainKey: string, options: RpcOptions = {}) {
  if (!CHAIN_BY_KEY.has(chainKey)) throw new Error(`Unsupported chain: ${chainKey}`);
  const viemChain = VIEM_CHAINS[chainKey as keyof typeof VIEM_CHAINS];
  if (!viemChain) throw new Error(`No viem chain definition for ${chainKey}`);
  const rpcUrl = options.rpcUrl ?? rpcUrlFor(chainKey);
  if (!rpcUrl) throw new Error(`RPC endpoint is not configured for ${chainKey}`);
  const displayUrl = redactRpcUrl(rpcUrl);
  const provenance: RpcProvenance[] = [];

  const provider = {
    async request({ method, params }: { method: string; params?: readonly unknown[] }) {
      // A fixed id keeps the cache key stable across independent reports.
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] });
      const result = await fetchJson(rpcUrl, {
        adapter: `rpc:${chainKey}`,
        method: "POST",
        body,
        headers: { "content-type": "application/json" },
        schema: rpcResponseSchema,
        cache: options.cache,
        fetchImpl: options.fetchImpl,
        now: options.now,
        sleep: options.sleep,
        limiter: options.limiter,
        rps: options.rps ?? Number(process.env.RPC_RPS ?? 2),
        retries: options.retries ?? 2,
        ttlMs: options.ttlMs ?? Number(process.env.RPC_CACHE_TTL_MS ?? 60_000),
      });
      provenance.push({
        method,
        url: displayUrl,
        fetchedAt: result.fetchedAt,
        fromCache: result.fromCache,
        attempts: result.attempts,
      });
      if (result.data.error) {
        throw new Error(`${method}: RPC error ${result.data.error.code}: ${result.data.error.message}`);
      }
      return result.data.result;
    },
  } as unknown as Parameters<typeof custom>[0];

  const client = createPublicClient({
    chain: viemChain,
    transport: custom(provider, {
      key: "partnerscope-cached-rpc",
      name: "PartnerScope cached JSON-RPC",
      retryCount: 0,
    }),
  });

  return { client, chain: viemChain, rpcUrl, displayUrl, getProvenance: () => [...provenance] };
}

const erc20ReadAbi = [
  {
    type: "function",
    name: "name",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "totalSupply",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export interface TokenSnapshot {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupplyRaw: string | null;
  totalSupply: string | null;
  warnings: string[];
}

function warningFor(method: string, error: unknown): string {
  return `${method} is unknown: ${error instanceof Error ? error.message : String(error)}`;
}

/**
 * Reads EIP-20 metadata at one agreed block. `decimals` is optional in EIP-20:
 * when it is unavailable the raw supply is kept and the human value is null.
 */
export async function readTokenSnapshot(
  client: ReturnType<typeof createCachedPublicClient>["client"],
  address: Address,
  blockNumber: number | null,
): Promise<TokenSnapshot> {
  const warnings: string[] = [];
  const at = blockNumber === null ? {} : { blockNumber: BigInt(blockNumber) };

  async function safeRead<T>(method: string, read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      warnings.push(warningFor(method, error));
      return null;
    }
  }

  const [name, symbol, decimals, totalSupply] = await Promise.all([
    safeRead("name", () => client.readContract({ address, abi: erc20ReadAbi, functionName: "name", ...at })),
    safeRead("symbol", () => client.readContract({ address, abi: erc20ReadAbi, functionName: "symbol", ...at })),
    safeRead("decimals", () => client.readContract({ address, abi: erc20ReadAbi, functionName: "decimals", ...at })),
    safeRead("totalSupply", () => client.readContract({ address, abi: erc20ReadAbi, functionName: "totalSupply", ...at })),
  ]);

  let humanSupply: string | null = null;
  if (typeof decimals === "number" && typeof totalSupply === "bigint") {
    try {
      humanSupply = formatUnits(totalSupply, decimals);
    } catch (error) {
      warnings.push(warningFor("totalSupply formatting", error));
    }
  } else if (totalSupply !== null && decimals === null) {
    warnings.push("ERC-20 decimals are unknown; total supply is shown as a raw integer only.");
  }

  const cleanText = (value: string | null) =>
    value && /^0x[0-9a-fA-F]+$/.test(value) ? null : value;

  return {
    name: cleanText(name),
    symbol: cleanText(symbol),
    decimals: typeof decimals === "number" ? decimals : null,
    totalSupplyRaw: typeof totalSupply === "bigint" ? totalSupply.toString() : null,
    totalSupply: humanSupply,
    warnings,
  };
}

export interface AccountSnapshot {
  checksumAddress: string;
  isContract: boolean | null;
  bytecodeBytes: number | null;
  nativeBalanceWei: string | null;
  nativeBalance: string | null;
  nativeSymbol: string | null;
  warnings: string[];
}

export async function readAccountSnapshot(
  client: ReturnType<typeof createCachedPublicClient>["client"],
  chain: (typeof VIEM_CHAINS)[keyof typeof VIEM_CHAINS],
  address: Address,
  blockNumber: number | null,
): Promise<AccountSnapshot> {
  const warnings: string[] = [];
  const at = blockNumber === null ? {} : { blockNumber: BigInt(blockNumber) };

  let codeOk = true;
  const [code, balance] = await Promise.all([
    client.getCode({ address, ...at }).catch((error: unknown) => {
      codeOk = false;
      warnings.push(warningFor("eth_getCode", error));
      return undefined;
    }),
    client.getBalance({ address, ...at }).catch((error: unknown) => {
      warnings.push(warningFor("eth_getBalance", error));
      return undefined;
    }),
  ]);

  // viem returns undefined for an address with no bytecode; that is a fact, not
  // an unknown. A failed call is tracked separately and stays unknown.
  const bytecodeBytes = codeOk && typeof code === "string" && code !== "0x"
    ? Math.max(0, (code.length - 2) / 2)
    : 0;
  return {
    checksumAddress: getAddress(address),
    isContract: codeOk ? bytecodeBytes > 0 : null,
    bytecodeBytes: codeOk ? bytecodeBytes : null,
    nativeBalanceWei: typeof balance === "bigint" ? balance.toString() : null,
    nativeBalance: typeof balance === "bigint" ? formatUnits(balance, chain.nativeCurrency.decimals) : null,
    nativeSymbol: chain.nativeCurrency.symbol,
    warnings,
  };
}

export function normalizeAddress(raw: string): Address | null {
  return isAddress(raw.trim(), { strict: false }) ? getAddress(raw.trim()) : null;
}
