import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { metricObservations, protocols } from "@/lib/db/schema";
import { fetchGitHubSignal, type GitHubSignal } from "@/lib/adapters/github";
import { recordSync } from "@/lib/services/sync";
import { parseJsonUnknown } from "@/lib/utils";

export const GITHUB_METRIC_KINDS = [
  "github_repo",
  "github_stars",
  "github_forks",
  "github_open_issues",
  "github_pushed_at",
  "github_archived",
  "github_weekly_commits_52w",
  "github_active_weeks_52w",
] as const;

function metricRow(signal: GitHubSignal, kind: string, value: number | null, valueText: string | null) {
  return {
    protocolSlug: signal.slug,
    kind,
    value,
    valueText,
    unit: kind === "github_stars" || kind === "github_forks" || kind === "github_open_issues"
      ? "count"
      : kind.includes("commits") || kind.includes("weeks")
        ? "count"
        : null,
    chain: "all",
    chainId: null,
    blockNumber: null,
    window: kind === "github_weekly_commits_52w" || kind === "github_active_weeks_52w" ? "52w" : null,
    source: "github",
    sourceUrl: signal.repoUrl,
    observedAt: signal.fetchedAt,
  };
}

function rowsForSignal(signal: GitHubSignal) {
  return [
    metricRow(signal, "github_repo", null, signal.repo),
    metricRow(signal, "github_stars", signal.stars, signal.stars === null ? "unknown" : null),
    metricRow(signal, "github_forks", signal.forks, signal.forks === null ? "unknown" : null),
    metricRow(signal, "github_open_issues", signal.openIssues, signal.openIssues === null ? "unknown" : null),
    metricRow(signal, "github_pushed_at", null, signal.pushedAt ?? "unknown"),
    metricRow(signal, "github_archived", null, signal.archived === null ? "unknown" : String(signal.archived)),
    metricRow(signal, "github_weekly_commits_52w", signal.weeklyCommits52w, signal.weeklyCommits52w === null ? "unknown" : null),
    metricRow(signal, "github_active_weeks_52w", signal.activeWeeks52w, signal.activeWeeks52w === null ? "unknown" : null),
  ];
}

async function persistSignal(signal: GitHubSignal) {
  await db.delete(metricObservations).where(
    and(
      eq(metricObservations.protocolSlug, signal.slug),
      inArray(metricObservations.kind, [...GITHUB_METRIC_KINDS]),
      eq(metricObservations.source, "github"),
    ),
  );
  await db.insert(metricObservations).values(rowsForSignal(signal)).run();
}

export interface GitHubSyncReport {
  attempted: number;
  updated: number;
  failed: Array<{ slug: string; error: string }>;
  skipped: string[];
  status: "ok" | "degraded" | "failed";
}

/**
 * Refresh GitHub signals for an explicit, bounded slug list. The caller sets
 * the limit: unauthenticated GitHub REST access is only 60 requests/hour.
 */
export async function syncGitHubSignals(slugs: string[]): Promise<GitHubSyncReport> {
  const uniqueSlugs = [...new Set(slugs)].slice(0, Number(process.env.GITHUB_PROTOCOL_LIMIT ?? 50));
  const report: GitHubSyncReport = {
    attempted: uniqueSlugs.length,
    updated: 0,
    failed: [],
    skipped: [],
    status: "ok",
  };
  if (!uniqueSlugs.length) return report;

  const rows = await db.select().from(protocols).where(inArray(protocols.slug, uniqueSlugs));
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const fetchedAt = Date.now();

  for (const slug of uniqueSlugs) {
    const row = bySlug.get(slug);
    const urls = parseJsonUnknown<string[]>(row?.github ?? null, []);
    if (!urls.length) {
      report.skipped.push(slug);
      continue;
    }
    try {
      const signal = await fetchGitHubSignal(slug, urls);
      await persistSignal(signal);
      report.updated += 1;
    } catch (error) {
      report.failed.push({ slug, error: error instanceof Error ? error.message.slice(0, 500) : String(error) });
    }
  }

  report.status = report.failed.length === report.attempted ? "failed" : report.failed.length ? "degraded" : "ok";
  await recordSync("signals:github", "github", report.status, {
    fetchedAt,
    itemCount: report.updated,
    error: report.failed.length ? report.failed.map((f) => `${f.slug}: ${f.error}`).join(" | ") : undefined,
    metadata: {
      attempted: report.attempted,
      skipped: report.skipped.length,
      failed: report.failed.length,
      authenticated: Boolean(process.env.GITHUB_TOKEN),
    },
  });
  return report;
}
