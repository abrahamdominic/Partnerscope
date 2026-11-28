import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fetchJson, MemoryCache, SlotLimiter, UpstreamError } from "@/lib/adapters/core";

const fast = async () => {};

function response(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("SlotLimiter", () => {
  it("reserves monotonically increasing slots for parallel callers", async () => {
    const sleeps: number[] = [];
    const limiter = new SlotLimiter(100, async (ms) => {
      sleeps.push(ms);
    });
    await Promise.all(
      Array.from({ length: 4 }, async () => limiter.acquire(1_000)),
    );
    // First caller starts immediately; the next three wait 100/200/300ms.
    expect(sleeps.sort((a, b) => a - b)).toEqual([100, 200, 300]);
  });
});

describe("fetchJson", () => {
  it("retries 429 responses and caches the successful result", async () => {
    const cache = new MemoryCache();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response({ error: "rate limited" }, 429, { "retry-after": "0" }))
      .mockResolvedValueOnce(response({ value: 42 }));
    const result = await fetchJson("https://api.llama.fi/protocols", {
      adapter: "test",
      cache,
      fetchImpl,
      sleep: fast,
      limiter: new SlotLimiter(0, fast),
      now: () => 1_000,
      schema: z.object({ value: z.number() }),
    });
    expect(result.data.value).toBe(42);
    expect(result.attempts).toBe(2);
    expect(result.fromCache).toBe(false);
    expect(result.fetchedAt).toBe(1_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const cached = await fetchJson("https://api.llama.fi/protocols", {
      adapter: "test",
      cache,
      fetchImpl,
      limiter: new SlotLimiter(0, fast),
      now: () => 1_100,
      schema: z.object({ value: z.number() }),
    });
    expect(cached.fromCache).toBe(true);
    expect(cached.fetchedAt).toBe(1_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a permanent 4xx error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ error: "bad slug" }, 404));
    await expect(
      fetchJson("https://api.llama.fi/protocol/missing", {
        adapter: "test",
        fetchImpl,
        sleep: fast,
        limiter: new SlotLimiter(0, fast),
        retries: 3,
      }),
    ).rejects.toMatchObject({ status: 404, retryable: false } satisfies Partial<UpstreamError>);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries network failures then gives up", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));
    await expect(
      fetchJson("https://example.test/data", {
        adapter: "test",
        fetchImpl,
        sleep: fast,
        limiter: new SlotLimiter(0, fast),
        retries: 2,
      }),
    ).rejects.toBeInstanceOf(UpstreamError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("validates response shape before returning", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ value: "not a number" }));
    await expect(
      fetchJson("https://example.test/data", {
        adapter: "test",
        fetchImpl,
        limiter: new SlotLimiter(0, fast),
        schema: z.object({ value: z.number() }),
      }),
    ).rejects.toThrow();
  });

  it("treats expired cache entries as stale", async () => {
    const cache = new MemoryCache();
    cache.set("key-does-not-matter", { value: "{}", createdAt: 0, expiresAt: 10 });
    const fetchImpl = vi.fn().mockResolvedValue(response({ ok: true }));
    const result = await fetchJson("https://example.test/expired", {
      adapter: "test",
      cache,
      fetchImpl,
      limiter: new SlotLimiter(0, fast),
      ttlMs: 0,
      now: () => 1_000,
    });
    expect(result.fromCache).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries configured 202 responses and returns real data when ready", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response({}, 202))
      .mockResolvedValueOnce(response([{ total: 3, week: 1, days: [1, 2, 0, 0, 0, 0, 0] }]));
    const result = await fetchJson("https://api.github.com/repos/a/b/stats/commit_activity", {
      adapter: "github:commit-activity",
      fetchImpl,
      sleep: fast,
      limiter: new SlotLimiter(0, fast),
      retryStatuses: [202],
    });
    expect(result.attempts).toBe(2);
    expect(Array.isArray(result.data)).toBe(true);
  });

  it("returns unknown instead of zero when a stats endpoint is still computing", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({}, 202));
    const result = await fetchJson("https://api.github.com/repos/c/d/stats/commit_activity", {
      adapter: "github:commit-activity",
      fetchImpl,
      sleep: fast,
      limiter: new SlotLimiter(0, fast),
      retries: 1,
      retryStatuses: [202],
      allowEmpty: true,
    });
    expect(result.data).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
