import { fetchHtml, decodeEntities, SIMPLE_HEADERS } from './http';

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

export function slugify(keyword: string) {
  return keyword
    .trim()
    .split(/\s+/)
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
): Promise<WholesaleResult> {
  const slug = slugify(keyword);
  const url = `${MIC_BASE}/${slug}.html`;
  const html = await fetchHtml(url, 12000, 2, SIMPLE_HEADERS);
  const offers = parseMicPage(html);
  const lows = offers.map((o) => o.low);
  const highs = offers.map((o) => o.high);
  return {
    keyword,
    offers,
    medianLow: median(lows),
    medianHigh: median(highs),
    source: 'made-in-china',
    sourceLabel: 'Made-in-China',
  };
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

  /** The two type words closest together in the title read as a phrase. */
  for (let i = 0; i < typeWords.length - 1; i += 1) {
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
