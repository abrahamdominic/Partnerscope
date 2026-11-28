import type { ScoreCandidate, ScoreResult } from "@/lib/services/scoring";
import { formatNumber, formatPercent, formatUsd, UNKNOWN } from "@/lib/utils";

/**
 * Pure projection of scored candidates into a side-by-side table. Unknown
 * values are never coerced to zero, and a "best" marker is only emitted when
 * at least two comparable values are known.
 */

export interface CompareColumn {
  candidate: ScoreCandidate;
  score: ScoreResult;
}

export interface CompareCell {
  text: string;
  known: boolean;
  best: boolean;
}

export interface CompareRow {
  key: string;
  label: string;
  cells: CompareCell[];
  note?: string;
}

function metricValue(candidate: ScoreCandidate, kind: string): number | null {
  return candidate.metrics.find((item) => item.kind === kind && item.chain === "all")?.value ?? null;
}

function asCells(
  columns: CompareColumn[],
  read: (column: CompareColumn) => number | null | undefined,
  format: (value: number) => string,
  direction: "high" | "low" | "none" = "none",
): CompareCell[] {
  const values = columns.map(read);
  const known = values.filter((value): value is number => value !== null && value !== undefined && Number.isFinite(value));
  let bestValue: number | null = null;
  if (known.length >= 2 && direction !== "none") {
    bestValue = direction === "high" ? Math.max(...known) : Math.min(...known);
  }
  return values.map((value) => {
    const usable = value !== null && value !== undefined && Number.isFinite(value);
    return {
      text: usable ? format(value as number) : UNKNOWN,
      known: usable,
      best: usable && bestValue !== null && value === bestValue,
    };
  });
}

function textCells(columns: CompareColumn[], read: (column: CompareColumn) => string | null): CompareCell[] {
  return columns.map((column) => {
    const value = read(column);
    return { text: value && value.length ? value : UNKNOWN, known: Boolean(value && value.length), best: false };
  });
}

function criterionCells(columns: CompareColumn[], key: string): CompareCell[] {
  return columns.map((column) => {
    const value = column.score.criteria.find((criterion) => criterion.key === key)?.value ?? null;
    const known = value !== null && Number.isFinite(value);
    return {
      text: known ? `${(value * 100).toFixed(0)}%` : UNKNOWN,
      known,
      best: false,
    };
  });
}

export function buildCompareRows(columns: CompareColumn[]): CompareRow[] {
  const rows: CompareRow[] = [
    {
      key: "score",
      label: "Partner Score",
      cells: asCells(columns, (column) => column.score.score, (value) => value.toFixed(1), "high"),
      note: "Computed with the active profile; peer cohorts are category-based when possible.",
    },
    {
      key: "confidence",
      label: "Confidence",
      cells: textCells(columns, (column) => column.score.confidenceLabel),
    },
    {
      key: "coverage",
      label: "Evidence coverage",
      cells: asCells(columns, (column) => column.score.coverage, (value) => `${(value * 100).toFixed(0)}%`, "high"),
    },
    {
      key: "missing",
      label: "Unknown criteria",
      cells: asCells(columns, (column) => column.score.missing.length, (value) => formatNumber(value), "low"),
      note: "Unknown criteria are excluded from the weighted average, not scored as zero.",
    },
    { key: "tvl", label: "TVL", cells: asCells(columns, (column) => column.candidate.tvl, formatUsd, "high") },
    {
      key: "change7d",
      label: "7d change",
      cells: asCells(columns, (column) => column.candidate.change7d, formatPercent, "high"),
    },
    {
      key: "fees24h",
      label: "Fees (24h)",
      cells: asCells(columns, (column) => metricValue(column.candidate, "fees_24h"), formatUsd, "high"),
    },
    {
      key: "volume24h",
      label: "DEX volume (24h)",
      cells: asCells(columns, (column) => metricValue(column.candidate, "dex_volume_24h"), formatUsd, "high"),
    },
    { key: "category", label: "Category", cells: textCells(columns, (column) => column.candidate.category) },
    {
      key: "chains",
      label: "Chains",
      cells: textCells(columns, (column) => column.candidate.chains?.join(", ") ?? null),
    },
    {
      key: "audits",
      label: "Audits",
      cells: textCells(columns, (column) => column.candidate.audits),
    },
    {
      key: "cohort",
      label: "Peer cohort",
      cells: textCells(columns, (column) => column.score.peer.cohort),
    },
    {
      key: "peers",
      label: "Peers compared",
      cells: asCells(columns, (column) => column.score.peer.size, (value) => formatNumber(value)),
    },
    {
      key: "tvlPercentile",
      label: "TVL percentile",
      cells: asCells(columns, (column) => column.score.peer.tvl.percentile, (value) => `p${formatNumber(value, 0)}`, "high"),
    },
    {
      key: "feesPercentile",
      label: "Fee percentile",
      cells: asCells(columns, (column) => column.score.peer.fees24h.percentile, (value) => `p${formatNumber(value, 0)}`, "high"),
    },
    {
      key: "volumePercentile",
      label: "Volume percentile",
      cells: asCells(columns, (column) => column.score.peer.volume24h.percentile, (value) => `p${formatNumber(value, 0)}`, "high"),
    },
  ];

  for (const [key, label] of [
    ["traction", "Traction"],
    ["activity", "Activity"],
    ["reachability", "Reachability"],
    ["chainFit", "Chain fit"],
    ["transparency", "Transparency"],
    ["profileFit", "Profile fit"],
  ] as const) {
    rows.push({ key: `criterion:${key}`, label, cells: criterionCells(columns, key) });
  }

  rows.push({
    key: "overlap",
    label: "Shared-user overlap",
    cells: columns.map(() => ({ text: UNKNOWN, known: false, best: false })),
    note: "No shared-user data source is configured. It is intentionally unknown rather than estimated.",
  });

  return rows;
}
