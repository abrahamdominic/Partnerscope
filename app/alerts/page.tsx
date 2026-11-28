import { AlertsPanel } from "@/components/alerts-panel";
import { Badge } from "@/components/ui/badge";
import { discoverProtocols, getSyncStatuses } from "@/lib/services/catalog";
import { listAlerts } from "@/lib/services/alerts";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const [alerts, rows, statuses] = await Promise.all([
    listAlerts({ limit: 200 }),
    discoverProtocols({ limit: 300 }),
    getSyncStatuses(),
  ]);
  const options = rows.map((row) => ({ slug: row.slug, name: row.name }));

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 5</span>
          <Badge variant="outline">sourced local alerts</Badge>
          <Badge variant="secondary">no outbound messages</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Alerts</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          Track TVL moves from cached DefiLlama history and manual admin/incident observations. Scans are deterministic, deduplicated and read-only; a missing or zero baseline never becomes an invented percentage.
        </p>
      </header>
      <AlertsPanel initialAlerts={alerts} options={options} statuses={statuses} />
    </div>
  );
}
