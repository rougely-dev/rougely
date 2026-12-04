/**
 * A cache of parsed Amazon pages.
 *
 * Amazon blocks an address that asks for too many pages in a short space of
 * time, and the daily board used to ask for the same pages over and over:
 * every niche was scraped from scratch, and the product pages of the same
 * listings were opened again for every search. That was enough on its own to
 * push the server into a block, which left every visitor with an empty page.
 *
 * The parsed content of each page is kept, so a second scrape of the same
 * keyword or the same product is served from the cache instead of from
 * Amazon. The parsed content is what the pipeline needs, so nothing is lost
 * by caching it rather than the raw HTML. It is also far smaller, which
 * matters because the cache is kept in the database.
 *
 * The cache lives on the disk and in Postgres. Postgres is the one that
 * survives a deploy, which is what stops a fresh deploy from having to
 * scrape everything again.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client';
import { amazonPages } from '../db/schema';

const CACHE_DIR = join(process.cwd(), '.data', 'amazon-pages');

/**
 * How long a cached page is used before it is fetched again.
 *
 * The pages hold prices, ratings and sales figures. An hour and a half is
 * short enough that the numbers stay current and long enough that the board
 * and a visitor's search share the same pages instead of asking Amazon for
 * the same listings twice.
 */
export const PAGE_TTL_MS = 90 * 60 * 1000;

/** The pages held in memory, so the most used ones need no disk read. */
const memory = new Map<string, { at: number; value: unknown }>();

/** The most pages kept in memory. */
const MEMORY_MAX = 200;

function fileFor(key: string) {
  const safe = key.replace(/[^a-z0-9]+/gi, '-').slice(0, 120);
  return join(CACHE_DIR, `${safe}.json`);
}

function readDisk(key: string): { at: number; value: unknown } | null {
  try {
    const raw = JSON.parse(readFileSync(fileFor(key), 'utf8'));
    if (!raw || !raw.at) return null;
    return { at: raw.at, value: raw.value };
  } catch {
    return null;
  }
}

function writeDisk(key: string, value: unknown, at: number) {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(fileFor(key), JSON.stringify({ at, value }));
  } catch {
    /** A read-only filesystem just means no page cache. */
  }
}

/**
 * Reads a parsed page from the database.
 *
 * This is what makes a deploy cheap: the pages that were read before the
 * deploy are still here afterwards, so the board does not have to ask Amazon
 * for them all over again.
 */
async function readDatabase(
  key: string,
): Promise<{ at: number; value: unknown } | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({ payload: amazonPages.payload, fetchedAt: amazonPages.fetchedAt })
      .from(amazonPages)
      .where(eq(amazonPages.key, key))
      .orderBy(desc(amazonPages.fetchedAt))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const at =
      row.fetchedAt instanceof Date
        ? row.fetchedAt.getTime()
        : Date.parse(String(row.fetchedAt));
    if (!Number.isFinite(at)) return null;
    return { at, value: row.payload };
  } catch {
    return null;
  }
}

/**
 * Stores a parsed page in the database, replacing the previous one.
 */
async function writeDatabase(key: string, value: unknown) {
  const db = getDb();
  if (!db) return;
  try {
    await db.delete(amazonPages).where(eq(amazonPages.key, key));
    await db.insert(amazonPages).values({
      key,
      payload: value,
      fetchedAt: new Date(),
    });
  } catch {
    /** The disk copy still holds the page if this fails. */
  }
}

/**
 * Returns the cached parsed page for a key, when there is a fresh one.
 */
export async function cachedPage<T>(key: string): Promise<T | null> {
  const inMemory = memory.get(key);
  if (inMemory) {
    if (Date.now() - inMemory.at < PAGE_TTL_MS) {
      /** A recently used page is moved to the front, so it is the next one to
       * be dropped when the cache is full. */
      memory.delete(key);
      memory.set(key, inMemory);
      return inMemory.value as T;
    }
    memory.delete(key);
  }

  const onDisk = readDisk(key);
  if (onDisk) {
    if (Date.now() - onDisk.at < PAGE_TTL_MS) {
      memory.set(key, onDisk);
      return onDisk.value as T;
    }
  }

  const stored = await readDatabase(key);
  if (!stored) return null;
  if (Date.now() - stored.at >= PAGE_TTL_MS) return null;
  memory.set(key, stored);
  return stored.value as T;
}

/**
 * Stores a parsed page, so the next request for the same address is served
 * from the cache rather than from Amazon.
 */
export function storePage(key: string, value: unknown) {
  const entry = { at: Date.now(), value };
  memory.set(key, entry);
  while (memory.size > MEMORY_MAX) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
  writeDisk(key, value, entry.at);
  void writeDatabase(key, value);
}
