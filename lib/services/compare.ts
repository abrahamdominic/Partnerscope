import { scoreProtocol } from "@/lib/services/shortlist";
import { loadScoreCandidates } from "@/lib/services/shortlist";
import type { PartnerProfile } from "@/lib/profiles";
import type { ScoreCandidate, ScoreResult } from "@/lib/services/scoring";

/** Scores a small, explicit set of protocols using the same engine as Discover. */
export async function buildComparison(
  slugs: string[],
  profile: PartnerProfile,
): Promise<{
  columns: Array<{ candidate: ScoreCandidate; score: ScoreResult }>;
  missingSlugs: string[];
}> {
  const unique = [...new Set(slugs.map((slug) => slug.trim()).filter(Boolean))].slice(0, 4);
  if (!unique.length) return { columns: [], missingSlugs: [] };

  const candidates = await loadScoreCandidates({ slugs: unique, limit: unique.length });
  const bySlug = new Map(candidates.map((candidate) => [candidate.slug, candidate]));
  const results = await Promise.all(unique.map((slug) => scoreProtocol(slug, profile)));
  const columns = unique.flatMap((slug) => {
    const candidate = bySlug.get(slug);
    const score = results.find((result) => result?.protocolSlug === slug);
    return candidate && score ? [{ candidate, score }] : [];
  });
  return {
    columns,
    missingSlugs: unique.filter((slug) => !columns.some((column) => column.candidate.slug === slug)),
  };
}
