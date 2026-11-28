import { Suspense } from "react";
import { DiscoverFilters } from "@/components/discover-filters";
import { DiscoverTable } from "@/components/discover-table";
import { SourceStatus } from "@/components/source-status";
import { SyncButton } from "@/components/sync-button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { discoverProtocols, getCategories, getSyncStatuses } from "@/lib/services/catalog";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ q?: string; category?: string; chain?: string }>;

export default async function DiscoverPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const [rows, categories, statuses] = await Promise.all([
    discoverProtocols({
      q: params.q,
      category: params.category,
      chain: params.chain,
      limit: 300,
    }),
    getCategories(),
    getSyncStatuses(),
  ]);

  return (
    <div className="mx-auto max-w-[1500px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 1</span>
            <Badge variant="outline">DefiLlama catalog</Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Discover</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Searchable partnership candidate universe, ranked by TVL until your weighted profile score is applied. Unknown values stay unknown.
          </p>
        </div>
        <SyncButton />
      </header>

      <SourceStatus statuses={statuses} />

      <Suspense fallback={<Skeleton className="mb-5 h-9 w-full" />}>
        <DiscoverFilters categories={categories} />
      </Suspense>

      <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
        <span>{rows.length} protocols shown</span>
        <span>Select a column header to sort</span>
      </div>
      <DiscoverTable rows={rows} />
    </div>
  );
}
