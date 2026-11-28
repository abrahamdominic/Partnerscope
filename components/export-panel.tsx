"use client";

import { useEffect, useState } from "react";
import { Download, FileJson, FileSpreadsheet, FileText } from "lucide-react";
import type { SyncStatus } from "@/lib/services/catalog";
import type { PipelineLeadView } from "@/lib/pipeline-types";
import type { PartnerProfile } from "@/lib/profiles";
import { loadActiveProfile } from "@/lib/profiles/local";
import type { ExportEntry } from "@/lib/services/export";
import { briefMarkdown, pipelineCsv, shortlistCsv } from "@/lib/services/export";
import type { ShortlistEntry } from "@/lib/services/shortlist";
import { SourceStatus } from "@/components/source-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTimestamp, formatUsd } from "@/lib/utils";

interface ApiWarning {
  key: string;
  status: string;
  error: string | null;
}

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ExportPanel({ seed, statuses }: { seed: PartnerProfile; statuses: SyncStatus[] }) {
  const [profile, setProfile] = useState<PartnerProfile>(seed);
  const [entries, setEntries] = useState<ExportEntry[]>([]);
  const [leads, setLeads] = useState<PipelineLeadView[]>([]);
  const [onchainCount, setOnchainCount] = useState<number | null>(null);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [warnings, setWarnings] = useState<ApiWarning[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setError(null);
      const current = loadActiveProfile(seed);
      if (!active) return;
      setProfile(current);
      try {
        const shortlistResponse = await fetch("/api/shortlist", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ profile: current, limit: 100 }),
        });
        const shortlist = (await shortlistResponse.json()) as {
          entries?: ShortlistEntry[];
          warnings?: ApiWarning[];
          generatedAt?: number;
          error?: string;
        };
        if (!shortlistResponse.ok) throw new Error(shortlist.error ?? "Shortlist failed");
        if (!active) return;
        setEntries(shortlist.entries ?? []);
        setWarnings(shortlist.warnings ?? []);
        setGeneratedAt(shortlist.generatedAt ?? Date.now());

        const [pipelineResponse, onchainResponse] = await Promise.all([
          fetch("/api/pipeline", { cache: "no-store" }),
          fetch("/api/onchain", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (pipelineResponse.ok) {
          setLeads(((await pipelineResponse.json()) as { leads: PipelineLeadView[] }).leads);
        }
        if (onchainResponse.ok) {
          const onchain = (await onchainResponse.json()) as { reports?: unknown[] };
          setOnchainCount(onchain.reports?.length ?? 0);
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [seed]);

  const stamp = new Date(generatedAt ?? Date.now()).toISOString().replace(/[:.]/g, "-");
  const degraded = warnings.length + statuses.filter((status) => status.status !== "ok").length;

  return (
    <div className="space-y-6">
      <SourceStatus statuses={statuses} />
      {degraded > 0 && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          {degraded} degraded source(s). Exported values remain unknown where no source supplied data; warnings are included in the brief and JSON.
        </div>
      )}
      {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Export package</CardTitle>
            <Badge variant="outline">profile {profile.id}</Badge>
          </div>
          <CardDescription>
            Files are generated in this browser from local data. No file is uploaded and no external message is sent. &quot;unknown&quot; is preserved as a value; null stays null in JSON.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-800 p-3">
              <p className="text-[11px] uppercase text-slate-500">Shortlist rows</p>
              <p className="mt-1 text-lg font-semibold text-slate-100">{entries.length}</p>
            </div>
            <div className="rounded-lg border border-slate-800 p-3">
              <p className="text-[11px] uppercase text-slate-500">Pipeline leads</p>
              <p className="mt-1 text-lg font-semibold text-slate-100">{leads.length}</p>
            </div>
            <div className="rounded-lg border border-slate-800 p-3">
              <p className="text-[11px] uppercase text-slate-500">Onchain reports</p>
              <p className="mt-1 text-lg font-semibold text-slate-100">{onchainCount ?? "—"}</p>
            </div>
            <div className="rounded-lg border border-slate-800 p-3">
              <p className="text-[11px] uppercase text-slate-500">Generated</p>
              <p className="mt-1 text-xs text-slate-300">{formatTimestamp(generatedAt)}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !entries.length} onClick={() => download(`partnerscope-shortlist-${stamp}.csv`, shortlistCsv(entries, generatedAt ?? Date.now()), "text/csv;charset=utf-8")}>
              <FileSpreadsheet className="h-4 w-4" /> Shortlist CSV
            </Button>
            <Button type="button" variant="secondary" disabled={busy || !entries.length} onClick={() => download(`partnerscope-brief-${stamp}.md`, briefMarkdown(entries, { id: profile.id, name: profile.name }, generatedAt ?? Date.now(), warnings.map((warning) => `${warning.key}: ${warning.error ?? warning.status}`)), "text/markdown;charset=utf-8")}>
              <FileText className="h-4 w-4" /> Markdown brief
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => download(`partnerscope-package-${stamp}.json`, JSON.stringify({ profile, generatedAt, entries, leads, warnings, statuses }, null, 2), "application/json")}>
              <FileJson className="h-4 w-4" /> Full JSON
            </Button>
            <Button type="button" variant="outline" disabled={busy || !leads.length} onClick={() => download(`partnerscope-pipeline-${stamp}.csv`, pipelineCsv(leads), "text/csv;charset=utf-8")}>
              <Download className="h-4 w-4" /> Pipeline CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Shortlist preview</CardTitle>
          <CardDescription>First ten rows of the ranked list that will be exported.</CardDescription>
        </CardHeader>
        <CardContent>
          {entries.length === 0 && <p className="text-sm text-slate-400">{busy ? "Building shortlist…" : "No shortlist rows available."}</p>}
          {entries.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">First ten shortlist rows prepared for export.</caption>
                <thead className="uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th scope="col" className="py-2 pr-3">#</th>
                    <th scope="col" className="py-2 pr-3">Protocol</th>
                    <th scope="col" className="py-2 pr-3">Score</th>
                    <th scope="col" className="py-2 pr-3">Confidence</th>
                    <th scope="col" className="py-2 pr-3">TVL</th>
                    <th scope="col" className="py-2 pr-3">Missing criteria</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.slice(0, 10).map((entry, index) => (
                    <tr key={entry.candidate.slug} className="border-b border-slate-800/60 last:border-0">
                      <td className="py-2 pr-3 font-mono text-slate-500">{index + 1}</td>
                      <td className="py-2 pr-3 text-slate-200">{entry.candidate.name}</td>
                      <td className="py-2 pr-3 font-mono text-emerald-300">{entry.score.score === null ? "unknown" : entry.score.score.toFixed(1)}</td>
                      <td className="py-2 pr-3 text-slate-400">{entry.score.confidenceLabel}</td>
                      <td className="py-2 pr-3 text-slate-400">{formatUsd(entry.candidate.tvl)}</td>
                      <td className="py-2 pr-3 text-slate-500">{entry.score.missing.join(", ") || "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
