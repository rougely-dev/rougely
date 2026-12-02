import { spawn, ChildProcess } from 'node:child_process';

const SCRAPER_PORT = Number(process.env.SCRAPER_PORT || 4100);
const BASE = `http://127.0.0.1:${SCRAPER_PORT}`;

let child: ChildProcess | null = null;
let starting: Promise<void> | null = null;

async function healthy(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The Expo web server runs on Node, and Node's fetch is rate-limited by
 * Amazon. The scraper therefore runs as a separate Bun process, started
 * lazily the first time live data is requested.
 */
export async function ensureScraper(): Promise<void> {
  if (await healthy()) return;
  if (starting) return starting;

  starting = (async () => {
    child = spawn('bun', ['run', 'server/scraper.ts'], {
      cwd: process.cwd(),
      env: { ...process.env, SCRAPER_PORT: String(SCRAPER_PORT) },
      stdio: 'ignore',
      detached: false,
    });
    child.unref?.();
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      if (await healthy()) return;
    }
    throw new Error('Live data service did not start in time.');
  })();

  try {
    await starting;
  } finally {
    starting = null;
  }
}

export async function proxyBoard(): Promise<Response> {
  await ensureScraper();

  const request = () =>
    fetch(`${BASE}/board`, { signal: AbortSignal.timeout(120000) });

  let res: Response;
  try {
    res = await request();
  } catch {
    await ensureScraper();
    try {
      res = await request();
    } catch (error) {
      throw new Error(
        `Could not reach the live data service: ${
          error instanceof Error ? error.message : 'network error'
        }`,
      );
    }
  }

  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export async function proxyOpportunities(
  query: URLSearchParams,
): Promise<Response> {
  await ensureScraper();

  const request = () =>
    fetch(`${BASE}/opportunities?${query.toString()}`, {
      signal: AbortSignal.timeout(120000),
    });

  let res: Response;
  try {
    res = await request();
  } catch {
    /**
     * The scraper may have been restarted between the health check and this
     * request, which would drop the connection. Give it one more chance
     * before surfacing a failure to the user.
     */
    await ensureScraper();
    try {
      res = await request();
    } catch (error) {
      throw new Error(
        `Could not reach the live data service: ${
          error instanceof Error ? error.message : 'network error'
        }`,
      );
    }
  }

  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
