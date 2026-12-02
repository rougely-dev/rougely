/**
 * Live data service.
 *
 * Runs on Bun because Bun's fetch stack reaches Amazon's pages while Node's
 * undici gets rate-limited with 503 responses.
 *
 *   GET /opportunities?keyword=led+strip+lights&limit=10
 *   GET /opportunities?asins=B0C2MHG632,B0BXP35GZQ
 */
import { buildOpportunities } from './lib/pipeline';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.SCRAPER_PORT || 4100);

const cache = new Map<string, { at: number; body: string }>();
/** The last successful scrape per keyword, used as a fallback. */
const lastGood = new Map<string, { at: number; body: string }>();
/** Keywords that currently have a background refresh running. */
const refreshing = new Set<string>();
const TTL_MS = 10 * 60 * 1000;

/**
 * Amazon blocks automated traffic regularly, so successful scrapes are also
 * written to disk. Without this the dashboard would be empty every time the
 * limiter kicks in.
 */
const DISK_CACHE_DIR = join(process.cwd(), '.data', 'scrape-cache');
const DISK_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

function diskPath(key: string) {
  const safe = key.replace(/[^a-z0-9]+/gi, '-').slice(0, 80);
  return join(DISK_CACHE_DIR, `${safe}.json`);
}

function readDisk(key: string): { at: number; body: string } | null {
  try {
    const raw = JSON.parse(readFileSync(diskPath(key), 'utf8'));
    if (!raw || typeof raw.body !== 'string' || !raw.at) return null;
    if (Date.now() - raw.at > DISK_CACHE_MAX_AGE_MS) return null;
    return { at: raw.at, body: raw.body };
  } catch {
    return null;
  }
}

function writeDisk(key: string, entry: { at: number; body: string }) {
  try {
    mkdirSync(dirname(diskPath(key)), { recursive: true });
    writeFileSync(diskPath(key), JSON.stringify(entry));
  } catch {
    /** A read-only filesystem just means no disk cache. */
  }
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,OPTIONS',
  };
}

let server: ReturnType<typeof Bun.serve>;
try {
  server = Bun.serve({
    port: PORT,
    hostname: '0.0.0.0',
    /**
     * A full scrape takes far longer than Bun's default ten second idle
     * timeout, which silently dropped the connection mid-request and left the
     * dashboard showing an error. The timeout is raised well above the
     * slowest realistic scrape.
     */
    idleTimeout: 240,
    async fetch(req) {
      return handle(req);
    },
  });
} catch {
  console.error(
    `[scraper] port ${PORT} already in use, another instance is running.`,
  );
  process.exit(0);
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (url.pathname === '/health') {
    return Response.json(
      { ok: true, at: new Date().toISOString() },
      { headers: corsHeaders() },
    );
  }

  if (url.pathname !== '/opportunities') {
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: corsHeaders() },
    );
  }

  const keyword = (url.searchParams.get('keyword') || '').trim();
  const asinParam = (url.searchParams.get('asins') || '').trim();
  const limit = Math.min(
    20,
    Math.max(1, Number(url.searchParams.get('limit') || 10) || 10),
  );

  if (!keyword && !asinParam) {
    return Response.json(
      { error: 'Provide a keyword or asins parameter.' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const cacheKey = `${asinParam || keyword}:${limit}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) {
    return new Response(cached.body, {
      headers: {
        ...corsHeaders(),
        'content-type': 'application/json; charset=utf-8',
      },
    });
  }

  /**
   * If the live scrape fails, the last successful result — from this process
   * or from disk — is served instead, so a rate-limited Amazon never leaves
   * the dashboard empty.
   */
  const fallback = () => {
    const stale = lastGood.get(cacheKey) ?? readDisk(cacheKey);
    if (!stale) return null;
    const parsed = JSON.parse(stale.body);
    return {
      ...parsed,
      errors: [
        ...(parsed.errors ?? []),
        'Live refresh failed while Amazon was rate-limiting requests. Showing the last successful scrape.',
      ],
      stale: true,
      cachedAt: new Date(stale.at).toISOString(),
    };
  };

  /**
   * Amazon rate-limits aggressively, so waiting for a full live scrape can
   * take a minute. When a previous successful scrape exists it is returned
   * immediately and the live refresh happens in the background, so the user
   * sees real results right away and fresh ones on the next load.
   */
  const refreshInBackground = () => {
    if (refreshing.has(cacheKey)) return;
    refreshing.add(cacheKey);
    void (async () => {
      try {
        const result = await buildOpportunities(keyword || asins?.[0] || '', {
          limit,
          asins,
        });
        if (result.opportunities.length) {
          const body = JSON.stringify({
            ...result,
            cachedAt: new Date().toISOString(),
          });
          lastGood.set(cacheKey, { at: Date.now(), body });
          writeDisk(cacheKey, { at: Date.now(), body });
          if (!result.errors.length) {
            cache.set(cacheKey, { at: Date.now(), body });
          }
        }
      } catch {
        /** The stale result stays in place. */
      } finally {
        refreshing.delete(cacheKey);
      }
    })();
  };

  const asins = asinParam
    ? asinParam
        .split(',')
        .map((a) => a.trim().toUpperCase())
        .filter((a) => /^[A-Z0-9]{10}$/.test(a))
    : undefined;

  const staleNow = lastGood.get(cacheKey) ?? readDisk(cacheKey);
  if (staleNow) {
    const parsed = JSON.parse(staleNow.body);
    const age = Date.now() - staleNow.at;
    /**
     * A disk entry that is still inside the freshness window is treated as a
     * normal result. Only older entries are shown as stale while the live
     * refresh runs in the background.
     */
    const isFresh = age < TTL_MS;
    if (!isFresh) refreshInBackground();
    return Response.json(
      {
        ...parsed,
        stale: !isFresh,
        refreshing: !isFresh,
        cachedAt: new Date(staleNow.at).toISOString(),
      },
      { headers: corsHeaders() },
    );
  }

  try {
    const result = await buildOpportunities(keyword || asins?.[0] || '', {
      limit,
      asins,
    });

    /**
     * When the live scrape comes back empty — usually because Amazon blocked
     * the request — the last successful scrape for this keyword is served
     * with a note, so the dashboard never shows an empty screen.
     */
    if (!result.opportunities.length) {
      const stale = fallback();
      if (stale) {
        return new Response(JSON.stringify(stale), {
          headers: {
            ...corsHeaders(),
            'content-type': 'application/json; charset=utf-8',
          },
        });
      }
    }

    const body = JSON.stringify({
      ...result,
      cachedAt: new Date().toISOString(),
    });
    /**
     * A degraded result is not cached for the full window, but it is still
     * worth remembering so the next request can fall back on it instead of
     * showing an empty dashboard.
     */
    if (!result.errors.length) {
      cache.set(cacheKey, { at: Date.now(), body });
      writeDisk(cacheKey, { at: Date.now(), body });
    } else if (result.opportunities.length) {
      lastGood.set(cacheKey, { at: Date.now(), body });
      writeDisk(cacheKey, { at: Date.now(), body });
    }
    return new Response(body, {
      headers: {
        ...corsHeaders(),
        'content-type': 'application/json; charset=utf-8',
      },
    });
  } catch (error) {
    const stale = fallback();
    if (stale) {
      return new Response(JSON.stringify(stale), {
        headers: {
          ...corsHeaders(),
          'content-type': 'application/json; charset=utf-8',
        },
      });
    }
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : 'Failed to fetch live data.',
        opportunities: [],
        fetchedAt: new Date().toISOString(),
      },
      { status: 502, headers: corsHeaders() },
    );
  }
}

console.log(
  `[scraper] live data service listening on http://localhost:${server.port}`,
);
