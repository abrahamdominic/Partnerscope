"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, RefreshCw, Upload, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProtocolLogo } from "@/components/protocol-logo";
import { ScoreBadge, ScoreExplanation, ScoreMeter } from "@/components/score-breakdown";
import { SourceStatus } from "@/components/source-status";
import { CHAINS } from "@/lib/chains";
import {
  CRITERIA_KEYS,
  parseProfile,
  weightSum,
  type PartnerProfile,
  type ScoreWeights,
} from "@/lib/profiles";
import { loadActiveProfile, loadLocalProfiles, saveActiveProfile } from "@/lib/profiles/local";
import type { SyncStatus } from "@/lib/services/catalog";
import type { ShortlistEntry } from "@/lib/services/shortlist";
import { cn, formatUsd, UNKNOWN } from "@/lib/utils";

const CRITERIA_LABELS: Record<keyof ScoreWeights, string> = {
  traction: "Traction",
  activity: "Activity",
  reachability: "Reachability",
  chainFit: "Chain fit",
  transparency: "Transparency",
  profileFit: "Profile fit",
};

const ALL = "__all__";
const GITHUB_KINDS = new Set([
  "github_repo",
  "github_stars",
  "github_forks",
  "github_open_issues",
  "github_pushed_at",
  "github_archived",
  "github_weekly_commits_52w",
  "github_active_weeks_52w",
]);

function toList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function fromList(items: string[]): string {
  return items.join(", ");
}

interface ApiWarning {
  key: string;
  status: string;
  error: string | null;
}

export function ProfileWorkbench({
  seed,
  categories,
  statuses,
}: {
  seed: PartnerProfile;
  categories: string[];
  statuses: SyncStatus[];
}) {
  const [draft, setDraft] = useState<PartnerProfile>(seed);
  const [active, setActive] = useState<PartnerProfile>(seed);
  const [savedProfiles, setSavedProfiles] = useState<PartnerProfile[]>([]);
  const [entries, setEntries] = useState<ShortlistEntry[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(ALL);
  const [chain, setChain] = useState(ALL);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [apiWarnings, setApiWarnings] = useState<ApiWarning[]>([]);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hydrated = useRef(false);

  const weightTotal = weightSum(draft.weights);
  const weightsValid = Math.abs(weightTotal - 100) < 0.001;

  async function runShortlist(profileToUse: PartnerProfile = active) {
    setBusy("shortlist");
    setError(null);
    try {
      const parsed = parseProfile(profileToUse);
      const response = await fetch("/api/shortlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          profile: parsed,
          q: q.trim() || undefined,
          category: category === ALL ? undefined : category,
          chain: chain === ALL ? undefined : chain,
          limit: 100,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Shortlist request failed");
      setEntries(data.entries as ShortlistEntry[]);
      setApiWarnings(data.warnings ?? []);
      setGeneratedAt(data.generatedAt ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const local = loadLocalProfiles();
    const activeProfile = loadActiveProfile(seed);
    setSavedProfiles(local);
    setActive(activeProfile);
    setDraft(activeProfile);
    void runShortlist(activeProfile);
    // Seed is supplied by the server and stable for the lifetime of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  function updateWeight(key: keyof ScoreWeights, value: number) {
    setDraft((previous) => ({
      ...previous,
      weights: { ...previous.weights, [key]: Number.isFinite(value) ? value : 0 },
    }));
  }

  function normalizeWeights() {
    const total = weightSum(draft.weights);
    if (total <= 0) return;
    const keys = [...CRITERIA_KEYS];
    const normalized = keys.map((key) => Math.round((draft.weights[key] * 1000) / total) / 10);
    const drift = Math.round((100 - normalized.reduce((sum, value) => sum + value, 0)) * 10) / 10;
    normalized[normalized.length - 1] = Math.round((normalized[normalized.length - 1] + drift) * 10) / 10;
    setDraft((previous) => ({
      ...previous,
      weights: Object.fromEntries(keys.map((key, index) => [key, normalized[index]])) as ScoreWeights,
    }));
  }

  function saveProfile() {
    setError(null);
    setNotice(null);
    try {
      const parsed = parseProfile(draft);
      setSavedProfiles(saveActiveProfile(parsed));
      setActive(parsed);
      setDraft(parsed);
      setNotice(`Saved “${parsed.name}” in this browser.`);
      if (entries.length) void runShortlist(parsed);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function exportProfile() {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${draft.id || "partner-profile"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("Profile JSON downloaded.");
  }

  async function importProfile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const parsed = parseProfile(JSON.parse(await file.text()));
      setDraft(parsed);
      setNotice(`Imported “${parsed.name}”. Save to make it active.`);
    } catch (caught) {
      setError(`Import failed: ${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  async function refreshGitHub() {
    const slugs = entries.slice(0, 10).map((entry) => entry.candidate.slug);
    if (!slugs.length) {
      setError("Build a shortlist first, then refresh GitHub signals for its top 10 candidates.");
      return;
    }
    setBusy("github");
    setError(null);
    try {
      const response = await fetch("/api/github/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slugs }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "GitHub sync failed");
      setNotice(`GitHub signals refreshed: ${data.updated}/${data.attempted} repositories.`);
      await runShortlist(active);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  }

  const rankedCount = entries.filter((entry) => entry.score.score !== null).length;
  const unknownCount = entries.length - rankedCount;

  return (
    <div className="space-y-6">
      <SourceStatus statuses={statuses} />
      {apiWarnings.length > 0 && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          Degraded sources: {apiWarnings.map((warning) => `${warning.key} (${warning.status})`).join(", ")}. Unknown fields remain unknown.
        </div>
      )}
      {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</div>}

      <div className="grid gap-6 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>My profile</CardTitle>
              <Badge variant="outline">local + JSON</Badge>
            </div>
            <CardDescription>
              The Plether profile is a seed config, not hardcoded logic. Edit it, save it in this browser, or import/export JSON.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400" htmlFor="profile-name">Profile name</label>
              <Input
                id="profile-name"
                value={draft.name}
                onChange={(event) => setDraft((previous) => ({ ...previous, name: event.target.value }))}
              />
            </div>

            {savedProfiles.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-400">Saved profiles</label>
                <Select
                  value={active.id}
                  onValueChange={(id) => {
                    const chosen = savedProfiles.find((profile) => profile.id === id);
                    if (chosen) {
                      setActive(chosen);
                      setDraft(chosen);
                      void runShortlist(chosen);
                    }
                  }}
                >
                  <SelectTrigger aria-label="Select saved profile"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {savedProfiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>{profile.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400" htmlFor="profile-categories">Preferred categories</label>
              <Input
                id="profile-categories"
                value={fromList(draft.categoryPreferences)}
                onChange={(event) => setDraft((previous) => ({ ...previous, categoryPreferences: toList(event.target.value) }))}
                placeholder="Stablecoin, DEXs, Lending"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400" htmlFor="profile-chains">Preferred chains</label>
              <Input
                id="profile-chains"
                value={fromList(draft.chainPreferences)}
                onChange={(event) => setDraft((previous) => ({ ...previous, chainPreferences: toList(event.target.value) }))}
                placeholder="Ethereum, Arbitrum, Base"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400" htmlFor="profile-partner-types">Partner types</label>
              <Input
                id="profile-partner-types"
                value={fromList(draft.partnerTypes)}
                onChange={(event) => setDraft((previous) => ({ ...previous, partnerTypes: toList(event.target.value) }))}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400" htmlFor="profile-excluded">Excluded categories</label>
              <Input
                id="profile-excluded"
                value={fromList(draft.excludedCategories)}
                onChange={(event) => setDraft((previous) => ({ ...previous, excludedCategories: toList(event.target.value) }))}
              />
            </div>

            <div className="rounded-lg border border-slate-800 p-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Weights</span>
                <span className={cn("font-mono text-xs", weightsValid ? "text-emerald-400" : "text-amber-300")}>
                  sum {weightTotal}
                </span>
              </div>
              <div className="space-y-3">
                {CRITERIA_KEYS.map((key) => (
                  <div key={key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <label htmlFor={`weight-${key}`} className="text-slate-300">{CRITERIA_LABELS[key]}</label>
                      <span className="font-mono text-slate-400">{draft.weights[key]}%</span>
                    </div>
                    <input
                      id={`weight-${key}`}
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={draft.weights[key]}
                      onChange={(event) => updateWeight(key, Number(event.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>
                ))}
              </div>
              {!weightsValid && (
                <Button variant="outline" size="sm" className="mt-3 w-full" onClick={normalizeWeights}>
                  <Wand2 className="h-3.5 w-3.5" /> Normalize to 100
                </Button>
              )}
            </div>

            <details className="rounded-lg border border-slate-800 p-3 text-xs">
              <summary className="cursor-pointer text-slate-300">Scoring thresholds</summary>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(Object.keys(draft.thresholds) as Array<keyof PartnerProfile["thresholds"]>).map((key) => (
                  <label key={key} className="space-y-1">
                    <span className="block text-[11px] text-slate-500">{key}</span>
                    <Input
                      type="number"
                      min={1}
                      value={draft.thresholds[key]}
                      onChange={(event) =>
                        setDraft((previous) => ({
                          ...previous,
                          thresholds: { ...previous.thresholds, [key]: Number(event.target.value) },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </details>

            <div className="flex flex-wrap gap-2">
              <Button onClick={saveProfile} disabled={!weightsValid}>Save profile</Button>
              <Button variant="secondary" onClick={exportProfile}>Download JSON</Button>
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Import
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(event) => void importProfile(event.target.files?.[0])}
              />
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(seed);
                  setNotice("Seed profile loaded. Save to apply it.");
                }}
              >
                Reset to seed
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Weighted shortlist</CardTitle>
                <CardDescription>
                  {rankedCount} scored · {unknownCount} unknown · generated {generatedAt ? new Date(generatedAt).toLocaleTimeString() : "—"}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void refreshGitHub()} disabled={busy !== null}>
                  <RefreshCw className={cn("h-3.5 w-3.5", busy === "github" && "animate-spin")} />
                  Refresh GitHub (top 10)
                </Button>
                <Button size="sm" onClick={() => void runShortlist()} disabled={!weightsValid || busy !== null}>
                  {busy === "shortlist" ? "Ranking…" : "Re-rank"}
                </Button>
              </div>
            </div>
            <CardDescription className="mt-2">
              Unauthenticated GitHub access is limited to 60 requests/hour; set a server-side GITHUB_TOKEN for a larger budget.
            </CardDescription>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Filter shortlist…" aria-label="Filter shortlist" />
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="sm:w-52" aria-label="Shortlist category"><SelectValue placeholder="All categories" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All categories</SelectItem>
                  {categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={chain} onValueChange={setChain}>
                <SelectTrigger className="sm:w-44" aria-label="Shortlist chain"><SelectValue placeholder="All chains" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All chains</SelectItem>
                  {CHAINS.map((item) => <SelectItem key={item.key} value={item.name}>{item.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            {!entries.length ? (
              <div className="rounded-lg border border-dashed border-slate-700 p-10 text-center text-sm text-slate-400">
                {busy === "shortlist" ? "Scoring candidates…" : "No candidates matched these filters."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-800">
                      <th scope="col" className="py-2 pr-3">#</th>
                      <th scope="col" className="py-2 pr-3">Protocol</th>
                      <th scope="col" className="py-2 pr-3">Score</th>
                      <th scope="col" className="py-2 pr-3">Traction</th>
                      <th scope="col" className="py-2 pr-3">Reach</th>
                      <th scope="col" className="py-2 pr-3">Fit</th>
                      <th scope="col" className="py-2 pr-3">TVL</th>
                      <th scope="col" className="py-2 pr-3">Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry, index) => {
                      const byKey = new Map(entry.score.criteria.map((criterion) => [criterion.key, criterion.value]));
                      const hasGitHub = entry.candidate.metrics.some((metric) => GITHUB_KINDS.has(metric.kind));
                      return (
                        <tr key={entry.candidate.slug} className="border-b border-slate-800/60 last:border-0">
                          <td className="py-3 pr-3 font-mono text-xs text-slate-500">{index + 1}</td>
                          <td className="py-3 pr-3">
                            <span className="flex items-center gap-2">
                              <ProtocolLogo name={entry.candidate.name} logo={entry.candidate.logo} size={24} />
                              <Link href={`/protocol/${encodeURIComponent(entry.candidate.slug)}`} className="font-medium hover:text-emerald-300">
                                {entry.candidate.name}
                              </Link>
                            </span>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                              <span>{entry.candidate.category ?? UNKNOWN}</span>
                              {entry.minTvlStatus === "unknown" && <Badge variant="warning">min TVL unknown</Badge>}
                              {entry.score.excluded && <Badge variant="danger">excluded</Badge>}
                              {!hasGitHub && <Badge variant="outline">no GitHub signals</Badge>}
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <ScoreBadge score={entry.score.score} />
                            <div className="mt-1 w-24"><ScoreMeter score={entry.score.score} /></div>
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs text-slate-300">
                            {pct(byKey.get("traction"))}
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs text-slate-300">
                            {pct(byKey.get("reachability"))}
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs text-slate-300">
                            {pct(byKey.get("profileFit"))}
                          </td>
                          <td className="py-3 pr-3 tabular-nums text-slate-300">{formatUsd(entry.candidate.tvl)}</td>
                          <td className="py-3 pr-3">
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button variant="ghost" size="sm" className="min-h-9 px-2 text-xs">
                                  Explain <ExternalLink aria-hidden="true" className="h-3 w-3" />
                                </Button>
                              </DialogTrigger>
                              <DialogContent className="max-h-[85vh] overflow-y-auto">
                                <DialogHeader>
                                  <DialogTitle>{entry.candidate.name} — score evidence</DialogTitle>
                                  <DialogDescription>
                                    Profile {entry.score.profileId} · computed {new Date(entry.score.computedAt).toLocaleString()}
                                  </DialogDescription>
                                </DialogHeader>
                                <ScoreExplanation result={entry.score} />
                              </DialogContent>
                            </Dialog>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? UNKNOWN : `${(value * 100).toFixed(0)}%`;
}
