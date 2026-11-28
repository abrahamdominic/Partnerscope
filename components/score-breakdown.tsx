"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ScoreResult, SubScore } from "@/lib/services/scoring";
import { cn, formatNumber, formatTimestamp } from "@/lib/utils";

export function ScoreBadge({ score, confidenceLabel }: { score: number | null; confidenceLabel?: string }) {
  if (score === null) return <Badge variant="warning">unknown</Badge>;
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-lg font-semibold tabular-nums text-emerald-300">{score.toFixed(1)}</span>
      <span className="text-[10px] uppercase tracking-wide text-slate-500">/100</span>
      {confidenceLabel && (
        <Badge variant={confidenceLabel === "high" ? "default" : confidenceLabel === "medium" ? "secondary" : "warning"}>
          {confidenceLabel} confidence
        </Badge>
      )}
    </span>
  );
}

export function ScoreMeter({ score }: { score: number | null }) {
  const width = score === null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
      <div
        className={cn("h-full rounded-full", score === null ? "bg-transparent" : "bg-emerald-400")}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function Criterion({ criterion }: { criterion: SubScore }) {
  return (
    <details className="rounded-lg border border-slate-800 bg-slate-950/40 p-3" open={criterion.value === null}>
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="font-medium text-slate-200">{criterion.label}</span>
          <span className="text-[11px] text-slate-500">
            weight {criterion.weight}% · applied {Math.round(criterion.appliedWeight * 100)}%
          </span>
        </span>
        <span className={criterion.value === null ? "text-slate-500" : "font-mono text-emerald-300"}>
          {criterion.value === null ? "unknown" : `${(criterion.value * 100).toFixed(0)}%`}
        </span>
      </summary>
      <p className="mt-2 text-xs text-slate-400">{criterion.reason}</p>
      {criterion.evidence.length > 0 && (
        <div className="mt-3 space-y-2">
          {criterion.evidence.map((item, index) => (
            <div key={`${item.key}-${index}`} className="rounded-md bg-slate-900/70 p-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-300">{item.label}</span>
                <span className="font-mono text-slate-200">{item.display}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>source: {item.source}</span>
                <span>chain: {item.chain}</span>
                {item.blockNumber !== null && <span>block: {item.blockNumber}</span>}
                {item.observedAt && <span>observed: {formatTimestamp(item.observedAt)}</span>}
                {item.sourceUrl && (
                  <Link href={item.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-400 hover:underline">
                    open source <span className="sr-only">(opens in new tab)</span><ExternalLink aria-hidden="true" className="h-3 w-3" />
                  </Link>
                )}
              </div>
              {item.note && <p className="mt-1 text-[11px] text-amber-300/80">{item.note}</p>}
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

export function ScoreExplanation({ result, className }: { result: ScoreResult; className?: string }) {
  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Partner Score</p>
          <ScoreBadge score={result.score} confidenceLabel={result.confidenceLabel} />
        </div>
        <div className="text-right text-xs text-slate-400">
          <p>confidence {formatNumber(result.confidence, 2)}</p>
          <p>coverage {formatNumber(result.coverage * 100, 0)}% · factor {formatNumber(result.evidenceFactor * 100, 0)}%</p>
          <p>profile {result.profileId}</p>
        </div>
      </div>
      <ScoreMeter score={result.score} />
      <p className="text-sm text-slate-300">{result.reason}</p>
      <div className="flex flex-wrap gap-2 text-xs">
        <Badge variant="secondary">peer cohort: {result.peer.cohort}</Badge>
        <Badge variant="outline">{result.peer.size} peers</Badge>
        {result.peer.tvl.percentile !== null && (
          <Badge variant="outline">TVL p{formatNumber(result.peer.tvl.percentile, 0)}</Badge>
        )}
        {result.peer.fees24h.percentile !== null && (
          <Badge variant="outline">fee p{formatNumber(result.peer.fees24h.percentile, 0)}</Badge>
        )}
        {result.peer.volume24h.percentile !== null && (
          <Badge variant="outline">volume p{formatNumber(result.peer.volume24h.percentile, 0)}</Badge>
        )}
      </div>
      {result.missing.length > 0 && (
        <p className="text-xs text-amber-300/80">
          Unknown criteria: {result.missing.join(", ")}. Their weights were removed, not treated as zero.
        </p>
      )}
      <div className="space-y-2">
        {result.criteria.map((criterion) => (
          <Criterion key={criterion.key} criterion={criterion} />
        ))}
      </div>
    </div>
  );
}
