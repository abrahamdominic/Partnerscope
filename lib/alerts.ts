import { z } from "zod";
import { formatUsd, UNKNOWN } from "@/lib/utils";

/**
 * Deterministic alert projections. Alerts are stored locally and never send
 * email, messages, transactions or any other outbound action.
 */

export const ALERT_KINDS = ["tvl_move", "admin_change", "incident"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export interface AlertView {
  id: string;
  protocolSlug: string;
  name: string;
  kind: AlertKind;
  severity: AlertSeverity;
  title: string;
  body: string;
  dedupeKey: string;
  sourceUrl: string | null;
  readAt: number | null;
  createdAt: number;
}

export const manualAlertSchema = z.object({
  protocolSlug: z.string().trim().min(1),
  kind: z.enum(["admin_change", "incident", "tvl_move"]),
  severity: z.enum(ALERT_SEVERITIES).default("warning"),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
  sourceUrl: z.string().trim().url().nullish(),
});

export interface TvlHistoryPoint {
  protocolSlug: string;
  name?: string | null;
  chain: string;
  /** Unix seconds, as returned by DefiLlama's chart endpoint. */
  date: number;
  tvl: number | null;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
}

export interface DetectedAlertInput {
  protocolSlug: string;
  kind: AlertKind;
  severity: AlertSeverity;
  title: string;
  body: string;
  dedupeKey: string;
  source: string;
  sourceUrl: string | null;
  createdAt: number;
}

export interface TvlDetectOptions {
  now?: number;
  thresholdPct?: number;
  criticalPct?: number;
  lookbackDays?: number;
}

const DAY_MS = 86_400_000;

function dateLabel(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

/**
 * Compares the two most recent sourced daily `all` points per protocol. A
 * missing, stale or zero baseline produces no percentage and therefore no
 * alert; it is never converted into an invented change.
 */
export function detectTvlMoves(points: TvlHistoryPoint[], options: TvlDetectOptions = {}): DetectedAlertInput[] {
  const now = options.now ?? Date.now();
  const threshold = options.thresholdPct ?? 15;
  const critical = options.criticalPct ?? 30;
  const lookbackDays = options.lookbackDays ?? 30;
  const oldestAllowed = now - lookbackDays * DAY_MS;
  const bySlug = new Map<string, Map<number, TvlHistoryPoint>>();

  for (const point of points) {
    if (point.chain !== "all" || !Number.isFinite(point.date)) continue;
    // DefiLlama can include several intraday observations. Collapse them by UTC
    // day so a same-hour fluctuation is never presented as a daily move.
    const day = Math.floor(point.date / (DAY_MS / 1000));
    const byDay = bySlug.get(point.protocolSlug) ?? new Map<number, TvlHistoryPoint>();
    const existing = byDay.get(day);
    if (!existing || point.date > existing.date || (point.date === existing.date && point.observedAt > existing.observedAt)) {
      byDay.set(day, point);
    }
    bySlug.set(point.protocolSlug, byDay);
  }

  const detected: DetectedAlertInput[] = [];
  for (const [slug, byDay] of bySlug) {
    const sorted = [...byDay.values()].sort((a, b) => b.date - a.date);
    const latest = sorted[0];
    const previous = sorted[1];
    if (!latest || !previous || latest.date * 1000 < oldestAllowed) continue;
    if (latest.tvl === null || previous.tvl === null) continue;
    if (!Number.isFinite(latest.tvl) || !Number.isFinite(previous.tvl) || previous.tvl === 0) continue;

    const pct = ((latest.tvl - previous.tvl) / Math.abs(previous.tvl)) * 100;
    const magnitude = Math.abs(pct);
    if (magnitude < threshold) continue;

    const direction = pct > 0 ? "rose" : "fell";
    const name = latest.name || slug;
    detected.push({
      protocolSlug: slug,
      kind: "tvl_move",
      severity: magnitude >= critical ? "critical" : "warning",
      title: `${name} TVL ${direction} ${magnitude.toFixed(1)}%`,
      body:
        `TVL ${direction} ${magnitude.toFixed(1)}% from ${formatUsd(previous.tvl)} on ${dateLabel(previous.date)} ` +
        `to ${formatUsd(latest.tvl)} on ${dateLabel(latest.date)}. Chain: ${latest.chain}. ` +
        `Source: ${latest.source}${latest.sourceUrl ? ` (${latest.sourceUrl})` : ""}.`,
      dedupeKey: `tvl:${slug}:${latest.date}`,
      source: latest.source,
      sourceUrl: latest.sourceUrl,
      createdAt: latest.observedAt,
    });
  }

  return detected.sort((a, b) => b.createdAt - a.createdAt || a.dedupeKey.localeCompare(b.dedupeKey));
}

export interface NoteAlertSource {
  id: string;
  protocolSlug: string;
  kind: string;
  title: string | null;
  body: string;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
}

/** Manual incident/admin notes become local alerts; duplicate scans are stable. */
export function detectNoteAlerts(notes: NoteAlertSource[]): DetectedAlertInput[] {
  return notes.flatMap((note) => {
    if (note.kind !== "incident" && note.kind !== "admin_change") return [];
    const kind: AlertKind = note.kind === "incident" ? "incident" : "admin_change";
    const label = kind === "incident" ? "Manual incident note" : "Manual admin-change note";
    return [{
      protocolSlug: note.protocolSlug,
      kind,
      severity: "warning" as const,
      title: note.title || label,
      body: `${note.body}\n\nSource: ${note.source}${note.sourceUrl ? ` (${note.sourceUrl})` : ""}`,
      dedupeKey: `note:${note.id}`,
      source: `manual:${note.source}`,
      sourceUrl: note.sourceUrl,
      createdAt: note.observedAt,
    }];
  }).sort((a, b) => b.createdAt - a.createdAt || a.dedupeKey.localeCompare(b.dedupeKey));
}

export function alertKindLabel(kind: AlertKind): string {
  if (kind === "tvl_move") return "TVL move";
  if (kind === "admin_change") return "Admin change";
  return "Incident";
}

export function sourceLabel(value: string | null | undefined): string {
  return value?.trim() || UNKNOWN;
}
