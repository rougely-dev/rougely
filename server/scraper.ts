/**
 * Live data service.
 *
 * Runs on Bun because Bun's fetch stack reaches Amazon's pages reliably.
 *
 *   GET /opportunities?keyword=led+strip+lights&limit=10
 *   GET /opportunities?asins=B0C2MHG632,B0BXP35GZQ
 */
import { getOpportunities } from './lib/live';
import { getBoard, warmBoard } from './lib/board';

const PORT = Number(process.env.SCRAPER_PORT || 4100);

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

  if (url.pathname === '/board') {
    const result = await getBoard();
    return new Response(result.body, {
      status: result.status,
      headers: {
        ...corsHeaders(),
        'content-type': 'application/json; charset=utf-8',
      },
    });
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

  const asins = asinParam
    ? asinParam
        .split(',')
        .map((a) => a.trim().toUpperCase())
        .filter((a) => /^[A-Z0-9]{10}$/.test(a))
    : undefined;

  const result = await getOpportunities({ keyword, asins, limit });

  return new Response(result.body, {
    status: result.status,
    headers: {
      ...corsHeaders(),
      'content-type': 'application/json; charset=utf-8',
    },
  });
}

console.log(
  `[scraper] live data service listening on http://localhost:${server.port}`,
);
