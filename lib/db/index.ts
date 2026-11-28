import type Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { openSqliteDatabase, type DatabaseInfo } from "./runtime";

const globalForDb = globalThis as unknown as {
  __partnerscopeSqlite?: Database.Database;
  __partnerscopeDbInfo?: DatabaseInfo;
};

const opened = globalForDb.__partnerscopeSqlite
  ? {
      sqlite: globalForDb.__partnerscopeSqlite,
      info:
        globalForDb.__partnerscopeDbInfo ??
        ({ databasePath: "unknown", fallbackReason: null, seeded: false } satisfies DatabaseInfo),
    }
  : openSqliteDatabase();

export const sqlite: Database.Database = opened.sqlite;
export const databaseInfo: DatabaseInfo = opened.info;

if (!globalForDb.__partnerscopeSqlite) {
  globalForDb.__partnerscopeSqlite = sqlite;
  globalForDb.__partnerscopeDbInfo = databaseInfo;
}

export const db = drizzle(sqlite, { schema });
export { schema };
