import { describe, expect, it } from "vitest";
import {
  detectNoteAlerts,
  detectTvlMoves,
  manualAlertSchema,
  type TvlHistoryPoint,
} from "@/lib/alerts";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const DAY = 86_400_000;

function point(overrides: Partial<TvlHistoryPoint> & { protocolSlug: string; date: number }): TvlHistoryPoint {
  return {
    name: overrides.protocolSlug,
    chain: "all",
    tvl: 1_000_000,
    source: "defillama:tvl-history",
    sourceUrl: "https://api.llama.fi/chart/aave-v3",
    observedAt: overrides.date * 1000,
    ...overrides,
  };
}

describe("local alert detection", () => {
  it("uses two sourced daily all-chain points and marks a large move critical", () => {
    const alerts = detectTvlMoves([
      point({ protocolSlug: "alpha", date: (NOW - DAY) / 1000, tvl: 2_000_000 }),
      point({ protocolSlug: "alpha", date: (NOW - 2 * DAY) / 1000, tvl: 1_000_000 }),
    ], { now: NOW });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      protocolSlug: "alpha",
      kind: "tvl_move",
      severity: "critical",
      dedupeKey: `tvl:alpha:${(NOW - DAY) / 1000}`,
    });
    expect(alerts[0].title).toContain("rose 100.0%");
    expect(alerts[0].body).toContain("defillama:tvl-history");
    expect(alerts[0].body).toContain("Chain: all");
  });

  it("collapses intraday observations before comparing daily points", () => {
    const alerts = detectTvlMoves([
      point({ protocolSlug: "daily", date: (NOW - 2 * DAY) / 1000, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: (NOW - DAY) / 1000, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: (NOW - DAY) / 1000 + 3600, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: NOW / 1000 - 7200, tvl: 2_000_000 }),
      point({ protocolSlug: "daily", date: NOW / 1000, tvl: 1_000_000 }),
    ], { now: NOW });

    expect(alerts).toEqual([]);

    const moved = detectTvlMoves([
      point({ protocolSlug: "daily", date: (NOW - 2 * DAY) / 1000, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: (NOW - DAY) / 1000, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: NOW / 1000 - 7200, tvl: 1_000_000 }),
      point({ protocolSlug: "daily", date: NOW / 1000, tvl: 2_000_000 }),
    ], { now: NOW });

    expect(moved).toHaveLength(1);
    expect(moved[0].dedupeKey).toBe(`tvl:daily:${NOW / 1000}`);
    expect(moved[0].title).toContain("rose 100.0%");
  });

  it("skips unknown, zero-baseline, single-point, stale and chain-specific data", () => {
    const alerts = detectTvlMoves([
      point({ protocolSlug: "zero", date: (NOW - DAY) / 1000, tvl: 500 }),
      point({ protocolSlug: "zero", date: (NOW - 2 * DAY) / 1000, tvl: 0 }),
      point({ protocolSlug: "unknown", date: (NOW - DAY) / 1000, tvl: null }),
      point({ protocolSlug: "unknown", date: (NOW - 2 * DAY) / 1000, tvl: 1_000 }),
      point({ protocolSlug: "single", date: (NOW - DAY) / 1000, tvl: 2_000 }),
      point({ protocolSlug: "stale", date: (NOW - 40 * DAY) / 1000, tvl: 2_000 }),
      point({ protocolSlug: "stale", date: (NOW - 41 * DAY) / 1000, tvl: 1_000 }),
      point({ protocolSlug: "chain-only", date: (NOW - DAY) / 1000, chain: "Ethereum", tvl: 2_000 }),
      point({ protocolSlug: "chain-only", date: (NOW - 2 * DAY) / 1000, chain: "Ethereum", tvl: 1_000 }),
    ], { now: NOW });

    expect(alerts).toEqual([]);
  });

  it("uses a warning severity below the critical threshold", () => {
    const alerts = detectTvlMoves([
      point({ protocolSlug: "beta", date: (NOW - DAY) / 1000, tvl: 1_160_000 }),
      point({ protocolSlug: "beta", date: (NOW - 2 * DAY) / 1000, tvl: 1_000_000 }),
    ], { now: NOW, thresholdPct: 15, criticalPct: 30 });
    expect(alerts[0]?.severity).toBe("warning");
  });

  it("turns only incident and admin notes into deduplicated alerts", () => {
    const alerts = detectNoteAlerts([
      {
        id: "note-1", protocolSlug: "aave-v3", kind: "incident", title: null,
        body: "Public post-mortem published", source: "manual", sourceUrl: "https://example.test/incident", observedAt: NOW,
      },
      {
        id: "note-2", protocolSlug: "aave-v3", kind: "admin_change", title: "Guardian rotated",
        body: "New guardian announced", source: "manual", sourceUrl: null, observedAt: NOW - 1000,
      },
      {
        id: "note-3", protocolSlug: "aave-v3", kind: "note", title: "Routine note",
        body: "No alert", source: "manual", sourceUrl: null, observedAt: NOW,
      },
    ]);

    expect(alerts.map((alert) => alert.kind)).toEqual(["incident", "admin_change"]);
    expect(alerts[0].dedupeKey).toBe("note:note-1");
    expect(alerts[0].title).toBe("Manual incident note");
    expect(alerts[1].title).toBe("Guardian rotated");
  });

  it("validates manual alerts without filling blank fields", () => {
    expect(() => manualAlertSchema.parse({
      protocolSlug: "aave-v3", kind: "incident", title: "Incident", body: "  ",
    })).toThrow();

    const parsed = manualAlertSchema.parse({
      protocolSlug: "aave-v3", kind: "admin_change", title: "Role changed",
      body: "Verified in docs", sourceUrl: null,
    });
    expect(parsed.severity).toBe("warning");
    expect(parsed.sourceUrl).toBeNull();
  });
});
