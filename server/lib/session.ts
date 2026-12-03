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
import { AMAZON_HEADERS, isThrottleRedirect } from './http';
import { AmazonRateLimitedError } from './http';
import { expired, remaining, sleepWithin } from './deadline';

const VERIFY_PATH = '/_sec/verify?provider=interstitial';

type CookieJar = Map<string, string>;

const jar: CookieJar = new Map();

/** The token from the last solved challenge, so it can be reused. */
let solvedToken: string | null = null;

/**
 * When the session was last set up.
 *
 * Amazon's session cookies last a while, but not forever, so they are
 * refreshed from time to time rather than only once at startup.
 */
let sessionPrimedAt = 0;

/** How long a session is used before it is set up again. */
const SESSION_TTL_MS = 10 * 60 * 1000;

/**
 * A cheap page that hands out Amazon's session cookies.
 *
 * Amazon answers a request that has no session with an error page, which is
 * why every search came back as "HTTP 503" even though the same address
 * worked in a browser. A normal page sets the same cookies, but it is a large
 * download. This one is small and fast.
 */
const SESSION_PRIMER = 'https://www.amazon.com/gp/css/order-history.css';

/**
 * When Amazon last refused a request.
 *
 * Once Amazon starts refusing a server it keeps refusing it for a while.
 * Continuing to send requests makes the block longer, so the server pauses
 * and answers straight away with a clear message instead.
 */
let rateLimitedUntil = 0;

/** How long the server pauses after Amazon refuses a request. */
const RATE_LIMIT_COOLDOWN_MS = 90 * 1000;

/** True while the server is waiting out an Amazon block. */
export function isRateLimited(): boolean {
  return Date.now() < rateLimitedUntil;
}

/** Puts the server into the pause after an Amazon refusal. */
export function noteRateLimited() {
  rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
}

/**
 * Sets up Amazon's session so the real pages answer with content.
 *
 * The cookies are shared by every request, so this only happens once in a
 * while rather than for every page.
 */
export async function ensureSession(deadline?: number): Promise<boolean> {
  if (jar.has('session-id') && Date.now() - sessionPrimedAt < SESSION_TTL_MS) {
    return true;
  }
  try {
    lastRequestAt = Date.now();
    const res = await fetch(SESSION_PRIMER, {
      headers: requestHeaders(),
      signal: AbortSignal.timeout(
        deadline
          ? Math.max(1500, Math.min(10000, remaining(deadline)))
          : 10000,
      ),
    });
    storeCookies(res);
    await res.text().catch(() => undefined);
    sessionPrimedAt = Date.now();
    return jar.has('session-id');
  } catch {
    return false;
  }
}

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
/**
 * The shortest gap between two Amazon requests.
 *
 * Amazon counts requests per address, not per page. The board build used to
 * send dozens of pages at once, which put the whole server into a block that
 * lasted far longer than the build itself. Spacing the requests out keeps
 * the server inside Amazon's allowance, and the pause is inside the request
 * budget so it never adds to the wait the user sees.
 */
const MIN_REQUEST_GAP_MS = 700;

/** When the last Amazon request was sent. */
let lastRequestAt = 0;

/**
 * Waits until the server is allowed to send another Amazon request.
 */
async function waitForRequestSlot(deadline?: number): Promise<void> {
  const gap = MIN_REQUEST_GAP_MS - (Date.now() - lastRequestAt);
  if (gap <= 0) return;
  await sleepWithin(gap, deadline);
}

export async function fetchAmazonPage(
  url: string,
  options: { timeoutMs?: number; attempts?: number; deadlineMs?: number } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const attempts = options.attempts ?? 4;
  const origin = new URL(url).origin;
  let lastError: unknown;
  /**
   * The time budget for this page.
   *
   * The retries inside this function are what made a single page able to
   * take a minute, because every attempt could wait for the full timeout and
   * every wait was followed by a longer pause. The budget stops the retries
   * once it is spent, so a page never holds up the whole search.
   */
  const deadline = Date.now() + (options.deadlineMs ?? 30000);

  /**
   * The server is already inside an Amazon block, so there is no point in
   * sending the request. The caller gets a clear message right away instead
   * of waiting for a timeout.
   */
  if (isRateLimited()) {
    throw new AmazonRateLimitedError();
  }

  /**
   * The session is set up before the first attempt. Amazon answers a request
   * without a session with an error page, which looked like a rate limit.
   */
  await ensureSession(deadline);

  for (let attempt = 0; attempt < attempts; attempt++) {
    /** The budget is spent, so no further attempts are made. */
    if (expired(deadline)) break;
    /**
     * The server waits its turn before sending the request, so Amazon sees a
     * steady trickle of pages rather than a burst.
     */
    await waitForRequestSlot(deadline);
    if (expired(deadline)) break;
    /**
     * A single attempt never waits longer than the time that is left, so the
     * budget cannot be overshot by a single slow response.
     */
    const wait = Math.min(timeoutMs, Math.max(1000, remaining(deadline)));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), wait);
    /**
     * True when the failure will not get better by trying again. A product
     * that does not exist stays missing, and retrying it through every other
     * URL shape used to take the best part of a minute for one bad code.
     */
    let permanent = false;
    try {
      lastRequestAt = Date.now();
      const res = await fetch(url, {
        headers: requestHeaders(),
        signal: controller.signal,
        redirect: 'follow',
      });
      storeCookies(res);
      const body = await res.text();

      /**
       * Amazon's block page is a tiny redirect to an error screen. It means
       * the server is sending too much, so the attempts stop instead of
       * trying the other address shapes, which would only make it worse.
       */
      if (isThrottleRedirect(body)) {
        lastError = new AmazonRateLimitedError(res.status);
        permanent = true;
        noteRateLimited();
        break;
      }

      if (res.ok) {
        if (isInterstitial(body)) {
          lastError = new Error('Amazon asked for a verification step.');
          const solved = await solveInterstitial(body, origin);
          if (!solved) {
            await sleepWithin(2000 + attempt * 1500, deadline);
            continue;
          }
          await sleepWithin(1200, deadline);
          continue;
        }
        return body;
      }

      lastError = new Error(`HTTP ${res.status} for ${url}`);
      if (res.status === 404 || res.status === 400) {
        permanent = true;
      }
      /**
       * A throttled answer often means the session went stale, so it is
       * thrown away and set up again before the next attempt.
       */
      if (res.status === 503 || res.status === 429) {
        /**
         * The second refusal in a row means Amazon is rate-limiting the
         * server itself, not the address shape. Trying every other shape
         * then only makes the throttle worse and used to burn the whole
         * request budget, so the attempts stop here.
         */
        if (attempt >= 1) {
          lastError = new AmazonRateLimitedError(res.status);
          permanent = true;
          noteRateLimited();
        } else {
          jar.delete('session-id');
          sessionPrimedAt = 0;
          /**
           * The session is set up again straight away. Amazon answers a
           * request without a session with the same error page, so retrying
           * without it would only waste the budget.
           */
          await sleepWithin(1200, deadline);
          await ensureSession(deadline);
        }
      }
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    /** A permanent failure ends the attempts straight away. */
    if (permanent) break;
    /**
     * The pause before the next attempt is never allowed to run past the
     * budget. These pauses were the reason a request could overrun.
     */
    await sleepWithin(2500 + attempt * 2000 + Math.random() * 800, deadline);
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to load the page.');
}

/** The token of the last solved challenge, used for diagnostics only. */
export function currentChallengeToken() {
  return solvedToken;
}
