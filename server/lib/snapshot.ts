/**
 * The published snapshot.
 *
 * The host the site runs on wipes its disk on every deploy, so anything that
 * only lives on the instance is lost each time. A database would normally
 * solve that, but the database connection string is a secret that has to be
 * added by hand in the host's dashboard, which means the board and the rank
 * history are empty until somebody does that.
 *
 * This module removes that dependency. The published snapshot is committed to
 * a public branch of the repository by a scheduled GitHub Action, and the
 * server reads it back from there on a cold start. The repository is public
 * and holds no secrets, so nothing sensitive is involved, and the site comes
 * back with real data on it immediately after a deploy.
 *
 * The snapshot is a copy of live data that was collected moments earlier, so
 * it is the same data the site would otherwise have to scrape again.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { BoardSnapshot } from './board';
import type { RankSnapshot } from './rankHistory';

/**
 * Where the snapshot lives.
 *
 * It can be pointed somewhere else with `SNAPSHOT_BASE_URL`, which is what
 * makes the module testable without touching the network.
 */
const BASE_URL = (
  process.env.SNAPSHOT_BASE_URL ||
  'https://raw.githubusercontent.com/rougely-dev/rougely/data-snapshots/data'
).replace(/\/+$/, '');

const BOARD_URL = `${BASE_URL}/board.json.gz`;
const HISTORY_URL = `${BASE_URL}/history.json.gz`;

const DISK_DIR = join(process.cwd(), '.data');
const BOARD_DISK = join(DISK_DIR, 'remote-board.json.gz');
const HISTORY_DISK = join(DISK_DIR, 'remote-history.json.gz');

/**
 * How long a downloaded snapshot is reused before it is fetched again.
 *
 * The snapshot is refreshed by the scheduled action every hour, so an hour is
 * comfortably long enough and keeps the requests down.
 */
const MAX_AGE_MS = 60 * 60 * 1000;

/** How long a download may take before it is given up on. */
const FETCH_TIMEOUT_MS = 15_000;

/** How many history observations are published. */
export const MAX_PUBLISHED_HISTORY = 5_000;

type Downloaded = {
  at: number;
  value: unknown;
};

/**
 * Reads a gzipped JSON document.
 *
 * The file on the server is stored compressed, because the board and the
 * history are committed to the repository over and over.
 */
function parseGzipJson(buffer: Buffer): unknown {
  /**
   * The download is only gzipped when the file itself is gzipped. A host that
   * decompresses the response on its own is handled by checking the magic
   * bytes, so both cases work.
   */
  const isGzip = buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  const raw = isGzip ? gunzipSync(buffer).toString('utf8') : buffer.toString('utf8');
  return JSON.parse(raw);
}

function readDisk(file: string): Downloaded | null {
  try {
    if (!existsSync(file)) return null;
    const raw = parseGzipJson(readFileSync(file));
    return { at: statSync(file).mtimeMs, value: raw };
  } catch {
    return null;
  }
}

function writeDisk(file: string, value: unknown) {
  try {
    mkdirSync(DISK_DIR, { recursive: true });
    const gz = gzipSync(Buffer.from(JSON.stringify(value), 'utf8'), {
      level: 9,
    });
    writeFileSync(file, gz);
  } catch {
    /** A read-only filesystem just means no local copy of the snapshot. */
  }
}

/**
 * Downloads a snapshot file.
 */
async function download(url: string): Promise<unknown | null> {
  try {
    /**
     * The random query string stops the host's cache from serving an older
     * snapshot after a new one has been published.
     */
    const response = await fetch(`${url}?v=${Date.now()}`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'user-agent': 'rougely-snapshot/1.0' },
    });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return parseGzipJson(buffer);
  } catch {
    return null;
  }
}

/**
 * Reads a snapshot, preferring a fresh local copy over a download.
 */
async function readSnapshot(
  url: string,
  file: string,
): Promise<unknown | null> {
  const local = readDisk(file);
  if (local && Date.now() - local.at < MAX_AGE_MS) return local.value;
  const remote = await download(url);
  if (remote === null) return local?.value ?? null;
  writeDisk(file, remote);
  return remote;
}

/**
 * Reads the published board.
 *
 * The board is the list the landing page shows, so this is what stops the
 * page from being empty after a deploy.
 */
export async function readRemoteBoard(): Promise<BoardSnapshot | null> {
  const value = await readSnapshot(BOARD_URL, BOARD_DISK);
  if (!value || typeof value !== 'object') return null;
  const board = value as BoardSnapshot;
  if (!Array.isArray(board.opportunities) || !board.opportunities.length) {
    return null;
  }
  return board;
}

/**
 * Reads the published rank history.
 *
 * The history is what makes "Rising" and "Falling" meaningful, so it has to
 * survive a deploy as well.
 */
export async function readRemoteHistory(): Promise<RankSnapshot[]> {
  const value = await readSnapshot(HISTORY_URL, HISTORY_DISK);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is RankSnapshot =>
      !!entry &&
      typeof entry.asin === 'string' &&
      Number.isFinite(entry.rank) &&
      Number.isFinite(entry.units) &&
      typeof entry.at === 'string',
  );
}

/**
 * Builds the snapshot that gets published.
 *
 * The board and the history are the two things that would otherwise be lost
 * on a deploy, so they are what the snapshot contains.
 */
export async function buildPublishedSnapshot(): Promise<{
  board: BoardSnapshot | null;
  history: RankSnapshot[];
} | null> {
  const { getBoardSnapshot } = await import('./board');
  const { readHistory } = await import('./rankHistory');
  const board = getBoardSnapshot();
  if (!board) return null;
  const history = await readHistory();
  return {
    board,
    /**
     * Only the recent observations are published. The history grows with every
     * refresh, and the older rows are well past the point where they change
     * anything.
     */
    history: history.slice(-MAX_PUBLISHED_HISTORY),
  };
}
