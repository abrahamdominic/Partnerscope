"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { GitCompareArrows, Plus, X } from "lucide-react";
import type { CompareRow } from "@/lib/compare-view";
import type { PartnerProfile } from "@/lib/profiles";
import { loadActiveProfile } from "@/lib/profiles/local";
import { ProtocolLogo } from "@/components/protocol-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScoreBadge } from "@/components/score-breakdown";
import { cn, formatTimestamp, formatUsd, UNKNOWN } from "@/lib/utils";

interface Option {
  slug: string;
  name: string;
  category: string | null;
  tvl: number | null;
  logo?: string | null;
}

interface CompareResponse {
  profileId: string;
  columns: Array<{
    slug: string;
    name: string;
    category: string | null;
    logo: string | null;
    score: number | null;
    confidenceLabel: string;
  }>;
  rows: CompareRow[];
  missingSlugs: string[];
  warnings: Array<{ key: string; status: string; error: string | null }>;
  generatedAt: number;
  error?: string;
}

const MAX_COLUMNS = 4;

export function ComparePanel({
  options,
  seed,
  initialSlugs,
}: {
  options: Option[];
  seed: PartnerProfile;
  initialSlugs: string[];
}) {
  const [profile, setProfile] = useState<PartnerProfile>(seed);
  const [selected, setSelected] = useState<string[]>(initialSlugs.slice(0, MAX_COLUMNS));
  const [input, setInput] = useState("");
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hydrated = useRef(false);

  async function run(nextSlugs: string[], nextProfile: PartnerProfile) {
    if (!nextSlugs.length) {
      setResult(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slugs: nextSlugs, profile: nextProfile }),
      });
      const data = (await response.json()) as CompareResponse;
      if (!response.ok) throw new Error(data.error ?? "Comparison failed");
      setResult(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const active = loadActiveProfile(seed);
    setProfile(active);
    if (initialSlugs.length) void run(initialSlugs.slice(0, MAX_COLUMNS), active);
    // Seed and initial slugs come from the server and are stable for this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  function addProtocol() {
    setError(null);
    const value = input.trim().toLowerCase();
    const match = options.find((option) => option.slug.toLowerCase() === value || option.name.toLowerCase() === value);
    // A raw slug is accepted too; the API validates it against the catalog.
    const slug = match?.slug ?? (value && !/\s/.test(value) ? value : null);
    if (!slug) {
      setError("Pick a protocol from the suggestion list, or enter an exact slug.");
      return;
    }
    if (selected.includes(slug)) {
      setError("That protocol is already in the comparison.");
      return;
    }
    if (selected.length >= MAX_COLUMNS) {
      setError(`Compare up to ${MAX_COLUMNS} protocols at a time.`);
      return;
    }
    const next = [...selected, slug];
    setSelected(next);
    setInput("");
    void run(next, profile);
  }

  function removeProtocol(slug: string) {
    const next = selected.filter((item) => item !== slug);
    setSelected(next);
    void run(next, profile);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Choose protocols</CardTitle>
            <Badge variant="outline">up to {MAX_COLUMNS}</Badge>
          </div>
          <CardDescription>
            Scores use the active profile from My Protocol. Peer context is recalculated for each protocol&apos;s category.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {selected.length === 0 && <span className="text-sm text-slate-500">No protocols selected.</span>}
            {selected.map((slug) => {
              const option = options.find((item) => item.slug === slug);
              return (
                <span key={slug} className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 py-1 pl-1 pr-3 text-xs">
                  <ProtocolLogo name={option?.name ?? slug} logo={option?.logo} size={22} className="rounded-full" />
                  <span className="text-slate-200">{option?.name ?? slug}</span>
                  <span className="font-mono text-[10px] text-slate-500">{formatUsd(option?.tvl ?? null)}</span>
                  <button type="button" onClick={() => removeProtocol(slug)} aria-label={`Remove ${slug}`} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-800 hover:text-red-300">
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <datalist id="compare-protocol-options">
              {options.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name}{option.category ? ` — ${option.category}` : ""}
                </option>
              ))}
            </datalist>
            <Input
              list="compare-protocol-options"
              aria-label="Protocol slug or name"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addProtocol();
                }
              }}
              placeholder="Type a protocol name or slug"
              className="max-w-md"
            />
            <Button type="button" onClick={addProtocol} disabled={busy || !input.trim()}>
              <Plus className="h-4 w-4" /> Add
            </Button>
            <Button type="button" variant="secondary" onClick={() => void run(selected, profile)} disabled={busy || !selected.length}>
              <GitCompareArrows className="h-4 w-4" /> {busy ? "Comparing…" : "Recompute"}
            </Button>
          </div>
          {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
          {result?.missingSlugs.length ? (
            <p className="text-xs text-amber-300">Not found: {result.missingSlugs.join(", ")}.</p>
          ) : null}
          {result?.warnings.length ? (
            <p role="status" className="text-xs text-amber-300">
              Degraded sources: {result.warnings.map((warning) => warning.key).join(", ") || "unknown"}. Unknown values stay unknown.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {result && result.columns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Side-by-side</CardTitle>
            <CardDescription>
              Profile {result.profileId} · computed {formatTimestamp(result.generatedAt)} · green marks the best known value in a row.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <caption className="sr-only">Side-by-side comparison using the active profile.</caption>
              <thead>
                <tr className="border-b border-slate-700">
                  <th scope="col" className="w-48 py-3 pr-4 text-xs uppercase tracking-wide text-slate-500">Metric</th>
                  {result.columns.map((column) => (
                    <th key={column.slug} scope="col" className="py-3 pr-4 align-bottom">
                      <div className="flex items-center gap-2">
                        <ProtocolLogo name={column.name} logo={column.logo} size={28} />
                        <Link href={`/protocol/${encodeURIComponent(column.slug)}`} className="block font-medium text-slate-100 hover:text-emerald-300 hover:underline">
                          {column.name}
                        </Link>
                      </div>
                      <span className="mt-1 block font-mono text-[10px] text-slate-500">{column.slug}</span>
                      <ScoreBadge score={column.score} confidenceLabel={column.confidenceLabel} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.key} className="border-b border-slate-800/70 last:border-0">
                    <th scope="row" className="py-2 pr-4 align-top text-xs font-medium text-slate-400" title={row.note}>
                      {row.label}
                      {row.note && <span className="mt-1 block max-w-[190px] text-[10px] font-normal text-slate-400">{row.note}</span>}
                    </th>
                    {row.cells.map((cell, index) => (
                      <td
                        key={`${row.key}-${result.columns[index]?.slug ?? index}`}
                        className={cn(
                          "py-2 pr-4 align-top font-mono text-xs",
                          !cell.known ? "text-slate-400" : cell.best ? "font-semibold text-emerald-300" : "text-slate-200",
                        )}
                      >
                        {cell.text}
                        {cell.best && <span className="ml-1 text-[10px] uppercase text-emerald-300">best</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-4 text-[11px] text-slate-400">
              {UNKNOWN} means the selected source supplied no value; it is never rendered as zero or an average.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
