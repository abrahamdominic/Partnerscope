import { eq, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { cacheEntries } from "@/lib/db/schema";
import type { CacheEntry, CacheStore } from "./core";

export const sqliteCache: CacheStore = {
  async get(key) {
    const rows = await db.select().from(cacheEntries).where(eq(cacheEntries.key, key)).limit(1);
    const row = rows[0];
    if (!row) return undefined;
    return {
      value: row.value,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    } satisfies CacheEntry;
  },
  async set(key, entry) {
    await db
      .insert(cacheEntries)
      .values({ key, ...entry })
      .onConflictDoUpdate({
        target: cacheEntries.key,
        set: { value: entry.value, createdAt: entry.createdAt, expiresAt: entry.expiresAt },
      });
  },
};

export async function pruneExpiredCache(now = Date.now()): Promise<number> {
  const removed = await db.delete(cacheEntries).where(lt(cacheEntries.expiresAt, now)).returning();
  return removed.length;
}
