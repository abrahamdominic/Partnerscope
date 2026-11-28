import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ExternalLink, GitBranch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiSummary } from "@/components/ai-summary";
import { GithubRefreshButton } from "@/components/github-refresh-button";
import { ProtocolLogo } from "@/components/protocol-logo";
import { ProtocolScore } from "@/components/protocol-score";
import { SourceStatus } from "@/components/source-status";
import { TvlChart } from "@/components/tvl-chart";
import { getProtocolBySlug, getSyncStatuses } from "@/lib/services/catalog";
import { getProtocolReport } from "@/lib/services/shortlist";
import { listOnchainReports } from "@/lib/services/onchain-reports";
import { syncProtocolDetail } from "@/lib/services/sync";
import { loadSeedProfile } from "@/lib/profiles/seed";
import { getAiSummaryStatus } from "@/lib/services/ai-summary";
import { UNKNOWN, formatAge, formatNumber, formatPercent, formatTimestamp, formatUsd } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ProtocolPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug);
  const row = await getProtocolBySlug(slug);
  if (!row) notFound();

  const statuses = await getSyncStatuses();
  const detailStatus = statuses.find((status) => status.key === `protocol:${slug}`);
  const detailFresh = detailStatus?.lastSuccessAt && Date.now() - detailStatus.lastSuccessAt < 15 * 60_000;
  let detailError: string | null = null;
  // Stablecoin candidates have no DefiLlama /protocol/{slug} detail endpoint.
  if (!slug.startsWith("stablecoin:") && !detailFresh) {
    try {
      await syncProtocolDetail(slug);
    } catch (error) {
      detailError = error instanceof Error ? error.message : String(error);
    }
  }

  const [{ candidate, chart, chains, history }, seed, onchainReports] = await Promise.all([
    getProtocolReport(slug),
    Promise.resolve(loadSeedProfile()),
    listOnchainReports({ protocolSlug: slug, limit: 10 }),
  ]);

  const metrics = candidate?.metrics ?? [];
  const githubRepo = metrics.find((metric) => metric.kind === "github_repo")?.valueText ?? null;
  const metricValue = (kind: string) => metrics.find((metric) => metric.kind === kind)?.value ?? null;
  const sourceRows = [
    {
      kind: "catalog",
      source: row.source,
      sourceUrl: row.sourceUrl,
      observedAt: row.observedAt,
      chain: "all",
      blockNumber: null,
    },
    ...metrics.map((metric) => ({
      kind: metric.kind,
      source: metric.source,
      sourceUrl: metric.sourceUrl,
      observedAt: metric.observedAt,
      chain: metric.chain,
      blockNumber: metric.blockNumber,
    })),
    ...onchainReports.map((item) => ({
      kind: "onchain-report",
      source: "etherscan-v2+rpc",
      sourceUrl: item.report.explorer?.sourceUrl ?? null,
      observedAt: item.createdAt,
      chain: item.chain,
      blockNumber: item.toBlock,
    })),
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 2</span>
          <Badge variant="outline">{row.category ?? UNKNOWN}</Badge>
          <span className="text-xs text-slate-500">observed {formatAge(row.observedAt)}</span>
        </div>
        <div className="flex items-start gap-4">
          <ProtocolLogo name={row.displayName || row.name} logo={row.logo} size={48} className="rounded-xl" />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
              {row.displayName || row.name}
            </h1>
            <p className="mt-1 font-mono text-xs text-slate-500">{row.slug}</p>
          </div>
        </div>
        {row.description && <p className="mt-3 max-w-3xl text-sm text-slate-300">{row.description}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {row.url && (
            <a href={row.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline">
              Website <span className="sr-only">(opens in new tab)</span><ExternalLink aria-hidden="true" className="h-3 w-3" />
            </a>
          )}
          {githubRepo && (
            <a href={`https://github.com/${githubRepo}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline">
              <GitBranch aria-hidden="true" className="h-3 w-3" /> {githubRepo}<span className="sr-only">(opens in new tab)</span>
            </a>
          )}
          <Link href="/discover" className="text-xs text-slate-400 hover:text-slate-200">← Discover</Link>
        </div>
      </header>

      <SourceStatus statuses={statuses} />
      {detailError && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">DefiLlama detail is unavailable for this protocol.</p>
            <p className="mt-1 text-amber-200/70">Showing catalog and cached values only. {detailError.slice(0, 240)}</p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="TVL" value={formatUsd(row.tvl)} />
        <StatCard label="7d change" value={formatPercent(row.change7d)} />
        <StatCard label="Fees 24h" value={formatUsd(metricValue("fees_24h"))} />
        <StatCard label="Volume 24h" value={formatUsd(metricValue("dex_volume_24h"))} />
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="metrics">Metrics & provenance</TabsTrigger>
          <TabsTrigger value="onchain">Onchain ({onchainReports.length})</TabsTrigger>
          <TabsTrigger value="score">Score</TabsTrigger>
          <TabsTrigger value="sources">Sources</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>TVL history</CardTitle>
              <CardDescription>
                Daily observations from DefiLlama. Unknown days are omitted, never filled with zero.
              </CardDescription>
            </CardHeader>
            <CardContent><TvlChart data={chart} chains={chains} /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Reachability signals</CardTitle>
                  <CardDescription>Read-only GitHub REST data with its own cache and rate limit.</CardDescription>
                </div>
                <GithubRefreshButton slug={slug} disabled={!githubRepo} />
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Stars" value={formatNumber(metricValue("github_stars"))} />
              <StatCard label="Commits / 52w" value={formatNumber(metricValue("github_weekly_commits_52w"))} />
              <StatCard label="Active weeks" value={formatNumber(metricValue("github_active_weeks_52w"))} />
              <StatCard label="Pushed at" value={metrics.find((m) => m.kind === "github_pushed_at")?.valueText ?? UNKNOWN} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="metrics">
          <Card>
            <CardHeader>
              <CardTitle>Metric observations</CardTitle>
              <CardDescription>Every value keeps its source, timestamp, chain and nullable block number.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Metric observations with provenance.</caption>
                <thead className="uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th scope="col" className="py-2 pr-3">Metric</th>
                    <th scope="col" className="py-2 pr-3">Value</th>
                    <th scope="col" className="py-2 pr-3">Unit</th>
                    <th scope="col" className="py-2 pr-3">Chain</th>
                    <th scope="col" className="py-2 pr-3">Block</th>
                    <th scope="col" className="py-2 pr-3">Source</th>
                    <th scope="col" className="py-2 pr-3">Observed</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.length === 0 && (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-400">No metric observations yet.</td></tr>
                  )}
                  {metrics.map((metric, index) => (
                    <tr key={`${metric.kind}-${metric.chain}-${index}`} className="border-b border-slate-800/60 last:border-0">
                      <td className="py-2 pr-3 font-medium text-slate-200">{metric.kind}</td>
                      <td className="py-2 pr-3 font-mono text-slate-300">
                        {metric.value !== null ? formatNumber(metric.value, 2) : (metric.valueText ?? UNKNOWN)}
                      </td>
                      <td className="py-2 pr-3 text-slate-500">{metric.unit ?? "—"}</td>
                      <td className="py-2 pr-3 text-slate-400">{metric.chain}</td>
                      <td className="py-2 pr-3 font-mono text-slate-500">{metric.blockNumber ?? "—"}</td>
                      <td className="py-2 pr-3 text-slate-400">{metric.source}</td>
                      <td className="py-2 pr-3 text-slate-500">{formatTimestamp(metric.observedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="onchain">
          <Card>
            <CardHeader>
              <CardTitle>Onchain reports</CardTitle>
              <CardDescription>
                Saved read-only contract snapshots linked to this protocol. Each report keeps its own block range and source ledger.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {onchainReports.length === 0 && (
                <p className="text-sm text-slate-400">
                  No report linked yet. Build one from the <Link href={`/onchain?protocol=${encodeURIComponent(slug)}`} className="text-emerald-400 hover:underline">Onchain page</Link>.
                </p>
              )}
              {onchainReports.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 p-3 text-xs">
                  <div>
                    <p className="font-mono text-slate-200">{item.address}</p>
                    <p className="mt-1 text-slate-500">
                      {item.chain} · blocks {item.fromBlock ?? UNKNOWN}–{item.toBlock ?? UNKNOWN} · {formatAge(item.createdAt)}
                      {item.report.warnings.length ? ` · ${item.report.warnings.length} warning(s)` : ""}
                    </p>
                  </div>
                  <Link
                    href={`/onchain?chain=${encodeURIComponent(item.chain)}&address=${encodeURIComponent(item.address)}&protocol=${encodeURIComponent(slug)}`}
                    className="text-emerald-400 hover:underline"
                  >
                    Reopen report →
                  </Link>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="score" className="space-y-6">
          <AiSummary slug={slug} seed={seed} status={getAiSummaryStatus()} />
          <ProtocolScore slug={slug} seed={seed} />
        </TabsContent>

        <TabsContent value="sources">
          <Card>
            <CardHeader>
              <CardTitle>Source ledger</CardTitle>
              <CardDescription>{history.length} TVL history rows cached from DefiLlama detail.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Source ledger for cached protocol observations.</caption>
                <thead className="uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th scope="col" className="py-2 pr-3">Kind</th>
                    <th scope="col" className="py-2 pr-3">Source</th>
                    <th scope="col" className="py-2 pr-3">Chain</th>
                    <th scope="col" className="py-2 pr-3">Block</th>
                    <th scope="col" className="py-2 pr-3">Observed</th>
                    <th scope="col" className="py-2 pr-3">URL</th>
                  </tr>
                </thead>
                <tbody>
                  {sourceRows.map((item, index) => (
                    <tr key={`${item.kind}-${index}`} className="border-b border-slate-800/60 last:border-0">
                      <td className="py-2 pr-3 text-slate-200">{item.kind}</td>
                      <td className="py-2 pr-3 text-slate-400">{item.source}</td>
                      <td className="py-2 pr-3 text-slate-400">{item.chain}</td>
                      <td className="py-2 pr-3 font-mono text-slate-500">{item.blockNumber ?? "—"}</td>
                      <td className="py-2 pr-3 text-slate-500">{formatTimestamp(item.observedAt)}</td>
                      <td className="py-2 pr-3">
                        {item.sourceUrl ? (
                          <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-400 hover:underline">
                            open <span className="sr-only">(opens in new tab)</span><ExternalLink aria-hidden="true" className="h-3 w-3" />
                          </a>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1 text-lg font-semibold tabular-nums text-slate-100">{value}</p>
      </CardContent>
    </Card>
  );
}
