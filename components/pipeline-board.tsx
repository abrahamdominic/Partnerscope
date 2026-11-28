"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import type { SyncStatus } from "@/lib/services/catalog";
import type { LeadNoteView, PipelineLeadView } from "@/lib/pipeline-types";
import { NOTE_KINDS, type NoteKind } from "@/lib/pipeline-types";
import { PIPELINE_STATUSES, PIPELINE_STATUS_LABELS, type PipelineStatus } from "@/lib/pipeline-status";
import { SourceStatus } from "@/components/source-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatAge, formatUsd, UNKNOWN } from "@/lib/utils";

interface Option {
  slug: string;
  name: string;
  category: string | null;
}

const SAMPLE_CSV = `slug,status,next_step,owner,github,note
aave-v3,researching,Confirm integration scope,Analyst,DefiLlama/aave,"Quoted notes, including commas, are fine"
uniswap-v3,shortlisted,Review documentation,,Uniswap/v3-ui,`;

export function PipelineBoard({
  initialLeads,
  options,
  statuses,
}: {
  initialLeads: PipelineLeadView[];
  options: Option[];
  statuses: SyncStatus[];
}) {
  const [leads, setLeads] = useState(initialLeads);
  const [slugInput, setSlugInput] = useState("");
  const [status, setStatus] = useState<PipelineStatus>("shortlisted");
  const [nextStep, setNextStep] = useState("");
  const [owner, setOwner] = useState("");
  const [csv, setCsv] = useState("");
  const [notes, setNotes] = useState<Record<string, LeadNoteView[]>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [noteKind, setNoteKind] = useState<NoteKind>("note");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/pipeline", { cache: "no-store" });
    const data = (await response.json()) as { leads: PipelineLeadView[] };
    if (!response.ok) throw new Error("Could not refresh leads");
    setLeads(data.leads);
  }, []);

  async function wrap(action: () => Promise<void>, success?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function addLead() {
    void wrap(async () => {
      const value = slugInput.trim().toLowerCase();
      const match = options.find((option) => option.slug.toLowerCase() === value || option.name.toLowerCase() === value);
      const slug = match?.slug ?? (value && !/\s/.test(value) ? value : null);
      if (!slug) throw new Error("Choose a protocol from the suggestion list, or enter an exact slug.");
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ protocolSlug: slug, status, nextStep: nextStep || null, owner: owner || null }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not add lead");
      setSlugInput("");
      setNextStep("");
      setOwner("");
      await refresh();
    }, "Lead saved in this workspace.");
  }

  function patchLead(lead: PipelineLeadView, patch: Partial<Pick<PipelineLeadView, "status" | "nextStep" | "owner">>) {
    void wrap(async () => {
      const response = await fetch("/api/pipeline", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: lead.id, ...patch }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not update lead");
      await refresh();
    });
  }

  function removeLead(lead: PipelineLeadView) {
    if (!window.confirm(`Remove ${lead.name} from the pipeline? Notes are kept.`)) return;
    void wrap(async () => {
      const response = await fetch(`/api/pipeline?id=${encodeURIComponent(lead.id)}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not remove lead");
      await refresh();
    }, "Lead removed.");
  }

  async function toggleNotes(lead: PipelineLeadView) {
    if (notes[lead.protocolSlug]) {
      setNotes((previous) => {
        const next = { ...previous };
        delete next[lead.protocolSlug];
        return next;
      });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/pipeline/notes?slug=${encodeURIComponent(lead.protocolSlug)}`);
      const data = (await response.json()) as { notes?: LeadNoteView[] };
      if (!response.ok) throw new Error("Could not load notes");
      setNotes((previous) => ({ ...previous, [lead.protocolSlug]: data.notes ?? [] }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function addNote(lead: PipelineLeadView) {
    const body = (noteDraft[lead.protocolSlug] ?? "").trim();
    if (!body) return;
    void wrap(async () => {
      const response = await fetch("/api/pipeline/notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ protocolSlug: lead.protocolSlug, kind: noteKind, body }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not add note");
      setNoteDraft((previous) => ({ ...previous, [lead.protocolSlug]: "" }));
      const loaded = await fetch(`/api/pipeline/notes?slug=${encodeURIComponent(lead.protocolSlug)}`);
      const list = (await loaded.json()) as { notes?: LeadNoteView[] };
      setNotes((previous) => ({ ...previous, [lead.protocolSlug]: list.notes ?? [] }));
      await refresh();
    }, "Note saved with manual source.");
  }

  function importCsv() {
    void wrap(async () => {
      const response = await fetch("/api/manual", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = (await response.json()) as {
        applied?: number;
        skipped?: string[];
        errors?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? data.errors?.join("; ") ?? "CSV import failed");
      await refresh();
      setMessage(
        `Applied ${data.applied ?? 0} row(s).${data.skipped?.length ? ` Skipped: ${data.skipped.join("; ")}` : ""}${
          data.errors?.length ? ` Errors: ${data.errors.join("; ")}` : ""
        }`,
      );
    });
  }

  return (
    <div className="space-y-6">
      <SourceStatus statuses={statuses} />
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-200">
        Local workflow only. Stages and notes stay in this workspace; nothing sends emails, messages or transactions.
      </div>
      {message && <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{message}</div>}
      {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}

      <Card>
        <CardHeader>
          <CardTitle>Add a lead</CardTitle>
          <CardDescription>Saved against a known catalog protocol; adding a lead does not contact anyone.</CardDescription>
        </CardHeader>
        <CardContent>
          <datalist id="pipeline-protocol-options">
            {options.map((option) => <option key={option.slug} value={option.slug}>{option.name}{option.category ? ` — ${option.category}` : ""}</option>)}
          </datalist>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_180px_minmax(0,1fr)_160px_auto]">
            <Input list="pipeline-protocol-options" value={slugInput} onChange={(event) => setSlugInput(event.target.value)} placeholder="Protocol name or slug" aria-label="Protocol" />
            <Select value={status} onValueChange={(value) => setStatus(value as PipelineStatus)}>
              <SelectTrigger aria-label="Stage"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PIPELINE_STATUSES.map((item) => <SelectItem key={item} value={item}>{PIPELINE_STATUS_LABELS[item]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input value={nextStep} onChange={(event) => setNextStep(event.target.value)} placeholder="Next step" aria-label="Next step" />
            <Input value={owner} onChange={(event) => setOwner(event.target.value)} placeholder="Owner" aria-label="Owner" />
            <Button type="button" onClick={addLead} disabled={busy || !slugInput.trim()}><Plus className="h-4 w-4" /> Add</Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {PIPELINE_STATUSES.map((item) => {
          const column = leads.filter((lead) => lead.status === item);
          return (
            <Card key={item} className="h-fit">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">{PIPELINE_STATUS_LABELS[item]}</CardTitle>
                  <Badge variant="secondary">{column.length}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {column.length === 0 && <p className="text-xs text-slate-400">No leads in this stage.</p>}
                {column.map((lead) => (
                  <div key={lead.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/protocol/${encodeURIComponent(lead.protocolSlug)}`} className="block truncate text-sm font-medium text-slate-100 hover:text-emerald-300 hover:underline">
                          {lead.name}
                        </Link>
                        <p className="truncate font-mono text-[10px] text-slate-400">{lead.protocolSlug}</p>
                      </div>
                      <button type="button" onClick={() => removeLead(lead)} aria-label={`Remove ${lead.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-red-300">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span>{lead.score === null ? `score ${UNKNOWN}` : `score ${lead.score.toFixed(1)}`}</span>
                      <span>·</span>
                      <span>{formatUsd(lead.tvl)}</span>
                      <span>·</span>
                      <span>{formatAge(lead.updatedAt)}</span>
                      {lead.scoreProfileId && <span className="font-mono text-[10px]">({lead.scoreProfileId})</span>}
                    </div>
                    <div className="mt-3 space-y-2">
                      <Select value={lead.status} onValueChange={(value) => patchLead(lead, { status: value as PipelineStatus })}>
                        <SelectTrigger aria-label={`Stage for ${lead.name}`} className="min-h-9 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {PIPELINE_STATUSES.map((stage) => <SelectItem key={stage} value={stage}>{PIPELINE_STATUS_LABELS[stage]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Input
                        aria-label={`Next step for ${lead.name}`}
                        defaultValue={lead.nextStep ?? ""}
                        key={`next-${lead.id}-${lead.nextStep ?? ""}`}
                        onBlur={(event) => {
                          if (event.target.value !== (lead.nextStep ?? "")) patchLead(lead, { nextStep: event.target.value });
                        }}
                        placeholder="Next step"
                        className="min-h-9 text-xs"
                      />
                      <Input
                        aria-label={`Owner for ${lead.name}`}
                        defaultValue={lead.owner ?? ""}
                        key={`owner-${lead.id}-${lead.owner ?? ""}`}
                        onBlur={(event) => {
                          if (event.target.value !== (lead.owner ?? "")) patchLead(lead, { owner: event.target.value });
                        }}
                        placeholder="Owner"
                        className="min-h-9 text-xs"
                      />
                    </div>
                    <button type="button" onClick={() => void toggleNotes(lead)} className="mt-3 inline-flex min-h-8 items-center text-[11px] text-emerald-400 hover:underline">
                      Notes ({lead.noteCount}) {notes[lead.protocolSlug] ? "−" : "+"}
                    </button>
                    {notes[lead.protocolSlug] && (
                      <div className="mt-2 space-y-2">
                        {notes[lead.protocolSlug]?.length === 0 && <p className="text-[11px] text-slate-400">No notes yet.</p>}
                        {notes[lead.protocolSlug]?.map((note) => (
                          <div key={note.id} className="rounded bg-slate-900/80 p-2 text-[11px] text-slate-300">
                            <span className="block text-[10px] text-slate-500">{note.kind} · manual · {formatAge(note.observedAt)}</span>
                            {note.title && <span className="block font-medium">{note.title}</span>}
                            <span className="whitespace-pre-wrap">{note.body}</span>
                          </div>
                        ))}
                        <div className="flex gap-2">
                          <Select value={noteKind} onValueChange={(value) => setNoteKind(value as NoteKind)}>
                            <SelectTrigger aria-label="Note kind" className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {NOTE_KINDS.map((item) => <SelectItem key={item} value={item}>{item.replace("_", " ")}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <Input
                            aria-label={`New note for ${lead.name}`}
                            value={noteDraft[lead.protocolSlug] ?? ""}
                            onChange={(event) => setNoteDraft((previous) => ({ ...previous, [lead.protocolSlug]: event.target.value }))}
                            placeholder="Add a manual note"
                            className="min-h-9 text-xs"
                          />
                          <Button type="button" size="sm" onClick={() => addNote(lead)} disabled={busy || !(noteDraft[lead.protocolSlug] ?? "").trim()}>Save</Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Manual / CSV input</CardTitle>
          <CardDescription>
            Imports leads, notes and manual GitHub repository observations. Each observation records <code className="text-emerald-300">manual:csv</code> and an observation time; blank cells stay unknown.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <textarea
            aria-label="CSV data"
            value={csv}
            onChange={(event) => setCsv(event.target.value)}
            placeholder={SAMPLE_CSV}
            spellCheck={false}
            className="min-h-32 w-full rounded-md border border-slate-700 bg-slate-950/60 p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={importCsv} disabled={busy || !csv.trim()}>Import CSV</Button>
            <Button type="button" variant="secondary" onClick={() => setCsv(SAMPLE_CSV)}>Use sample</Button>
            <span className="text-[11px] text-slate-500">Columns: slug, status, next_step, owner, github, note. Status is required to create or update a lead.</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
