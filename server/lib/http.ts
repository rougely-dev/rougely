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
      if (res.ok) return await res.text();
      await res.text().catch(() => undefined);
      lastError = new Error(`${res.status} for ${url}`);
      if (res.status < 500 && res.status !== 429 && res.status !== 503) break;
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) =>
      setTimeout(r, 700 * (attempt + 1) + Math.random() * 500),
    );
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to fetch ${url}`);
}
