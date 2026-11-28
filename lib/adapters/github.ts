import { z } from "zod";
import { fetchJson, pathSegment, type FetchJsonResult } from "./core";
import { sqliteCache } from "./sqlite-cache";

/**
 * GitHub REST adapter. Endpoints, response shapes, 202/204 stats behaviour and
 * rate limits were read from the official docs on 2026-11-27:
 *   https://docs.github.com/en/rest/repos/repos?apiVersion=2022-11-28
 *   https://docs.github.com/en/rest/metrics/statistics?apiVersion=2022-11-28
 *   https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api?apiVersion=2022-11-28
 *   https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json
 *
 * Unauthenticated REST calls are limited to 60/hour; a token raises the limit
 * to 5,000/hour. The token is server-only and never sent to the browser.
 */

const repoSchema = z.object({
  full_name: z.string().nullish(),
  html_url: z.string().nullish(),
  stargazers_count: z.number().nullish(),
  forks_count: z.number().nullish(),
  open_issues_count: z.number().nullish(),
  pushed_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  archived: z.boolean().nullish(),
  disabled: z.boolean().nullish(),
}).passthrough();

const activitySchema = z.array(
  z.object({
    days: z.array(z.number()),
    total: z.number(),
    week: z.number(),
  }),
).nullable();

export interface GitHubRepoRef {
  owner: string;
  repo: string;
}

export interface GitHubSignal {
  slug: string;
  repo: string;
  repoUrl: string;
  stars: number | null;
  forks: number | null;
  openIssues: number | null;
  pushedAt: string | null;
  updatedAt: string | null;
  archived: boolean | null;
  weeklyCommits52w: number | null;
  activeWeeks52w: number | null;
  sourceUrls: string[];
  fetchedAt: number;
  fromCache: boolean;
  warnings: string[];
}

export interface FetchGitHubOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchStats?: boolean;
}

/** Accepts the github URLs DefiLlama supplies, including .git and subpaths. */
export function parseGitHubRepoUrl(raw: string): GitHubRepoRef | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname.toLowerCase() !== "github.com" && url.hostname.toLowerCase() !== "www.github.com") return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = decodeURIComponent(parts[0]);
    const repo = decodeURIComponent(parts[1]).replace(/\.git$/i, "");
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2026-03-10",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Fetches one repository's public reachability signals. Missing values stay null. */
export async function fetchGitHubSignal(
  slug: string,
  urls: string[],
  options: FetchGitHubOptions = {},
): Promise<GitHubSignal> {
  const refs = urls.map(parseGitHubRepoUrl).filter((ref): ref is GitHubRepoRef => Boolean(ref));
  if (!refs.length) throw new Error(`No parseable GitHub repository URL for ${slug}`);

  const headers = githubHeaders();
  const ttlMs = Number(process.env.GITHUB_CACHE_TTL_MS ?? 6 * 60 * 60_000);
  const shared = {
    cache: sqliteCache,
    headers,
    rps: process.env.GITHUB_TOKEN ? Number(process.env.GITHUB_RPS ?? 2) : Number(process.env.GITHUB_RPS ?? 0.25),
    retries: 2,
    ttlMs,
    ...options,
  };

  let repoResult: FetchJsonResult<z.infer<typeof repoSchema>> | undefined;
  let repoError: unknown;
  let ref = refs[0];
  for (const candidate of refs) {
    const url = `https://api.github.com/repos/${pathSegment(candidate.owner)}/${pathSegment(candidate.repo)}`;
    try {
      repoResult = await fetchJson(url, { ...shared, adapter: "github:repo", schema: repoSchema });
      ref = candidate;
      repoError = undefined;
      break;
    } catch (error) {
      repoError = error;
    }
  }
  if (!repoResult) throw repoError ?? new Error(`GitHub repository lookup failed for ${slug}`);

  const repo = repoResult.data;
  const warnings: string[] = [];
  const sourceUrls = [repo.html_url ?? `https://github.com/${ref.owner}/${ref.repo}`];
  let weeklyCommits52w: number | null = null;
  let activeWeeks52w: number | null = null;

  // The stats endpoint returns 202 while GitHub computes the data and 204 when
  // there is nothing to report. Both mean "unknown", never zero.
  if (options.fetchStats !== false && process.env.GITHUB_COMMIT_STATS !== "0") {
    const statsUrl = `https://api.github.com/repos/${pathSegment(ref.owner)}/${pathSegment(ref.repo)}/stats/commit_activity`;
    try {
      const stats = await fetchJson(statsUrl, {
        ...shared,
        adapter: "github:commit-activity",
        schema: activitySchema,
        retryStatuses: [202],
        allowEmpty: true,
        ttlMs: Math.min(ttlMs, 60 * 60_000),
      });
      sourceUrls.push(statsUrl);
      if (Array.isArray(stats.data)) {
        weeklyCommits52w = stats.data.reduce((sum, week) => sum + (numberOrNull(week.total) ?? 0), 0);
        activeWeeks52w = stats.data.filter((week) => (numberOrNull(week.total) ?? 0) > 0).length;
      } else {
        warnings.push("GitHub commit activity is not available yet (202/204).");
      }
      if (stats.fromCache) warnings.push("GitHub stats came from cache.");
    } catch (error) {
      warnings.push(`GitHub commit activity unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (repoResult.fromCache) warnings.push("GitHub repository metadata came from cache.");

  return {
    slug,
    repo: repo.full_name ?? `${ref.owner}/${ref.repo}`,
    repoUrl: sourceUrls[0],
    stars: numberOrNull(repo.stargazers_count),
    forks: numberOrNull(repo.forks_count),
    openIssues: numberOrNull(repo.open_issues_count),
    pushedAt: typeof repo.pushed_at === "string" && repo.pushed_at ? repo.pushed_at : null,
    updatedAt: typeof repo.updated_at === "string" && repo.updated_at ? repo.updated_at : null,
    archived: typeof repo.archived === "boolean" ? repo.archived : null,
    weeklyCommits52w,
    activeWeeks52w,
    sourceUrls,
    fetchedAt: repoResult.fetchedAt,
    fromCache: repoResult.fromCache,
    warnings,
  };
}
