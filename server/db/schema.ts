import {
  index,
  integer,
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
