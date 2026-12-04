/**
 * The database connection.
 *
 * The server runs on Render's free tier, where the disk is wiped on every
 * deploy, so the rank history that makes "Rising" and "Falling" meaningful has
 * to live outside the instance. When `DATABASE_URL` is configured the history
 * is stored in Postgres; when it is not, the file-based history is used
 * instead, so local development keeps working without any setup.
 *
 * The pool is created on first use rather than at import time, so the
 * environment is read after the dotenv file has been loaded.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Database = ReturnType<typeof drizzle<typeof schema>>;

let pool: Pool | null = null;
let database: Database | null = null;
let resolved = false;

/**
 * The tables the server needs.
 *
 * They are created when they are missing, so a deploy never depends on a
 * migration step having been run by hand. Every statement is safe to run
 * again, so starting the server twice does no harm.
 */
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "rank_snapshots" (
    "id" serial PRIMARY KEY NOT NULL,
    "asin" text NOT NULL,
    "rank" integer NOT NULL,
    "units" integer NOT NULL,
    "at" timestamp with time zone NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "rank_snapshots_asin_at_idx" ON "rank_snapshots" ("asin","at")`,
  `CREATE TABLE IF NOT EXISTS "board_snapshots" (
    "id" serial PRIMARY KEY NOT NULL,
    "payload" jsonb NOT NULL,
    "fetched_at" timestamp with time zone NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "scrape_cache" (
    "id" serial PRIMARY KEY NOT NULL,
    "key" text NOT NULL,
    "payload" jsonb NOT NULL,
    "fetched_at" timestamp with time zone NOT NULL
  )`,
];

/**
 * Makes sure the tables exist.
 *
 * A fresh database has no tables, and a deploy that finds no tables serves an
 * empty site until the first scrape has been taken from scratch.
 */
async function ensureSchema(db: Database) {
  try {
    for (const statement of SCHEMA_STATEMENTS) {
      await db.execute(statement as never);
    }
  } catch {
    /** The tables may already exist, which is not a problem. */
  }
}

/** True when a database URL is configured. */
export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Returns the shared database handle, or null when no database is configured
 * or the connection cannot be established.
 */
export function getDb(): Database | null {
  if (!resolved) {
    resolved = true;
    const url = process.env.DATABASE_URL?.trim();
    if (url) {
      try {
        pool = new Pool({
          connectionString: url,
          /** Free instances close idle connections often. */
          idleTimeoutMillis: 10_000,
          connectionTimeoutMillis: 10_000,
          max: 5,
        });
        pool.on('error', () => {
          /** A dropped idle connection must not crash the server. */
        });
        database = drizzle(pool, { schema });
        void ensureSchema(database);
      } catch {
        pool = null;
        database = null;
      }
    }
  }
  return database;
}
