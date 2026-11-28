import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchProtocols, fetchStablecoins, fetchYieldPools } from "@/lib/adapters/defillama";
import { sqliteCache } from "@/lib/adapters/sqlite-cache";

vi.mock("@/lib/adapters/sqlite-cache", async () => {
  const { MemoryCache } = await import("@/lib/adapters/core");
  return { sqliteCache: new MemoryCache() };
});

afterEach(() => {
  vi.unstubAllGlobals();
  (sqliteCache as { clear?: () => void }).clear?.();
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("DefiLlama adapter", () => {
  it("normalizes protocols and preserves unknown values as null", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/protocols")) {
        return json([
          {
            slug: "aave-v3",
            id: "1599",
            name: "Aave V3",
            category: "Lending",
            chains: ["Ethereum", "Arbitrum"],
            tvl: 1_000,
            change_7d: -2.5,
            github: ["aave"],
            chainTvls: { Ethereum: 800, Arbitrum: 200 },
          },
          { slug: "mystery", name: "Mystery", chains: [], tvl: null },
        ]);
      }
      throw new Error(`unexpected URL ${url}`);
    });
    vi.stubGlobal("fetch", fetchImpl);
    const { protocols } = await fetchProtocols();
    expect(protocols).toHaveLength(2);
    expect(protocols[0]).toMatchObject({
      slug: "aave-v3",
      defillamaId: "1599",
      chains: ["Ethereum", "Arbitrum"],
      tvl: 1_000,
      change7d: -2.5,
    });
    expect(protocols[1].defillamaId).toBeNull();
    expect(protocols[1].logo).toBe("https://icons.llamao.fi/icons/protocols/mystery?w=48&h=48");
    expect(protocols[1].tvl).toBeNull();
    expect(protocols[1].category).toBeNull();
  });

  it("computes stablecoin USD value only when a numeric price exists", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/config")) return json({ "usd-coin": "1", "eurt": "2" });
      return json({
        peggedAssets: [
          {
            id: "1",
            name: "USD Coin",
            symbol: "USDC",
            pegType: "peggedUSD",
            circulating: { peggedUSD: 1_000_000 },
            price: 0.9999,
            chains: ["Ethereum"],
          },
          {
            id: "2",
            name: "EURT",
            symbol: "EURT",
            pegType: "peggedEUR",
            circulating: { peggedEUR: 500_000 },
            price: null,
            chains: ["Arbitrum"],
          },
        ],
      });
    }));
    const { stablecoins, logoConfig } = await fetchStablecoins();
    expect(logoConfig.ok).toBe(true);
    expect(stablecoins[0].usdValue).toBeCloseTo(999_900);
    expect(stablecoins[0].logo).toBe("https://icons.llamao.fi/icons/pegged/usd-coin?w=48&h=48");
    expect(stablecoins[1].usdValue).toBeNull();
    expect(stablecoins[1].circulating).toBe(500_000);
    expect(stablecoins[1].price).toBeNull();
    expect(stablecoins[1].logo).toBe("https://icons.llamao.fi/icons/pegged/eurt?w=48&h=48");
  });

  it("keeps stablecoin metrics when the auxiliary icon config is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("/config")) return json({ error: "unavailable" }, 404);
      return json({
        peggedAssets: [{
          id: "1",
          name: "Tether",
          symbol: "USDT",
          pegType: "peggedUSD",
          circulating: { peggedUSD: 100 },
          price: 1,
          chains: ["Ethereum"],
        }],
      });
    }));
    const { stablecoins, logoConfig } = await fetchStablecoins();
    expect(logoConfig.ok).toBe(false);
    expect(stablecoins[0].logo).toBeNull();
    expect(stablecoins[0].usdValue).toBe(100);
  });

  it("marks deprecated free yield endpoint failures as errors instead of inventing pools", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "not found" }, 404)));
    await expect(fetchYieldPools()).rejects.toMatchObject({ status: 404 });
  });
});
