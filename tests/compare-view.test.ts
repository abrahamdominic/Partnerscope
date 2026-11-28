import { describe, expect, it } from "vitest";
import { buildCompareRows } from "@/lib/compare-view";
import { loadSeedProfile } from "@/lib/profiles/seed";
import { scoreCandidates, type Observation, type ScoreCandidate } from "@/lib/services/scoring";

const NOW = Date.parse("2026-11-27T12:00:00Z");

function observation(kind: string, value: number | null): Observation {
  return {
    kind,
    value,
    valueText: null,
    unit: "USD",
    chain: "all",
    chainId: null,
    blockNumber: null,
    window: null,
    source: "defillama:fees",
    sourceUrl: "https://example.test/source",
    observedAt: NOW - 3_600_000,
  };
}

function candidate(slug: string, tvl: number | null, fees: number | null): ScoreCandidate {
  return {
    slug,
    name: slug,
    category: "Lending",
    protocolType: "lending",
    description: null,
    url: null,
    chains: ["Ethereum"],
    tvl,
    change7d: null,
    audits: null,
    auditLinks: null,
    source: "defillama:protocols",
    sourceUrl: "https://api.llama.fi/protocols",
    observedAt: NOW - 3_600_000,
    metrics: [observation("fees_24h", fees)],
  };
}

describe("comparison projection", () => {
  it("marks the best known value and never converts unknown to zero", () => {
    const candidates = [candidate("alpha", 2_000_000_000, 50_000), candidate("beta", 1_000_000_000, null)];
    const scores = scoreCandidates(candidates, loadSeedProfile(), { now: NOW });
    const columns = candidates.map((item, index) => ({ candidate: item, score: scores[index] }));
    const rows = buildCompareRows(columns);

    const tvl = rows.find((row) => row.key === "tvl");
    expect(tvl?.cells[0]).toMatchObject({ known: true, best: true });
    expect(tvl?.cells[1]).toMatchObject({ known: true, best: false });

    const fees = rows.find((row) => row.key === "fees24h");
    expect(fees?.cells[1].text).toBe("unknown");
    expect(fees?.cells[1].best).toBe(false);
    expect(fees?.cells[0].best).toBe(false);
    expect(fees?.cells[0].text).toBe("$50K");

    const overlap = rows.find((row) => row.key === "overlap");
    expect(overlap?.cells.every((cell) => cell.text === "unknown" && !cell.known)).toBe(true);
    expect(overlap?.note).toMatch(/No shared-user data source/);
  });

  it("only marks a best value when at least two values are comparable", () => {
    const solo = candidate("solo", 1_000, null);
    const score = scoreCandidates([solo], loadSeedProfile(), { now: NOW })[0];
    const rows = buildCompareRows([{ candidate: solo, score }]);
    expect(rows.find((row) => row.key === "tvl")?.cells[0].best).toBe(false);
  });

  it("prefers fewer unknown criteria when marking the best row", () => {
    const rich = candidate("rich", 2_000_000_000, 50_000);
    const sparse = candidate("sparse", 1_000, null);
    const scores = scoreCandidates([rich, sparse], loadSeedProfile(), { now: NOW });
    const rows = buildCompareRows([
      { candidate: rich, score: scores[0] },
      { candidate: sparse, score: scores[1] },
    ]);
    const missing = rows.find((row) => row.key === "missing");
    expect(missing?.cells[0].best).toBe(true);
  });
});
