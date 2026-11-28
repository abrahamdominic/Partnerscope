import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fetchGitHubSignal, parseGitHubRepoUrl } from "@/lib/adapters/github";

const fast = async () => {};

const previous = {
  rps: process.env.GITHUB_RPS,
  ttl: process.env.GITHUB_CACHE_TTL_MS,
  token: process.env.GITHUB_TOKEN,
  stats: process.env.GITHUB_COMMIT_STATS,
};

beforeAll(() => {
  process.env.GITHUB_RPS = "100000";
  process.env.GITHUB_CACHE_TTL_MS = "0";
  delete process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_COMMIT_STATS;
});

afterAll(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("parseGitHubRepoUrl", () => {
  it("accepts catalog-style repository URLs", () => {
    expect(parseGitHubRepoUrl("https://github.com/Uniswap/v3-core.git")).toEqual({
      owner: "Uniswap",
      repo: "v3-core",
    });
    expect(parseGitHubRepoUrl("https://www.github.com/a/b/tree/main")).toEqual({ owner: "a", repo: "b" });
  });

  it("rejects non-GitHub or incomplete URLs", () => {
    expect(parseGitHubRepoUrl("https://example.com/a/b")).toBeNull();
    expect(parseGitHubRepoUrl("https://github.com/only-owner")).toBeNull();
  });
});

describe("fetchGitHubSignal", () => {
  it("normalizes repository and commit stats with provenance", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({
        full_name: "Uniswap/v3-core",
        html_url: "https://github.com/Uniswap/v3-core",
        stargazers_count: 6000,
        forks_count: 1800,
        open_issues_count: 120,
        pushed_at: "2026-11-20T10:00:00Z",
        archived: false,
      }))
      .mockResolvedValueOnce(jsonResponse([
        { days: [1, 2, 3, 4, 5, 0, 0], total: 15, week: 100 },
        { days: [0, 0, 1, 0, 0, 0, 0], total: 1, week: 200 },
      ]));

    const signal = await fetchGitHubSignal("uniswap-test", ["https://github.com/Uniswap/v3-core"], {
      fetchImpl,
      sleep: fast,
    });

    expect(signal.repo).toBe("Uniswap/v3-core");
    expect(signal.stars).toBe(6000);
    expect(signal.weeklyCommits52w).toBe(16);
    expect(signal.activeWeeks52w).toBe(2);
    expect(signal.sourceUrls.some((url) => url.includes("stats/commit_activity"))).toBe(true);
    const statsCall = fetchImpl.mock.calls[1];
    expect(statsCall[1]?.headers).toMatchObject({
      accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10",
    });
  });

  it("keeps commit activity unknown when GitHub returns 202 while computing", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({
        full_name: "acme/protocol-test-202",
        stargazers_count: 12,
      }))
      .mockResolvedValue(jsonResponse({}, 202));

    const signal = await fetchGitHubSignal("protocol-test-202", ["https://github.com/acme/protocol-test-202"], {
      fetchImpl,
      sleep: fast,
    });

    expect(signal.stars).toBe(12);
    expect(signal.weeklyCommits52w).toBeNull();
    expect(signal.activeWeeks52w).toBeNull();
    expect(signal.warnings.join(" ")).toMatch(/not available yet|unavailable/i);
  });
});
