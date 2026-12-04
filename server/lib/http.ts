import { expired, remaining, sleepWithin } from './deadline';

/**
 * The browser the server pretends to be.
 *
 * This matters more than it looks. Amazon serves a "Continue shopping"
 * captcha page to the Windows Chrome string, and answers that same address
 * with an empty HTTP 503 a moment later. The exact same request with a
 * Safari string returns the real product page every time. That is what made
 * the site look empty: the data was never missing, the requests were being
 * refused.
 */
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

export const AMAZON_HEADERS: Record<string, string> = {
  'user-agent': UA,
  accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'upgrade-insecure-requests': '1',
};

/** Wholesale portals reject the richer browser header set, so keep this minimal. */
export const SIMPLE_HEADERS: Record<string, string> = {
  'user-agent': UA,
};

export function decodeEntities(value: string) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#34;/g, '"');
}

/**
 * Amazon answers a blocked request with a 200 status and a "robot check"
 * page instead of the real content. Treating that page as real data would
 * produce empty or meaningless results, so it is detected and treated as a
 * failed fetch that is worth retrying.
 */
export function isBlockedPage(html: string): boolean {
  if (html.length > 20000) return false;
  return (
    html.includes('api-services-support@amazon.com') ||
    html.includes('Enter the characters you see below') ||
    html.includes('Type the characters you see in this image') ||
    html.includes('bm-verify') ||
    (html.includes('s-result-item') === false &&
      html.includes('a-container a-padding-double-large'))
  );
}

/**
 * True when Amazon answered with its block page.
 *
 * When a server sends too many requests, Amazon answers with a tiny page
 * that redirects the browser to an error screen. That page arrives with a 200
 * as well as with a 503, so the status alone does not say what happened.
 */
export function isThrottleRedirect(html: string): boolean {
  if (html.length > 1200) return false;
  return (
    html.includes('window.location.replace("https://www.amazon.com/error/') ||
    (html.includes('http-equiv="refresh"') && html.includes('/error/500'))
  );
}

/**
 * Raised when Amazon answers with a robot check page instead of real content.
 * The message is intentionally short and human readable, because it is shown
 * to the user in the app.
 */
export class AmazonBlockedError extends Error {
  constructor(message = 'Amazon is temporarily rate-limiting requests.') {
    super(message);
    this.name = 'AmazonBlockedError';
  }
}

/**
 * Raised when Amazon answers with a 5xx or 429. These are transient and worth
 * a retry, unlike a robot check page.
 */
export class AmazonThrottledError extends Error {
  status: number;
  constructor(status: number) {
    super(`Amazon temporarily rate-limited this request (HTTP ${status}).`);
    this.name = 'AmazonThrottledError';
    this.status = status;
  }
}

/**
 * Raised when Amazon refuses a request because the address is sending too
 * many requests.
 *
 * This is different from a blocked page. A blocked page is about the shape
 * of the address, so another shape works. A throttled answer is about the
 * address doing too much, so every shape fails the same way. Trying the
 * other shapes after a 503 only makes the throttle worse, and it used to be
 * the reason one search took a minute and several seconds.
 */
export class AmazonRateLimitedError extends Error {
  status: number;
  constructor(status = 503) {
    super(
      'Amazon is rate-limiting requests from this server right now. Please try again in a minute.',
    );
    this.name = 'AmazonRateLimitedError';
    this.status = status;
  }
}

export async function fetchHtml(
  url: string,
  timeoutMs = 15000,
  attempts = 4,
  headers: Record<string, string> = AMAZON_HEADERS,
  deadlineMs?: number,
): Promise<string> {
  let lastError: unknown;
  /**
   * The time budget for this page.
   *
   * The retries and the pauses between them are what made a single page
   * able to take a minute, so both of them stop once the budget is spent.
   */
  const deadline = Date.now() + (deadlineMs ?? timeoutMs * attempts + 5000);
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (expired(deadline)) break;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(timeoutMs, Math.max(1000, remaining(deadline))),
    );
    try {
      const res = await fetch(url, {
        headers,
        signal: controller.signal,
      });
      if (res.ok) {
        const body = await res.text();
        if (!isBlockedPage(body)) return body;
        /**
         * A robot check page is not a transient failure, it means the whole
         * session is being throttled right now. Retrying it several times
         * only slows the page down, so one quick retry is the most we do.
         */
        lastError = new AmazonBlockedError();
        if (attempt >= 1) break;
      } else {
        await res.text().catch(() => undefined);
        lastError = new AmazonThrottledError(res.status);
        if (res.status < 500 && res.status !== 429 && res.status !== 503) break;
      }
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    /**
     * Back off for longer on every attempt, because the limiter looks at how
     * recently the page was asked for. The pause never runs past the budget.
     */
    await sleepWithin(1200 * 2 ** attempt + Math.random() * 900, deadline);
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to fetch page.');
}
