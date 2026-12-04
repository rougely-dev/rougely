import {
  fetchHtml,
  decodeEntities,
  isBlockedPage,
  AmazonBlockedError,
  AmazonRateLimitedError,
  AMAZON_HEADERS,
} from './http';
import { fetchAmazonPage } from './session';
import { cachedPage, storePage } from './pageCache';
import { expired, remaining, sleepWithin } from './deadline';

export type AmazonSearchHit = {
  asin: string;
  title: string;
  image: string;
  price: number | null;
  rating: number | null;
  boughtText: string | null;
  sponsored: boolean;
};

export type AmazonDetail = {
  asin: string;
  title: string;
  brand: string | null;
  image: string | null;
  price: number | null;
  bsr: number | null;
  bsrCategory: string | null;
  rating: number | null;
  reviewCount: number | null;
  boughtText: string | null;
  weightKg: number | null;
  offers: number | null;
  totalResults: number | null;
};

function parseNumber(raw?: string): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseSearchPage(html: string): {
  hits: AmazonSearchHit[];
  totalResults: number | null;
} {
  const hits: AmazonSearchHit[] = [];
  const seen = new Set<string>();
  const blocks = html.split('data-component-type="s-search-result"').slice(1);
  for (const block of blocks) {
    const asin =
      (block.match(/data-csa-c-item-id="amzn1\.asin\.[^"]*?\.([A-Z0-9]{10})"/) ||
        [])[1] ||
      (block.match(/\/dp\/([A-Z0-9]{10})/) || [])[1] ||
      '';
    if (!asin || seen.has(asin)) continue;
    const title = decodeEntities(
      (block.match(/<h2[^>]*>([\s\S]{0,500}?)<\/h2>/) || [])[1] || '',
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) continue;
    const image =
      (block.match(/<img[^>]*src="(https:\/\/m\.media-amazon\.com\/[^"]+)"/) || [])[1] ||
      '';
    const price =
      parseNumber((block.match(/a-offscreen">\$([\d,.]+)/) || [])[1] || '') ??
      parseNumber((block.match(/a-price-whole">([\d,]+)/) || [])[1] || '');
    const rating = parseNumber((block.match(/([\d.]+) out of 5 stars/) || [])[1] || '');
    const boughtText = (
      block.match(/([\d.,]+[KkMm]?\+?)\s*bought in past month/) || []
    )[1] || null;
    seen.add(asin);
    hits.push({
      asin,
      title,
      image,
      price,
      rating,
      boughtText,
      sponsored: /sponsored-ads\.amazon\.com/.test(block),
    });
  }
  const totalResults = parseNumber(
    (html.match(/of (?:over )?([\d,]+) results for/) || [])[1] || '',
  );
  return { hits, totalResults };
}

export function parseDetailPage(html: string, asin: string): AmazonDetail {
  const title = decodeEntities(
    (html.match(/id="productTitle"[^>]*>([\s\S]{0,400}?)<\/span>/) || [])[1] || '',
  )
    .replace(/\s+/g, ' ')
    .trim();
  const brand = decodeEntities(
    (html.match(/Visit the ([^<]{2,60}) Store/) || [])[1] || '',
  ).trim();
  const price =
    parseNumber((html.match(/a-offscreen">\$([\d,.]+)/) || [])[1] || '') ??
    parseNumber(
      (html.match(/priceToPay[\s\S]{0,300}?a-offscreen">\$([\d,.]+)/) || [])[1] ||
        '',
    );
  const bsrMatch =
    html.match(
      /Best Sellers Rank[\s\S]{0,600}?#([\d,]+)\s*in\s*([^<]{3,80}?)\s*\(/,
    ) ||
    html.match(
      /Best Sellers Rank[\s\S]{0,900}?#([\d,]+)\s*in\s*([^<]{3,80}?)\s*&nbsp;/,
    );
  const bsr = parseNumber(bsrMatch?.[1] || '');
  const bsrCategory = bsrMatch?.[2]?.trim() || null;
  const rating = parseNumber((html.match(/([\d.]+) out of 5 stars/) || [])[1] || '');
  /**
   * Amazon renders the review count in several different places depending on
   * the page layout, so several patterns are tried before giving up.
   */
  const reviewCount =
    parseNumber(
      (html.match(/([\d,]+) global ratings/) || [])[1] || '',
    ) ||
    parseNumber(
      (html.match(/id="acrCustomerReviewText"[^>]*>\s*([\d,]+)/) || [])[1] ||
        '',
    ) ||
    parseNumber((html.match(/([\d,]+)\s*ratings/) || [])[1] || '') ||
    parseNumber((html.match(/([\d,]+)\s*reviews/) || [])[1] || '');
  const boughtText =
    (html.match(/([\d.,]+[KkMm]?\+?)\s*bought in past month/) || [])[1] || null;
  /**
   * The main product image. It is taken from the image on the page itself,
   * because a search by ASIN has no search card to take the picture from.
   */
  const image = pickImage(html);
  const weightText = (
    html.match(/Item Weight[\s\S]{0,400}?<\/th>\s*<td[^>]*>([^<]{1,80})</) || []
  )[1] || '';
  const weightKg = parseWeightKg(weightText);
  const offers =
    parseNumber((html.match(/New \(&#39;(\d+)&#39;\)/) || [])[1] || '') ??
    parseNumber((html.match(/([\d,]+) New/) || [])[1] || '');
  return {
    asin,
    title,
    brand: brand || null,
    image,
    price,
    bsr,
    bsrCategory,
    rating,
    reviewCount,
    boughtText,
    weightKg,
    offers,
    totalResults: null,
  };
}

/**
 * Normalises an Amazon image address to the small size the cards use.
 *
 * Amazon serves the same picture at many sizes, with the size written into
 * the file name. Asking for the card size keeps the page light on a phone.
 */
function normaliseImage(url: string) {
  return url
    .replace(/^http:\/\//, 'https://')
    .replace(/\._[A-Za-z0-9_]+_\./, '._AC_UL320_.')
    .replace(/\._AC\./, '._AC_UL320_.');
}

/**
 * Reads the main product picture out of a product page.
 *
 * Amazon no longer puts the picture in a plain `src` attribute. It sits in
 * the image gallery data, and the page also carries a list of every size
 * the picture is available in, so all of those places are checked.
 */
function pickImage(html: string): string | null {
  const patterns = [
    /"hiRes":"([^"]+)"/,
    /"large":"([^"]+)"/,
    /id="landingImage"[^>]*?data-a-dynamic-image="\{&quot;([^&]+)&quot;/,
    /id="landingImage"[^>]*?src="([^"]+)"/,
    /id="imgBlkFront"[^>]*?src="([^"]+)"/,
  ];
  for (const pattern of patterns) {
    const found = html.match(pattern)?.[1];
    if (found && found.startsWith('http')) return normaliseImage(found);
  }
  return null;
}

function parseWeightKg(raw: string): number | null {
  if (!raw) return null;
  const value = parseNumber(raw);
  if (!value) return null;
  if (/pound|\blb\b/i.test(raw)) return Math.round(value * 0.4536 * 1000) / 1000;
  if (/kilogram|\bkg\b/i.test(raw)) return value;
  if (/ounce|\boz\b/i.test(raw)) return Math.round(value * 0.02835 * 1000) / 1000;
  if (/gram|\bg\b/i.test(raw)) return Math.round(value / 1000 * 1000) / 1000;
  return null;
}

/** Amazon renders "10K+" style buckets for monthly bought volume. */
export function boughtToUnits(boughtText: string | null): number | null {
  if (!boughtText) return null;
  const match = boughtText.replace(/,/g, '').match(/([\d.]+)\s*([KkMm]?)/);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isFinite(n)) return null;
  const suffix = match[2].toLowerCase();
  if (suffix === 'k') return Math.round(n * 1000);
  if (suffix === 'm') return Math.round(n * 1_000_000);
  return Math.round(n);
}

export async function searchAmazon(
  keyword: string,
  options: { deadlineMs?: number } = {},
): Promise<{
  hits: AmazonSearchHit[];
  totalResults: number | null;
}> {
  /**
   * The search page for this keyword may already have been read.
   *
   * The daily board and a visitor's search look at the same niches, so
   * without this the server asked Amazon for the very same page over and
   * over. That was enough on its own to push the server into a block, which
   * left every visitor with an empty page.
   */
  const cacheKey = `search:${keyword.trim().toLowerCase()}`;
  const cached = await cachedPage<{
    hits: AmazonSearchHit[];
    totalResults: number | null;
  }>(cacheKey);
  if (cached?.hits?.length) return cached;

  /**
   * Several search URLs are tried in turn. Amazon rate-limits by URL shape as
   * well as by frequency, so rotating through these variants usually finds one
   * that still answers instead of failing the whole search.
   */
  const q = encodeURIComponent(keyword);
  const urls = [
    `https://www.amazon.com/s?k=${q}`,
    `https://www.amazon.com/gp/search?keywords=${q}&ref=nb_sb_noss`,
    `https://www.amazon.com/gp/search?keywords=${q}`,
    `https://www.amazon.com/gp/aw/s?k=${q}`,
  ];
  /**
   * The time budget for the search.
   *
   * Without it the retries could run for minutes, which is longer than the
   * hosting proxy waits before it gives up and shows a gateway error. Once
   * the budget is spent the search stops and the caller falls back on what
   * it already has.
   */
  const deadline = Date.now() + (options.deadlineMs ?? 15000);
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    /** The budget is spent, so no further URL shapes are tried. */
    if (Date.now() > deadline) break;
    const url = urls[attempt % urls.length];
    try {
      const html = await fetchAmazonPage(url, {
        timeoutMs: Math.min(15000, Math.max(3000, deadline - Date.now())),
        attempts: attempt === 0 ? 3 : 2,
        deadlineMs: Math.max(1000, deadline - Date.now()),
      });
      if (isBlockedPage(html)) {
        lastError = new AmazonBlockedError();
        await sleepWithin(1500 * (attempt + 1), deadline);
        continue;
      }
      const parsed = parseSearchPage(html);
      if (parsed.hits.length) {
        /**
         * The parsed result is kept, so the next search for this keyword is
         * served from the cache instead of from Amazon.
         */
        storePage(cacheKey, parsed);
        return parsed;
      }
      lastError = new Error('Amazon search returned no listings.');
    } catch (e) {
      lastError = e;
      /**
       * Amazon is rate-limiting the server, not the shape of the address.
       * Every other shape would fail the same way, so the rotation stops
       * here and the caller shows a clear message instead of waiting.
       */
      if (e instanceof AmazonRateLimitedError) break;
    }
    await sleepWithin(1200 * (attempt + 1) + Math.random() * 800, deadline);
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to search Amazon for ${keyword}`);
}

/**
 * True when a text looks like an Amazon product link.
 *
 * Short links such as `amzn.to` are included, because they are the shape
 * most people copy from the Amazon app.
 */
export function isAmazonUrl(text: string) {
  return /(^|\s)(https?:\/\/)?(www\.)?(amazon|amzn)\.[a-z.]{2,10}\//i.test(
    text,
  );
}

/**
 * Reads the product ID out of an Amazon URL.
 *
 * Amazon serves the same product under several different paths, so the ID
 * is looked for in all of them rather than in one fixed place.
 */
export function asinFromUrl(text: string): string | null {
  const patterns = [
    /\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})/i,
    /[?&](?:asin|ref|item)=([A-Z0-9]{10})/i,
  ];
  for (const pattern of patterns) {
    const found = text.match(pattern)?.[1];
    if (found) return found.toUpperCase();
  }
  return null;
}

/**
 * Resolves an Amazon link to its product ID.
 *
 * A short link does not contain the product ID at all, so the link has to be
 * opened to find out which product it points at. The redirect is followed
 * without reading the page itself, which is enough and stays quick.
 */
export async function resolveAsinFromUrl(url: string): Promise<string | null> {
  const direct = asinFromUrl(url);
  if (direct) return direct;
  const target = /^https?:\/\//i.test(url.trim())
    ? url.trim()
    : `https://${url.trim()}`;
  try {
    const res = await fetch(target, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': AMAZON_HEADERS['user-agent'] },
      signal: AbortSignal.timeout(15000),
    });
    const found =
      asinFromUrl(res.url) ??
      asinFromUrl(
        (res.headers.get('location') ?? '') || res.url,
      );
    if (found) return found;
    /**
     * Some short links answer with a page that only links to the product, so
     * the page body is checked as well.
     */
    const body = await res.text();
    return asinFromUrl(body);
  } catch {
    return null;
  }
}

/**
 * Fetches the detail page for one ASIN.
 *
 * Amazon rate-limits by URL shape as well as by frequency, so several URL
 * forms are tried in turn. The plain `/dp/` address is the one that gets
 * throttled most often, which used to make every ASIN lookup fail while
 * keyword searches still worked.
 */
export async function fetchAmazonDetail(
  asin: string,
  options: { deadlineMs?: number } = {},
): Promise<AmazonDetail> {
  /**
   * The product page for this product may already have been read.
   *
   * The same listings come up in several searches, so without this the server
   * asked Amazon for the very same product page over and over.
   */
  const cacheKey = `detail:${asin.toUpperCase()}`;
  const cached = await cachedPage<AmazonDetail>(cacheKey);
  if (cached?.title) return cached;

  const urls = [
    `https://www.amazon.com/dp/${asin}`,
    `https://www.amazon.com/gp/product/${asin}`,
    `https://www.amazon.com/gp/aw/d/${asin}`,
    `https://www.amazon.com/dp/${asin}?th=1&psc=1`,
  ];
  /**
   * The time budget for the page.
   *
   * Each URL shape is tried with its own retries, so without a budget the
   * four shapes could take minutes between them. The budget stops the tries
   * so a slow page cannot hold up the whole search.
   */
  const deadline = Date.now() + (options.deadlineMs ?? 12000);
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    /** The budget is spent, so no further URL shapes are tried. */
    if (Date.now() > deadline) break;
    const url = urls[attempt % urls.length];
    try {
      const html = await fetchAmazonPage(url, {
        timeoutMs: Math.min(15000, Math.max(3000, deadline - Date.now())),
        attempts: attempt === 0 ? 3 : 2,
        deadlineMs: Math.max(1000, deadline - Date.now()),
      });
      if (isBlockedPage(html)) {
        lastError = new AmazonBlockedError();
        await sleepWithin(1500 * (attempt + 1), deadline);
        continue;
      }
      const detail = parseDetailPage(html, asin);
      /**
       * A page that parses to nothing useful is treated as a failed fetch, so
       * the next URL shape is tried instead of returning an empty listing.
       */
      if (!detail.title) {
        lastError = new Error('Amazon returned a page without product details.');
        continue;
      }
      /**
       * The parsed product is kept, so the next search that includes this
       * product does not have to ask Amazon for its page again.
       */
      storePage(cacheKey, detail);
      return detail;
    } catch (e) {
      lastError = e;
      /**
       * A product code that Amazon does not know stays unknown on every URL
       * shape, so trying the other three only wastes the request's time.
       */
      if (e instanceof Error && /\bHTTP 40[04]\b/.test(e.message)) break;
      /**
       * Amazon is rate-limiting the server, not the shape of the address.
       * Every other shape would fail the same way, so the rotation stops
       * here and the caller shows a clear message instead of waiting.
       */
      if (e instanceof AmazonRateLimitedError) break;
    }
    await sleepWithin(1200 * (attempt + 1) + Math.random() * 800, deadline);
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to load the Amazon page for ${asin}`);
}

const CATEGORY_SLUGS = [
  'home-garden',
  'pet-supplies',
  'electronics',
  'kitchen-and-dining',
  'beauty',
  'office-products',
  'automotive',
  'tools-and-home-improvement',
  'toys-and-games',
  'lawn-garden',
  'industrial',
];

/** Best Sellers pages expose rank, rating and reviews but no price, so this is a fallback only. */
export function parseBestsellerPage(html: string): AmazonSearchHit[] {
  const hits: AmazonSearchHit[] = [];
  const blocks = html.split('class="p13n-sc-uncoverable-faceout"');
  for (const block of blocks.slice(1)) {
    const asin = (block.match(/id="([A-Z0-9]{10})"/) || [])[1] || '';
    const title = decodeEntities(
      (block.match(/line-clamp-3[^>]*>([^<]{10,300})</) || [])[1] || '',
    ).trim();
    if (!asin || !title) continue;
    const image =
      (block.match(
        /src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+\.jpg)"/,
      ) || [])[1] || '';
    const rating = parseNumber(
      (block.match(/([\d.]+) out of 5 stars/) || [])[1] || '',
    );
    hits.push({
      asin,
      title,
      image,
      price: null,
      rating,
      boughtText: null,
      sponsored: false,
    });
  }
  return hits;
}

export async function fetchBestsellerFallback(
  options: { deadlineMs?: number } = {},
): Promise<AmazonSearchHit[]> {
  const collected: AmazonSearchHit[] = [];
  const seen = new Set<string>();
  /**
   * The time budget for the fallback.
   *
   * This runs after the real search has already failed, so it only gets the
   * time that is left. Walking every category page would otherwise push the
   * request past the point where the hosting proxy gives up.
   */
  const deadline = Date.now() + (options.deadlineMs ?? 10000);
  for (const slug of CATEGORY_SLUGS) {
    /** The budget is spent, so no further categories are read. */
    if (Date.now() > deadline) break;
    try {
      const html = await fetchAmazonPage(
        `https://www.amazon.com/gp/bestsellers/${slug}/`,
        {
          timeoutMs: Math.min(15000, Math.max(3000, deadline - Date.now())),
          attempts: 2,
          deadlineMs: Math.max(1000, deadline - Date.now()),
        },
      );
      const hits = parseBestsellerPage(html);
      for (const hit of hits) {
        if (seen.has(hit.asin)) continue;
        seen.add(hit.asin);
        collected.push(hit);
      }
      /** One category is enough, because the results are filtered by keyword. */
      if (collected.length) break;
    } catch {
      continue;
    }
  }
  return collected;
}
