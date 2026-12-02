const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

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

export async function fetchHtml(
  url: string,
  timeoutMs = 15000,
  attempts = 4,
  headers: Record<string, string> = AMAZON_HEADERS,
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
     * recently the page was asked for.
     */
    await new Promise((r) =>
      setTimeout(r, 1200 * 2 ** attempt + Math.random() * 900),
    );
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to fetch page.');
}
