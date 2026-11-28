import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const dbPath = path.resolve(process.cwd(), process.env.DATABASE_URL ?? "./data/partnerscope.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const globalForDb = globalThis as unknown as {
  __partnerscopeSqlite?: Database.Database;
};

export const sqlite: Database.Database =
  globalForDb.__partnerscopeSqlite ?? new Database(dbPath);

if (!globalForDb.__partnerscopeSqlite) {
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  globalForDb.__partnerscopeSqlite = sqlite;
}

export const db = drizzle(sqlite, { schema });
export { schema };
