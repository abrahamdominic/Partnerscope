import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Exercises the real SQLite alert store against a temporary, migrated database.
 * The workspace database is never touched.
 */

const originalDatabaseUrl = process.env.DATABASE_URL;
let tempDir = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sqlite: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let schema: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let service: any;

const slug = "test-alert-service";

beforeAll(async () => {
  tempDir = mkdtempSync(path.join("/tmp/opencode", "partnerscope-alerts-"));
  process.env.DATABASE_URL = path.join(tempDir, "alerts.db");
  execFileSync("node", ["scripts/setup-db.mjs"], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "pipe",
  });

  vi.resetModules();
  const importedDb = await import("@/lib/db");
  sqlite = importedDb.sqlite;
  db = importedDb.db;
  schema = importedDb.schema;
  service = await import("@/lib/services/alerts");

  await db.insert(schema.protocols).values({
    slug,
    name: "Alert Test Protocol",
    source: "test",
    sourceUrl: null,
    observedAt: Date.now(),
  }).run();
});

afterAll(() => {
  if (sqlite) sqlite.close();
  delete (globalThis as { __partnerscopeSqlite?: unknown }).__partnerscopeSqlite;
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
});

describe("alert storage", () => {
  it("deduplicates manual alerts and toggles read state", async () => {
    const input = {
      protocolSlug: slug,
      kind: "admin_change",
      severity: "critical",
      title: "Guardian role rotated",
      body: "Verified in a public governance post.",
      sourceUrl: "https://example.test/governance",
    };

    const first = await service.createManualAlert(input);
    const duplicate = await service.createManualAlert(input);
    expect(duplicate.id).toBe(first.id);
    expect(first.severity).toBe("critical");

    const matches = (await service.listAlerts({ limit: 500 }))
      .filter((alert: { dedupeKey: string }) => alert.dedupeKey === first.dedupeKey);
    expect(matches).toHaveLength(1);
    expect(matches[0].readAt).toBeNull();

    expect(await service.setAlertRead(first.id, true)).toBe(true);
    const unread = await service.listAlerts({ unreadOnly: true, limit: 500 });
    expect(unread.some((alert: { id: string }) => alert.id === first.id)).toBe(false);

    const reread = (await service.listAlerts({ limit: 500 }))
      .find((alert: { id: string }) => alert.id === first.id);
    expect(reread.readAt).not.toBeNull();

    expect(await service.setAlertRead(first.id, false)).toBe(true);
    const unreadAgain = await service.listAlerts({ unreadOnly: true, limit: 500 });
    expect(unreadAgain.some((alert: { id: string }) => alert.id === first.id)).toBe(true);
  });

  it("scans sourced history and manual notes once per dedupe key", async () => {
    const now = Date.now();
    const day = 86_400_000;
    await db.insert(schema.notes).values({
      id: "test-note-alert",
      protocolSlug: slug,
      kind: "admin_change",
      title: "Implementation changed",
      body: "Verified in public documentation.",
      source: "manual",
      sourceUrl: "https://example.test/admin",
      observedAt: now,
    }).run();
    await db.insert(schema.tvlHistory).values([
      {
        protocolSlug: slug,
        chain: "all",
        date: Math.floor((now - day) / 1000),
        tvl: 2_000_000,
        source: "defillama:tvl-history",
        sourceUrl: null,
        observedAt: now - day,
      },
      {
        protocolSlug: slug,
        chain: "all",
        date: Math.floor((now - 2 * day) / 1000),
        tvl: 1_000_000,
        source: "defillama:tvl-history",
        sourceUrl: null,
        observedAt: now - 2 * day,
      },
    ]).run();

    const first = await service.runAlertScan({ now });
    expect(first.tvlAlerts).toBe(1);
    expect(first.noteAlerts).toBe(1);
    expect(first.created).toBe(2);

    const second = await service.runAlertScan({ now });
    expect(second.created).toBe(0);

    const all = await service.listAlerts({ limit: 500 });
    expect(all.filter((alert: { dedupeKey: string }) => alert.dedupeKey === "note:test-note-alert")).toHaveLength(1);
    const tvlAlert = all.find((alert: { kind: string }) => alert.kind === "tvl_move");
    expect(tvlAlert.severity).toBe("critical");
    expect(tvlAlert.dedupeKey).toMatch(/^tvl:test-alert-service:/);
  });
});
