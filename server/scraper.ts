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

const PORT = Number(process.env.SCRAPER_PORT || 4100);

const cache = new Map<string, { at: number; body: string }>();
const TTL_MS = 10 * 60 * 1000;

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

  try {
    const asins = asinParam
      ? asinParam
          .split(',')
          .map((a) => a.trim().toUpperCase())
          .filter((a) => /^[A-Z0-9]{10}$/.test(a))
      : undefined;

    const result = await buildOpportunities(keyword || asins?.[0] || '', {
      limit,
      asins,
    });

    const body = JSON.stringify({
      ...result,
      cachedAt: new Date().toISOString(),
    });
    /** A degraded result should not be cached for the full window. */
    if (!result.errors.length) {
      cache.set(cacheKey, { at: Date.now(), body });
    }
    return new Response(body, {
      headers: {
        ...corsHeaders(),
        'content-type': 'application/json; charset=utf-8',
      },
    });
  } catch (error) {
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
