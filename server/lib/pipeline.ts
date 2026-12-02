import {
  searchAmazon,
  fetchAmazonDetail,
  fetchBestsellerFallback,
  boughtToUnits,
  AmazonDetail,
  AmazonSearchHit,
} from './amazon';
import { searchWholesale, WholesaleOffer, slugify } from './wholesale';
import {
  RankSnapshot,
  previousByAsin,
  appendHistory,
  readHistory,
} from './rankHistory';

export type Momentum = 'Rising' | 'Stable' | 'Falling';
export type Competition = 'Low' | 'Medium' | 'High';

export type LiveOpportunity = {
  id: string;
  asin: string;
  title: string;
  brand: string;
  category: string;
  image: string;
  amazonUrl: string;
  supplier: string;
  supplierSearchUrl: string;
  supplierOfferUrl: string | null;
  supplierCompany: string | null;
  supplierMoq: string | null;
  amazonPrice: number;
  wholesaleLow: number;
  wholesaleHigh: number;
  /** false when no supplier quote genuinely matched this listing */
  wholesaleMatched: boolean;
  wholesaleSource: string;
  monthlySales: number;
  monthlySalesEstimated: boolean;
  /** true when Amazon reported a bucket like "10K+" (a lower bound, not exact) */
  monthlySalesIsLowerBound: boolean;
  salesRank: number;
  rankChange: number;
  salesGrowth: number;
  momentum: Momentum;
  trendBasis: 'history' | 'peer-relative' | 'new';
  competition: Competition;
  competitorCount: number;
  rating: number;
  reviewCount: number;
  fbaFee: number;
  weightKg: number;
  /** false when the weight is a default assumption rather than a listed value */
  weightKnown: boolean;
  demandStability: number;
  tags: string[];
  notes: string;
  sources: {
    amazon: string;
    wholesale: string;
    fetchedAt: string;
  };
};

export type PipelineResult = {
  opportunities: LiveOpportunity[];
  keyword: string;
  totalSearchResults: number | null;
  wholesaleOfferCount: number;
  errors: string[];
  fetchedAt: string;
};

/** Amazon's published BSR-to-sales curve, used when "bought in past month" is absent. */
export function estimateUnitsFromRank(bsr: number): number {
  if (bsr <= 10) return 20000;
  if (bsr <= 50) return 12000;
  if (bsr <= 100) return 8000;
  if (bsr <= 250) return 4500;
  if (bsr <= 500) return 2600;
  if (bsr <= 1000) return 1500;
  if (bsr <= 2500) return 800;
  if (bsr <= 5000) return 420;
  if (bsr <= 10000) return 220;
  if (bsr <= 25000) return 110;
  if (bsr <= 50000) return 55;
  if (bsr <= 100000) return 25;
  return 12;
}

/** Approximate FBA fulfilment fee from shipping weight and price tier. */
export function estimateFbaFee(weightKg: number, price: number): number {
  const w = Math.max(0.05, weightKg);
  let base: number;
  if (w <= 0.28) base = 3.15;
  else if (w <= 0.45) base = 3.65;
  else if (w <= 0.68) base = 4.25;
  else if (w <= 1.1) base = 5.35;
  else if (w <= 2.0) base = 6.45;
  else if (w <= 4.5) base = 8.75;
  else base = 11.4;
  const oversize = price > 150 ? 1.6 : 0;
  return Math.round((base + oversize) * 100) / 100;
}

const STOP_WORDS = new Set([
  'with',
  'for',
  'and',
  'the',
  'from',
  'your',
  'pack',
  'set',
  'pcs',
  'inch',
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
  'inch',
]);

/**
 * Product words that appear in almost every listing of a category. They still
 * count towards a match, but with less weight than a specific term like
 * "backlight" or "feeder".
 */
const GENERIC_TOKENS = new Set([
  'strip',
  'lights',
  'light',
  'lamp',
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
  'holder',
  'camera',
  'feeder',
  'cleaner',
  'vacuum',
  'tracker',
  'camera',
  'tape',
  'rope',
  'skin',
  'brush',
  'rack',
]);

function tokens(title: string): string[] {
  return title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !STOP_WORDS.has(t));
}

/**
 * Match an Amazon listing to the closest live wholesale quote by keyword
 * overlap. Every candidate is returned, ranked, so a plausible quote can be
 * chosen further down the list instead of being blocked by a cheaper but
 * clearly different product that happened to score highest.
 */
export function matchWholesale(
  offers: WholesaleOffer[],
  title: string,
): { offer: WholesaleOffer | null; score: number; low: number; high: number; candidates: { offer: WholesaleOffer; score: number }[] } {
  if (!offers.length) {
    return { low: 0, high: 0, offer: null, score: 0, candidates: [] };
  }
  const productTokens = tokens(title);
  const scored = offers
    .map((offer) => {
      const hay = offer.title.toLowerCase();
      let score = 0;
      for (const token of productTokens) {
        if (!hay.includes(token)) continue;
        /** Generic product words carry less signal than specific ones. */
        score += GENERIC_TOKENS.has(token) ? 0.5 : 1;
      }
      return { offer, score };
    })
    .sort((a, b) => b.score - a.score || a.offer.low - b.offer.low);

  const best = scored[0];
  if (!best || best.score === 0) {
    const cheapest = [...offers].sort((a, b) => a.low - b.low)[0];
    return {
      low: cheapest.low,
      high: cheapest.high,
      offer: cheapest,
      score: 0,
      candidates: scored,
    };
  }
  return {
    low: best.offer.low,
    high: best.offer.high,
    offer: best.offer,
    score: best.score,
    candidates: scored,
  };
}

/**
 * Pick the highest-scoring wholesale quote that is also price-plausible for
 * the Amazon listing. Falls back to the best-scoring quote when the price
 * band cannot be judged.
 */
export function pickQuote(
  candidates: { offer: WholesaleOffer; score: number }[],
  amazonPrice: number,
): { offer: WholesaleOffer | null; score: number; low: number; high: number } {
  if (!candidates.length) return { offer: null, score: 0, low: 0, high: 0 };
  const plausible = candidates.filter(
    (c) => isPlausibleQuote(c.score, c.offer.low, amazonPrice),
  );
  if (!plausible.length) {
    return { offer: null, score: 0, low: 0, high: 0 };
  }
  /**
   * Use the closest-matching supplier quote. When several quotes tie on
   * keyword overlap, the median of that tie group is used so the range stays
   * representative instead of spanning every listed offer.
   */
  const bestScore = plausible[0].score;
  const tied = plausible.filter((c) => c.score >= bestScore);
  const usePool = tied.length ? tied : [plausible[0]];
  const lows = usePool.map((o) => o.offer.low).sort((a, b) => a - b);
  const highs = usePool.map((o) => o.offer.high).sort((a, b) => a - b);
  const mid = Math.floor(usePool.length / 2);
  const low =
    usePool.length % 2 ? lows[mid] : (lows[mid - 1] + lows[mid]) / 2;
  const high =
    usePool.length % 2 ? highs[mid] : (highs[mid - 1] + highs[mid]) / 2;
  return {
    offer: plausible[0].offer,
    score: bestScore,
    low: Math.round(low * 100) / 100,
    high: Math.round(high * 100) / 100,
  };
}

/**
 * A wholesale quote only counts as a match when it shares meaningful keywords
 * with the Amazon listing and its price is plausible for that product. A $2
 * mop quote must never be attached to a $220 robot vacuum, because that
 * produces nonsense ROI.
 */
export function isPlausibleQuote(
  score: number,
  quoteLow: number,
  amazonPrice: number,
): boolean {
  /** Needs at least one specific keyword, not just generic category words. */
  if (score < 1.5) return false;
  if (quoteLow <= 0) return false;
  if (amazonPrice <= 0) return false;
  const ratio = quoteLow / amazonPrice;
  /** Wholesale should sit well below retail; above 50% it is a mismatch. */
  if (ratio > 0.5) return false;
  /**
   * A quote under 5% of retail is almost always a different, cheaper product
   * that merely shares generic words ("LED", "strip"). Rejecting it keeps the
   * ROI figures honest instead of showing four-digit returns.
   */
  if (ratio < 0.05) return false;
  return true;
}

function competitionFrom(
  totalResults: number | null,
  offers: number | null,
  sponsoredRatio: number,
): Competition {
  let score = 0;
  if (totalResults !== null) {
    if (totalResults > 50000) score += 2;
    else if (totalResults > 15000) score += 1;
  }
  if (offers !== null && offers > 30) score += 1;
  if (sponsoredRatio > 0.5) score += 1;
  if (score >= 3) return 'High';
  if (score >= 1) return 'Medium';
  return 'Low';
}

function demandStability(reviewCount: number, units: number): number {
  if (!units) return 50;
  const reviewVelocity = reviewCount / units;
  const stability = 100 - Math.min(55, reviewVelocity * 2.2);
  return Math.round(Math.max(35, Math.min(96, stability)));
}

function cleanCategory(raw: string | null | undefined, fallback: string) {
  if (!raw) return fallback;
  const trimmed = raw.replace(/\s*\(.*$/, '').trim();
  if (!trimmed || trimmed.length > 40) return fallback;
  return trimmed;
}

/**
 * Words that start many Amazon titles but are product descriptors rather
 * than brands ("Waterproof Silicone Mat", "Rechargeable LED Lights").
 */
const NOT_BRAND_WORDS = new Set([
  'waterproof',
  'rechargeable',
  'portable',
  'wireless',
  'electric',
  'adjustable',
  'heavy',
  'duty',
  'stainless',
  'silicone',
  'nonstick',
  'non',
  'slip',
  'resistant',
  'premium',
  'professional',
  'personalized',
  'customizable',
  'foldable',
  'collapsible',
  'upgrade',
  'upgraded',
  'new',
  'high',
  'low',
  'large',
  'small',
  'mini',
  'extra',
  'super',
  'ultra',
  'plus',
  'pro',
  'max',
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
  'natural',
  'ceramic',
  'silicone',
  'stainless',
  'plastic',
  'glass',
  'wooden',
  'bamboo',
  'cotton',
  'leather',
  'glass',
]);

function guessBrand(title: string): string {
  const first = title.split(/[,\-|]/)[0]?.trim();
  if (!first) return 'Unbranded';
  /** Titles usually lead with the brand: "Govee Permanent Outdoor Lights" */
  const lead = first.split(/\s+/)[0];
  if (
    lead &&
    lead.length > 2 &&
    /^[A-Z][A-Za-z0-9&'.-]{1,20}$/.test(lead) &&
    !NOT_BRAND_WORDS.has(lead.toLowerCase())
  ) {
    return lead;
  }
  if (first.split(' ').length <= 3 && first.length <= 24) return first;
  return 'Unbranded';
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export async function buildOpportunities(
  keyword: string,
  options: { limit?: number; asins?: string[] } = {},
): Promise<PipelineResult> {
  const limit = options.limit ?? 10;
  const errors: string[] = [];
  const fetchedAt = new Date().toISOString();

  let hits: AmazonSearchHit[] = [];
  let totalResults: number | null = null;

  if (options.asins?.length) {
    const results = await Promise.all(
      options.asins.map(async (asin): Promise<AmazonSearchHit | null> => {
        try {
          const detail = await fetchAmazonDetail(asin);
          return {
            asin,
            title: detail.title,
            image: '',
            price: detail.price,
            rating: detail.rating,
            boughtText: detail.boughtText,
            sponsored: false,
          };
        } catch (e) {
          errors.push(
            `Lookup failed for ${asin}: ${e instanceof Error ? e.message : 'error'}`,
          );
          return null;
        }
      }),
    );
    hits = results.filter(
      (r): r is AmazonSearchHit => r !== null && typeof r.asin === 'string',
    );
  } else {
    try {
      const search = await searchAmazon(keyword);
      hits = search.hits.filter((h) => !h.sponsored);
      totalResults = search.totalResults;
    } catch (e) {
      errors.push(
        `Amazon search failed: ${e instanceof Error ? e.message : 'error'}. Falling back to Best Sellers.`,
      );
      const fallback = (await fetchBestsellerFallback()).filter(
        (h) => !h.sponsored,
      );
      /**
       * Best Sellers is a general list, so it has to be filtered down to
       * listings that actually match the keyword. Otherwise a search for
       * "led strip lights" would return pillowcases.
       */
      const keywordTokens = tokens(keyword);
      const relevant = fallback.filter((h) => {
        const hay = h.title.toLowerCase();
        const hits = keywordTokens.filter((t) => hay.includes(t)).length;
        return hits >= Math.min(2, keywordTokens.length);
      });
      if (relevant.length) {
        hits = relevant;
        errors.push(
          'Amazon search was unavailable, so these Best Sellers listings matching your keyword are shown instead.',
        );
      } else {
        hits = [];
        errors.push(
          'Amazon search is temporarily unavailable and no matching Best Sellers listing was found. Please try again in a moment.',
        );
      }
    }
  }

  const organic = hits.slice(0, limit);
  const sponsoredRatio = hits.length
    ? hits.filter((h) => h.sponsored).length / hits.length
    : 0;

  let wholesaleOffers: WholesaleOffer[] = [];
  try {
    const result = await searchWholesale(keyword);
    wholesaleOffers = result.offers;
    if (!wholesaleOffers.length) {
      errors.push('No wholesale quotes returned for this keyword.');
    }
  } catch (e) {
    errors.push(
      `Wholesale lookup failed: ${e instanceof Error ? e.message : 'unknown error'}`,
    );
  }

  const details = new Map<string, AmazonDetail>();
  const targets = organic.slice(0, Math.min(organic.length, 10));
  const concurrency = 3;
  for (let i = 0; i < targets.length; i += concurrency) {
    const chunk = targets.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (hit) => {
        try {
          const detail = await fetchAmazonDetail(hit.asin);
          details.set(hit.asin, detail);
        } catch (e) {
          errors.push(
            `Detail fetch failed for ${hit.asin}: ${e instanceof Error ? e.message : 'error'}`,
          );
        }
      }),
    );
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 400));
  }

  const history = readHistory();
  const previous = previousByAsin(history);

  const staged: {
    hit: AmazonSearchHit;
    detail?: AmazonDetail;
    price: number;
    units: number;
    estimated: boolean;
    rank: number;
  }[] = [];

  for (const hit of organic) {
    const detail = details.get(hit.asin);
    const price = detail?.price ?? hit.price ?? null;
    if (!price || price <= 0) continue;
    const boughtUnits = boughtToUnits(detail?.boughtText ?? hit.boughtText);
    const rank = detail?.bsr ?? 0;
    const estimated = boughtUnits === null;
    const units = boughtUnits ?? (rank ? estimateUnitsFromRank(rank) : 0);
    staged.push({ hit, detail, price, units, estimated, rank });
  }

  const peerMedian = median(
    staged.map((s) => s.units).filter((u) => u > 0),
  );
  const opportunities: LiveOpportunity[] = [];
  const snapshots: RankSnapshot[] = [];

  for (const item of staged) {
    const { hit, detail, price, units, estimated, rank } = item;
    const prev = previous.get(hit.asin);

    let rankChange = 0;
    let salesGrowth = 0;
    let trendBasis: LiveOpportunity['trendBasis'] = 'new';

    if (prev && prev.rank > 0 && rank > 0) {
      rankChange = prev.rank - rank;
      trendBasis = 'history';
    } else if (prev && prev.units > 0 && units > 0) {
      salesGrowth = Math.round(((units - prev.units) / prev.units) * 100);
      trendBasis = 'history';
    } else if (peerMedian > 0 && units > 0) {
      salesGrowth = Math.round(((units - peerMedian) / peerMedian) * 100);
      trendBasis = 'peer-relative';
    }

    const momentum: Momentum =
      rankChange > 0 || salesGrowth > 8
        ? 'Rising'
        : rankChange < 0 || salesGrowth < -8
          ? 'Falling'
          : 'Stable';

    const title = detail?.title || hit.title;
    const matched = matchWholesale(wholesaleOffers, title);
    /** Only trust a quote that genuinely matches this listing. */
    const quote = pickQuote(matched.candidates, price);
    const matchedPlausibly = quote.offer !== null;
    const wholesaleLow = quote.low;
    const wholesaleHigh = quote.high;
    const wholesaleSource = matchedPlausibly
      ? (quote.offer?.url ??
        `https://www.made-in-china.com/products-search/hot-china-products/${slugify(
          keyword,
        )}.html`)
      : `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(
          title,
        )}`;
    const competition = competitionFrom(
      totalResults,
      detail?.offers ?? null,
      sponsoredRatio,
    );

    const reviewCount = detail?.reviewCount ?? 0;
    const weightKnown = detail?.weightKg != null;
    const weightKg = detail?.weightKg ?? 0.5;

    opportunities.push({
      id: hit.asin,
      asin: hit.asin,
      title: detail?.title || hit.title,
      brand: detail?.brand || guessBrand(detail?.title || hit.title),
      category: cleanCategory(detail?.bsrCategory, 'Marketplace'),
      image: hit.image,
      amazonUrl: `https://www.amazon.com/dp/${hit.asin}`,
      supplier: 'Alibaba / 1688',
      supplierSearchUrl: `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(
        keyword,
      )}`,
      supplierOfferUrl: matchedPlausibly ? (quote.offer?.url ?? null) : null,
      supplierCompany: matchedPlausibly ? (quote.offer?.company ?? null) : null,
      supplierMoq: matchedPlausibly ? (quote.offer?.moq ?? null) : null,
      amazonPrice: price,
      wholesaleLow,
      wholesaleHigh,
      wholesaleMatched: matchedPlausibly,
      wholesaleSource,
      monthlySales: units,
      monthlySalesEstimated: estimated,
      monthlySalesIsLowerBound: /\+/.test(
        detail?.boughtText ?? hit.boughtText ?? '',
      ),
      salesRank: rank,
      rankChange,
      salesGrowth,
      momentum,
      trendBasis,
      competition,
      competitorCount: detail?.offers ?? totalResults ?? 0,
      rating: detail?.rating ?? hit.rating ?? 0,
      reviewCount,
      fbaFee: estimateFbaFee(weightKg, price),
      weightKg,
      weightKnown,
      demandStability: demandStability(reviewCount, units),
      tags: buildTags(hit, detail, competition, matchedPlausibly),
      notes: buildNotes(
        detail,
        units,
        estimated,
        wholesaleOffers.length,
        matchedPlausibly ? quote.offer : null,
        trendBasis,
        detail?.boughtText ?? hit.boughtText,
      ),
      sources: {
        amazon: `https://www.amazon.com/dp/${hit.asin}`,
        wholesale: 'https://www.made-in-china.com',
        fetchedAt,
      },
    });

    if (rank > 0) {
      snapshots.push({ asin: hit.asin, rank, units, at: fetchedAt });
    }
  }

  appendHistory(snapshots);

  return {
    opportunities,
    keyword,
    totalSearchResults: totalResults,
    wholesaleOfferCount: wholesaleOffers.length,
    errors,
    fetchedAt,
  };
}

function buildTags(
  hit: AmazonSearchHit,
  detail: AmazonDetail | undefined,
  competition: Competition,
  hasQuote: boolean,
): string[] {
  const tags: string[] = [];
  if (competition === 'Low') tags.push('low competition');
  if (detail?.rating && detail.rating >= 4.5) tags.push('highly rated');
  if (hit.boughtText) tags.push('fast mover');
  if (detail?.reviewCount != null && detail.reviewCount < 2000) {
    tags.push('thin review moat');
  }
  if (hasQuote) tags.push('matched supplier');
  return tags.slice(0, 3);
}

function buildNotes(
  detail: AmazonDetail | undefined,
  units: number,
  estimated: boolean,
  wholesaleCount: number,
  offer: WholesaleOffer | null,
  trendBasis: LiveOpportunity['trendBasis'],
  boughtText: string | null,
): string {
  const bits: string[] = [];
  if (detail?.bsr && detail.bsrCategory) {
    bits.push(`Rank #${detail.bsr} in ${detail.bsrCategory}.`);
  }
  bits.push(
    estimated
      ? 'Monthly volume estimated from Best Sellers Rank.'
      : `Amazon reports ${units.toLocaleString()}${
          /\+/.test(boughtText ?? '') ? '+' : ''
        } units bought in the past month.`,
  );
  if (offer) {
    bits.push(
      `Wholesale ${offer.low.toFixed(2)}-${offer.high.toFixed(2)} USD from ${
        offer.company || 'a Chinese supplier'
      }${offer.moq ? ` (MOQ ${offer.moq})` : ''}.`,
    );
  } else if (wholesaleCount > 0) {
    bits.push(
      `No verified wholesale quote matched this listing, so ROI is not calculated. ${wholesaleCount} live quotes were found for this keyword.`,
    );
  }
  bits.push(
    trendBasis === 'history'
      ? 'Momentum compares against a stored earlier snapshot.'
      : 'Momentum compares against peer listings in this result set.',
  );
  if (detail?.reviewCount) {
    bits.push(`${detail.reviewCount.toLocaleString()} lifetime reviews.`);
  }
  return bits.join(' ');
}
