import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { alerts, notes, protocols, tvlHistory } from "@/lib/db/schema";
import {
  ALERT_KINDS,
  ALERT_SEVERITIES,
  detectNoteAlerts,
  detectTvlMoves,
  manualAlertSchema,
  type AlertKind,
  type AlertSeverity,
  type AlertView,
  type DetectedAlertInput,
} from "@/lib/alerts";
import { recordSync } from "@/lib/services/sync";

/** Local alert workspace. Every write stays in SQLite; nothing is sent out. */

export interface AlertFilters {
  kind?: AlertKind;
  severity?: AlertSeverity;
  unreadOnly?: boolean;
  limit?: number;
}

function asKind(value: string): AlertKind {
  return ALERT_KINDS.includes(value as AlertKind) ? (value as AlertKind) : "incident";
}

function asSeverity(value: string): AlertSeverity {
  return ALERT_SEVERITIES.includes(value as AlertSeverity) ? (value as AlertSeverity) : "info";
}

function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function listAlerts(filters: AlertFilters = {}): Promise<AlertView[]> {
  const conditions = [];
  if (filters.kind) conditions.push(eq(alerts.kind, filters.kind));
  if (filters.severity) conditions.push(eq(alerts.severity, filters.severity));
  if (filters.unreadOnly) conditions.push(isNull(alerts.readAt));
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);

  const rows = await db
    .select({ alert: alerts, name: protocols.name, displayName: protocols.displayName })
    .from(alerts)
    .leftJoin(protocols, eq(alerts.protocolSlug, protocols.slug))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(alerts.createdAt))
    .limit(limit);

  return rows.flatMap((row) => {
    if (!row.alert.protocolSlug) return [];
    return [{
      id: row.alert.id,
      protocolSlug: row.alert.protocolSlug,
      name: row.displayName || row.name || row.alert.protocolSlug,
      kind: asKind(row.alert.kind),
      severity: asSeverity(row.alert.severity),
      title: row.alert.title,
      body: row.alert.body,
      dedupeKey: row.alert.dedupeKey,
      sourceUrl: row.alert.sourceUrl,
      readAt: row.alert.readAt,
      createdAt: row.alert.createdAt,
    }];
  });
}

function toInsert(alert: DetectedAlertInput) {
  return {
    id: randomUUID(),
    protocolSlug: alert.protocolSlug,
    kind: alert.kind,
    severity: alert.severity,
    title: alert.title.slice(0, 200),
    body: alert.body.slice(0, 4000),
    dedupeKey: alert.dedupeKey,
    sourceUrl: alert.sourceUrl,
    readAt: null,
    createdAt: alert.createdAt,
  };
}

export interface AlertScanResult {
  created: number;
  tvlAlerts: number;
  noteAlerts: number;
  scannedHistoryRows: number;
  scannedNotes: number;
  generatedAt: number;
}

/** Rebuilds the alert set from local sourced history and manual notes. */
export async function runAlertScan(options: { now?: number } = {}): Promise<AlertScanResult> {
  const [history, noteRows] = await Promise.all([
    db.select({
      protocolSlug: tvlHistory.protocolSlug,
      name: protocols.name,
      chain: tvlHistory.chain,
      date: tvlHistory.date,
      tvl: tvlHistory.tvl,
      source: tvlHistory.source,
      sourceUrl: tvlHistory.sourceUrl,
      observedAt: tvlHistory.observedAt,
    }).from(tvlHistory).leftJoin(protocols, eq(tvlHistory.protocolSlug, protocols.slug)),
    db.select().from(notes).where(inArray(notes.kind, ["incident", "admin_change"])),
  ]);

  const tvlAlerts = detectTvlMoves(history, { now: options.now });
  const noteAlerts = detectNoteAlerts(noteRows.flatMap((row) => row.protocolSlug ? [{
    id: row.id,
    protocolSlug: row.protocolSlug,
    kind: row.kind,
    title: row.title,
    body: row.body,
    source: row.source,
    sourceUrl: row.sourceUrl,
    observedAt: row.observedAt,
  }] : []));
  const detections = [...tvlAlerts, ...noteAlerts];
  let created = 0;
  for (const group of chunk(detections.map(toInsert))) {
    const result = await db.insert(alerts).values(group)
      .onConflictDoNothing({ target: alerts.dedupeKey })
      .run();
    created += result.changes;
  }

  await recordSync("alerts:local", "local-scan", "ok", {
    fetchedAt: options.now,
    itemCount: created,
    metadata: {
      tvlAlerts: tvlAlerts.length,
      noteAlerts: noteAlerts.length,
      scannedHistoryRows: history.length,
      scannedNotes: noteRows.length,
    },
  });

  return {
    created,
    tvlAlerts: tvlAlerts.length,
    noteAlerts: noteAlerts.length,
    scannedHistoryRows: history.length,
    scannedNotes: noteRows.length,
    generatedAt: options.now ?? Date.now(),
  };
}

export async function createManualAlert(input: z.infer<typeof manualAlertSchema>): Promise<AlertView> {
  const parsed = manualAlertSchema.parse(input);
  const protocol = await db
    .select({ slug: protocols.slug })
    .from(protocols)
    .where(eq(protocols.slug, parsed.protocolSlug))
    .limit(1);
  if (!protocol.length) throw new Error(`Protocol not found: ${parsed.protocolSlug}`);

  const sourceUrl = parsed.sourceUrl?.trim() || null;
  const fingerprint = createHash("sha256")
    .update(`${parsed.title}\n${parsed.body}\n${sourceUrl ?? ""}`)
    .digest("hex")
    .slice(0, 16);
  const dedupeKey = `manual:${parsed.protocolSlug}:${parsed.kind}:${fingerprint}`;
  const now = Date.now();
  await db.insert(alerts).values({
    id: randomUUID(),
    protocolSlug: parsed.protocolSlug,
    kind: parsed.kind,
    severity: parsed.severity,
    title: parsed.title,
    body: `${parsed.body}\n\nSource: manual${sourceUrl ? ` (${sourceUrl})` : ""}`,
    dedupeKey,
    sourceUrl,
    readAt: null,
    createdAt: now,
  }).onConflictDoNothing({ target: alerts.dedupeKey }).run();

  const found = (await listAlerts()).find((alert) => alert.dedupeKey === dedupeKey);
  if (!found) throw new Error("Alert could not be loaded after save");
  return found;
}

export async function setAlertRead(id: string, read: boolean): Promise<boolean> {
  const result = await db
    .update(alerts)
    .set({ readAt: read ? Date.now() : null })
    .where(eq(alerts.id, id))
    .run();
  return result.changes > 0;
}
