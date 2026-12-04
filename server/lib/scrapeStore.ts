/**
 * The stored scrape results.
 *
 * The host the site runs on wipes its disk on every deploy, so a search that
 * was scraped a moment before a deploy would have to be scraped again — and
 * scraping again is exactly what Amazon blocks. The results are therefore
 * kept in Postgres as well as on disk, so the site comes back with real data
 * on it and the refresh happens in the background.
 *
 * The disk copy is still used, because it is faster and it keeps working
 * when no database is configured.
 */
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client';
import { scrapeCache } from '../db/schema';

export type StoredScrape = {
  at: number;
  body: string;
};

/**
 * Reads the last stored scrape for a key.
 *
 * Only the newest row is read, and only when it is recent enough to still
 * describe the live market.
 */
export async function readStoredScrape(
  key: string,
  maxAgeMs: number,
): Promise<StoredScrape | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({
        payload: scrapeCache.payload,
        fetchedAt: scrapeCache.fetchedAt,
      })
      .from(scrapeCache)
      .where(eq(scrapeCache.key, key))
      .orderBy(desc(scrapeCache.fetchedAt))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const at = row.fetchedAt instanceof Date ? row.fetchedAt.getTime() : Date.parse(String(row.fetchedAt));
    if (!Number.isFinite(at) || Date.now() - at > maxAgeMs) return null;
    const payload = row.payload as { body?: string } | null;
    if (!payload || typeof payload.body !== 'string') return null;
    return { at, body: payload.body };
  } catch {
    return null;
  }
}

/**
 * Stores a scrape, replacing the previous one for the same key.
 */
export async function writeStoredScrape(key: string, body: string) {
  const db = getDb();
  if (!db) return;
  try {
    await db.delete(scrapeCache).where(eq(scrapeCache.key, key));
    await db.insert(scrapeCache).values({
      key,
      payload: { body },
      fetchedAt: new Date(),
    });
  } catch {
    /** The disk copy still holds the result if this fails. */
  }
}

/**
 * Removes the stored scrapes that are older than the given age.
 *
 * The table only ever holds one row per key, so this is mostly a guard for a
 * key that is no longer used.
 */
export async function pruneStoredScrapes(maxAgeMs: number) {
  const db = getDb();
  if (!db) return;
  try {
    const rows = await db
      .select({ id: scrapeCache.id, fetchedAt: scrapeCache.fetchedAt })
      .from(scrapeCache);
    const cutoff = Date.now() - maxAgeMs;
    const stale = rows.filter((row) => {
      const at =
        row.fetchedAt instanceof Date
          ? row.fetchedAt.getTime()
          : Date.parse(String(row.fetchedAt));
      return !Number.isFinite(at) || at < cutoff;
    });
    for (const row of stale) {
      await db.delete(scrapeCache).where(
        and(eq(scrapeCache.id, row.id), eq(scrapeCache.key, scrapeCache.key)),
      );
    }
  } catch {
    /** Old rows are harmless. */
  }
}
