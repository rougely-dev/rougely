/**
 * The daily board.
 *
 * The landing page shows a single canonical list of the best opportunities
 * right now, so every visitor sees the same thing. That list is built from
 * several seed keywords instead of one, because a single keyword can only
 * ever surface one niche. The board is assembled in the background, cached,
 * and published incrementally: as soon as the first keyword has been scraped
 * its results are already on the board, and the rest are added as they land.
 */
import { buildOpportunities, QUOTE_VERSION } from './pipeline';
import { quoteRulesCouldDiffer } from './specs';
import { waitForUserSearch } from './scrapeSlot';
import { isRateLimited, rateLimitRemainingMs, requestAllowanceSpent } from './session';
import {
  readCachedScrape,
  writeCachedScrape,
  withoutStaleQuotes,
} from './live';
import { readRemoteBoard } from './snapshot';
import { runInBackground } from './workContext';
import { pruneHistory } from './rankHistory';
import { desc } from 'drizzle-orm';
import { getDb } from '../db/client';
import { boardSnapshots } from '../db/schema';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The niches the daily board is built from. */
export const BOARD_KEYWORDS = [
  'led strip lights',
  'pet slow feeder bowl',
  'self cleaning mop',
  'under sink mat',
  'dash cam 4k',
];

/** How many listings are pulled for each seed keyword. */
const PER_KEYWORD = 12;

/**
 * The board holds more than the thirty the landing page shows, so there is
 * room to keep building the list even when one keyword returns duplicates.
 */
const MAX_BOARD_SIZE = 90;

/** How long a board snapshot stays fresh before it is rebuilt. */
const TTL_MS = 30 * 60 * 1000;

/**
 * How long a niche's stored result is used without scraping it again.
 *
 * The board is built from five niches, and every one of them needs a search
 * page plus a page for each of its listings. Scraping all of them on every
 * pass was more than Amazon tolerates, so a stored result is reused for a
 * while and only refreshed once it has aged.
 */
const NICHE_CACHE_MS = 45 * 60 * 1000;

/**
 * Reads the opportunities out of a stored scrape.
 *
 * A stored result is a JSON document, so a malformed one is simply ignored
 * rather than taking the whole board down.
 */
function parseOpportunities(body: string): BoardOpportunity[] {
  try {
    const parsed = JSON.parse(body);
    if (!Array.isArray(parsed?.opportunities)) return [];
    /**
     * A cached scrape from before the quote rules changed may hold quotes
     * that were matched to the wrong length, so they are dropped here.
     */
    withoutStaleQuotes(parsed);
    return parsed.opportunities as BoardOpportunity[];
  } catch {
    return [];
  }
}

export type BoardOpportunity = Awaited<
  ReturnType<typeof buildOpportunities>
>['opportunities'][number];

export type BoardSnapshot = {
  opportunities: BoardOpportunity[];
  keywords: string[];
  /** total Amazon search results across every seed keyword */
  totalSearchResults: number | null;
  /** total live wholesale quotes seen across every seed keyword */
  wholesaleOfferCount: number;
  errors: string[];
  fetchedAt: string;
  /** true while more keywords are still being added */
  partial: boolean;
};

const DISK_PATH = join(process.cwd(), '.data', 'board.json');

let snapshot: BoardSnapshot | null = null;
let building = false;

function readDisk(): BoardSnapshot | null {
  try {
    const raw = JSON.parse(readFileSync(DISK_PATH, 'utf8'));
    if (!raw || !Array.isArray(raw.opportunities)) return null;
    return raw as BoardSnapshot;
  } catch {
    return null;
  }
}

function writeDisk(value: BoardSnapshot) {
  try {
    mkdirSync(join(process.cwd(), '.data'), { recursive: true });
    writeFileSync(DISK_PATH, JSON.stringify(value));
  } catch {
    /** A read-only filesystem just means no disk copy of the board. */
  }
}

/**
 * Reads the last published board from Postgres.
 *
 * Render wipes the instance disk on every deploy, so without this the site
 * would come back empty and stay empty until the board had been scraped from
 * scratch again. The stored board is real live data that was collected a few
 * hours ago, so serving it immediately and rebuilding in the background is
 * both faster and more honest than showing an empty page.
 */
async function readDatabase(): Promise<BoardSnapshot | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select({
        payload: boardSnapshots.payload,
        fetchedAt: boardSnapshots.fetchedAt,
      })
      .from(boardSnapshots)
      // newest first, so the latest board is the one that is served
      .orderBy(desc(boardSnapshots.fetchedAt))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const payload = row.payload as BoardSnapshot | null;
    if (!payload || !Array.isArray(payload.opportunities)) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Reads the board that was published before the last deploy.
 *
 * The published snapshot is committed to the repository by a scheduled action,
 * so the board is back on screen straight after a deploy, without waiting for
 * a fresh scrape and without needing a database connection string.
 */
async function readPublished(): Promise<BoardSnapshot | null> {
  try {
    return await readRemoteBoard();
  } catch {
    return null;
  }
}

/** Publishes the board to Postgres, replacing the previous one. */
async function writeDatabase(value: BoardSnapshot) {
  const db = getDb();
  if (!db) return;
  try {
    await db.delete(boardSnapshots);
    await db.insert(boardSnapshots).values({
      payload: value,
      fetchedAt: new Date(value.fetchedAt),
    });
  } catch {
    /** The disk copy still holds the board if this fails. */
  }
}

/**
 * Merges newly scraped listings into the board.
 *
 * Listings are keyed by ASIN, because the same product can show up under
 * more than one seed keyword.
 */
function merge(
  existing: BoardOpportunity[],
  incoming: BoardOpportunity[],
): BoardOpportunity[] {
  const byId = new Map<string, BoardOpportunity>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()].slice(0, MAX_BOARD_SIZE);
}

function emptySnapshot(): BoardSnapshot {
  return {
    opportunities: [],
    keywords: [],
    totalSearchResults: null,
    wholesaleOfferCount: 0,
    errors: [],
    fetchedAt: new Date().toISOString(),
    partial: true,
  };
}

/**
 * Builds the board.
 *
 * Each keyword is scraped in turn rather than all at once, because Amazon
 * throttles bursts of requests. The board is republished after every keyword
 * so visitors never wait for the whole thing.
 *
 * A rebuild starts from an empty list, so listings that dropped out of the
 * live results disappear instead of piling up across refreshes.
 */
async function build() {
  if (building) return;
  building = true;
  try {
    /**
     * The board is background work. It runs inside its own context so the
     * Amazon request allowance can be shared out: the board gets a smaller
     * share and the rest is kept for the person who is waiting on the site.
     */
    await runInBackground(() => buildBoard());
  } finally {
    building = false;
  }
  scheduleRetry();
}

/**
 * How long the board waits before it is rebuilt when nothing went wrong.
 */
const BOARD_RETRY_MS = 30 * 60 * 1000;

/** The longest the board waits before it tries again. */
const MAX_RETRY_WAIT_MS = 25 * 60 * 1000;

/** The timer for the next board build. */
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Schedules the next board build.
 *
 * A board that was stopped by an Amazon block is rebuilt once the block has
 * passed, rather than waiting for a visitor to ask for it. Without this the
 * site stayed empty until somebody opened the page, because the free tier
 * sleeps the machine when nobody is looking at it.
 */
function scheduleRetry() {
  if (retryTimer) return;
  const wait = isRateLimited()
    ? rateLimitRemainingMs() + 5000
    : BOARD_RETRY_MS;
  const timer = setTimeout(() => {
    retryTimer = null;
    void build();
  }, Math.min(wait, MAX_RETRY_WAIT_MS));
  /**
   * The timer must not hold the process open on its own.
   */
  (timer as unknown as { unref?: () => void }).unref?.();
  retryTimer = timer;
}

/**
 * The board build itself.
 *
 * Each keyword is scraped in turn rather than all at once, because Amazon
 * throttles bursts of requests. The board is republished after every keyword
 * so visitors never wait for the whole thing.
 *
 * A rebuild starts from an empty list, so listings that dropped out of the
 * live results disappear instead of piling up across refreshes.
 */
async function buildBoard() {
  /** The fresh listings from this rebuild. */
  let collected: BoardOpportunity[] = [];
  const keywords: string[] = [];
  let totalResults = 0;
  let offerCount = 0;
  const errors: string[] = [];
  /**
   * The board that is published right now. It stays on screen while the
   * rebuild runs, so a refresh never empties the page, and the fresh listings
   * replace it one niche at a time. On a cold start the board is loaded from
   * disk or Postgres first, so the niches that cannot be refreshed right now
   * keep the listings they had.
   */
  const previous =
    snapshot ?? readDisk() ?? (await readDatabase()) ?? (await readPublished());
  /**
   * A board that was stored before the quote rules changed may still hold
   * quotes that were matched to the wrong length. Those quotes are dropped,
   * so the board never shows a return that came out of the old rules.
   */
  if (previous) withoutStaleQuotes({ opportunities: previous.opportunities });
  /**
   * The niches that were refreshed successfully on this pass. A niche that
   * could not be refreshed keeps the listings it had on the previous board,
   * instead of the whole niche disappearing because of a rate limit.
   */
  const refreshed = new Set<string>();
  /**
   * Listings that came from the generic Best Sellers fallback. Every niche
   * falls back to the same list, so these are only published when nothing
   * else could be scraped at all.
   */
  const fallback = new Map<string, BoardOpportunity>();
  try {
    for (const keyword of BOARD_KEYWORDS) {
      try {
        /**
         * Amazon is refusing this server right now. Building the rest of the
         * board would only make the block longer, so the build stops and
         * keeps the listings it already has.
         */
        if (isRateLimited()) {
          errors.push(
            'Amazon is rate-limiting requests right now, so the board keeps its previous listings and will refresh shortly.',
          );
          break;
        }
        /**
         * The server has already used up its allowance of Amazon requests for
         * this window. The rest of the niches are left for later, and the
         * listings they had are kept.
         */
        if (requestAllowanceSpent(true)) {
          errors.push(
            'Amazon has had enough requests for now, so the board keeps its previous listings and refreshes the rest shortly.',
          );
          break;
        }
        /**
         * A person is waiting on the board build. Amazon's request allowance is
         * shared, so the board stands aside until the search is done.
         */
        const clear = await waitForUserSearch(30000);
        if (!clear) {
          errors.push('The live board is waiting for a search to finish.');
          continue;
        }
        /**
         * The niche may already have been scraped. Reusing that result is what
         * keeps the number of Amazon requests down: without it, every board
         * build asked Amazon for the same pages again and the server was
         * blocked, which left every visitor with an empty page.
         */
        const cached = await readCachedScrape(keyword);
        const cachedList = cached ? parseOpportunities(cached.body) : null;
        /**
         * A result that is still fresh is used as it is, so no requests are
         * made at all. An older one is still better than nothing, so it is
         * used as a fallback when the fresh scrape does not work out.
         */
        const cacheAge = cached ? Date.now() - cached.at : Infinity;
        const cacheIsFresh = cacheAge < NICHE_CACHE_MS;
        if (cachedList?.length && cacheIsFresh) {
          collected = merge(collected, cachedList);
          keywords.push(keyword);
          refreshed.add(keyword);
          offerCount += cachedList.filter((item) => item.wholesaleMatched).length;
        } else {
          /**
           * The board is built in the background, so it is given a longer
           * budget than a search. It still has one, because a single slow
           * niche would otherwise hold up every niche behind it.
           */
          const result = await buildOpportunities(keyword, {
            limit: PER_KEYWORD,
            deadlineMs: 40000,
            yieldToUserSearch: true,
          });
          /**
           * When the keyword search failed, the results came from the generic
           * Best Sellers list, which is the same for every niche. Publishing
           * them would replace the whole board with one niche's worth of
           * listings, so they are held back unless there is nothing else.
           */
          if (!result.degraded && result.opportunities.length) {
            collected = merge(collected, result.opportunities);
            keywords.push(keyword);
            refreshed.add(keyword);
            /**
             * The result is stored, so the next build of this niche does not
             * have to scrape it again.
             */
            await writeCachedScrape(
              keyword,
              JSON.stringify({
                ...result,
                cachedAt: new Date().toISOString(),
              }),
            );
          } else if (cachedList?.length) {
            /**
             * The fresh scrape did not work out, so the last known result for
             * this niche is used instead. It is real data that was collected
             * earlier, which is better than showing nothing.
             */
            collected = merge(collected, cachedList);
            keywords.push(keyword);
            refreshed.add(keyword);
            offerCount += cachedList.filter(
              (item) => item.wholesaleMatched,
            ).length;
            errors.push(
              `${keyword} could not be refreshed, so its last known listings are shown.`,
            );
          } else {
            for (const item of result.opportunities) {
              if (!fallback.has(item.id)) fallback.set(item.id, item);
            }
          }
          totalResults += result.totalSearchResults ?? 0;
          offerCount += result.wholesaleOfferCount;
          errors.push(...result.errors);
        }
      } catch (error) {
        errors.push(
          `${keyword} could not be refreshed: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }

      snapshot = {
        /**
         * The previously published listings are kept until the whole rebuild
         * is finished, so the page never goes blank while the new data is
         * being collected.
         */
        opportunities: merge(previous?.opportunities ?? [], collected),
        keywords: Array.from(
          new Set([
            ...(previous?.keywords ?? []),
            ...keywords,
          ]),
        ),
        totalSearchResults: totalResults,
        wholesaleOfferCount: offerCount,
        errors: errors.slice(-8),
        fetchedAt: new Date().toISOString(),
        partial: true,
      };
      writeDisk(snapshot);
      void writeDatabase(snapshot);
    }

    if (snapshot) {
      /**
       * The niches that could not be refreshed keep the listings they had on
       * the previous board, so a rate limit on one niche never empties the
       * list. Everything else is exactly what was found this time.
       */
      const carriedOver = (previous?.opportunities ?? []).filter(
        (item) => !item.niche || !refreshed.has(item.niche),
      );
      const finalList = merge(carriedOver, collected);
      /**
       * The niches shown are the ones that were refreshed plus the ones that
       * were carried over, so the count on the page matches the list.
       */
      const carriedNiches = carriedOver
        .map((item) => item.niche)
        .filter((niche): niche is string => Boolean(niche));
      const allNiches = Array.from(
        new Set([...carriedNiches, ...keywords]),
      ).filter((niche) => Boolean(niche));
      snapshot = {
        ...snapshot,
        opportunities: finalList.length ? finalList : [...fallback.values()],
        /**
         * When nothing could be scraped, the board is showing the generic
         * fallback, which is not really a set of niches.
         */
        keywords: finalList.length ? allNiches : [],
        partial: false,
      };
      writeDisk(snapshot);
      await writeDatabase(snapshot);
    } else {
      /**
       * The build never got as far as publishing anything, because Amazon
       * refused the very first request. The listings from before the build
       * are kept, and the reason is shown, so the page is never blank and the
       * visitor knows the data is a little old.
       *
       * Without this the board stayed empty until somebody triggered a build
       * that Amazon allowed, which on a quiet site could be a long time.
       */
      const kept = previous?.opportunities ?? [];
      snapshot = {
        ...(previous ?? emptySnapshot()),
        opportunities: kept,
        keywords: previous?.keywords ?? [],
        errors: errors.length
          ? errors.slice(-8)
          : [
              'Amazon is not answering the server right now, so the board is showing the listings it already had. It refreshes shortly.',
            ],
        fetchedAt: previous?.fetchedAt ?? new Date().toISOString(),
        partial: false,
      };
      writeDisk(snapshot);
      await writeDatabase(snapshot);
    }

    /**
     * The board refreshes every half hour, so the stored history grows quickly.
     * Old snapshots are dropped once they are past the retention window.
     */
    void pruneHistory();
  } catch (error) {
    /**
     * A failed build must never take the server down. The listings that were
     * already published stay where they are.
     */
    console.warn(
      `[rougely] the board build failed: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
  }
}

/**
 * Returns the board.
 *
 * A fresh board is returned straight away. An older one is returned straight
 * away as well, while a rebuild happens in the background, so the page never
 * has to wait for a full scrape.
 */
export async function getBoard(): Promise<{
  status: number;
  body: string;
}> {
  /**
   * The board is loaded from disk, and from Postgres when the disk was wiped
   * by a deploy. That way the list is on screen straight away instead of the
   * page sitting empty for the minutes a full rebuild takes.
   */
  if (!snapshot) {
    snapshot =
      readDisk() ?? (await readDatabase()) ?? (await readPublished());
  }

  const age = snapshot ? Date.now() - Date.parse(snapshot.fetchedAt) : Infinity;
  const needsRebuild = age > TTL_MS || building;

  if (needsRebuild && !building) {
    void build();
  }

  if (!snapshot || !snapshot.opportunities.length) {
    /**
     * Nothing has been scraped yet, so the first visitor waits briefly for the
     * first keyword to land. Every keyword after that is published
     * incrementally.
     */
    await new Promise((resolve) => setTimeout(resolve, 800));
    if (snapshot && snapshot.opportunities.length) {
      return {
        status: 200,
        body: JSON.stringify({ ...snapshot, refreshing: true }),
      };
    }
    return {
      status: 200,
      body: JSON.stringify({
        ...emptySnapshot(),
        keyword: BOARD_KEYWORDS.join(', '),
        errors: [
          'The daily board is still being built. Live Amazon and supplier data arrives in a moment.',
        ],
        refreshing: true,
        building: true,
      }),
    };
  }

  return {
    status: 200,
    body: JSON.stringify({
      ...snapshot,
      keyword: snapshot.keywords.join(', '),
      refreshing: building,
      cachedAt: snapshot.fetchedAt,
    }),
  };
}

/**
 * Reports where the board is currently stored.
 *
 * Used by the status endpoint so it can be confirmed from a phone that the
 * board survives a deploy: with Postgres configured it says "postgres".
 */
export async function boardStorage(): Promise<{
  storage: 'postgres' | 'disk' | 'memory';
  items: number;
  niches: number;
  fetchedAt: string | null;
}> {
  const current = snapshot ?? readDisk() ?? (await readDatabase());
  const db = getDb();
  return {
    storage: db ? 'postgres' : current ? 'disk' : 'memory',
    items: current?.opportunities.length ?? 0,
    niches: current?.keywords.length ?? 0,
    fetchedAt: current?.fetchedAt ?? null,
  };
}

/**
 * Publishes a board that was read back from the published snapshot.
 *
 * The board is on screen immediately after a deploy, without waiting for a
 * fresh scrape and without needing a database connection string.
 *
 * A quote that was worked out under older rules is dropped rather than shown.
 * The quote rules changed when the supplier quotes had to match the length of
 * the listing, and a quote from before that change is not trustworthy: it can
 * be a quote for a 5 metre roll attached to a 100 foot listing, which is what
 * produced the inflated ROI figures. The listing itself is kept, so the board
 * is never empty, but it shows no ROI until the rebuild refreshes it.
 */
export function restorePublishedBoard(board: BoardSnapshot): void {
  if (!board?.opportunities?.length) return;
  /**
   * A quote that was worked out under the old rules is dropped when the
   * listing names a length, a voltage or a type of light, because the old
   * rules never looked at those and the quote may be for a different size of
   * the same product. A mop or a slow feeder bowl was matched the same way as
   * it is now, so its quote is kept and the board keeps its numbers.
   */
  const opportunities = board.opportunities.map((item) => {
    const version = (item as { quoteVersion?: number }).quoteVersion ?? 1;
    if (version >= QUOTE_VERSION) return item;
    if (!quoteRulesCouldDiffer(item.title ?? '')) return item;
    return {
      ...item,
      wholesaleMatched: false,
      wholesaleLow: 0,
      wholesaleHigh: 0,
      wholesaleBasis: 'listed' as const,
    };
  });
  const restored: BoardSnapshot = { ...board, opportunities };
  snapshot = restored;
  writeDisk(restored);
}

/**
 * Returns the board that is currently published, if there is one.
 *
 * Used by the snapshot publisher, which needs the board without waiting for
 * one to be built.
 */
export function getBoardSnapshot(): BoardSnapshot | null {
  return snapshot ?? readDisk();
}

/**
 * Warms the board in the background, so the first visitor gets data fast.
 */
export function warmBoard() {
  void build();
}
