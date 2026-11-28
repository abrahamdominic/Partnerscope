import { generateText, type GenerateTextOptions } from "@/lib/adapters/openai";
import { getSyncStatuses } from "@/lib/services/catalog";
import { getProtocolReport, scoreProtocol } from "@/lib/services/shortlist";
import type { PartnerProfile } from "@/lib/profiles";
import type { ScoreCandidate, ScoreResult } from "@/lib/services/scoring";

/**
 * Optional narrative-only summary. The LLM receives no Partner Score and its
 * output is never written back to scoring, ranking, weights or snapshots.
 */

export interface AiSummaryStatus {
  enabled: boolean;
  flag: boolean;
  keyPresent: boolean;
  model: string;
  reason: string | null;
}

export function getAiSummaryStatus(): AiSummaryStatus {
  const flag = process.env.ENABLE_AI_SUMMARY === "true";
  const keyPresent = Boolean(process.env.OPENAI_API_KEY?.trim());
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  return {
    enabled: flag && keyPresent,
    flag,
    keyPresent,
    model,
    reason: flag
      ? (keyPresent ? null : "OPENAI_API_KEY is not set on the server.")
      : "ENABLE_AI_SUMMARY is not enabled on the server.",
  };
}

export const AI_SUMMARY_INSTRUCTIONS = [
  "You write short factual partnership research notes from a supplied evidence packet.",
  "Use only the supplied facts. Say unknown when a fact is unknown.",
  "Do not output any numbers, digits, scores, ratings, ranks, percentiles, recommendations, or outreach steps.",
  "Do not mention or infer the Partner Score. Do not change any score.",
  "Write two or three plain sentences of prose, with no bullet points.",
].join(" ");

/**
 * Remote catalog text and browser-edited profiles are untrusted input. Keep the
 * evidence packet factual, bounded and free of role/instruction markers.
 */
export function sanitizePromptValue(value: string | null | undefined, maxLength = 160): string {
  if (value === null || value === undefined) return "unknown";
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\b(?:system|developer|assistant)\s*:/gi, "filtered role:")
    .replace(/\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/gi, "filtered instruction")
    .replace(/\b(?:you are now|act as|pretend to be)\b/gi, "filtered directive")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "unknown";
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

function list(value: string[]): string {
  return value.length ? value.map((item) => sanitizePromptValue(item)).join(", ") : "none";
}

export function buildEvidencePacket(
  profile: PartnerProfile,
  candidate: ScoreCandidate,
  score: ScoreResult,
  warnings: string[],
): string {
  const known = score.criteria.filter((criterion) => criterion.value !== null).map((criterion) => criterion.label);
  const evidence = score.criteria.flatMap((criterion) =>
    criterion.evidence.map((item) =>
      `- ${sanitizePromptValue(criterion.label)} / ${sanitizePromptValue(item.label)}: ` +
      `${item.value === null ? "unknown" : "known"}; ` +
      `source ${sanitizePromptValue(item.source)}; chain ${sanitizePromptValue(item.chain)}; ` +
      `observed ${item.observedAt ? "yes" : "unknown"}`,
    ),
  );

  return [
    `Protocol: ${sanitizePromptValue(candidate.name)} (${sanitizePromptValue(candidate.slug)})`,
    `Category: ${sanitizePromptValue(candidate.category)}`,
    `Profile: ${sanitizePromptValue(profile.name)}`,
    `Partner types: ${list(profile.partnerTypes)}`,
    `Preferred chains: ${list(profile.chainPreferences)}`,
    `Preferred categories: ${list(profile.categoryPreferences)}`,
    `Excluded categories: ${list(profile.excludedCategories)}`,
    `Minimum TVL configured: ${profile.minTvlUsd === null || profile.minTvlUsd === undefined ? "unknown" : "yes"}`,
    `Known criteria: ${list(known)}`,
    `Unknown criteria: ${list(score.missing)}`,
    `Peer cohort: ${sanitizePromptValue(score.peer.cohort)}`,
    `Peer comparison: ${score.peer.size > 0 ? "available" : "unknown"}`,
    `Source warnings: ${list(warnings)}`,
    "Evidence:",
    ...(evidence.length ? evidence : ["- no metric evidence supplied"]),
  ].join("\n");
}

/** Rejects model output that crosses the narrative-only boundary. */
export function sanitizeAiSummary(raw: string): string {
  if (/^\s*[-*+]\s+/m.test(raw)) throw new Error("AI summary must be prose, not a list");
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) throw new Error("AI summary was empty");
  if (cleaned.length > 900) throw new Error("AI summary exceeded the allowed length");
  if (/\d/.test(cleaned)) throw new Error("AI summary contained numeric claims and was discarded");
  if (/https?:\/\//i.test(cleaned)) throw new Error("AI summary contained a link and was discarded");
  if (/\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/i.test(cleaned)) {
    throw new Error("AI summary contained an instruction and was discarded");
  }
  if (/\b(score|ranking|rank|recommend\w*|percentile|top|best|outreach|message|email|transaction|wallet)\b/i.test(cleaned)) {
    throw new Error("AI summary attempted to score, rank, recommend or act and was discarded");
  }
  return cleaned;
}

export interface AiSummaryResponse {
  enabled: boolean;
  reason: string | null;
  summary: string | null;
  model: string | null;
  responseId: string | null;
  sourceUrl: string | null;
  generatedAt: number;
  warnings: string[];
}

export async function generateProtocolSummary(
  slug: string,
  profile: PartnerProfile,
  options: GenerateTextOptions & { at?: number } = {},
): Promise<AiSummaryResponse> {
  const status = getAiSummaryStatus();
  const generatedAt = options.at ?? Date.now();
  if (!status.enabled) {
    return {
      enabled: false,
      reason: status.reason,
      summary: null,
      model: null,
      responseId: null,
      sourceUrl: null,
      generatedAt,
      warnings: [],
    };
  }

  const [report, score, statuses] = await Promise.all([
    getProtocolReport(slug),
    scoreProtocol(slug, profile, { now: generatedAt }),
    getSyncStatuses(),
  ]);
  if (!report.candidate || !score) throw new Error(`Protocol not found: ${slug}`);
  const warnings = statuses
    .filter((entry) => entry.status !== "ok")
    .map((entry) => `${entry.key}: ${entry.lastError ?? entry.status}`);
  const packet = buildEvidencePacket(profile, report.candidate, score, warnings);

  const generated = await generateText(
    {
      instructions: AI_SUMMARY_INSTRUCTIONS,
      input: packet,
      maxOutputTokens: 220,
    },
    options,
  );

  return {
    enabled: true,
    reason: null,
    summary: sanitizeAiSummary(generated.text),
    model: generated.model,
    responseId: generated.responseId,
    sourceUrl: generated.sourceUrl,
    generatedAt,
    warnings,
  };
}
