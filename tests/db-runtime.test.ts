import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATION_NAME, MIGRATION_SQL } from "@/lib/db/migration";
import { applyMigrations, resolveDatabasePath } from "@/lib/db/runtime";

const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("serverless database bootstrap", () => {
  it("keeps the embedded migration identical to the Drizzle migration", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "drizzle/0000_puzzling_crystal.sql"),
      "utf8",
    );
    expect(MIGRATION_SQL).toBe(source);
    expect(MIGRATION_NAME).toBe("0000_puzzling_crystal.sql");
  });

  it("uses /tmp for Netlify's read-only function filesystem", () => {
    delete process.env.DATABASE_URL;
    process.env.NETLIFY = "true";
    expect(resolveDatabasePath()).toBe("/tmp/partnerscope.db");
  });

  it("honors an explicit absolute DATABASE_URL", () => {
    process.env.NETLIFY = "true";
    process.env.DATABASE_URL = "/custom/partnerscope.db";
    expect(resolveDatabasePath()).toBe("/custom/partnerscope.db");
  });

  it("applies the schema to a fresh database", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "partnerscope-migrate-"));
    const sqlite = new Database(path.join(dir, "test.db"));
    try {
      applyMigrations(sqlite);
      const tables = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all()
        .map((row) => (row as { name: string }).name);
      expect(tables).toContain("protocols");
      expect(tables).toContain("metric_observations");
      expect(tables).toContain("sync_state");
      expect(tables).toContain("__migrations");
      applyMigrations(sqlite);
      expect(
        sqlite.prepare("SELECT count(*) AS count FROM __migrations").get(),
      ).toEqual({ count: 1 });
    } finally {
      sqlite.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
