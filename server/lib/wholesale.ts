import { fetchHtml, decodeEntities, SIMPLE_HEADERS } from './http';
import { cachedPage, storePage } from './pageCache';

export type WholesaleOffer = {
  title: string;
  low: number;
  high: number;
  moq: string;
  company: string;
  url: string;
  image: string;
  /**
   * True when this quote came from a product-type search rather than the
   * generic keyword search. Such quotes are already specific to one product
   * family, so they need less keyword overlap to be trusted.
   */
  specific?: boolean;
  /** The product-type phrase this quote was searched for, when specific. */
  phrase?: string;
};

export type WholesaleResult = {
  keyword: string;
  offers: WholesaleOffer[];
  medianLow: number | null;
  medianHigh: number | null;
  source: 'made-in-china';
  sourceLabel: string;
};

const MIC_BASE =
  'https://www.made-in-china.com/products-search/hot-china-products';

/**
 * Turns a keyword into the slug the supplier site uses for its pages.
 *
 * An empty keyword has no page to look up, so it returns an empty string
 * rather than throwing. A search by ASIN arrives without a keyword, and the
 * quote pool for it is built from the product's own title instead.
 */
export function slugify(keyword: string) {
  return keyword
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('_')
    .replace(/[^\w-]/g, '');
}

export function parseMicPage(html: string): WholesaleOffer[] {
  const parts = html.split('class="product-name"');
  const offers: WholesaleOffer[] = [];
  for (const part of parts.slice(1)) {
    const title = decodeEntities(
      (part.match(/title="([^"]{5,200})"/) || [])[1] || '',
    ).trim();
    const priceMatch = part.match(
      /class="attribute"><strong class="price">US\$<span>([\d,.]+)<\/span>(?:-<span>([\d,.]+)<\/span>)?/,
    );
    if (!title || !priceMatch) continue;
    const low = Number(priceMatch[1].replace(/,/g, ''));
    const high = Number((priceMatch[2] || priceMatch[1]).replace(/,/g, ''));
    if (!Number.isFinite(low) || low <= 0) continue;
    const moq = (
      part.match(
        /moq-new"[\s\S]{0,400}?<span[^>]*>\s*(?:<span[^>]*>)?\s*([^<]{1,40}?)\s*<\/span>\s*(?:<\/span>\s*)?<span class="moq-text">/,
      ) || []
    )[1] || '';
    const company = decodeEntities(
      (part.match(/class="compnay-name"[\s\S]{0,300}?title="([^"]{2,90})"/) || [])[1] ||
        '',
    ).trim();
    const url = (part.match(/href="(https?:\/\/[^"]+?\.html)"/) || [])[1] || '';
    const image = (
      part.match(/data-src="([^"]+\.(?:jpg|jpeg|png))"/) || []
    )[1] || '';
    offers.push({ title, low, high: Math.max(high, low), moq, company, url, image });
  }
  return offers;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

export async function searchWholesale(
  keyword: string,
  options: { deadlineMs?: number } = {},
): Promise<WholesaleResult> {
  const slug = slugify(keyword);
  /**
   * There is no page to look up without a keyword. This happens for an ASIN
   * search, where the quote pool is built from the product's own title
   * instead. Returning no offers is honest, and it keeps the whole search
   * working rather than failing on an empty string.
   */
  if (!slug) {
    return {
      keyword,
      offers: [],
      medianLow: null,
      medianHigh: null,
      source: 'made-in-china',
      sourceLabel: 'Made-in-China',
    };
  }
  /**
   * The quotes for this phrase may already have been looked up.
   *
   * The same phrases come up for every product of the same type, so without
   * this the server asked the supplier site for the very same page again and
   * again, which made every search slow.
   */
  const cacheKey = `wholesale:${slug.toLowerCase()}`;
  const cached = await cachedPage<WholesaleResult>(cacheKey);
  if (cached) return { ...cached, keyword };

  const url = `${MIC_BASE}/${slug}.html`;
  /**
   * The time budget for this lookup.
   *
   * The supplier site is slow at times, so the request only gets the time
   * that is left in the search budget. The budget is handed to the fetch as
   * well, so the retries and the pauses between them cannot overrun it.
   */
  const budget = Math.max(1000, options.deadlineMs ?? 12000);
  const timeoutMs = Math.min(12000, Math.max(1500, Math.floor(budget / 2)));
  const html = await fetchHtml(url, timeoutMs, 2, SIMPLE_HEADERS, budget);
  const offers = parseMicPage(html);
  const lows = offers.map((o) => o.low);
  const highs = offers.map((o) => o.high);
  const result: WholesaleResult = {
    keyword,
    offers,
    medianLow: median(lows),
    medianHigh: median(highs),
    source: 'made-in-china',
    sourceLabel: 'Made-in-China',
  };
  storePage(cacheKey, result);
  return result;
}

/**
 * Words that never describe the product itself, so they are dropped when a
 * search phrase is built from a product title.
 */
const TITLE_STOP_WORDS = new Set([
  'with',
  'for',
  'and',
  'the',
  'from',
  'your',
  'pack',
  'set',
  'pcs',
  'piece',
  'pieces',
  'count',
  'inch',
  'inches',
  'size',
  'new',
  'premium',
  'portable',
  'rechargeable',
  'waterproof',
  'adjustable',
  'upgraded',
  'large',
  'small',
  'black',
  'white',
  'blue',
  'red',
  'green',
  'gray',
  'grey',
  'pink',
  'yellow',
  'clear',
  'free',
  'shipping',
  'oem',
  'custom',
  'customized',
  'personalized',
  'qty',
]);

/**
 * Builds supplier search phrases from an Amazon product title.
 *
 * A search by ASIN has no keyword, so the quote pool has to come from the
 * product's own title. Supplier pages are indexed by product type, and that
 * type is usually named at the end of the title ("... Dog Slow Feeder"), so
 * the trailing words are tried first and the leading product words after the
 * brand as a fallback.
 *
 * These phrases come from the listing itself, so they are scoped to exactly
 * this kind of product and are treated as specific quotes.
 */
export function titleSearchPhrases(
  title: string,
  brand?: string | null,
): string[] {
  const brandWords = new Set(
    (brand ?? '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
  const allWords = title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !TITLE_STOP_WORDS.has(w))
    .filter((w) => !brandWords.has(w));
  /**
   * Model numbers, capacities and measurements are noise in a supplier
   * search, so they are dropped. "10000 Portable Charger" is a power bank,
   * not a "10000 charger". When nothing is left after dropping them, the
   * original words are used, because a phrase is still better than none.
   */
  const withoutNumbers = allWords.filter((w) => !/\d/.test(w));
  const words = withoutNumbers.length >= 2 ? withoutNumbers : allWords;
  if (words.length < 2) return [];

  const phrases: string[] = [];
  const push = (phrase: string) => {
    const cleaned = phrase.trim();
    if (cleaned.length < 5) return;
    if (!phrases.includes(cleaned)) phrases.push(cleaned);
  };

  /** The last two content words, then the last three. */
  push(`${words[words.length - 2]} ${words[words.length - 1]}`);
  push(words.slice(-3).join(' '));
  /** The first two content words, which often name the type as well. */
  push(`${words[0]} ${words[1]}`);

  return phrases.slice(0, 3);
}

export type ProductTypePhrase = {
  phrase: string;
  /**
   * True when the phrase was derived from the product's own title (for
   * example "tv backlight"). False for the generic fallback phrases, which
   * describe a broad category rather than this exact product type.
   */
  specific: boolean;
};

/**
 * Derive product-type search phrases from an Amazon title, so a listing like
 * "Govee TV Backlight 3 Lite" looks up "LED TV Backlight" quotes instead of
 * the generic "led strip lights" pool. Without this, products outside the
 * headline keyword never get a quote and end up with no ROI at all.
 *
 * Several candidates are returned because a supplier site only has pages for
 * certain word combinations ("LED Strip" works, "RGBIC Strip" does not).
 */
export function productTypePhrases(title: string): ProductTypePhrase[] {
  const words = title
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .filter((w) => w.length > 2);
  if (!words.length) return [];

  /** Words that describe a product type rather than a brand or feature. */
  const TYPE_WORDS = new Set([
    'strip',
    'light',
    'lights',
    'lamp',
    'backlight',
    'bulb',
    'bowl',
    'mat',
    'cover',
    'case',
    'holder',
    'stand',
    'bag',
    'box',
    'pack',
    'set',
    'kit',
    'device',
    'machine',
    'tool',
    'container',
    'organizer',
    'rack',
    'camera',
    'feeder',
    'cleaner',
    'vacuum',
    'tracker',
    'tape',
    'rope',
    'skin',
    'brush',
    'tv',
    'cob',
    'rgb',
    'rgbw',
    'rgbic',
    'floor',
    'desk',
    'lamp',
    'under',
    'sink',
    'pet',
    'dog',
    'cat',
    'baby',
    'kitchen',
    'outdoor',
    'indoor',
    'waterproof',
    'silicone',
    'slow',
    'rope',
  ]);

  const lower = words.map((w) => w.toLowerCase());
  const typeWords: string[] = [];
  for (const word of lower) {
    if (!TYPE_WORDS.has(word)) continue;
    if (typeWords.includes(word)) continue;
    typeWords.push(word);
  }
  if (typeWords.length < 2) return [];

  /** Candidate phrases, most specific first. */
  const candidates: ProductTypePhrase[] = [];
  const push = (a: string, b: string, specific = true) => {
    const phrase = `${a} ${b}`.trim();
    if (phrase.length > 4 && !candidates.some((c) => c.phrase === phrase)) {
      candidates.push({ phrase, specific });
    }
  };

  /**
   * Words that say how many of something there are. They name the amount and
   * not the product, so a pair that starts with one of them is not a product
   * type. "2-Pack Slow Feeder" would otherwise become the phrase
   * "pack slow", which is not a thing anyone sells.
   */
  const QUANTITY_WORDS = new Set(['pack', 'set', 'kit', 'piece', 'pcs', 'count']);

  /** The two type words closest together in the title read as a phrase. */
  for (let i = 0; i < typeWords.length - 1; i += 1) {
    if (QUANTITY_WORDS.has(typeWords[i])) continue;
    push(typeWords[i], typeWords[i + 1]);
  }
  /**
   * Common fallbacks that supplier pages reliably have. These name a broad
   * category, not this product type, so their quotes are treated as generic.
   */
  push('strip', 'light', false);
  push('led', 'strip', false);
  push('strip', 'lights', false);
  push('led', 'light', false);

  return candidates.slice(0, 4);
}
