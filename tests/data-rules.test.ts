import { describe, expect, it } from "vitest";
import {
  compareStablecoinsByUsdValue,
  sameDefiLlamaIdentity,
  suppliedMethodologyUrl,
} from "@/lib/services/data-rules";

describe("catalog data rules", () => {
  it("ranks stablecoins only by sourced USD value and keeps unknown last", () => {
    const ranked = [
      { id: "1", usdValue: null },
      { id: "2", usdValue: 10 },
      { id: "3", usdValue: null },
      { id: "4", usdValue: 100 },
    ].sort(compareStablecoinsByUsdValue);
    expect(ranked.map((item) => item.id)).toEqual(["4", "2", "1", "3"]);
  });

  it("attaches overview metrics only when DefiLlama ids agree", () => {
    expect(sameDefiLlamaIdentity("1599", "1599")).toBe(true);
    expect(sameDefiLlamaIdentity("1599", "chain#ethereum")).toBe(false);
    expect(sameDefiLlamaIdentity("1599", "parent#aave")).toBe(false);
    expect(sameDefiLlamaIdentity(null, "1599")).toBe(false);
    expect(sameDefiLlamaIdentity("1599", null)).toBe(false);
  });

  it("does not treat an unknown methodology as supplied evidence", () => {
    expect(suppliedMethodologyUrl("https://docs.example/fees")).toBe("https://docs.example/fees");
    expect(suppliedMethodologyUrl("unknown")).toBeNull();
    expect(suppliedMethodologyUrl("  UNKNOWN ")).toBeNull();
    expect(suppliedMethodologyUrl("")).toBeNull();
    expect(suppliedMethodologyUrl(null)).toBeNull();
  });
});
