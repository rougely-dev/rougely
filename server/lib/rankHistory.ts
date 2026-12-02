import fs from 'fs';
import path from 'path';

export type RankSnapshot = {
  asin: string;
  rank: number;
  units: number;
  at: string;
};

const DATA_DIR = path.join(process.cwd(), '.data');
const FILE = path.join(DATA_DIR, 'rank-history.json');

export function readHistory(): RankSnapshot[] {
  try {
    if (!fs.existsSync(FILE)) return [];
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendHistory(entries: RankSnapshot[]) {
  if (!entries.length) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const existing = readHistory();
    const merged = [...existing, ...entries].slice(-5000);
    fs.writeFileSync(FILE, JSON.stringify(merged));
  } catch {
    // history persistence is best-effort
  }
}

/** Most recent snapshot older than `now` per ASIN, used to compute rank change. */
export function previousByAsin(
  history: RankSnapshot[],
  now = Date.now(),
): Map<string, RankSnapshot> {
  const map = new Map<string, RankSnapshot>();
  for (const snap of history) {
    const t = new Date(snap.at).getTime();
    if (t >= now) continue;
    const prev = map.get(snap.asin);
    if (!prev || t > new Date(prev.at).getTime()) map.set(snap.asin, snap);
  }
  return map;
}
