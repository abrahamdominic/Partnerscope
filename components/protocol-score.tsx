"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScoreExplanation } from "@/components/score-breakdown";
import { loadActiveProfile } from "@/lib/profiles/local";
import type { PartnerProfile } from "@/lib/profiles";
import type { ScoreResult } from "@/lib/services/scoring";
import { cn } from "@/lib/utils";

export function ProtocolScore({ slug, seed }: { slug: string; seed: PartnerProfile }) {
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profile = typeof window === "undefined" ? seed : loadActiveProfile(seed);
      const response = await fetch("/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, profile }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Scoring failed");
      setResult(data.result as ScoreResult);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, [slug, seed]);

  useEffect(() => {
    void run();
  }, [run]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Partner Score</CardTitle>
            <CardDescription>
              Uses the profile saved in this browser, or the seed profile. Edit weights in My Protocol.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void run()} disabled={loading}>
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Recalculate
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
        {!result && loading && <p role="status" className="text-sm text-slate-400">Scoring…</p>}
        {result && <ScoreExplanation result={result} />}
        <Link href="/my-protocol" className="mt-4 inline-block text-xs text-emerald-400 hover:underline">
          Edit profile and weights →
        </Link>
      </CardContent>
    </Card>
  );
}
