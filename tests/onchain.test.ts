import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, parseAbiParameters, toFunctionSelector } from "viem";
import { MemoryCache } from "@/lib/adapters/core";
import { fetchContractSource } from "@/lib/adapters/etherscan";
import { buildOnchainReport } from "@/lib/services/onchain";

const fast = async () => {};
const ADDRESS = "0x1111111111111111111111111111111111111111";

const previous: Record<string, string | undefined> = {};
for (const key of [
  "ETHERSCAN_API_KEY",
  "ETHERSCAN_RPS",
  "RPC_RPS",
  "SYNC_CACHE_TTL_MS",
  "RPC_CACHE_TTL_MS",
  "ONCHAIN_TX_PAGES",
  "ONCHAIN_PAGE_SIZE",
]) {
  previous[key] = process.env[key];
}

beforeAll(() => {
  process.env.ETHERSCAN_API_KEY = "test-key";
  process.env.ETHERSCAN_RPS = "100000";
  process.env.RPC_RPS = "100000";
  process.env.SYNC_CACHE_TTL_MS = "0";
  process.env.RPC_CACHE_TTL_MS = "0";
  process.env.ONCHAIN_TX_PAGES = "3";
  process.env.ONCHAIN_PAGE_SIZE = "100";
});

afterAll(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function rpcResult(body: { method: string; params?: readonly unknown[] }): unknown {
  if (body.method === "eth_blockNumber") return "0xc8";
  if (body.method === "eth_getBlockByNumber") return { timestamp: "0xc8", number: "0xc8", transactions: [] };
  if (body.method === "eth_getCode") return "0x6080604052";
  if (body.method === "eth_getBalance") return "0xde0b6b3a7640000";
  if (body.method === "eth_call") {
    const call = body.params?.[0] as { data?: string } | undefined;
    const data = call?.data ?? "";
    if (data.startsWith(toFunctionSelector("function name() view returns (string)"))) {
      return encodeAbiParameters(parseAbiParameters("string"), ["Test Token"]);
    }
    if (data.startsWith(toFunctionSelector("function symbol() view returns (string)"))) {
      return encodeAbiParameters(parseAbiParameters("string"), ["TEST"]);
    }
    if (data.startsWith(toFunctionSelector("function decimals() view returns (uint8)"))) {
      return `0x${"0".repeat(62)}06`;
    }
    if (data.startsWith(toFunctionSelector("function totalSupply() view returns (uint256)"))) {
      return `0x${(10n ** 12n).toString(16).padStart(64, "0")}`;
    }
  }
  throw new Error(`Unexpected RPC method: ${body.method} ${JSON.stringify(body.params ?? [])}`);
}

function etherscanEnvelope(params: URLSearchParams) {
  const action = params.get("action");
  if (action === "getsourcecode") {
    return {
      status: "1",
      message: "OK",
      result: [{
        SourceCode: "pragma solidity ^0.8.0; contract TestToken {}",
        ABI: "[]",
        ContractName: "TestToken",
        CompilerVersion: "v0.8.20+commit.a1b79de6",
        Proxy: "0",
        Implementation: "",
      }],
    };
  }
  if (action === "getblocknobytime") return { status: "1", message: "OK", result: "100" };
  if (action === "txlist") {
    const page = Number(params.get("page") ?? 1);
    const results = page === 1
      ? [
          { blockNumber: "199", timeStamp: "1700000000", hash: `0x${"a".repeat(64)}`, from: ADDRESS, to: ADDRESS, value: "0" },
          { blockNumber: "198", timeStamp: "1699999999", hash: `0x${"b".repeat(64)}`, from: ADDRESS, to: ADDRESS, value: "1" },
        ]
      : page === 2
        ? [{ blockNumber: "197", timeStamp: "1699999998", hash: `0x${"c".repeat(64)}`, from: ADDRESS, to: ADDRESS, value: "2" }]
        : [];
    return { status: "1", message: "OK", result: results };
  }
  if (action === "tokentx") {
    return {
      status: "1",
      message: "OK",
      result: [{ blockNumber: "196", timeStamp: "1699999997", hash: `0x${"d".repeat(64)}`, from: ADDRESS, to: ADDRESS, value: "5", tokenSymbol: "TEST", tokenDecimal: "6" }],
    };
  }
  throw new Error(`Unexpected Etherscan action: ${String(action)}`);
}

function combinedFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    if (url.hostname === "api.etherscan.io") {
      return jsonResponse(etherscanEnvelope(url.searchParams));
    }
    if (url.hostname === "rpc.test") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { method: string; params?: readonly unknown[] };
      return jsonResponse({ jsonrpc: "2.0", id: 1, result: rpcResult(body) });
    }
    throw new Error(`Unexpected host: ${url.host}`);
  });
}

describe("buildOnchainReport", () => {
  it("builds a sourced report with explicit decimals, block range and bounded pagination", async () => {
    const fetchImpl = combinedFetch();
    const report = await buildOnchainReport({
      chainKey: "ethereum",
      address: ADDRESS,
      protocolSlug: "test-protocol",
      apiKey: "test-key",
      rpcUrl: "https://rpc.test/secret-path",
      cache: new MemoryCache(),
      fetchImpl,
      sleep: fast,
      now: () => 1_700_000_000_000,
      pageSize: 2,
      maxPages: 3,
    });

    expect(report.readOnly).toBe(true);
    expect(report.blockRange).toMatchObject({ fromBlock: 100, toBlock: 200, toTimestamp: 200 });
    expect(report.account.isContract).toBe(true);
    expect(report.account.nativeBalanceWei).toBe("1000000000000000000");
    expect(report.token).toMatchObject({
      symbol: "TEST",
      decimals: 6,
      totalSupplyRaw: "1000000000000",
      totalSupply: "1000000",
    });
    expect(report.explorer?.verified).toBe(true);
    expect(report.usage.transactions?.items).toHaveLength(3);
    expect(report.usage.transactions?.pagesFetched).toBe(2);
    expect(report.usage.tokenTransfers?.items).toHaveLength(1);
    expect(report.warnings).toEqual([]);
    expect(report.sources.every((source) => !String(source.sourceUrl).includes("test-key"))).toBe(true);
    expect(report.sources.every((source) => !String(source.sourceUrl).includes("secret-path"))).toBe(true);
  });

  it("keeps supply raw when ERC-20 decimals are unavailable", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if (url.hostname === "api.etherscan.io") return jsonResponse(etherscanEnvelope(url.searchParams));
      const body = JSON.parse(String(init?.body ?? "{}")) as { method: string; params?: readonly unknown[] };
      if (body.method === "eth_call") {
        const call = body.params?.[0] as { data?: string } | undefined;
        if (call?.data?.startsWith(toFunctionSelector("function decimals() view returns (uint8)"))) {
          return jsonResponse({ jsonrpc: "2.0", id: 1, error: { code: 3, message: "execution reverted" } });
        }
      }
      return jsonResponse({ jsonrpc: "2.0", id: 1, result: rpcResult(body) });
    });

    const report = await buildOnchainReport({
      chainKey: "ethereum",
      address: ADDRESS,
      apiKey: "test-key",
      rpcUrl: "https://rpc.test",
      cache: new MemoryCache(),
      fetchImpl,
      sleep: fast,
      now: () => 1_700_000_000_000,
    });

    expect(report.token?.decimals).toBeNull();
    expect(report.token?.totalSupplyRaw).toBe("1000000000000");
    expect(report.token?.totalSupply).toBeNull();
    expect(report.warnings.join(" ")).toMatch(/decimals/i);
  });

  it("skips ERC-20 reads when the address has no bytecode", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if (url.hostname === "api.etherscan.io") return jsonResponse(etherscanEnvelope(url.searchParams));
      const body = JSON.parse(String(init?.body ?? "{}")) as { method: string; params?: readonly unknown[] };
      if (body.method === "eth_getCode") {
        return jsonResponse({ jsonrpc: "2.0", id: 1, result: "0x" });
      }
      return jsonResponse({ jsonrpc: "2.0", id: 1, result: rpcResult(body) });
    });

    const report = await buildOnchainReport({
      chainKey: "ethereum",
      address: ADDRESS,
      apiKey: "test-key",
      rpcUrl: "https://rpc.test",
      cache: new MemoryCache(),
      fetchImpl,
      sleep: fast,
    });

    expect(report.account.isContract).toBe(false);
    expect(report.account.bytecodeBytes).toBe(0);
    expect(report.token?.warnings.join(" ")).toMatch(/no bytecode/i);
    expect(report.warnings.join(" ")).not.toMatch(/name is unknown/);
  });

  it("returns an unknown report with warnings when no source is configured", async () => {
    const originalKey = process.env.ETHERSCAN_API_KEY;
    delete process.env.ETHERSCAN_API_KEY;
    try {
      const report = await buildOnchainReport({
        chainKey: "ethereum",
        address: ADDRESS,
        cache: new MemoryCache(),
        sleep: fast,
      });
      expect(report.account.isContract).toBeNull();
      expect(report.token).toBeNull();
      expect(report.explorer).toBeNull();
      expect(report.blockRange.fromBlock).toBeNull();
      expect(report.blockRange.toBlock).toBeNull();
      expect(report.warnings.join(" ")).toMatch(/RPC endpoint is not configured/);
      expect(report.warnings.join(" ")).toMatch(/ETHERSCAN_API_KEY is not configured/);
    } finally {
      process.env.ETHERSCAN_API_KEY = originalKey;
    }
  });
});

describe("Etherscan adapter", () => {
  it("retries a rate-limit envelope and does not cache the failure", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: "0", message: "NOTOK", result: "Max rate limit reached" }))
      .mockResolvedValueOnce(jsonResponse({
        status: "1",
        message: "OK",
        result: [{ SourceCode: "contract A {}", ABI: "[]", ContractName: "A" }],
      }));
    const cache = new MemoryCache();

    const source = await fetchContractSource("ethereum", ADDRESS, {
      apiKey: "test-key",
      cache,
      fetchImpl,
      sleep: fast,
      ttlMs: 60_000,
    });

    expect(source.verified).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid addresses before making a request", async () => {
    await expect(
      buildOnchainReport({ chainKey: "ethereum", address: "not-an-address", sleep: fast }),
    ).rejects.toThrow(/Invalid EVM contract address/);
  });
});
