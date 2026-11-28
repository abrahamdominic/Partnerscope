import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME, MIGRATION_SQL } from "./migration";

const TEMP_DATABASE_PATH = "/tmp/partnerscope.db";
const LOCAL_DATABASE_PATH = "./data/partnerscope.db";
const SEED_RELATIVE_PATH = "deploy/partnerscope-seed.db";

export interface DatabaseInfo {
  databasePath: string;
  fallbackReason: string | null;
  seeded: boolean;
}

export interface OpenedDatabase {
  sqlite: Database.Database;
  info: DatabaseInfo;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.NETLIFY ||
      process.env.NETLIFY_DEV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME,
  );
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** Netlify functions have a read-only app directory but a writable /tmp. */
export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_URL;
  if (configured) {
    if (path.isAbsolute(configured)) return configured;
    if (isServerlessRuntime()) return path.join("/tmp", configured.replace(/^\.\//, ""));
    return path.resolve(process.cwd(), configured);
  }
  if (isServerlessRuntime()) return TEMP_DATABASE_PATH;
  return path.resolve(process.cwd(), LOCAL_DATABASE_PATH);
}

export function applyMigrations(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS __migrations (
      name TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(
    sqlite
      .prepare("SELECT name FROM __migrations")
      .all()
      .map((row) => (row as { name: string }).name),
  );
  if (applied.has(MIGRATION_NAME)) return;

  const statements = MIGRATION_SQL.split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  sqlite.transaction(() => {
    for (const statement of statements) sqlite.exec(statement);
    sqlite.prepare("INSERT INTO __migrations (name, applied_at) VALUES (?, ?)").run(
      MIGRATION_NAME,
      Date.now(),
    );
  })();
}

function resolveSeedPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), SEED_RELATIVE_PATH),
    path.resolve(process.cwd(), ".next", "server", SEED_RELATIVE_PATH),
    path.resolve(process.cwd(), ".netlify", "functions-internal", SEED_RELATIVE_PATH),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function seedFromBundle(databasePath: string): boolean {
  const shouldSeed = isServerlessRuntime() || databasePath === TEMP_DATABASE_PATH;
  if (!shouldSeed || fs.existsSync(databasePath)) return false;
  const seedPath = resolveSeedPath();
  if (!seedPath) {
    console.warn("[partnerscope] no bundled catalog seed found; sync is required");
    return false;
  }
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  fs.copyFileSync(seedPath, databasePath);
  return true;
}

function openAt(databasePath: string): Database.Database {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  applyMigrations(sqlite);
  return sqlite;
}

export function openSqliteDatabase(): OpenedDatabase {
  const primaryPath = resolveDatabasePath();
  try {
    const seeded = seedFromBundle(primaryPath);
    return {
      sqlite: openAt(primaryPath),
      info: { databasePath: primaryPath, fallbackReason: null, seeded },
    };
  } catch (error) {
    if (primaryPath === TEMP_DATABASE_PATH) throw error;

    const fallbackReason = describeError(error);
    console.warn(
      `[partnerscope] database at ${primaryPath} is unavailable (${fallbackReason}); using ${TEMP_DATABASE_PATH}`,
    );
    const seeded = seedFromBundle(TEMP_DATABASE_PATH);
    return {
      sqlite: openAt(TEMP_DATABASE_PATH),
      info: { databasePath: TEMP_DATABASE_PATH, fallbackReason, seeded },
    };
  }
}
