import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { metricObservations } from "@/lib/db/schema";
import type { ManualRow } from "@/lib/adapters/manual";
import { getProtocolBySlug } from "@/lib/services/catalog";
import { addNote, upsertLead } from "@/lib/services/pipeline";

/** Applies validated CSV rows to local workflow and metric observations. */
export async function applyManualRows(
  rows: ManualRow[],
  options: { now?: number } = {},
): Promise<{ applied: number; skipped: string[] }> {
  const now = options.now ?? Date.now();
  const skipped: string[] = [];
  let applied = 0;

  for (const row of rows) {
    const protocol = await getProtocolBySlug(row.slug);
    if (!protocol) {
      skipped.push(`${row.slug}: protocol not found in catalog`);
      continue;
    }
    if (!row.status && (row.nextStep || row.owner)) {
      skipped.push(`${row.slug}: next_step/owner need a status row`);
      continue;
    }
    if (!row.status && !row.github && !row.note) {
      skipped.push(`${row.slug}: no fields to apply`);
      continue;
    }

    if (row.status) {
      await upsertLead({
        protocolSlug: row.slug,
        status: row.status,
        nextStep: row.nextStep,
        owner: row.owner,
      });
    }
    if (row.note) {
      await addNote({ protocolSlug: row.slug, kind: "note", body: row.note });
    }
    if (row.github) {
      const existing = await db
        .select({ id: metricObservations.id })
        .from(metricObservations)
        .where(
          and(
            eq(metricObservations.protocolSlug, row.slug),
            eq(metricObservations.kind, "github_repo"),
            eq(metricObservations.source, "manual:csv"),
            eq(metricObservations.valueText, row.github),
          ),
        )
        .limit(1);
      if (!existing.length) {
        await db.insert(metricObservations).values({
          protocolSlug: row.slug,
          kind: "github_repo",
          value: null,
          valueText: row.github,
          unit: null,
          chain: "all",
          chainId: null,
          blockNumber: null,
          window: null,
          source: "manual:csv",
          sourceUrl: `https://github.com/${row.github}`,
          observedAt: now,
        }).run();
      }
    }
    applied++;
  }
  return { applied, skipped };
}
