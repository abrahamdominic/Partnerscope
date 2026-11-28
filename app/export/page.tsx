import { ExportPanel } from "@/components/export-panel";
import { Badge } from "@/components/ui/badge";
import { getSyncStatuses } from "@/lib/services/catalog";
import { loadSeedProfile } from "@/lib/profiles/seed";

export const dynamic = "force-dynamic";

export default async function ExportPage() {
  const statuses = await getSyncStatuses();
  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 4</span>
          <Badge variant="outline">browser-generated files</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Export</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          Download the ranked shortlist, a Markdown partnership brief, pipeline leads and the full JSON package. Exports keep source status and unknown values intact.
        </p>
      </header>
      <ExportPanel seed={loadSeedProfile()} statuses={statuses} />
    </div>
  );
}
