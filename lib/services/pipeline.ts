import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { notes, pipelineLeads, protocols, scoreSnapshots } from "@/lib/db/schema";
import { PIPELINE_STATUSES, isPipelineStatus } from "@/lib/pipeline-status";
import { NOTE_KINDS, type LeadNoteView, type PipelineLeadView } from "@/lib/pipeline-types";

/**
 * Local, user-owned workflow state. Stages such as "outreach" are labels for
 * preparation only: nothing here sends messages or mutates anything onchain.
 */

export const leadInputSchema = z.object({
  protocolSlug: z.string().trim().min(1),
  status: z.enum(PIPELINE_STATUSES),
  nextStep: z.string().trim().max(500).nullish(),
  owner: z.string().trim().max(120).nullish(),
  note: z.string().trim().max(4000).nullish(),
});

export const leadPatchSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(PIPELINE_STATUSES).optional(),
  nextStep: z.string().trim().max(500).nullish(),
  owner: z.string().trim().max(120).nullish(),
});

export const noteInputSchema = z.object({
  protocolSlug: z.string().trim().min(1),
  kind: z.enum(NOTE_KINDS).default("note"),
  title: z.string().trim().max(200).nullish(),
  body: z.string().trim().min(1).max(8000),
  sourceUrl: z.string().trim().url().nullish(),
});

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function listPipelineLeads(): Promise<PipelineLeadView[]> {
  const rows = await db
    .select({
      lead: pipelineLeads,
      name: protocols.name,
      displayName: protocols.displayName,
      category: protocols.category,
      tvl: protocols.tvl,
    })
    .from(pipelineLeads)
    .leftJoin(protocols, eq(pipelineLeads.protocolSlug, protocols.slug))
    .orderBy(desc(pipelineLeads.updatedAt))
    .limit(200);
  if (!rows.length) return [];

  const slugs = rows.map((row) => row.lead.protocolSlug).filter((slug): slug is string => Boolean(slug));
  const noteCounts = slugs.length
    ? await db
        .select({ slug: notes.protocolSlug, count: sql<number>`count(*)` })
        .from(notes)
        .where(inArray(notes.protocolSlug, slugs))
        .groupBy(notes.protocolSlug)
    : [];
  const snapshots = slugs.length
    ? await db
        .select()
        .from(scoreSnapshots)
        .where(inArray(scoreSnapshots.protocolSlug, slugs))
        .orderBy(desc(scoreSnapshots.createdAt))
    : [];
  const countBySlug = new Map(noteCounts.map((row) => [row.slug, Number(row.count)]));
  const scoreBySlug = new Map<string, { score: number; profileId: string }>();
  for (const snapshot of snapshots) {
    if (!scoreBySlug.has(snapshot.protocolSlug)) {
      scoreBySlug.set(snapshot.protocolSlug, { score: snapshot.score, profileId: snapshot.profileId });
    }
  }

  return rows.flatMap((row) => {
    const slug = row.lead.protocolSlug;
    if (!slug) return [];
    const score = scoreBySlug.get(slug);
    return [{
      id: row.lead.id,
      protocolSlug: slug,
      name: row.displayName || row.name || slug,
      category: row.category ?? null,
      tvl: row.tvl ?? null,
      status: isPipelineStatus(row.lead.status) ? row.lead.status : "shortlisted",
      nextStep: row.lead.nextStep,
      owner: row.lead.owner,
      noteCount: countBySlug.get(slug) ?? 0,
      createdAt: row.lead.createdAt,
      updatedAt: row.lead.updatedAt,
      score: score?.score ?? null,
      scoreProfileId: score?.profileId ?? null,
    }];
  });
}

export async function upsertLead(input: z.infer<typeof leadInputSchema>): Promise<PipelineLeadView> {
  const parsed = leadInputSchema.parse(input);
  const protocol = await db
    .select({ slug: protocols.slug })
    .from(protocols)
    .where(eq(protocols.slug, parsed.protocolSlug))
    .limit(1);
  if (!protocol.length) throw new Error(`Protocol not found: ${parsed.protocolSlug}`);

  const now = Date.now();
  const id = randomUUID();
  await db.insert(pipelineLeads).values({
    id,
    protocolSlug: parsed.protocolSlug,
    status: parsed.status,
    nextStep: clean(parsed.nextStep),
    owner: clean(parsed.owner),
    createdAt: now,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: pipelineLeads.protocolSlug,
    set: {
      status: parsed.status,
      nextStep: clean(parsed.nextStep),
      owner: clean(parsed.owner),
      updatedAt: now,
    },
  });

  if (parsed.note) {
    await addNote({
      protocolSlug: parsed.protocolSlug,
      kind: "note",
      body: parsed.note,
    });
  }
  const found = (await listPipelineLeads()).find((lead) => lead.protocolSlug === parsed.protocolSlug);
  if (!found) throw new Error("Lead could not be loaded after save");
  return found;
}

export async function updateLead(input: z.infer<typeof leadPatchSchema>): Promise<PipelineLeadView> {
  const parsed = leadPatchSchema.parse(input);
  if (parsed.status === undefined && parsed.nextStep === undefined && parsed.owner === undefined) {
    throw new Error("No fields to update");
  }
  const updates: Partial<typeof pipelineLeads.$inferInsert> = { updatedAt: Date.now() };
  if (parsed.status !== undefined) updates.status = parsed.status;
  if (parsed.nextStep !== undefined) updates.nextStep = clean(parsed.nextStep);
  if (parsed.owner !== undefined) updates.owner = clean(parsed.owner);
  const result = await db.update(pipelineLeads).set(updates).where(eq(pipelineLeads.id, parsed.id)).run();
  if (!result.changes) throw new Error("Lead not found");
  const found = (await listPipelineLeads()).find((lead) => lead.id === parsed.id);
  if (!found) throw new Error("Lead could not be loaded after update");
  return found;
}

export async function deleteLead(id: string): Promise<boolean> {
  const result = await db.delete(pipelineLeads).where(eq(pipelineLeads.id, id)).run();
  return result.changes > 0;
}

export async function addNote(input: z.infer<typeof noteInputSchema>): Promise<void> {
  const parsed = noteInputSchema.parse(input);
  const protocol = await db
    .select({ slug: protocols.slug })
    .from(protocols)
    .where(eq(protocols.slug, parsed.protocolSlug))
    .limit(1);
  if (!protocol.length) throw new Error(`Protocol not found: ${parsed.protocolSlug}`);
  await db.insert(notes).values({
    id: randomUUID(),
    protocolSlug: parsed.protocolSlug,
    kind: parsed.kind,
    title: clean(parsed.title),
    body: parsed.body,
    sourceUrl: clean(parsed.sourceUrl),
    source: "manual",
    observedAt: Date.now(),
  }).run();
}

export async function listLeadNotes(protocolSlug: string): Promise<LeadNoteView[]> {
  const rows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.protocolSlug, protocolSlug)))
    .orderBy(desc(notes.observedAt))
    .limit(50);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    source: row.source,
    sourceUrl: row.sourceUrl,
    observedAt: row.observedAt,
  }));
}
