/**
 * Live data with caching.
 *
 * Both the development scraper and the production server use this module, so
 * the caching and fallback behaviour stays identical in both places.
 */
import { buildOpportunities } from './pipeline';
import { beginUserSearch, endUserSearch } from './scrapeSlot';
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
  const cacheKey = `${query.asins?.join(',') || query.keyword}:${query.limit}`;

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) {
    return { status: 200, body: cached.body };
  }

  /**
   * If the live scrape fails, the last successful result — from this process
   * or from disk — is served instead, so a rate-limited Amazon never leaves
   * the dashboard empty.
   */
  const fallback = () => {
    const stale = lastGood.get(cacheKey) ?? readDisk(cacheKey);
    if (!stale) return null;
    const parsed = JSON.parse(stale.body);
    return {
      ...parsed,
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
          lastGood.set(cacheKey, { at: Date.now(), body });
          writeDisk(cacheKey, { at: Date.now(), body });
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

  const staleNow = lastGood.get(cacheKey) ?? readDisk(cacheKey);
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
      const stale = fallback();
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
      writeDisk(cacheKey, { at: Date.now(), body });
    } else if (result.opportunities.length) {
      lastGood.set(cacheKey, { at: Date.now(), body });
      writeDisk(cacheKey, { at: Date.now(), body });
    }
    return { status: 200, body };
  } catch (error) {
    const stale = fallback();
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
