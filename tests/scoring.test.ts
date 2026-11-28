import { describe, expect, it } from "vitest";
import { parseProfile } from "@/lib/profiles";
import { loadSeedProfile } from "@/lib/profiles/seed";
import {
  scoreCandidate,
  scoreCandidates,
  type Observation,
  type ScoreCandidate,
} from "@/lib/services/scoring";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const OBSERVED = NOW - 60 * 60_000;
const profile = loadSeedProfile();

function observation(kind: string, value: number | null, source = "defillama:protocols"): Observation {
  return {
    kind,
    value,
    valueText: null,
    unit: "USD",
    chain: "all",
    chainId: null,
    blockNumber: null,
    window: null,
    source,
    sourceUrl: `https://example.test/${kind}`,
    observedAt: OBSERVED,
  };
}

function textObservation(kind: string, valueText: string, source = "github"): Observation {
  return { ...observation(kind, null, source), valueText };
}

function makeCandidate(overrides: Partial<ScoreCandidate> & { slug: string }): ScoreCandidate {
  return {
    name: overrides.slug,
    category: "Lending",
    protocolType: "lending",
    description: "A lending protocol.",
    url: "https://example.test",
    chains: ["Ethereum", "Arbitrum", "Base"],
    tvl: null,
    change7d: null,
    audits: "2",
    auditLinks: ["https://example.test/audit"],
    source: "defillama:protocols",
    sourceUrl: "https://api.llama.fi/protocols",
    observedAt: OBSERVED,
    metrics: [],
    ...overrides,
  };
}

function withTraction(candidate: ScoreCandidate, tvl: number, fees: number, volume: number): ScoreCandidate {
  return {
    ...candidate,
    metrics: [
      ...candidate.metrics,
      observation("tvl", tvl),
      observation("fees_24h", fees, "defillama:fees"),
      observation("dex_volume_24h", volume, "defillama:dexs"),
    ],
  };
}

function withGithub(candidate: ScoreCandidate): ScoreCandidate {
  return {
    ...candidate,
    metrics: [
      ...candidate.metrics,
      textObservation("github_repo", "acme/protocol"),
      observation("github_stars", 20_000, "github"),
      observation("github_weekly_commits_52w", 500, "github"),
      observation("github_active_weeks_52w", 52, "github"),
      textObservation("github_pushed_at", new Date(NOW - 24 * 60 * 60_000).toISOString()),
      textObservation("github_archived", "false"),
    ],
  };
}

describe("Partner Score", () => {
  it("is deterministic for the same profile, data and clock", () => {
    const candidate = withGithub(withTraction(makeCandidate({ slug: "deterministic" }), 1e9, 1e6, 1e7));
    const first = scoreCandidate(candidate, profile, undefined, { now: NOW });
    const second = scoreCandidate(candidate, profile, undefined, { now: NOW });
    expect(first).toEqual(second);
    expect(first.score).toBeGreaterThanOrEqual(0);
    expect(first.score).toBeLessThanOrEqual(100);
  });

  it("excludes missing criteria instead of treating them as zero", () => {
    const sparse = makeCandidate({ slug: "sparse", tvl: 1e9 });
    const result = scoreCandidate(sparse, profile, undefined, { now: NOW });

    expect(result.score).not.toBeNull();
    expect(result.score).toBeGreaterThan(0);
    expect(result.missing).toContain("activity");
    expect(result.missing).toContain("reachability");
    expect(result.criteria.find((criterion) => criterion.key === "activity")?.value).toBeNull();
    const traction = result.criteria.find((criterion) => criterion.key === "traction");
    expect(traction?.value).toBeGreaterThan(0);
    expect(traction?.evidence.find((item) => item.key === "tvl")?.value).toBe(1e9);
    expect(result.reason).toMatch(/renormalized/i);
  });

  it("does not credit a literal unknown methodology URL", () => {
    const candidate = makeCandidate({
      slug: "unknown-methodology",
      audits: null,
      auditLinks: null,
      url: null,
      metrics: [textObservation("methodology_url", "unknown", "defillama:fees")],
    });
    const result = scoreCandidate(candidate, profile, undefined, { now: NOW });
    const transparency = result.criteria.find((criterion) => criterion.key === "transparency");
    expect(transparency?.evidence.some((item) => item.key === "methodology")).toBe(false);
  });

  it("changes ranking when weights change", () => {
    const tractionHeavy = withTraction(makeCandidate({ slug: "traction-heavy" }), 1e9, 1e6, 1e7);
    const reachabilityHeavy = withGithub(
      withTraction(makeCandidate({ slug: "reachability-heavy" }), 1e3, 1e2, 1e3),
    );
    const reachabilityProfile = parseProfile({
      ...profile,
      weights: {
        traction: 5,
        activity: 5,
        reachability: 80,
        chainFit: 5,
        transparency: 2.5,
        profileFit: 2.5,
      },
    });

    const defaultResults = scoreCandidates([tractionHeavy, reachabilityHeavy], profile, { now: NOW });
    const defaultA = defaultResults.find((result) => result.protocolSlug === "traction-heavy")!;
    const defaultB = defaultResults.find((result) => result.protocolSlug === "reachability-heavy")!;
    expect(defaultA.score!).toBeGreaterThan(defaultB.score!);

    const changedResults = scoreCandidates([tractionHeavy, reachabilityHeavy], reachabilityProfile, { now: NOW });
    const changedA = changedResults.find((result) => result.protocolSlug === "traction-heavy")!;
    const changedB = changedResults.find((result) => result.protocolSlug === "reachability-heavy")!;
    expect(changedB.score!).toBeGreaterThan(changedA.score!);
  });

  it("reports peer percentile and keeps unknown peer metrics unknown", () => {
    const low = makeCandidate({ slug: "peer-low", tvl: 1e6 });
    const mid = makeCandidate({ slug: "peer-mid", tvl: 1e8 });
    const high = makeCandidate({ slug: "peer-high", tvl: 1e10 });
    const result = scoreCandidates([low, mid, high], profile, { now: NOW }).find(
      (item) => item.protocolSlug === "peer-mid",
    )!;

    expect(result.peer.cohort).toBe("Lending");
    expect(result.peer.size).toBe(3);
    expect(result.peer.tvl.rank).toBe(2);
    expect(result.peer.tvl.of).toBe(3);
    expect(result.peer.tvl.percentile).toBeCloseTo(66.67, 1);
    expect(result.peer.fees24h.percentile).toBeNull();
  });

  it("marks excluded categories without inventing a score", () => {
    const excludedProfile = parseProfile({ ...profile, excludedCategories: ["Lending"] });
    const result = scoreCandidate(
      withTraction(makeCandidate({ slug: "excluded" }), 1e9, 1e6, 1e7),
      excludedProfile,
      undefined,
      { now: NOW },
    );
    expect(result.excluded).toBe(true);
    expect(result.score).toBeNull();
    expect(result.reason).toMatch(/Excluded/i);
  });

  it("has higher confidence when more criteria and sources are available", () => {
    const sparse = scoreCandidate(makeCandidate({ slug: "confidence-sparse", tvl: 1e9 }), profile, undefined, { now: NOW });
    const complete = scoreCandidate(
      withGithub(withTraction(makeCandidate({ slug: "confidence-complete" }), 1e9, 1e6, 1e7)),
      profile,
      undefined,
      { now: NOW },
    );
    expect(complete.confidence).toBeGreaterThan(sparse.confidence);
    expect(complete.confidenceLabel).not.toBe(sparse.confidenceLabel);
  });
});
