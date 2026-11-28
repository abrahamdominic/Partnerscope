import { createHash } from "node:crypto";
import { CHAIN_BY_KEY } from "@/lib/chains";
import {
  fetchAddressActivity,
  fetchBlockByTimestamp,
  fetchContractSource,
  type EtherscanActivityResult,
  type EtherscanOptions,
  type EtherscanSourceResult,
} from "@/lib/adapters/etherscan";
import {
  createCachedPublicClient,
  normalizeAddress,
  readAccountSnapshot,
  readTokenSnapshot,
  type AccountSnapshot,
  type RpcOptions,
  type TokenSnapshot,
} from "@/lib/adapters/rpc";

/**
 * Read-only contract report. Each source is attempted independently: a failed
 * explorer or RPC never wipes observations from the other, and unavailable
 * values stay null instead of becoming zero.
 */

export interface OnchainSource {
  kind: string;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
  chain: string;
  blockNumber: number | null;
  fromCache: boolean;
}

export interface OnchainReport {
  id: string;
  chainKey: string;
  chainName: string;
  chainId: number;
  address: string;
  protocolSlug: string | null;
  createdAt: number;
  lookbackDays: number;
  blockRange: {
    fromBlock: number | null;
    toBlock: number | null;
    fromTimestamp: number | null;
    toTimestamp: number | null;
  };
  account: AccountSnapshot;
  token: TokenSnapshot | null;
  explorer: EtherscanSourceResult | null;
  usage: {
    transactions: EtherscanActivityResult | null;
    tokenTransfers: EtherscanActivityResult | null;
    note: string;
  };
  sources: OnchainSource[];
  warnings: string[];
  readOnly: true;
}

export interface BuildOnchainReportInput extends RpcOptions, EtherscanOptions {
  chainKey: string;
  address: string;
  protocolSlug?: string | null;
  lookbackDays?: number;
  maxPages?: number;
  pageSize?: number;
}

function boundedNumber(value: number | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, min), max) : fallback;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export async function buildOnchainReport(input: BuildOnchainReportInput): Promise<OnchainReport> {
  const chain = CHAIN_BY_KEY.get(input.chainKey);
  if (!chain?.chainId) throw new Error(`Unsupported chain: ${input.chainKey}`);
  const address = normalizeAddress(input.address);
  if (!address) throw new Error("Invalid EVM contract address");

  const clock = input.now ?? Date.now;
  const createdAt = clock();
  const lookbackDays = boundedNumber(input.lookbackDays, Number(process.env.ONCHAIN_LOOKBACK_DAYS ?? 30), 1, 90);
  const fromTimestampSeconds = Math.floor(createdAt / 1000) - lookbackDays * 86_400;
  const warnings: string[] = [];
  const sources: OnchainSource[] = [];
  const shared = {
    cache: input.cache,
    fetchImpl: input.fetchImpl,
    now: input.now,
    sleep: input.sleep,
    limiter: input.limiter,
    rps: input.rps,
    retries: input.retries,
    ttlMs: input.ttlMs,
  };

  let toBlock: number | null = null;
  let toTimestamp: number | null = null;
  let rpcClient: ReturnType<typeof createCachedPublicClient> | null = null;
  try {
    rpcClient = createCachedPublicClient(input.chainKey, {
      rpcUrl: input.rpcUrl,
      ...shared,
    });
    const latest = await rpcClient.client.getBlockNumber();
    toBlock = Number(latest);
    const block = await rpcClient.client.getBlock({ blockNumber: latest });
    toTimestamp = Number(block.timestamp);
  } catch (error) {
    warnings.push(`RPC unavailable: ${error instanceof Error ? error.message : String(error)}`);
    rpcClient = null;
  }

  let fromBlock: number | null = null;
  try {
    const block = await fetchBlockByTimestamp(input.chainKey, fromTimestampSeconds, {
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      ...shared,
    });
    fromBlock = block.blockNumber;
    sources.push({
      kind: "block-range",
      source: "etherscan:getblocknobytime",
      sourceUrl: block.sourceUrl,
      observedAt: block.fetchedAt,
      chain: input.chainKey,
      blockNumber: block.blockNumber,
      fromCache: block.fromCache,
    });
    if (block.blockNumber === null) {
      warnings.push(`Etherscan block lookup returned no block: ${block.message ?? "unknown"}`);
    }
  } catch (error) {
    warnings.push(`Etherscan block lookup unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }

  const account: AccountSnapshot = {
    checksumAddress: address,
    isContract: null,
    bytecodeBytes: null,
    nativeBalanceWei: null,
    nativeBalance: null,
    nativeSymbol: rpcClient?.chain.nativeCurrency.symbol ?? null,
    warnings: [],
  };
  let token: TokenSnapshot | null = null;

  if (rpcClient) {
    try {
      const observed = await readAccountSnapshot(rpcClient.client, rpcClient.chain, address, toBlock);
      Object.assign(account, observed);
      warnings.push(...observed.warnings);

      if (observed.isContract === false) {
        token = {
          name: null,
          symbol: null,
          decimals: null,
          totalSupplyRaw: null,
          totalSupply: null,
          warnings: ["Address has no bytecode; ERC-20 reads were skipped."],
        };
      } else {
        token = await readTokenSnapshot(rpcClient.client, address, toBlock);
        warnings.push(...token.warnings);
      }
    } catch (error) {
      warnings.push(`RPC contract reads unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }

    for (const item of rpcClient.getProvenance()) {
      sources.push({
        kind: `rpc:${item.method}`,
        source: `rpc:${input.chainKey}`,
        sourceUrl: item.url,
        observedAt: item.fetchedAt,
        chain: input.chainKey,
        blockNumber: toBlock,
        fromCache: item.fromCache,
      });
    }
  }

  let explorer: EtherscanSourceResult | null = null;
  try {
    explorer = await fetchContractSource(input.chainKey, address, {
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      ...shared,
    });
    sources.push({
      kind: "contract-verification",
      source: "etherscan:getsourcecode",
      sourceUrl: explorer.sourceUrl,
      observedAt: explorer.fetchedAt,
      chain: input.chainKey,
      blockNumber: toBlock,
      fromCache: explorer.fromCache,
    });
  } catch (error) {
    warnings.push(`Etherscan verification unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }

  const activityOptions = {
    apiKey: input.apiKey,
    baseUrl: input.baseUrl,
    fromBlock,
    toBlock,
    maxPages: input.maxPages,
    pageSize: input.pageSize,
    ...shared,
  };
  let transactions: EtherscanActivityResult | null = null;
  let tokenTransfers: EtherscanActivityResult | null = null;
  try {
    transactions = await fetchAddressActivity(input.chainKey, address, "txlist", activityOptions);
    for (const sourceUrl of transactions.sourceUrls) {
      sources.push({
        kind: "transaction-sample",
        source: "etherscan:txlist",
        sourceUrl,
        observedAt: transactions.fetchedAt,
        chain: input.chainKey,
        blockNumber: toBlock,
        fromCache: transactions.fromCache,
      });
    }
  } catch (error) {
    warnings.push(`Etherscan transaction sample unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    tokenTransfers = await fetchAddressActivity(input.chainKey, address, "tokentx", activityOptions);
    for (const sourceUrl of tokenTransfers.sourceUrls) {
      sources.push({
        kind: "token-transfer-sample",
        source: "etherscan:tokentx",
        sourceUrl,
        observedAt: tokenTransfers.fetchedAt,
        chain: input.chainKey,
        blockNumber: toBlock,
        fromCache: tokenTransfers.fromCache,
      });
    }
  } catch (error) {
    warnings.push(`Etherscan token transfer sample unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }

  const id = createHash("sha256")
    .update(`${input.chainKey}|${address}|${createdAt}`)
    .digest("hex")
    .slice(0, 20);

  return {
    id,
    chainKey: input.chainKey,
    chainName: chain.name,
    chainId: chain.chainId,
    address,
    protocolSlug: input.protocolSlug ?? null,
    createdAt,
    lookbackDays,
    blockRange: { fromBlock, toBlock, fromTimestamp: fromTimestampSeconds * 1000, toTimestamp },
    account,
    token,
    explorer,
    usage: {
      transactions,
      tokenTransfers,
      note: "Etherscan activity is a bounded, newest-first page sample, not a full history.",
    },
    sources,
    warnings: unique(warnings),
    readOnly: true,
  };
}
