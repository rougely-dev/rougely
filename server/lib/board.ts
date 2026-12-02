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
import { buildOpportunities } from './pipeline';
import { pruneHistory } from './rankHistory';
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
  /** The fresh listings from this rebuild. */
  let collected: BoardOpportunity[] = [];
  const keywords: string[] = [];
  let totalResults = 0;
  let offerCount = 0;
  const errors: string[] = [];
  try {
    for (const keyword of BOARD_KEYWORDS) {
      try {
        const result = await buildOpportunities(keyword, { limit: PER_KEYWORD });
        collected = merge(collected, result.opportunities);
        keywords.push(keyword);
        totalResults += result.totalSearchResults ?? 0;
        offerCount += result.wholesaleOfferCount;
        errors.push(...result.errors);
      } catch (error) {
        errors.push(
          `${keyword} could not be refreshed: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }

      snapshot = {
        opportunities: collected,
        keywords: [...keywords],
        totalSearchResults: totalResults,
        wholesaleOfferCount: offerCount,
        errors: errors.slice(-8),
        fetchedAt: new Date().toISOString(),
        partial: true,
      };
      writeDisk(snapshot);
    }

    if (snapshot) {
      snapshot = { ...snapshot, partial: false };
      writeDisk(snapshot);
    }

    /**
     * The board refreshes every half hour, so the stored history grows quickly.
     * Old snapshots are dropped once they are past the retention window.
     */
    void pruneHistory();
  } finally {
    building = false;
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
  if (!snapshot) snapshot = readDisk();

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

/** Warms the board in the background, so the first visitor gets data fast. */
export function warmBoard() {
  void build();
}
