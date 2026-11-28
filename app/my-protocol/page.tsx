import { ProfileWorkbench } from "@/components/profile-workbench";
import { getCategories, getSyncStatuses } from "@/lib/services/catalog";
import { loadSeedProfile } from "@/lib/profiles/seed";

export const dynamic = "force-dynamic";

export default async function MyProtocolPage() {
  const [seed, categories, statuses] = await Promise.all([
    Promise.resolve(loadSeedProfile()),
    getCategories(),
    getSyncStatuses(),
  ]);

  return (
    <div className="mx-auto max-w-[1500px]">
      <header className="mb-6">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 2</span>
          <span className="text-xs text-slate-500">Profiles and scoring</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">My Protocol</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-400">
          Shape the partnership thesis, set weights, then rank the catalog into an explainable shortlist. Unknown data stays unknown and is excluded from the weighted average.
        </p>
      </header>
      <ProfileWorkbench seed={seed} categories={categories} statuses={statuses} />
    </div>
  );
}
