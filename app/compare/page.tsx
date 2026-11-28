import { ComparePanel } from "@/components/compare-panel";
import { Badge } from "@/components/ui/badge";
import { discoverProtocols, getSyncStatuses } from "@/lib/services/catalog";
import { loadSeedProfile } from "@/lib/profiles/seed";

export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ slugs?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.slugs) ? params.slugs[0] : params.slugs;
  const initialSlugs = raw ? raw.split(",").map((slug) => slug.trim()).filter(Boolean).slice(0, 4) : [];
  const [rows, statuses] = await Promise.all([
    discoverProtocols({ limit: 300 }),
    getSyncStatuses(),
  ]);
  const options = rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    category: row.category,
    tvl: row.tvl,
    logo: row.logo,
  }));

  return (
    <div className="mx-auto max-w-[1500px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 4</span>
          <Badge variant="outline">explainable comparison</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Compare</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          Put up to four candidates side by side using the active profile from My Protocol. Sub-scores, peer percentiles and provenance stay visible; absent data is shown as unknown.
        </p>
      </header>
      <ComparePanel options={options} seed={loadSeedProfile()} initialSlugs={initialSlugs} />
    </div>
  );
}
