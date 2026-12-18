/**
 * Live data with caching.
 *
 * Both the development scraper and the production server use this module, so
 * the caching and fallback behaviour stays identical in both places.
 */
import { buildOpportunities, QUOTE_VERSION } from './pipeline';
import { quoteRulesCouldDiffer } from './specs';
import { beginUserSearch, endUserSearch } from './scrapeSlot';
import { readStoredScrape, writeStoredScrape } from './scrapeStore';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const cache = new Map<string, { at: number; body: string }>();
/** The last successful scrape per keyword, used as a fallback. */
const lastGood = new Map<string, { at: number; body: string }>();
/** Keywords that currently have a background refresh running. */
const refreshing = new Set<string>();
const TTL_MS = 10 * 60 * 1000;

/**
 * The time a live scrape is allowed to take.
 *
 * The hosting proxy gives up on a request that takes too long and shows the
 * user a gateway error. The scrape stops itself before that happens and
 * returns the live data it already has, so the page still works.
 */
const SCRAPE_DEADLINE_MS = 22 * 1000;

/**
 * Amazon blocks automated traffic regularly, so successful scrapes are also
 * written to disk. Without this the dashboard would be empty every time the
 * limiter kicks in.
 */
const DISK_CACHE_DIR = join(process.cwd(), '.data', 'scrape-cache');
const DISK_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

function diskPath(key: string) {
  const safe = key.replace(/[^a-z0-9]+/gi, '-').slice(0, 80);
  return join(DISK_CACHE_DIR, `${safe}.json`);
}

function readDisk(key: string): { at: number; body: string } | null {
  try {
    const raw = JSON.parse(readFileSync(diskPath(key), 'utf8'));
    if (!raw || typeof raw.body !== 'string' || !raw.at) return null;
    if (Date.now() - raw.at > DISK_CACHE_MAX_AGE_MS) return null;
    return { at: raw.at, body: raw.body };
  } catch {
    return null;
  }
}

function writeDisk(key: string, entry: { at: number; body: string }) {
  try {
    mkdirSync(dirname(diskPath(key)), { recursive: true });
    writeFileSync(diskPath(key), JSON.stringify(entry));
  } catch {
    /** A read-only filesystem just means no disk cache. */
  }
}

export type LiveQuery = {
  keyword: string;
  asins?: string[];
  limit: number;
};

/**
 * The key a scrape is stored under.
 *
 * The number of results asked for is not part of the key, so a search for six
 * listings and a search for twelve listings share the same stored scrape. The
 * stored list is simply cut down to the number that was asked for.
 */
export function scrapeKey(query: { keyword: string; asins?: string[] }) {
  return (query.asins?.join(',') || query.keyword).trim().toLowerCase();
}

/**
 * Reads a stored scrape.
 *
 * The board uses this as well, so a niche that was scraped a while ago can be
 * shown again without asking Amazon for it a second time.
 *
 * The memory copy is checked first, then the disk copy, and finally the
 * database. The database is the one that survives a deploy, so it is the one
 * that keeps the site working after the host has wiped its disk.
 */
export async function readCachedScrape(
  key: string,
): Promise<{ at: number; body: string } | null> {
  const inMemory = lastGood.get(key);
  if (inMemory) return inMemory;
  const onDisk = readDisk(key);
  if (onDisk) {
    lastGood.set(key, onDisk);
    return onDisk;
  }
  const stored = await readStoredScrape(key, DISK_CACHE_MAX_AGE_MS);
  if (stored) {
    lastGood.set(key, stored);
    return stored;
  }
  return null;
}

/**
 * Stores a successful scrape so it can be shown again later.
 */
export async function writeCachedScrape(key: string, body: string) {
  const entry = { at: Date.now(), body };
  lastGood.set(key, entry);
  writeDisk(key, entry);
  await writeStoredScrape(key, body);
}

/**
 * Cuts a stored scrape down to the number of listings that was asked for.
 */
/**
 * Removes the quotes that were worked out under older rules.
 *
 * The rules for matching a supplier quote to a listing changed, so a quote
 * that came out of the old rules cannot be shown when it might have been
 * matched to a different length of the same product, which is what produced
 * the inflated ROI figures.
 *
 * Only the listings that name a length, a voltage or a type of light are
 * touched. A mop or a slow feeder bowl was matched the same way as it is
 * now, so its quote still stands and the board keeps its numbers. The
 * listing itself is always kept, so the page is never empty.
 */
export function withoutStaleQuotes(parsed: {
  opportunities?: { quoteVersion?: number; title?: string }[];
}): void {
  if (!Array.isArray(parsed.opportunities)) return;
  for (const item of parsed.opportunities) {
    const version = item?.quoteVersion ?? 1;
    if (version >= QUOTE_VERSION) continue;
    if (!quoteRulesCouldDiffer(item?.title ?? '')) continue;
    const stale = item as {
      wholesaleMatched?: boolean;
      wholesaleLow?: number;
      wholesaleHigh?: number;
    };
    stale.wholesaleMatched = false;
    stale.wholesaleLow = 0;
    stale.wholesaleHigh = 0;
  }
}

function trimBody(body: string, limit: number) {
  try {
    const parsed = JSON.parse(body);
    if (!Array.isArray(parsed.opportunities)) return body;
    withoutStaleQuotes(parsed);
    return JSON.stringify({
      ...parsed,
      opportunities: parsed.opportunities.slice(0, limit),
    });
  } catch {
    return body;
  }
}

/**
 * Returns the live opportunities for a query.
 *
 * A previous successful scrape is served immediately when there is one, and
 * the live refresh then happens in the background. Amazon rate-limits
 * aggressively, so waiting for a full scrape can take a minute, and the user
 * should not have to wait for it.
 */
export async function getOpportunities(
  query: LiveQuery,
): Promise<{ status: number; body: string }> {
  /**
   * The stored scrape is shared by every request for the same keyword or the
   * same products, whatever number of listings was asked for. The list is cut
   * down to the number that was asked for, so a search for six listings never
   * has to scrape six listings again when twelve were stored.
   */
  const cacheKey = scrapeKey(query);

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) {
    return { status: 200, body: trimBody(cached.body, query.limit) };
  }

  /**
   * If the live scrape fails, the last successful result — from this process,
   * from disk or from the database — is served instead, so a rate-limited
   * Amazon never leaves the dashboard empty.
   */
  const fallback = async () => {
    const stale = await readCachedScrape(cacheKey);
    if (!stale) return null;
    const parsed = JSON.parse(stale.body);
    withoutStaleQuotes(parsed);
    return {
      ...parsed,
      opportunities: (parsed.opportunities ?? []).slice(0, query.limit),
      errors: [
        ...(parsed.errors ?? []),
        'Live refresh failed while Amazon was rate-limiting requests. Showing the last successful scrape.',
      ],
      stale: true,
      cachedAt: new Date(stale.at).toISOString(),
    };
  };

  /** Run a live scrape in the background and store the result. */
  const refreshInBackground = () => {
    if (refreshing.has(cacheKey)) return;
    refreshing.add(cacheKey);
    void (async () => {
      try {
        const result = await buildOpportunities(query.keyword, {
          limit: query.limit,
          asins: query.asins,
          deadlineMs: SCRAPE_DEADLINE_MS,
        });
        if (result.opportunities.length) {
          const body = JSON.stringify({
            ...result,
            cachedAt: new Date().toISOString(),
          });
          await writeCachedScrape(cacheKey, body);
          if (!result.errors.length) {
            cache.set(cacheKey, { at: Date.now(), body });
          }
        }
      } catch {
        /** The stale result stays in place. */
      } finally {
        refreshing.delete(cacheKey);
      }
    })();
  };

  const staleNow = await readCachedScrape(cacheKey);
  if (staleNow) {
    const parsed = JSON.parse(staleNow.body);
    const age = Date.now() - staleNow.at;
    /**
     * A cache entry that is still inside the freshness window is treated as a
     * normal result. Only older entries are shown as stale while the live
     * refresh runs in the background.
     */
    const isFresh = age < TTL_MS;
    if (!isFresh) refreshInBackground();
    return {
      status: 200,
      body: JSON.stringify({
        ...parsed,
        opportunities: (parsed.opportunities ?? []).slice(0, query.limit),
        stale: !isFresh,
        refreshing: !isFresh,
        cachedAt: new Date(staleNow.at).toISOString(),
      }),
    };
  }

  /**
   * The search is marked as one a person is waiting for, so the background
   * board build stops scraping and lets this one through. Without it the two
   * compete for Amazon's allowance and the user's search comes back empty.
   */
  beginUserSearch();
  try {
    const result = await buildOpportunities(query.keyword, {
      limit: query.limit,
      asins: query.asins,
      deadlineMs: SCRAPE_DEADLINE_MS,
    });

    /**
     * When the live scrape comes back empty — usually because Amazon blocked
     * the request — the last successful scrape for this keyword is served
     * with a note, so the dashboard never shows an empty screen.
     */
    if (!result.opportunities.length) {
      const stale = await fallback();
      if (stale) {
        return { status: 200, body: JSON.stringify(stale) };
      }
    }

    const body = JSON.stringify({
      ...result,
      cachedAt: new Date().toISOString(),
    });
    /**
     * A degraded result is not cached for the full window, but it is still
     * worth remembering so the next request can fall back on it instead of
     * showing an empty dashboard.
     */
    if (!result.errors.length) {
      cache.set(cacheKey, { at: Date.now(), body });
    }
    if (result.opportunities.length) {
      await writeCachedScrape(cacheKey, body);
    }
    return {
      status: 200,
      body: JSON.stringify({
        ...JSON.parse(body),
        opportunities: (result.opportunities ?? []).slice(0, query.limit),
      }),
    };
  } catch (error) {
    const stale = await fallback();
    if (stale) {
      return { status: 200, body: JSON.stringify(stale) };
    }
    return {
      status: 502,
      body: JSON.stringify({
        error:
          error instanceof Error ? error.message : 'Failed to fetch live data.',
        opportunities: [],
        fetchedAt: new Date().toISOString(),
      }),
    };
  } finally {
    endUserSearch();
  }
}
