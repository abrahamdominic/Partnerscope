import type { ScoreCandidate, ScoreResult } from "@/lib/services/scoring";
import type { PipelineLeadView } from "@/lib/pipeline-types";
import { UNKNOWN, formatUsd } from "@/lib/utils";

/**
 * Deterministic, client-side serializers. Null stays "unknown" in CSV and
 * Markdown, and stays null in JSON. No blank-as-zero conversions are made.
 */

export interface ExportEntry {
  candidate: ScoreCandidate;
  score: ScoreResult;
}

const CSV_COLUMNS = [
  "rank",
  "slug",
  "name",
  "category",
  "chains",
  "tvl_usd",
  "change_7d_pct",
  "fees_24h_usd",
  "volume_24h_usd",
  "partner_score",
  "confidence",
  "coverage_pct",
  "evidence_factor_pct",
  "unknown_criteria",
  "profile_id",
  "peer_cohort",
  "peer_size",
  "tvl_percentile",
  "fees_percentile",
  "volume_percentile",
  ...["traction", "activity", "reachability", "chainFit", "transparency", "profileFit"].map(
    (key) => `criterion_${key}_pct`,
  ),
  "source_url",
  "generated_at",
] as const;

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return UNKNOWN;
  if (typeof value === "number") {
    // Numbers stay numeric so negative metrics are not silently text.
    return Number.isFinite(value) ? String(value) : UNKNOWN;
  }
  // Prevent spreadsheet formula execution from user-supplied manual input.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(csvCell).join(",");
}

function metric(entry: ExportEntry, kind: string): number | null {
  return entry.candidate.metrics.find((item) => item.kind === kind && item.chain === "all")?.value ?? null;
}

function percent(value: number | null | undefined, decimals = 0): string | null {
  return value === null || value === undefined || !Number.isFinite(value) ? null : `${(value * 100).toFixed(decimals)}`;
}

export function shortlistCsv(entries: ExportEntry[], generatedAt: number): string {
  const lines = [csvRow([...CSV_COLUMNS])];
  entries.forEach((entry, index) => {
    const { candidate, score } = entry;
    const criteria = new Map(score.criteria.map((criterion) => [criterion.key, criterion.value]));
    lines.push(csvRow([
      index + 1,
      candidate.slug,
      candidate.name,
      candidate.category,
      candidate.chains?.join(" | ") ?? null,
      candidate.tvl,
      candidate.change7d,
      metric(entry, "fees_24h"),
      metric(entry, "dex_volume_24h"),
      score.score,
      score.confidenceLabel,
      percent(score.coverage),
      percent(score.evidenceFactor),
      score.missing.join(" | ") || null,
      score.profileId,
      score.peer.cohort,
      score.peer.size,
      score.peer.tvl.percentile,
      score.peer.fees24h.percentile,
      score.peer.volume24h.percentile,
      ...["traction", "activity", "reachability", "chainFit", "transparency", "profileFit"].map((key) =>
        percent(criteria.get(key) ?? null),
      ),
      candidate.sourceUrl,
      generatedAt,
    ]));
  });
  return `${lines.join("\n")}\n`;
}

export function pipelineCsv(leads: PipelineLeadView[]): string {
  const lines = [csvRow([
    "id", "slug", "name", "category", "tvl_usd", "status", "next_step", "owner",
    "note_count", "score", "score_profile_id", "created_at", "updated_at",
  ])];
  for (const lead of leads) {
    lines.push(csvRow([
      lead.id,
      lead.protocolSlug,
      lead.name,
      lead.category,
      lead.tvl,
      lead.status,
      lead.nextStep,
      lead.owner,
      lead.noteCount,
      lead.score,
      lead.scoreProfileId,
      lead.createdAt,
      lead.updatedAt,
    ]));
  }
  return `${lines.join("\n")}\n`;
}

export function briefMarkdown(
  entries: ExportEntry[],
  profile: { id: string; name: string },
  generatedAt: number,
  warnings: string[] = [],
  limit = 10,
): string {
  const lines = [
    `# PartnerScope brief — ${profile.name}`,
    "",
    `- Profile: \`${profile.id}\``,
    `- Generated: ${new Date(generatedAt).toISOString()}`,
    `- Candidates in shortlist: ${entries.length}`,
    "",
  ];
  if (warnings.length) {
    lines.push("## Source warnings", "", ...warnings.map((warning) => `- ${warning}`), "");
  }
  lines.push("## Ranked candidates", "");
  if (!entries.length) {
    lines.push("_No candidates matched the active profile and filters._", "");
  }
  entries.slice(0, limit).forEach((entry, index) => {
    const { candidate, score } = entry;
    lines.push(
      `### ${index + 1}. ${candidate.name} (\`${candidate.slug}\`)`,
      "",
      `- Partner Score: ${score.score === null ? UNKNOWN : score.score.toFixed(1)}/100 (${score.confidenceLabel} confidence)`,
      `- Category: ${candidate.category ?? UNKNOWN}`,
      `- TVL: ${formatUsd(candidate.tvl)}`,
      `- Evidence coverage: ${percent(score.coverage) ?? UNKNOWN}%`,
      `- Unknown criteria: ${score.missing.join(", ") || "none"}`,
      `- Source: ${candidate.source}${candidate.sourceUrl ? ` (${candidate.sourceUrl})` : ""}`,
      "",
    );
  });
  lines.push(
    "## Method",
    "",
    "Scores are deterministic for the active profile and observed data. Unknown criteria are excluded from the weighted average; they are never treated as zero. Shared-user overlap has no configured source and is unknown.",
    "",
  );
  return lines.join("\n");
}
