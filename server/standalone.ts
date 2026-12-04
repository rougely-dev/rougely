/**
 * Production server.
 *
 * Serves the exported web app and the live data API from a single Node
 * process, so it can be hosted on any free platform that runs Node.
 *
 *   PORT=8080 node server/standalone.js
 */
import 'dotenv/config';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { getOpportunities } from './lib/live.js';
import { getBoard, warmBoard, boardStorage, restorePublishedBoard } from './lib/board.js';
import { historyStats, restorePublishedHistory } from './lib/rankHistory.js';
import { resolveAsinFromUrl } from './lib/amazon.js';
import {
  buildPublishedSnapshot,
  readRemoteBoard,
  readRemoteHistory,
} from './lib/snapshot.js';

const PORT = Number(process.env.PORT || 8080);
const ROOT = join(process.cwd(), 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

function mimeFor(path: string) {
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Reads a file as raw bytes.
 *
 * Binary assets such as the logo must not be read as text. Decoding a PNG as
 * UTF-8 replaces invalid byte sequences and corrupts the image, so the file
 * has to be read as a buffer and handed to the response untouched.
 */
async function readIfFile(path: string): Promise<Buffer | null> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return null;
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Serves a file from the exported build. Unknown paths fall back to the
 * dashboard, which is what a single page app needs.
 */
async function serveStatic(pathname: string): Promise<Response> {
  const clean = normalize(decodeURIComponent(pathname)).replace(
    /^(\.\.[/\\])+/,
    '',
  );

  const direct = await readIfFile(join(ROOT, clean));
  if (direct !== null) {
    return new Response(new Uint8Array(direct), {
      headers: { 'content-type': mimeFor(clean) },
    });
  }

  /**
   * The build writes routes as `saved.html`, `compare.html` and so on, so a
   * path like `/saved` is served from `saved.html`.
   */
  const asHtml = await readIfFile(join(ROOT, `${clean}.html`));
  if (asHtml !== null) {
    return new Response(new Uint8Array(asHtml), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }

  /**
   * Product pages are built as a single `product/[id].html` template, so a
   * product path is served from that template and the client side router
   * takes over from the URL.
   */
  const productTemplate = await readIfFile(join(ROOT, 'product', '[id].html'));
  if (productTemplate !== null && clean.startsWith('/product/')) {
    return new Response(new Uint8Array(productTemplate), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }

  const index = await readIfFile(join(ROOT, 'index.html'));
  if (index !== null) {
    return new Response(new Uint8Array(index), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }

  return new Response('Not found', { status: 404 });
}

async function handleApi(url: URL): Promise<Response> {
  const keyword = (url.searchParams.get('keyword') || '').trim();
  const asinParam = (url.searchParams.get('asins') || '').trim();
  const urlParam = (url.searchParams.get('urls') || '').trim();
  const limit = Math.min(
    30,
    Math.max(1, Number(url.searchParams.get('limit') || 10) || 10),
  );

  if (!keyword && !asinParam && !urlParam) {
    return Response.json(
      { error: 'Provide a keyword or asins parameter.' },
      { status: 400 },
    );
  }

  const asins = asinParam
    ? asinParam
        .split(',')
        .map((a) => a.trim().toUpperCase())
        .filter((a) => /^[A-Z0-9]{10}$/.test(a))
    : undefined;

  /**
   * A pasted Amazon link can be a short link, which does not contain the
   * product ID. Those links are opened here to find out which product they
   * point at, so the same search works for every kind of link.
   */
  const resolved: string[] = [];
  for (const link of urlParam.split(',').map((l) => l.trim()).filter(Boolean)) {
    const found = await resolveAsinFromUrl(link);
    if (found && !resolved.includes(found)) resolved.push(found);
  }

  const allAsins =
    resolved.length || asins?.length
      ? [...(asins ?? []), ...resolved]
      : undefined;

  const result = await getOpportunities({
    keyword,
    asins: allAsins,
    limit,
  });
  return new Response(result.body, {
    status: result.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (url.pathname === '/api/board') {
      const response = await getBoard();
      res.writeHead(response.status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(response.body);
      return;
    }

    if (url.pathname === '/api/opportunities') {
      const response = await handleApi(url);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }

    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, at: new Date().toISOString() }));
      return;
    }

    /**
     * The history status, used to confirm that the stored rank history really
     * survives a deploy instead of being wiped with the instance's disk.
     */
    if (url.pathname === '/api/history') {
      const stats = await historyStats();
      const board = await boardStorage();
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(
        JSON.stringify({ ...stats, board, at: new Date().toISOString() }),
      );
      return;
    }

    /**
     * The published snapshot.
     *
     * The scheduled action reads this endpoint and commits the result to the
     * repository, which is how the board and the history survive a deploy
     * without a database connection string.
     */
    if (url.pathname === '/api/snapshot') {
      const snapshot = await buildPublishedSnapshot();
      res.writeHead(snapshot ? 200 : 503, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ...(snapshot ?? { board: null, history: [] }),
          at: new Date().toISOString(),
        }),
      );
      return;
    }

    const response = await serveStatic(url.pathname);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    /**
     * The body has to be written as bytes. Reading it as text would replace
     * invalid byte sequences and corrupt binary files such as the logo.
     */
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Server error',
      }),
    );
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[rougely] listening on http://0.0.0.0:${PORT}`);

  /**
   * The rank history and the published board are stored in Postgres when
   * `DATABASE_URL` is set. Without it they fall back to the instance disk,
   * which the host wipes on every deploy.
   *
   * The published snapshot covers that case: it is committed to the
   * repository by a scheduled action and read back here, so the site comes
   * back with the board and the history it had before the deploy.
   */
  void (async () => {
    try {
      const [board, history] = await Promise.all([
        readRemoteBoard(),
        readRemoteHistory(),
      ]);
      if (board) {
        restorePublishedBoard(board);
        console.log(
          `[rougely] restored the published board: ${board.opportunities.length} listings from ${board.fetchedAt}`,
        );
      }
      if (history.length) {
        const restored = await restorePublishedHistory(history);
        console.log(
          `[rougely] restored the published rank history: ${history.length} observations, ${restored} new`,
        );
      }
    } catch (error) {
      console.warn(
        `[rougely] the published snapshot could not be read: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }

    /**
     * The landing page shows the daily board, so it is built in the
     * background. The board publishes its results keyword by keyword, so it
     * is usable long before the whole thing is finished.
     *
     * There is deliberately no separate warm-up scrape here. Two scrapes at
     * start-up competed for Amazon's request allowance and pushed the server
     * into a block, which left every visitor with an empty page.
     */
    setTimeout(() => {
      warmBoard();
    }, 2000);
  })();
});
