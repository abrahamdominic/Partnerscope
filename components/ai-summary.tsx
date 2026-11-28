"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { PartnerProfile } from "@/lib/profiles";
import { loadActiveProfile } from "@/lib/profiles/local";
import type { AiSummaryStatus } from "@/lib/services/ai-summary";
import type { AiSummaryResponse } from "@/lib/services/ai-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTimestamp } from "@/lib/utils";

export function AiSummary({
  slug,
  seed,
  status,
}: {
  slug: string;
  seed: PartnerProfile;
  status: AiSummaryStatus;
}) {
  const [profile, setProfile] = useState(seed);
  const [result, setResult] = useState<AiSummaryResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setProfile(loadActiveProfile(seed));
  }, [seed]);

  if (!status.enabled) {
    return (
      <Card className="border-slate-800 bg-slate-950/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-slate-500" /> AI summary
          </CardTitle>
          <CardDescription>Optional and off by default.</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="status" className="text-xs text-slate-400">{status.reason}</p>
          <p className="mt-2 text-[11px] text-slate-400">
            The Partner Score is always computed by the deterministic engine, with or without this feature.
          </p>
        </CardContent>
      </Card>
    );
  }

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/ai-summary", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, profile }),
      });
      const data = (await response.json()) as AiSummaryResponse & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Summary failed");
      setResult(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-emerald-500/20 bg-emerald-500/[0.03]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-emerald-400" /> AI summary
          </CardTitle>
          <Badge variant="outline">narrative only</Badge>
        </div>
        <CardDescription>
          Generated from the same evidence packet shown below. It never sets or changes the Partner Score, weights or ranking.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button type="button" variant="secondary" size="sm" onClick={() => void generate()} disabled={busy}>
          <Sparkles className="h-3.5 w-3.5" /> {busy ? "Generating…" : (result ? "Regenerate summary" : "Generate summary")}
        </Button>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
        {result?.summary && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-sm leading-relaxed text-slate-200">{result.summary}</p>
            <p className="mt-2 text-[11px] text-slate-500">
              model {result.model} · {formatTimestamp(result.generatedAt)} · source {result.sourceUrl}
              {result.responseId ? ` · response ${result.responseId}` : ""}
            </p>
          </div>
        )}
        {result && !result.summary && <p role="status" className="text-xs text-amber-300">{result.reason ?? "No summary was returned."}</p>}
        {result?.warnings.length ? (
          <p role="status" className="text-[11px] text-amber-300">Source warnings: {result.warnings.join("; ")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
