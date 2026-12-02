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
      } catch {
        pool = null;
        database = null;
      }
    }
  }
  return database;
}
