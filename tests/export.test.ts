import { describe, expect, it } from "vitest";
import { briefMarkdown, csvCell, pipelineCsv, shortlistCsv } from "@/lib/services/export";
import { loadSeedProfile } from "@/lib/profiles/seed";
import { scoreCandidates, type ScoreCandidate } from "@/lib/services/scoring";
import type { PipelineLeadView } from "@/lib/pipeline-types";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const profile = loadSeedProfile();

function entry(slug: string, tvl: number | null) {
  const candidate: ScoreCandidate = {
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
    sourceUrl: null,
    observedAt: NOW,
    metrics: [],
  };
  const score = scoreCandidates([candidate], profile, { now: NOW })[0];
  return { candidate, score };
}

describe("export serializers", () => {
  it("escapes CSV cells and blocks spreadsheet formulas", () => {
    expect(csvCell(null)).toBe("unknown");
    expect(csvCell(undefined)).toBe("unknown");
    expect(csvCell('a,b"c')).toBe('"a,b""c"');
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("-not-a-number")).toBe("'-not-a-number");
    expect(csvCell(0)).toBe("0");
    expect(csvCell(-2.5)).toBe("-2.5");
  });

  it("writes unknown for null metrics and preserves numeric zeros", () => {
    const csv = shortlistCsv([entry("known", 0), entry("missing", null)], NOW);
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(",0,");
    expect(lines[2]).toContain("unknown");
    expect(lines[0]).toContain("partner_score");
    expect(lines[2]).not.toContain(",0,change_7d_pct");
  });

  it("serializes leads without losing nulls", () => {
    const lead: PipelineLeadView = {
      id: "lead-1",
      protocolSlug: "aave-v3",
      name: "Aave",
      category: "Lending",
      tvl: null,
      status: "shortlisted",
      nextStep: null,
      owner: null,
      noteCount: 0,
      createdAt: NOW,
      updatedAt: NOW,
      score: null,
      scoreProfileId: null,
    };
    const csv = pipelineCsv([lead]).trim().split("\n");
    expect(csv[1]).toContain("unknown");
    expect(csv[1]).toContain("shortlisted");
    expect(csv[0]).toContain("note_count");
  });

  it("includes warnings and unknown criteria in the markdown brief", () => {
    const markdown = briefMarkdown(
      [entry("sparse", null)],
      { id: profile.id, name: profile.name },
      NOW,
      ["catalog:protocols: degraded"],
    );
    expect(markdown).toContain("## Source warnings");
    expect(markdown).toContain("catalog:protocols: degraded");
    expect(markdown).toContain("TVL: unknown");
    expect(markdown).toContain("Shared-user overlap has no configured source");
  });
});
