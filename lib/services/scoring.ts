import { CRITERIA_KEYS, type PartnerProfile } from "@/lib/profiles";
import { suppliedMethodologyUrl } from "@/lib/services/data-rules";
import { formatNumber, formatPercent, formatUsd } from "@/lib/utils";

/**
 * Deterministic, explainable Partner Score. Every input must arrive as an
 * observation with provenance; missing observations produce a null sub-score
 * and are excluded from the weighted total instead of becoming zero.
 */

export interface Observation {
  kind: string;
  value: number | null;
  valueText: string | null;
  unit: string | null;
  chain: string;
  chainId: number | null;
  blockNumber: number | null;
  window: string | null;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
}

export interface ScoreCandidate {
  slug: string;
  name: string;
  category: string | null;
  protocolType: string | null;
  description: string | null;
  url: string | null;
  /** DefiLlama icon CDN URL; null means no sourced logo, never an invented one. */
  logo?: string | null;
  chains: string[] | null;
  tvl: number | null;
  change7d: number | null;
  audits: string | null;
  auditLinks: string[] | null;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
  metrics: Observation[];
}

export interface Evidence {
  key: string;
  label: string;
  value: number | null;
  display: string;
  source: string;
  sourceUrl: string | null;
  observedAt: number | null;
  chain: string;
  blockNumber: number | null;
  note?: string;
}

export interface SubScore {
  key: string;
  label: string;
  value: number | null;
  weight: number;
  appliedWeight: number;
  reason: string;
  evidence: Evidence[];
}

export interface PeerMetric {
  rank: number | null;
  of: number;
  percentile: number | null;
}

export interface PeerComparison {
  cohort: string;
  size: number;
  tvl: PeerMetric;
  fees24h: PeerMetric;
  volume24h: PeerMetric;
}

export interface ScoreResult {
  protocolSlug: string;
  profileId: string;
  score: number | null;
  confidence: number;
  confidenceLabel: "low" | "medium" | "high";
  coverage: number;
  evidenceFactor: number;
  criteria: SubScore[];
  peer: PeerComparison;
  missing: string[];
  excluded: boolean;
  reason: string;
  computedAt: number;
}

type NamedPart = {
  key: string;
  label: string;
  value: number | null;
  display: string;
  source: string;
  sourceUrl: string | null;
  observedAt: number | null;
  chain?: string;
  blockNumber?: number | null;
  note?: string;
};

const DAY_MS = 86_400_000;

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function logRatio(value: number, full: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp(Math.log10(1 + value) / Math.log10(1 + full));
}

function linearRatio(value: number, full: number): number {
  return clamp(value / full);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function findObservation(candidate: ScoreCandidate, kind: string, chain = "all"): Observation | undefined {
  return candidate.metrics.find((metric) => metric.kind === kind && metric.chain === chain);
}

function observationValue(candidate: ScoreCandidate, kind: string, chain = "all"): number | null {
  return findObservation(candidate, kind, chain)?.value ?? null;
}

function rowEvidence(candidate: ScoreCandidate, key: string, label: string, value: number | null, display: string): Evidence {
  return {
    key,
    label,
    value,
    display,
    source: candidate.source,
    sourceUrl: candidate.sourceUrl,
    observedAt: candidate.observedAt,
    chain: "all",
    blockNumber: null,
  };
}

function observationEvidence(candidate: ScoreCandidate, key: string, label: string, kind: string): Evidence {
  const observation = findObservation(candidate, kind);
  return {
    key,
    label,
    value: observation?.value ?? null,
    display: observation
      ? observation.value !== null
        ? formatNumber(observation.value, 2)
        : observation.valueText ?? "unknown"
      : "unknown",
    source: observation?.source ?? "none",
    sourceUrl: observation?.sourceUrl ?? null,
    observedAt: observation?.observedAt ?? null,
    chain: observation?.chain ?? "all",
    blockNumber: observation?.blockNumber ?? null,
  };
}

function evidenceFromPart(part: NamedPart, normalized: number | null): Evidence {
  return {
    key: part.key,
    label: part.label,
    value: part.value,
    display: part.display,
    source: part.source,
    sourceUrl: part.sourceUrl,
    observedAt: part.observedAt,
    chain: part.chain ?? "all",
    blockNumber: part.blockNumber ?? null,
    note: [part.note, normalized === null ? "Missing from source; excluded from the weighted average." : undefined]
      .filter(Boolean)
      .join(" ") || undefined,
  };
}

function buildSubScore(
  key: string,
  label: string,
  weight: number,
  parts: Array<NamedPart & { normalized: number | null; partWeight: number }>,
  reason: string,
): SubScore {
  const available = parts.filter((part) => part.normalized !== null && part.value !== null);
  const totalWeight = available.reduce((sum, part) => sum + part.partWeight, 0);
  const value = available.length
    ? round(available.reduce((sum, part) => sum + (part.normalized ?? 0) * part.partWeight, 0) / totalWeight)
    : null;
  return {
    key,
    label,
    value,
    weight,
    appliedWeight: 0,
    reason: available.length
      ? `${reason} ${parts.length - available.length} missing component(s) excluded.`
      : `No usable evidence for ${label.toLowerCase()}.`,
    evidence: parts.map((part) => evidenceFromPart(part, part.normalized)),
  };
}

function traction(candidate: ScoreCandidate, profile: PartnerProfile): SubScore {
  const tvl = findObservation(candidate, "tvl")?.value ?? candidate.tvl;
  const fees = observationValue(candidate, "fees_24h");
  const volume = observationValue(candidate, "dex_volume_24h");
  return buildSubScore(
    "traction",
    "Traction",
    profile.weights.traction,
    [
      {
        key: "tvl",
        label: "Total value locked",
        value: tvl,
        display: formatUsd(tvl),
        source: candidate.source,
        sourceUrl: candidate.sourceUrl,
        observedAt: candidate.observedAt,
        normalized: tvl === null ? null : logRatio(tvl, profile.thresholds.tvlFullUsd),
        partWeight: 0.4,
      },
      {
        ...observationEvidence(candidate, "fees_24h", "Fees (24h)", "fees_24h"),
        normalized: fees === null ? null : logRatio(fees, profile.thresholds.feesFullUsd),
        partWeight: 0.35,
      },
      {
        ...observationEvidence(candidate, "dex_volume_24h", "DEX volume (24h)", "dex_volume_24h"),
        normalized: volume === null ? null : logRatio(volume, profile.thresholds.volumeFullUsd),
        partWeight: 0.25,
      },
    ],
    "Size and revenue are scaled logarithmically against profile thresholds.",
  );
}

function activity(candidate: ScoreCandidate, profile: PartnerProfile): SubScore {
  const feeChange = observationValue(candidate, "fees_change_7d");
  const volumeChange = observationValue(candidate, "dex_volume_change_7d");
  const normalize = (value: number | null) => (value === null ? null : clamp(0.5 + value / 100));
  return buildSubScore(
    "activity",
    "Activity trend",
    profile.weights.activity,
    [
      {
        ...observationEvidence(candidate, "fees_change_7d", "Fees 24h vs 7d ago", "fees_change_7d"),
        normalized: normalize(feeChange),
        partWeight: 0.5,
      },
      {
        ...observationEvidence(candidate, "dex_volume_change_7d", "Volume 24h vs 7d ago", "dex_volume_change_7d"),
        normalized: normalize(volumeChange),
        partWeight: 0.5,
      },
    ],
    "A 7-day change of +50% maps to full credit, -50% to zero, 0% to the midpoint.",
  );
}

function reachability(candidate: ScoreCandidate, profile: PartnerProfile, now: number): SubScore {
  const repo = findObservation(candidate, "github_repo")?.valueText ?? null;
  const commits = observationValue(candidate, "github_weekly_commits_52w");
  const activeWeeks = observationValue(candidate, "github_active_weeks_52w");
  const stars = observationValue(candidate, "github_stars");
  const pushedAtText = findObservation(candidate, "github_pushed_at")?.valueText ?? null;
  const pushedAt = pushedAtText && pushedAtText !== "unknown" ? Date.parse(pushedAtText) : Number.NaN;
  const ageDays = Number.isFinite(pushedAt) ? Math.max(0, (now - pushedAt) / DAY_MS) : null;
  const archivedText = findObservation(candidate, "github_archived")?.valueText ?? null;
  const archived = archivedText === "true";
  const freshness = ageDays === null ? null : clamp(1 - ageDays / profile.thresholds.freshnessMaxDays);

  const subScore = buildSubScore(
    "reachability",
    "Developer reachability",
    profile.weights.reachability,
    [
      {
        ...observationEvidence(candidate, "github_weekly_commits_52w", "Commits in 52 weeks", "github_weekly_commits_52w"),
        normalized: commits === null ? null : logRatio(commits, profile.thresholds.weeklyCommitsFull),
        partWeight: 0.35,
      },
      {
        ...observationEvidence(candidate, "github_active_weeks_52w", "Active weeks in 52 weeks", "github_active_weeks_52w"),
        normalized: activeWeeks === null ? null : linearRatio(activeWeeks, profile.thresholds.activeWeeksFull),
        partWeight: 0.25,
      },
      {
        ...observationEvidence(candidate, "github_stars", "Stars", "github_stars"),
        normalized: stars === null ? null : logRatio(stars, profile.thresholds.starsFull),
        partWeight: 0.2,
      },
      {
        key: "github_pushed_at",
        label: "Last repository push",
        value: ageDays,
        display: pushedAtText ?? "unknown",
        source: findObservation(candidate, "github_pushed_at")?.source ?? "none",
        sourceUrl: findObservation(candidate, "github_pushed_at")?.sourceUrl ?? null,
        observedAt: findObservation(candidate, "github_pushed_at")?.observedAt ?? null,
        normalized: freshness,
        partWeight: 0.2,
        note: ageDays === null ? undefined : `${Math.round(ageDays)} day(s) ago.`,
      },
    ],
    "GitHub activity is scaled against profile thresholds and decays to zero at the freshness limit.",
  );

  if (archived && subScore.value !== null) {
    subScore.value = round(subScore.value * 0.25);
    subScore.evidence.push({
      key: "github_archived",
      label: "Archived repository",
      value: null,
      display: "true",
      source: findObservation(candidate, "github_archived")?.source ?? "github",
      sourceUrl: findObservation(candidate, "github_archived")?.sourceUrl ?? null,
      observedAt: findObservation(candidate, "github_archived")?.observedAt ?? null,
      chain: "all",
      blockNumber: null,
      note: "Archived repositories receive a 75% penalty.",
    });
    subScore.reason += " Archived repository penalty applied.";
  }
  if (!repo) {
    subScore.evidence.unshift({
      key: "github_repo",
      label: "Repository",
      value: null,
      display: "unknown",
      source: "none",
      sourceUrl: null,
      observedAt: null,
      chain: "all",
      blockNumber: null,
      note: "No parseable GitHub repository from the catalog.",
    });
  }
  return subScore;
}

function chainFit(candidate: ScoreCandidate, profile: PartnerProfile): SubScore {
  const preferences = profile.chainPreferences;
  const chains = candidate.chains;
  const parts: Array<NamedPart & { normalized: number | null; partWeight: number }> = preferences.map((chain) => {
    const match = chains?.some((value) => value.toLowerCase() === chain.toLowerCase()) ?? false;
    const chainMetric = observationValue(candidate, "tvl", chain);
    return {
      key: `chain:${chain}`,
      label: chain,
      value: chains === null ? null : match ? 1 : 0,
      display: chains === null ? "unknown" : match ? "present" : "absent",
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
      normalized: chains === null ? null : match ? 1 : 0,
      partWeight: 1,
      note: chainMetric !== null ? `Chain TVL: ${formatUsd(chainMetric)}.` : undefined,
    };
  });
  if (!parts.length) {
    return buildSubScore("chainFit", "Chain fit", profile.weights.chainFit, [], "No chain preferences configured.");
  }
  return buildSubScore(
    "chainFit",
    "Chain fit",
    profile.weights.chainFit,
    parts,
    "Each preferred chain present in the catalog contributes equal credit.",
  );
}

function transparency(candidate: ScoreCandidate, profile: PartnerProfile): SubScore {
  const audits = candidate.audits;
  const auditLinks = candidate.auditLinks;
  const parts: Array<NamedPart & { normalized: number | null; partWeight: number }> = [];
  if (audits !== null) {
    parts.push({
      key: "audits",
      label: "Audits reported",
      value: audits === "" || audits === "0" ? 0 : 1,
      display: audits || "none reported",
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
      normalized: audits === "" || audits === "0" ? 0 : 1,
      partWeight: 0.35,
    });
  }
  if (auditLinks !== null) {
    parts.push({
      key: "audit_links",
      label: "Audit links",
      value: auditLinks.length > 0 ? 1 : 0,
      display: `${auditLinks.length} link(s)`,
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
      normalized: auditLinks.length > 0 ? 1 : 0,
      partWeight: 0.25,
    });
  }
  if (candidate.description) {
    parts.push({
      key: "description",
      label: "Description supplied",
      value: 1,
      display: "present",
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
      normalized: 1,
      partWeight: 0.15,
    });
  }
  if (candidate.url) {
    parts.push({
      key: "url",
      label: "Website supplied",
      value: 1,
      display: candidate.url,
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
      normalized: 1,
      partWeight: 0.1,
    });
  }
  const methodologyObservation = findObservation(candidate, "methodology_url");
  const methodology = suppliedMethodologyUrl(methodologyObservation?.valueText);
  if (methodology) {
    parts.push({
      key: "methodology",
      label: "Methodology supplied",
      value: 1,
      display: methodology,
      source: methodologyObservation?.source ?? candidate.source,
      sourceUrl: methodology,
      observedAt: methodologyObservation?.observedAt ?? candidate.observedAt,
      normalized: 1,
      partWeight: 0.15,
    });
  }
  return buildSubScore(
    "transparency",
    "Transparency",
    profile.weights.transparency,
    parts,
    "Only fields the source actually reports contribute evidence.",
  );
}

function profileFit(candidate: ScoreCandidate, profile: PartnerProfile): SubScore {
  const parts: Array<NamedPart & { normalized: number | null; partWeight: number }> = [];
  if (profile.categoryPreferences.length) {
    const matched = profile.categoryPreferences.some(
      (category) => category.toLowerCase() === candidate.category?.toLowerCase(),
    );
    parts.push({
      key: "category_preference",
      label: "Preferred category",
      value: candidate.category === null ? null : matched ? 1 : 0,
      display: candidate.category ?? "unknown",
      source: "profile",
      sourceUrl: null,
      observedAt: null,
      normalized: candidate.category === null ? null : matched ? 1 : 0,
      partWeight: 0.5,
      note: matched ? "Matched a configured category preference." : undefined,
    });
  }
  if (profile.partnerTypeRules.length) {
    const matchedRules = profile.partnerTypeRules.filter((rule) => {
      const protocolTypeOk = !rule.protocolType || rule.protocolType.toLowerCase() === candidate.protocolType?.toLowerCase();
      const categoryOk = !rule.category || rule.category.toLowerCase() === candidate.category?.toLowerCase();
      return protocolTypeOk && categoryOk;
    });
    parts.push({
      key: "partner_type_rules",
      label: "Partner type rules",
      value: matchedRules.length ? 1 : 0,
      display: matchedRules.length ? matchedRules.map((rule) => rule.type).join(", ") : "no configured match",
      source: "profile",
      sourceUrl: null,
      observedAt: null,
      normalized: matchedRules.length ? 1 : 0,
      partWeight: 0.5,
      note: matchedRules.length ? "Matched configured partner type rule(s)." : undefined,
    });
  }
  return buildSubScore(
    "profileFit",
    "Profile fit",
    profile.weights.profileFit,
    parts,
    "Matches are read only from the editable profile config.",
  );
}

function peerMetric(values: Array<number | null>, own: number | null): PeerMetric {
  const known = values
    .filter((value): value is number => value !== null && Number.isFinite(value))
    .sort((a, b) => a - b);
  if (own === null || !known.length) return { rank: null, of: known.length, percentile: null };
  const less = known.filter((value) => value < own).length;
  const equal = known.filter((value) => value === own).length;
  const rank = less + Math.max(1, Math.ceil(equal / 2));
  return {
    rank,
    of: known.length,
    percentile: round((rank / known.length) * 100),
  };
}

export function buildPeerIndex(candidates: ScoreCandidate[]): Map<string, PeerComparison> {
  const groups = new Map<string, ScoreCandidate[]>();
  for (const candidate of candidates) {
    const key = candidate.category ?? "unknown";
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }
  const index = new Map<string, PeerComparison>();
  for (const candidate of candidates) {
    const categoryGroup = groups.get(candidate.category ?? "unknown") ?? [];
    const cohort = categoryGroup.length >= 3 ? (candidate.category ?? "unknown") : "all candidates";
    const peers = cohort === "all candidates" ? candidates : categoryGroup;
    index.set(candidate.slug, {
      cohort,
      size: peers.length,
      tvl: peerMetric(peers.map((peer) => peer.tvl), candidate.tvl),
      fees24h: peerMetric(peers.map((peer) => observationValue(peer, "fees_24h")), observationValue(candidate, "fees_24h")),
      volume24h: peerMetric(peers.map((peer) => observationValue(peer, "dex_volume_24h")), observationValue(candidate, "dex_volume_24h")),
    });
  }
  return index;
}

function noPeer(cohort = "all candidates"): PeerComparison {
  const empty = { rank: null, of: 0, percentile: null };
  return { cohort, size: 0, tvl: empty, fees24h: empty, volume24h: empty };
}

export function scoreCandidate(
  candidate: ScoreCandidate,
  profile: PartnerProfile,
  peer: PeerComparison = noPeer(),
  options: { now?: number } = {},
): ScoreResult {
  const now = options.now ?? Date.now();
  const excluded = profile.excludedCategories.some(
    (category) => category.toLowerCase() === candidate.category?.toLowerCase(),
  );
  const criteria = [
    traction(candidate, profile),
    activity(candidate, profile),
    reachability(candidate, profile, now),
    chainFit(candidate, profile),
    transparency(candidate, profile),
    profileFit(candidate, profile),
  ];
  const available = criteria.filter((criterion) => criterion.value !== null);
  const totalWeight = available.reduce((sum, criterion) => sum + criterion.weight, 0);
  const coverage = available.length / CRITERIA_KEYS.length;
  // Unknown criteria are never assigned a zero. Instead the weighted average of
  // known criteria is discounted so missing evidence cannot manufacture a perfect score.
  const evidenceFactor = round(0.5 + 0.5 * coverage);
  for (const criterion of criteria) {
    criterion.appliedWeight = criterion.value === null || totalWeight === 0 ? 0 : round(criterion.weight / totalWeight);
  }
  const weightedAverage = totalWeight
    ? available.reduce((sum, criterion) => sum + (criterion.value ?? 0) * criterion.weight, 0) / totalWeight
    : 0;
  const score = excluded || !available.length || totalWeight === 0
    ? null
    : round(weightedAverage * evidenceFactor);

  const evidence = criteria.flatMap((criterion) => criterion.evidence);
  const timestamps = evidence.map((item) => item.observedAt).filter((value): value is number => value !== null && value > 0);
  const oldestAgeDays = timestamps.length
    ? Math.max(...timestamps.map((timestamp) => Math.max(0, now - timestamp) / DAY_MS))
    : profile.thresholds.freshnessMaxDays;
  const freshness = clamp(1 - oldestAgeDays / profile.thresholds.freshnessMaxDays);
  const sourceCount = new Set(evidence.map((item) => item.source).filter((source) => source !== "none" && source !== "profile")).size;
  const confidence = round(0.5 * coverage + 0.3 * freshness + 0.2 * clamp(sourceCount / 3));
  const confidenceLabel = confidence >= 0.75 ? "high" : confidence >= 0.45 ? "medium" : "low";
  const missing = criteria.filter((criterion) => criterion.value === null).map((criterion) => criterion.key);

  return {
    protocolSlug: candidate.slug,
    profileId: profile.id,
    score,
    confidence,
    confidenceLabel,
    coverage: round(coverage),
    evidenceFactor,
    criteria,
    peer,
    missing,
    excluded,
    reason: excluded
      ? `Excluded by profile category rule (${candidate.category ?? "unknown"}).`
      : score === null
        ? "No usable evidence for this profile. Unknown values were not converted to zero."
        : `Scored from ${available.length} of ${CRITERIA_KEYS.length} criteria; unknown criteria were excluded, remaining weights renormalized, and a ${Math.round(evidenceFactor * 100)}% evidence-factor applied.`,
    computedAt: now,
  };
}

export function scoreCandidates(
  candidates: ScoreCandidate[],
  profile: PartnerProfile,
  options: { now?: number } = {},
): ScoreResult[] {
  const peers = buildPeerIndex(candidates);
  return candidates.map((candidate) => scoreCandidate(candidate, profile, peers.get(candidate.slug) ?? noPeer(), options));
}
