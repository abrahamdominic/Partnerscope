import { describe, expect, it } from "vitest";
import { defillamaPeggedLogoUrl, defillamaProtocolLogoUrl, logoInitial, safeLogoUrl } from "@/lib/logo";

describe("protocol logo URLs", () => {
  it("accepts DefiLlama icon CDN URLs", () => {
    expect(safeLogoUrl("https://icons.llamao.fi/icons/protocols/aave-v3")).toBe(
      "https://icons.llamao.fi/icons/protocols/aave-v3",
    );
    expect(safeLogoUrl("https://api.llama.fi/icons/protocols/lido")).toBe(
      "https://api.llama.fi/icons/protocols/lido",
    );
  });

  it("accepts stablecoin pegged icons and encodes unusual slugs", () => {
    expect(defillamaPeggedLogoUrl("dai")).toBe("https://icons.llamao.fi/icons/pegged/dai?w=48&h=48");
    expect(defillamaPeggedLogoUrl("dinari-usd+")).toBe(
      "https://icons.llamao.fi/icons/pegged/dinari-usd%2B?w=48&h=48",
    );
    expect(defillamaProtocolLogoUrl("papertrade")).toBe(
      "https://icons.llamao.fi/icons/protocols/papertrade?w=48&h=48",
    );
    expect(safeLogoUrl(defillamaPeggedLogoUrl("dai"))).toContain("/icons/pegged/");
  });

  it("rejects missing, non-HTTPS and unrelated-host URLs", () => {
    expect(safeLogoUrl(null)).toBeNull();
    expect(safeLogoUrl("  ")).toBeNull();
    expect(safeLogoUrl("http://icons.llamao.fi/icons/protocols/aave-v3")).toBeNull();
    expect(safeLogoUrl("javascript:alert(1)")).toBeNull();
    expect(safeLogoUrl("https://evil.example/icons/aave-v3")).toBeNull();
    expect(safeLogoUrl("https://icons.llamao.fi/not-an-icon/aave-v3")).toBeNull();
  });

  it("rejects credentials, ports and malformed URLs", () => {
    expect(safeLogoUrl("https://user@icons.llamao.fi/icon")).toBeNull();
    expect(safeLogoUrl("https://icons.llamao.fi:8443/icon")).toBeNull();
    expect(safeLogoUrl("not a url")).toBeNull();
  });

  it("derives a readable fallback initial without inventing a name", () => {
    expect(logoInitial("Aave V3")).toBe("A");
    expect(logoInitial("  lido ")).toBe("L");
    expect(logoInitial(null)).toBe("?");
  });
});
