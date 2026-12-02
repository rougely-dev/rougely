/**
 * Amazon session handling.
 *
 * Amazon protects its pages in two ways:
 *
 * 1. A proof-of-work interstitial. Instead of the page, Amazon returns a tiny
 *    HTML document that contains a token and a simple arithmetic challenge.
 *    Solving it means posting the token and the challenge answer to
 *    `/_sec/verify?provider=interstitial`, after which the real page loads.
 *    The challenge is solvable without a browser, which is what keeps the live
 *    data working.
 *
 * 2. HTTP 503. Amazon answers bursts of requests with a short "we're sorry"
 *    page. Waiting a couple of seconds and trying again normally works.
 *
 * A single session is shared by every request so the solved token and the
 * cookies are reused instead of solving a challenge for each page.
 */
import { AMAZON_HEADERS } from './http';

const VERIFY_PATH = '/_sec/verify?provider=interstitial';

type CookieJar = Map<string, string>;

const jar: CookieJar = new Map();

/** The token from the last solved challenge, so it can be reused. */
let solvedToken: string | null = null;

function storeCookies(res: Response) {
  const cookies = res.headers.getSetCookie?.() ?? [];
  for (const cookie of cookies) {
    const pair = cookie.split(';')[0];
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
}

function cookieHeader(): string {
  return [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
}

function requestHeaders(extra?: Record<string, string>) {
  const headers: Record<string, string> = {
    ...AMAZON_HEADERS,
    ...(extra ?? {}),
  };
  const cookies = cookieHeader();
  if (cookies) headers.cookie = cookies;
  return headers;
}

/** True when the body is the proof-of-work interstitial. */
export function isInterstitial(html: string): boolean {
  return html.includes('bm-verify') && html.includes('_sec/verify');
}

/**
 * Reads the challenge token and the arithmetic puzzle out of the interstitial
 * and posts the answer to Amazon.
 */
async function solveInterstitial(html: string, origin: string): Promise<boolean> {
  const token = html.match(/"bm-verify":\s*"([^"]+)"/)?.[1];
  const seed = html.match(/var i = (\d+)/)?.[1];
  const parts = html.match(/Number\("(\d+)" \+ "(\d+)"\)/);
  if (!token || !seed || !parts) return false;

  const answer = String(Number(seed) + Number(parts[1] + parts[2]));
  try {
    const res = await fetch(`${origin}${VERIFY_PATH}`, {
      method: 'POST',
      headers: requestHeaders({
        'content-type': 'application/json',
        accept: '*/*',
        'x-requested-with': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ 'bm-verify': token, pow: answer }),
      signal: AbortSignal.timeout(15000),
    });
    storeCookies(res);
    if (!res.ok) return false;
    const body = await res.text();
    solvedToken = token;
    return body.includes('reload') || body.includes('location');
  } catch {
    return false;
  }
}

/**
 * Fetches a page, transparently solving Amazon's proof-of-work challenge and
 * retrying when the server answers with a 503.
 */
export async function fetchAmazonPage(
  url: string,
  options: { timeoutMs?: number; attempts?: number } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const attempts = options.attempts ?? 4;
  const origin = new URL(url).origin;
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: requestHeaders(),
        signal: controller.signal,
        redirect: 'follow',
      });
      storeCookies(res);
      const body = await res.text();

      if (res.ok) {
        if (isInterstitial(body)) {
          lastError = new Error('Amazon asked for a verification step.');
          const solved = await solveInterstitial(body, origin);
          if (!solved) {
            await new Promise((r) => setTimeout(r, 2000 + attempt * 1500));
            continue;
          }
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        return body;
      }

      lastError = new Error(`HTTP ${res.status} for ${url}`);
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) =>
      setTimeout(r, 2500 + attempt * 2000 + Math.random() * 800),
    );
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to load the page.');
}

/** The token of the last solved challenge, used for diagnostics only. */
export function currentChallengeToken() {
  return solvedToken;
}
