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
