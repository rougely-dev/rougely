import {
  fetchHtml,
  decodeEntities,
  isBlockedPage,
  AmazonBlockedError,
} from './http';
import { fetchAmazonPage } from './session';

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

export async function searchAmazon(keyword: string): Promise<{
  hits: AmazonSearchHit[];
  totalResults: number | null;
}> {
  /**
   * Several search URLs are tried in turn. Amazon rate-limits by URL shape as
   * well as by frequency, so rotating through these variants usually finds one
   * that still answers instead of failing the whole search.
   */
  const q = encodeURIComponent(keyword);
  const urls = [
    `https://www.amazon.com/gp/search?keywords=${q}&ref=nb_sb_noss`,
    `https://www.amazon.com/s?k=${q}`,
    `https://www.amazon.com/gp/search?keywords=${q}`,
    `https://www.amazon.com/gp/aw/s?k=${q}`,
  ];
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const url = urls[attempt % urls.length];
    try {
      const html = await fetchAmazonPage(url, {
        timeoutMs: 15000,
        attempts: attempt === 0 ? 3 : 2,
      });
      if (isBlockedPage(html)) {
        lastError = new AmazonBlockedError();
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      const parsed = parseSearchPage(html);
      if (parsed.hits.length) return parsed;
      lastError = new Error('Amazon search returned no listings.');
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) =>
      setTimeout(r, 1200 * (attempt + 1) + Math.random() * 800),
    );
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to search Amazon for ${keyword}`);
}

export async function fetchAmazonDetail(asin: string): Promise<AmazonDetail> {
  const html = await fetchAmazonPage(`https://www.amazon.com/dp/${asin}`, {
    timeoutMs: 15000,
    attempts: 3,
  });
  if (isBlockedPage(html)) {
    throw new AmazonBlockedError();
  }
  return parseDetailPage(html, asin);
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

export async function fetchBestsellerFallback(): Promise<AmazonSearchHit[]> {
  const collected: AmazonSearchHit[] = [];
  const seen = new Set<string>();
  for (const slug of CATEGORY_SLUGS) {
    try {
      const html = await fetchAmazonPage(
        `https://www.amazon.com/gp/bestsellers/${slug}/`,
        { timeoutMs: 15000, attempts: 2 },
      );
      const hits = parseBestsellerPage(html);
      for (const hit of hits) {
        if (seen.has(hit.asin)) continue;
        seen.add(hit.asin);
        collected.push(hit);
      }
    } catch {
      continue;
    }
  }
  return collected;
}
