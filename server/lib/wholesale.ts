import { fetchHtml, decodeEntities, SIMPLE_HEADERS } from './http';

export type WholesaleOffer = {
  title: string;
  low: number;
  high: number;
  moq: string;
  company: string;
  url: string;
  image: string;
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
  const html = await fetchHtml(url, 20000, 3, SIMPLE_HEADERS);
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
