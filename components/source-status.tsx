import { AlertTriangle, CheckCircle2, Clock3 } from "lucide-react";
import type { SyncStatus } from "@/lib/services/catalog";
import { formatAge } from "@/lib/utils";

export function SourceStatus({ statuses }: { statuses: SyncStatus[] }) {
  if (!statuses.length) {
    return (
      <div role="alert" className="mb-5 flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-medium">No catalog data yet</p>
          <p className="mt-1 text-amber-200/70">Run the first sync to populate the ranked shortlist.</p>
        </div>
      </div>
    );
  }

  const failed = statuses.filter((s) => s.status === "failed");
  const latest = statuses.reduce<number | null>(
    (max, s) => Math.max(max ?? 0, s.lastSuccessAt ?? 0) || max,
    null,
  );

  if (failed.length) {
    return (
      <div role="alert" className="mb-5 flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p className="font-medium">
            Partial data: {failed.map((f) => f.key.replace("catalog:", "")).join(", ")} failed
          </p>
          <p className="mt-1 text-amber-200/70">
            Showing last known values and clearly marked unknown fields. {failed[0]?.lastError?.slice(0, 180)}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div role="status" className="mb-5 flex items-center gap-2 text-xs text-slate-400">
      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
      <span>All catalog sources healthy</span>
      <span aria-hidden="true" className="text-slate-500">•</span>
      <Clock3 className="h-3.5 w-3.5" />
      <span>Last source observation: {formatAge(latest)}</span>
    </div>
  );
}
