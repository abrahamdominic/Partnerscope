import { PipelineBoard } from "@/components/pipeline-board";
import { Badge } from "@/components/ui/badge";
import { discoverProtocols, getSyncStatuses } from "@/lib/services/catalog";
import { listPipelineLeads } from "@/lib/services/pipeline";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  const [leads, rows, statuses] = await Promise.all([
    listPipelineLeads(),
    discoverProtocols({ limit: 300 }),
    getSyncStatuses(),
  ]);
  const options = rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    category: row.category,
  }));

  return (
    <div className="mx-auto max-w-[1500px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 4</span>
          <Badge variant="outline">local workflow</Badge>
          <Badge variant="secondary">no outbound messages</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Pipeline</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          Track partnership leads, notes and next steps. Stages are planning labels only: nothing here contacts a protocol, sends a message or changes anything onchain.
        </p>
      </header>
      <PipelineBoard initialLeads={leads} options={options} statuses={statuses} />
    </div>
  );
}
