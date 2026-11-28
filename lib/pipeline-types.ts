import type { PipelineStatus } from "@/lib/pipeline-status";

export const NOTE_KINDS = ["note", "contact", "audit", "admin_change", "incident"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

/** Serializable lead shape shared by the DB service, API and exporters. */
export interface PipelineLeadView {
  id: string;
  protocolSlug: string;
  name: string;
  category: string | null;
  tvl: number | null;
  status: PipelineStatus;
  nextStep: string | null;
  owner: string | null;
  noteCount: number;
  createdAt: number;
  updatedAt: number;
  score: number | null;
  scoreProfileId: string | null;
}

export interface LeadNoteView {
  id: string;
  kind: string;
  title: string | null;
  body: string;
  source: string;
  sourceUrl: string | null;
  observedAt: number;
}
