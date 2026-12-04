import {
  searchAmazon,
  fetchAmazonDetail,
  fetchBestsellerFallback,
  boughtToUnits,
  AmazonDetail,
  AmazonSearchHit,
} from './amazon';
import { AmazonRateLimitedError } from './http';
import {
  searchWholesale,
  WholesaleOffer,
  slugify,
  productTypePhrases,
  titleSearchPhrases,
  ProductTypePhrase,
} from './wholesale';
import {
  RankSnapshot,
  previousByAsin,
  appendHistory,
  readHistory,
} from './rankHistory';
import { sleepWithin } from './deadline';
import { userSearchActive } from './scrapeSlot';

export type Momentum = 'Rising' | 'Stable' | 'Falling';
export type Competition = 'Low' | 'Medium' | 'High';

export type LiveOpportunity = {
  id: string;
  asin: string;
  /** the keyword this listing was found under */
  niche: string;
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
  /**
   * True when the real keyword search failed and the results came from the
   * generic Best Sellers list instead. Those listings are not really from
   * this niche, so a board that mixes niches must not treat them as a
   * refreshed niche.
   */
  degraded: boolean;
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
      /**
       * A quote from a product-type search is compared against the type
       * phrase, because the phrase is what the supplier search was scoped to.
       * Comparing it against the whole Amazon title would fail on wording
       * differences ("Strip" vs "Light-Emission").
       */
      const isPhrase = Boolean(offer.specific && offer.phrase);
      const source = isPhrase ? tokens(offer.phrase as string) : productTokens;
      const sourceTokens = source.length ? source : productTokens;
      let base = 0;
      for (const token of sourceTokens) {
        if (!hay.includes(token)) continue;
        /**
         * Generic product words carry less signal than specific ones, but
         * only inside a broad keyword pool. A quote that was already scoped
         * to this product type counts every word in full, because the phrase
         * itself is the proof that the products match. Counting "feeder" and
         * "bowl" at half weight meant a genuine slow feeder bowl never
         * reached the matching threshold.
         */
        base += isPhrase || !GENERIC_TOKENS.has(token) ? 1 : 0.5;
      }
      /**
       * A quote from a product-type search was already scoped to this kind of
       * product, so it earns a bonus. The bonus needs two matching words
       * though, not one.
       *
       * A single word is not enough on its own: a "sync tvs" search returns
       * USB data sync cables, and a "tv backlight" search returns HDMI
       * cables. Both share one word with the phrase while being a completely
       * different product, and matching them would show a made up ROI for a
       * product nobody would actually buy.
       */
      const score = isPhrase && base >= 2 ? base + 1.5 : base;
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
  const plausible = candidates.filter((c) =>
    isPlausibleQuote(
      c.score,
      c.offer.low,
      amazonPrice,
      c.offer.specific,
      c.offer.high,
    ),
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
    high: Math.round(Math.min(high, amazonPrice) * 100) / 100,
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
  specific = false,
  quoteHigh?: number,
): boolean {
  /** Needs at least one specific keyword, not just generic category words. */
  if (score < 1.5) return false;
  if (quoteLow <= 0) return false;
  if (amazonPrice <= 0) return false;
  const ratio = quoteLow / amazonPrice;
  /**
   * The quoted price range itself has to be sane. A supplier range that spans
   * two orders of magnitude (e.g. $9.50–$512.50) mixes unrelated products, so
   * the low end cannot be trusted as a real quote.
   */
  if (quoteHigh != null && quoteHigh > 0) {
    if (quoteHigh > amazonPrice * 3) return false;
    if (quoteHigh > quoteLow * 8) return false;
  }
  /**
   * Wholesale should sit below retail. A generic keyword quote above 50% is a
   * mismatch, but a product-type quote is the same kind of product, so it can
   * legitimately cost more — it just means a poor margin.
   */
  if (ratio > (specific ? 0.95 : 0.5)) return false;
  /**
   * A quote under 5% of retail is almost always a different, cheaper product
   * that merely shares generic words ("LED", "strip"). Rejecting it keeps the
   * ROI figures honest instead of showing four-digit returns.
   *
   * The same floor is used for a product-type quote. A supplier's
   * "tv backlight" page is full of TV repair parts that cost a couple of
   * dollars, while the ambient light strip that is actually the same product
   * costs far more than 5% of its retail price. Allowing those through
   * showed a 2000% ROI on a product that simply has no wholesale match.
   *
   * A product-type quote is still allowed to cost more than half of the
   * retail price, because it is the same kind of product and that just means
   * a poor margin.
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

/**
 * Alternates two lists of phrases, dropping any duplicates.
 *
 * The two lists are search phrases for the same product, so each one covers
 * the other's blind spot. Alternating them means both get a turn before the
 * list is cut short.
 */
function interleave<T extends { phrase: string }>(first: T[], second: T[]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.max(first.length, second.length); i += 1) {
    for (const entry of [first[i], second[i]]) {
      if (!entry || seen.has(entry.phrase)) continue;
      seen.add(entry.phrase);
      out.push(entry);
    }
  }
  return out;
}

export async function buildOpportunities(
  keyword: string,
  options: {
    limit?: number;
    asins?: string[];
    deadlineMs?: number;
    /**
     * True when this runs as background board work. The build then gives up
     * its remaining scrapes as soon as a user starts a search, so the person
     * waiting gets Amazon's full request allowance.
     */
    yieldToUserSearch?: boolean;
  } = {},
): Promise<PipelineResult> {
  const limit = options.limit ?? 10;
  const errors: string[] = [];
  const fetchedAt = new Date().toISOString();
  /**
   * The time budget for the whole search.
   *
   * A scrape touches many pages, and a slow one used to run past the time
   * the hosting proxy is willing to wait, which showed up as a bad gateway
   * error for the user. Once the budget is spent the search stops asking for
   * more pages and returns what it already has, which is still live data.
   */
  const deadline = Date.now() + (options.deadlineMs ?? 25000);

  let hits: AmazonSearchHit[] = [];
  let totalResults: number | null = null;
  /**
   * True when the keyword search failed and the results came from the generic
   * Best Sellers list instead. Every keyword falls back to the same list, so
   * these results are not really about this niche.
   */
  let degraded = false;
  /**
   * Detail pages that have already been fetched.
   *
   * A search by ASIN has to open the product page anyway, so those pages are
   * kept here instead of being fetched a second time later on. Fetching the
   * same page twice doubles the chance of running into the rate limiter.
   */
  const details = new Map<string, AmazonDetail>();
  /**
   * True when the search came from ASINs rather than a keyword. The quote
   * pool is then built from each product's own title.
   */
  const isAsinSearch = Boolean(options.asins?.length);

  if (options.asins?.length) {
    /**
     * Only a handful of product pages are opened at once. Amazon throttles
     * bursts of requests, so a long list of ASINs would come back empty
     * instead of partly filled. The rest of the list is not looked up.
     */
    const MAX_ASINS = 6;
    const requested = options.asins;
    const lookup = requested.slice(0, MAX_ASINS);
    if (requested.length > MAX_ASINS) {
      errors.push(
        `Only the first ${MAX_ASINS} of the ${requested.length} products were analysed, because Amazon limits how many pages can be read at once.`,
      );
    }
    /**
     * The product pages are opened one at a time. Amazon answers a burst of
     * requests with a 503, so opening two at the same time is what turned a
     * working lookup into a blocked one.
     */
    const results: (AmazonSearchHit | null)[] = [];
    for (const asin of lookup) {
      if (Date.now() > deadline) {
        errors.push(
          'This search took a while, so it was stopped early. The products shown are live, but a few extra fields could not be refreshed.',
        );
        break;
      }
      {
        const chunkResult = await (async (): Promise<AmazonSearchHit | null> => {
          try {
            const detail = await fetchAmazonDetail(asin, {
              deadlineMs: Math.max(1000, deadline - Date.now()),
            });
            details.set(asin, detail);
            return {
              asin,
              title: detail.title,
              image: detail.image ?? '',
              price: detail.price,
              rating: detail.rating,
              boughtText: detail.boughtText,
              sponsored: false,
            };
          } catch (e) {
            const message = e instanceof Error ? e.message : 'error';
            /**
             * A code Amazon does not know is a typo, or a product that has been
             * taken down. The raw HTTP message means nothing to a seller, so
             * it is replaced with a plain explanation.
             */
            if (e instanceof AmazonRateLimitedError) {
              errors.push(
                'Amazon is rate-limiting requests from the server right now. Please try again in a minute.',
              );
              return null;
            }
            errors.push(
              /\bHTTP 404\b/.test(message)
                ? `${asin} is not on Amazon. Check the link or product code and try again.`
                : `Lookup failed for ${asin}: ${message}`,
            );
            return null;
          }
        })();
        results.push(chunkResult);
      }
    }
    hits = results.filter(
      (r): r is AmazonSearchHit => r !== null && typeof r.asin === 'string',
    );
    if (!hits.length) {
      errors.push(
        'None of those ASINs could be loaded from Amazon. Check the ASIN and try again.',
      );
    }
  } else {
    try {
      const search = await searchAmazon(keyword, {
        deadlineMs: Math.max(1000, deadline - Date.now()),
      });
      hits = search.hits.filter((h) => !h.sponsored);
      totalResults = search.totalResults;
    } catch (e) {
      /**
       * When Amazon is refusing this server there is no point in trying the
       * Best Sellers list either, because it is refused in the same way.
       * The search stops here with a clear message instead of spending the
       * whole budget on requests that cannot succeed.
       */
      if (e instanceof AmazonRateLimitedError) {
        errors.push(
          'Amazon is rate-limiting requests from the server right now. Please try again in a minute.',
        );
        hits = [];
        degraded = true;
        return {
          opportunities: [],
          keyword,
          totalSearchResults: null,
          wholesaleOfferCount: 0,
          errors,
          fetchedAt,
          degraded: true,
        };
      }
      errors.push(
        `Amazon search failed: ${e instanceof Error ? e.message : 'error'}. Falling back to Best Sellers.`,
      );
      const fallback = (
        await fetchBestsellerFallback({
          deadlineMs: Math.max(1000, deadline - Date.now()),
        })
      ).filter((h) => !h.sponsored);
      /**
       * Best Sellers is a general list, so it has to be filtered down to
       * listings that actually match the keyword. Otherwise a search for
       * "led strip lights" would return pillowcases. A single shared word is
       * enough here, because the wholesale matcher later rejects anything
       * that is not really the same product.
       */
      const keywordTokens = tokens(keyword);
      const relevant = fallback.filter((h) => {
        const hay = h.title.toLowerCase();
        const matched = keywordTokens.filter((t) => hay.includes(t)).length;
        return matched >= Math.min(2, keywordTokens.length);
      });
      if (relevant.length) {
        hits = relevant;
        degraded = true;
        errors.push(
          'Amazon search was unavailable, so these Best Sellers listings matching your keyword are shown instead.',
        );
      } else {
        hits = [];
        degraded = true;
        errors.push(
          'Amazon search is temporarily unavailable and no matching Best Sellers listing was found. Please try again in a moment.',
        );
      }
    }
  }

  /**
   * Keep more candidates than the requested limit, because some search cards
   * have no usable price and would otherwise shrink the final result list.
   */
  const organic = hits.slice(0, limit * 3);
  const sponsoredRatio = hits.length
    ? hits.filter((h) => h.sponsored).length / hits.length
    : 0;

  let wholesaleOffers: WholesaleOffer[] = [];
  try {
    const result = await searchWholesale(keyword, {
      deadlineMs: Math.max(1000, deadline - Date.now()),
    });    wholesaleOffers = result.offers;
    if (!wholesaleOffers.length && !isAsinSearch) {
      errors.push('No wholesale quotes returned for this keyword.');
    }
  } catch (e) {
    errors.push(
      `Wholesale lookup failed: ${e instanceof Error ? e.message : 'unknown error'}`,
    );
  }

  /**
   * Amazon throttles bursts of detail-page requests, so its detail pages are
   * fetched strictly one at a time. Supplier sites are a different host and
   * are not blocked by Amazon, so their lookups can still run in parallel.
   */
  const supplierConcurrency = 3;
  /**
   * Amazon throttles bursts of detail-page requests. When that happens,
   * hammering every remaining ASIN just makes the search slow and produces a
   * wall of identical errors. Instead the detail phase is abandoned and the
   * search card data (title, price, rating, monthly sales) is used.
   */
  let detailBlocked = false;
  let blockedCount = 0;

  /** Fetch the detail page for one search hit. */
  const loadDetail = async (hit: AmazonSearchHit) => {
    if (detailBlocked) return false;
    /** The page was already loaded for an ASIN search, so it is not fetched again. */
    if (details.has(hit.asin)) return true;
    try {
      const detail = await fetchAmazonDetail(hit.asin, {
        deadlineMs: Math.max(1000, deadline - Date.now()),
      });
      details.set(hit.asin, detail);
      blockedCount = 0;
      return true;
    } catch (e) {
      blockedCount += 1;
      if (blockedCount >= 3) detailBlocked = true;
      return false;
    }
  };

  const targets = organic.slice(0, Math.min(organic.length, limit + 4));
  for (const hit of targets) {
    /** The time budget is spent, so the search stops here and returns. */
    if (Date.now() > deadline) {
      errors.push(
        'This search took a while, so it was stopped early. The listings shown are live, but a few extra fields could not be refreshed.',
      );
      break;
    }
    /**
     * A person started a search while the board was being built. The board
     * stops asking for more pages so the search gets Amazon's full request
     * allowance instead of competing with it.
     */
    if (options.yieldToUserSearch && userSearchActive()) break;
    /**
     * The pages are opened one after another. The shared session already
     * leaves a gap between two Amazon requests, so there is no extra pause
     * here: the wait is the one Amazon needs, and nothing more.
     */
    await loadDetail(hit);
    if (detailBlocked) break;
  }

  /**
   * Some search cards have no price and their detail page may have failed, so
   * the list can come back shorter than asked for. Top up from the remaining
   * candidates until the requested number of priced listings is reached.
   */
  const pricedCount = () =>
    organic.filter(
      (hit) => (details.get(hit.asin)?.price ?? hit.price ?? 0) > 0,
    ).length;
  if (pricedCount() < limit && !detailBlocked && Date.now() <= deadline) {
    const extra = organic
      .slice(targets.length)
      .filter((hit) => !details.has(hit.asin))
      .slice(0, Math.min(organic.length - targets.length, limit * 2));
    for (const hit of extra) {
      await loadDetail(hit);
      if (detailBlocked) break;
      if (pricedCount() >= limit) break;
    }
  }

  if (detailBlocked) {
    errors.push(
      'Amazon is rate-limiting detail pages right now, so some extra fields (review count, category rank) could not be refreshed. Prices, sales and ROI are still live.',
    );
  }

  /**
   * Look up wholesale quotes using each product's own type phrase as well as
   * the headline keyword. A "Govee TV Backlight" needs TV-backlight quotes,
   * not the generic LED-strip pool, otherwise it ends up with no quote and
   * therefore no ROI.
   *
   * The lookups are done in rounds: every product gets its best phrase
   * looked up before any product gets its second phrase. A flat cap instead
   * meant later products never had their phrases fetched at all, which left
   * their listings without a quote.
   */
  const phraseOffers = new Map<string, WholesaleOffer[]>();
  /** The phrases that apply to each product, most specific first. */
  const productPhrases = new Map<string, ProductTypePhrase[]>();
  /**
   * Phrases are derived for every result, not just the ones that got a
   * detail fetch. Otherwise a listing past the detail-fetch limit could never
   * be matched to a type-specific quote and would be left without any ROI.
   */
  for (const hit of organic) {
    const detail = details.get(hit.asin);
    const title = detail?.title || hit.title;
    /**
     * An ASIN search has no keyword, so the phrases come from the product's
     * own title.
     *
     * Two sources are used and they are alternated, because each covers the
     * other's blind spot. The type-word pairs name the product best ("tv
     * backlight"), while the words at the end of the title catch the
     * products whose type is not in the word list ("wireless mouse"). Taking
     * all four from the first source used to push the second source out
     * completely, and those listings ended up with no quote at all.
     */
    const phrases = isAsinSearch
      ? interleave(
          productTypePhrases(title),
          titleSearchPhrases(title, detail?.brand).map((phrase) => ({
            phrase,
            specific: true,
          })),
        ).slice(0, 4)
      : productTypePhrases(title);
    if (!phrases.length) continue;
    productPhrases.set(hit.asin, phrases);
  }
  /** Hard limit on extra lookups, so a search stays fast. */
  const maxPhraseLookups = 18;
  const fetchedPhrases = new Set<string>();
  let lookups = 0;
  /**
   * Overall time budget for the phrase lookups. A slow supplier site should
   * not keep the user waiting after the core results are already known, and
   * the budget is shared with the rest of the search so the whole request
   * stays inside the time the hosting proxy is willing to wait for.
   */
  const phraseDeadline = deadline;

  /** Fetch a batch of phrases from the supplier site and cache the offers. */
  const fetchPhrases = async (keys: string[]) => {
    const fresh = keys.filter(
      (key) =>
        !fetchedPhrases.has(key) &&
        lookups < maxPhraseLookups &&
        Date.now() < phraseDeadline,
    );
    if (!fresh.length) return;
    for (const key of fresh) {
      fetchedPhrases.add(key);
      lookups += 1;
    }
    for (let i = 0; i < fresh.length; i += supplierConcurrency) {
      const chunk = fresh.slice(i, i + supplierConcurrency);
      await Promise.all(
        chunk.map(async (key) => {
          try {
            const result = await searchWholesale(key, {
              deadlineMs: Math.max(1000, phraseDeadline - Date.now()),
            });
            phraseOffers.set(key, result.offers);
          } catch {
            /** A failed phrase lookup simply leaves that product without quotes. */
          }
        }),
      );
    }
  };

  const history = await readHistory();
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

  /**
   * Resolve the best quote for one listing from the keyword pool plus the
   * product's own type-phrase pools.
   */
  const resolveQuote = (asin: string, title: string, price: number) => {
    const phrases = productPhrases.get(asin) ?? [];
    const phrasePool = phrases.flatMap((entry) =>
      (phraseOffers.get(entry.phrase) ?? []).map((o) => ({
        ...o,
        specific: entry.specific,
        phrase: entry.phrase,
      })),
    );
    const pool = [...wholesaleOffers, ...phrasePool];
    const matched = matchWholesale(pool, title);
    /** Only trust a quote that genuinely matches this listing. */
    return pickQuote(matched.candidates, price);
  };

  /**
   * Most listings are covered by the headline keyword pool alone. Only the
   * leftovers get extra type-phrase lookups, one phrase at a time, so the
   * lookup budget goes where a quote is genuinely missing instead of being
   * spent on every listing up front.
   */
  const quotes = new Map<string, ReturnType<typeof resolveQuote>>();
  const pending = [...staged];
  for (const item of pending) {
    const title = item.detail?.title || item.hit.title;
    quotes.set(item.hit.asin, resolveQuote(item.hit.asin, title, item.price));
  }
  for (let round = 0; round < 4; round += 1) {
    /** The time budget is spent, so the extra lookups stop here. */
    if (Date.now() > deadline) break;
    const extra: string[] = [];
    for (const item of pending) {
      const asin = item.hit.asin;
      if (quotes.get(asin)?.offer !== null) continue;
      const entry = (productPhrases.get(asin) ?? [])[round];
      if (!entry) continue;
      if (!fetchedPhrases.has(entry.phrase)) extra.push(entry.phrase);
    }
    if (!extra.length) break;
    await fetchPhrases([...new Set(extra)]);
    for (const item of pending) {
      const asin = item.hit.asin;
      if (quotes.get(asin)?.offer !== null) continue;
      const title = item.detail?.title || item.hit.title;
      quotes.set(asin, resolveQuote(asin, title, item.price));
    }
  }

  /**
   * The number of live quotes that were seen.
   *
   * An ASIN search has no keyword, so its quotes come from the product
   * titles. Those phrase pools count as well, otherwise a search by ASIN
   * would always report zero quotes even when it found some.
   */
  const quoteCount =
    wholesaleOffers.length +
    [...phraseOffers.values()].reduce((total, list) => total + list.length, 0);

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
    const quote = quotes.get(hit.asin) ?? resolveQuote(hit.asin, title, price);
    const matchedPlausibly = quote.offer !== null;
    const wholesaleLow = quote.low;
    const wholesaleHigh = quote.high;
    /**
     * The phrase the quote was actually searched for. It is used for the
     * supplier link when the offer itself has no address, because the keyword
     * pool is empty for an ASIN search.
     */
    const quotePhrase =
      quote.offer?.phrase ??
      productPhrases.get(hit.asin)?.[0]?.phrase ??
      '';
    const wholesaleSource = matchedPlausibly
      ? (quote.offer?.url ??
        `https://www.made-in-china.com/products-search/hot-china-products/${slugify(
          quotePhrase || title,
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
    /**
     * The niche a listing belongs to. A keyword search names it directly,
     * while an ASIN search uses the product type taken from the title.
     */
    const niche = keyword || quotePhrase || 'Amazon listing';

    opportunities.push({
      id: hit.asin,
      asin: hit.asin,
      niche,
      title: detail?.title || hit.title,
      brand: detail?.brand || guessBrand(detail?.title || hit.title),
      category: cleanCategory(detail?.bsrCategory, 'Marketplace'),
      image: hit.image,
      amazonUrl: `https://www.amazon.com/dp/${hit.asin}`,
      /**
       * The live quote comes from Made-in-China, because Alibaba and 1688
       * block public scraping. The label says so rather than claiming a
       * source that was not actually used.
       */
      supplier: matchedPlausibly ? 'Made-in-China' : 'Alibaba / 1688',
      supplierSearchUrl: `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(
        keyword || quotePhrase || title,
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
        quoteCount,
        matchedPlausibly ? quote.offer : null,
        trendBasis,
        detail?.boughtText ?? hit.boughtText,
        wholesaleLow,
        wholesaleHigh,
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

  await appendHistory(snapshots);

  return {
    opportunities: opportunities.slice(0, limit),
    keyword,
    totalSearchResults: totalResults,
    wholesaleOfferCount: quoteCount,
    errors,
    fetchedAt,
    degraded,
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
  quoteLow: number,
  quoteHigh: number,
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
    /**
     * The quoted range is the one actually used for the ROI, not the raw
     * listing range, so the note and the maths always agree.
     */
    bits.push(
      `Wholesale ${quoteLow.toFixed(2)}-${quoteHigh.toFixed(2)} USD from ${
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
