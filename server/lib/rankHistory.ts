import fs from 'fs';
import path from 'path';
import { gte, lt } from 'drizzle-orm';
import { getDb } from '../db/client';
import { rankSnapshots } from '../db/schema';

export type RankSnapshot = {
  asin: string;
  rank: number;
  units: number;
  at: string;
};

const DATA_DIR = path.join(process.cwd(), '.data');
const FILE = path.join(DATA_DIR, 'rank-history.json');

/** How many snapshots are kept overall in the file fallback. */
const MAX_FILE_ROWS = 20_000;

/**
 * A snapshot only counts as a comparison point when it is at least this old.
 * Without it, two refreshes a few minutes apart would look like a trend and
 * every listing would claim to be "Rising" or "Falling" for no reason.
 */
const MIN_HISTORY_AGE_MS = 2 * 60 * 60 * 1000;

function readFileHistory(): RankSnapshot[] {
  try {
    if (!fs.existsSync(FILE)) return [];
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendFileHistory(entries: RankSnapshot[]) {
  if (!entries.length) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const merged = [...readFileHistory(), ...entries].slice(-MAX_FILE_ROWS);
    fs.writeFileSync(FILE, JSON.stringify(merged));
  } catch {
    // history persistence is best-effort
  }
}

/**
 * Reads the stored history.
 *
 * Postgres is the source of truth when it is configured, because the file
 * copy on Render is wiped on every deploy. The file copy is still read as a
 * fallback so the app works without a database.
 */
export async function readHistory(): Promise<RankSnapshot[]> {
  const db = getDb();
  if (db) {
    try {
      const rows = await db
        .select({
          asin: rankSnapshots.asin,
          rank: rankSnapshots.rank,
          units: rankSnapshots.units,
          at: rankSnapshots.at,
        })
        .from(rankSnapshots)
        .orderBy(rankSnapshots.at);
      return rows.map((row) => ({
        asin: row.asin,
        rank: row.rank,
        units: row.units,
        at: new Date(row.at).toISOString(),
      }));
    } catch {
      /** A database outage must not stop the live scrape. */
      return readFileHistory();
    }
  }
  return readFileHistory();
}

/**
 * Restores the history that was published before the last deploy.
 *
 * The published snapshot holds the observations that were made while the
 * previous instance was running. They are merged into whatever store is
 * available, so "Rising" and "Falling" keep working after a deploy.
 */
export async function restorePublishedHistory(
  entries: RankSnapshot[],
): Promise<number> {
  if (!entries.length) return 0;
  const db = getDb();
  if (db) {
    try {
      const rows = await db
        .select({
          asin: rankSnapshots.asin,
          at: rankSnapshots.at,
        })
        .from(rankSnapshots)
        .where(gte(rankSnapshots.at, new Date(0)));
      const known = new Set(
        rows.map((row) => `${row.asin}|${new Date(row.at).toISOString()}`),
      );
      const missing = entries.filter(
        (entry) => !known.has(`${entry.asin}|${new Date(entry.at).toISOString()}`),
      );
      if (missing.length) {
        await db.insert(rankSnapshots).values(
          missing.map((entry) => ({
            asin: entry.asin,
            rank: Math.max(0, Math.round(entry.rank)),
            units: Math.max(0, Math.round(entry.units)),
            at: new Date(entry.at),
          })),
        );
      }
      return missing.length;
    } catch {
      /** Fall through to the file copy. */
    }
  }
  const known = new Set(
    readFileHistory().map(
      (entry) => `${entry.asin}|${new Date(entry.at).toISOString()}`,
    ),
  );
  const missing = entries.filter(
    (entry) => !known.has(`${entry.asin}|${new Date(entry.at).toISOString()}`),
  );
  appendFileHistory(missing);
  return missing.length;
}

/**
 * Stores new snapshots.
 *
 * Writes are best-effort: if the database is unreachable the file copy is
 * used, and if that fails the observation is simply dropped. Live results are
 * always more important than the history behind them.
 */
export async function appendHistory(entries: RankSnapshot[]): Promise<void> {
  if (!entries.length) return;
  const db = getDb();
  if (db) {
    try {
      await db.insert(rankSnapshots).values(
        entries.map((entry) => ({
          asin: entry.asin,
          rank: Math.max(0, Math.round(entry.rank)),
          units: Math.max(0, Math.round(entry.units)),
          at: new Date(entry.at),
        })),
      );
      return;
    } catch {
      /** Fall through to the file copy so the observation is not lost. */
    }
  }
  appendFileHistory(entries);
}

/**
 * Removes snapshots that are older than the retention window, so the table does
 * not grow forever.
 */
export async function pruneHistory(maxAgeMs = 30 * 24 * 60 * 60 * 1000) {
  const db = getDb();
  if (!db) return;
  try {
    const cutoff = new Date(Date.now() - maxAgeMs);
    await db.delete(rankSnapshots).where(lt(rankSnapshots.at, cutoff));
  } catch {
    /** Pruning is optional housekeeping. */
  }
}

/**
 * Most recent snapshot per ASIN that is old enough to be a real comparison
 * point, used to compute rank and sales changes.
 */
export function previousByAsin(
  history: RankSnapshot[],
  now = Date.now(),
  minAgeMs = MIN_HISTORY_AGE_MS,
): Map<string, RankSnapshot> {
  const cutoff = now - minAgeMs;
  const map = new Map<string, RankSnapshot>();
  for (const snap of history) {
    const t = new Date(snap.at).getTime();
    if (t >= cutoff) continue;
    const prev = map.get(snap.asin);
    if (!prev || t > new Date(prev.at).getTime()) map.set(snap.asin, snap);
  }
  return map;
}

/** Counts the stored snapshots, used by the history status endpoint. */
export async function historyStats(): Promise<{
  storage: 'postgres' | 'file';
  asins: number;
  snapshots: number;
}> {
  const db = getDb();
  if (!db) {
    const history = readFileHistory();
    return {
      storage: 'file',
      asins: new Set(history.map((s) => s.asin)).size,
      snapshots: history.length,
    };
  }
  try {
    const rows = await db
      .select({
        asin: rankSnapshots.asin,
        at: rankSnapshots.at,
      })
      .from(rankSnapshots)
      .where(gte(rankSnapshots.at, new Date(0)));
    return {
      storage: 'postgres',
      asins: new Set(rows.map((row) => row.asin)).size,
      snapshots: rows.length,
    };
  } catch {
    return { storage: 'postgres', asins: 0, snapshots: 0 };
  }
}
