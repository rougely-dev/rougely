import {
  index,
  integer,
  jsonb,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { pgTable } from 'drizzle-orm/pg-core';

/**
 * A single observation of one listing: where it ranked and how many units
 * Amazon reported, at a point in time. Rows are only ever added, so the
 * history of a listing is the ordered list of its snapshots.
 */
export const rankSnapshots = pgTable(
  'rank_snapshots',
  {
    id: serial('id').primaryKey(),
    asin: text('asin').notNull(),
    /** Amazon Best Sellers Rank at the time of the snapshot. */
    rank: integer('rank').notNull(),
    /** Units sold in the past month, either reported or estimated. */
    units: integer('units').notNull(),
    /** When the observation was taken. */
    at: timestamp('at', { withTimezone: true }).notNull(),
  },
  (table) => ({
    asinAtIdx: index('rank_snapshots_asin_at_idx').on(
      table.asin,
      table.at,
    ),
  }),
);

export type RankSnapshotRow = typeof rankSnapshots.$inferSelect;
export type RankSnapshotInsert = typeof rankSnapshots.$inferInsert;

/**
 * The published daily board.
 *
 * Render wipes the instance disk on every deploy, which would leave the site
 * empty until the board had been scraped again from scratch. Keeping the last
 * published board in Postgres means the list is there the moment the site
 * comes back, and the rebuild happens in the background.
 */
export const boardSnapshots = pgTable('board_snapshots', {
  id: serial('id').primaryKey(),
  /** the serialised board, including every opportunity on it */
  payload: jsonb('payload').notNull(),
  /** when the board was published */
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
});

export type BoardSnapshotRow = typeof boardSnapshots.$inferSelect;

/**
 * The result of a live scrape.
 *
 * The server runs on a host that wipes its disk on every deploy, so a scrape
 * that was taken a moment before a deploy would otherwise have to be taken
 * again. Keeping the result in Postgres means the page is there the moment
 * the site comes back, and the live refresh happens in the background.
 */
export const scrapeCache = pgTable('scrape_cache', {
  id: serial('id').primaryKey(),
  /** the keyword or the list of product codes the scrape was for */
  key: text('key').notNull(),
  /** the serialised result, including every opportunity it found */
  payload: jsonb('payload').notNull(),
  /** when the scrape was taken */
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
});

export type ScrapeCacheRow = typeof scrapeCache.$inferSelect;

/**
 * The parsed content of an Amazon page.
 *
 * A board build needs a search page for every niche and a product page for
 * every listing. Asking Amazon for all of them again after a deploy was what
 * pushed the server into a block and left every visitor with an empty page.
 *
 * The parsed result is kept here. It is small, so the pages only have to be
 * read from Amazon once.
 */
export const amazonPages = pgTable('amazon_pages', {
  id: serial('id').primaryKey(),
  /** the address the page came from, used as the lookup key */
  key: text('key').notNull(),
  /** the parsed hits or the parsed product details */
  payload: jsonb('payload').notNull(),
  /** when the page was read from Amazon */
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
});

export type AmazonPageRow = typeof amazonPages.$inferSelect;
