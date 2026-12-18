export type Competition = 'Low' | 'Medium' | 'High';

export type Momentum = 'Rising' | 'Stable' | 'Falling';

/** Product shape returned by the live pipeline (server/lib/pipeline.ts). */
export type Product = {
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
  /** Amazon selling price in USD */
  amazonPrice: number;
  /** wholesale unit cost range from Chinese wholesalers */
  wholesaleLow: number;
  wholesaleHigh: number;
  /** false when no supplier quote genuinely matched this listing */
  wholesaleMatched: boolean;
  wholesaleSource: string;
  /** the length of the product the quote was compared on, in metres */
  wholesaleLengthMetres?: number | null;
  /** the length the supplier's price was quoted for, in metres */
  wholesaleQuoteMetres?: number | null;
  /** how the quoted price was arrived at */
  wholesaleBasis?: 'listed' | 'same-length' | 'per-metre';
  /** estimated monthly units sold on Amazon */
  monthlySales: number;
  /** true when volume came from the BSR curve instead of "bought in past month" */
  monthlySalesEstimated: boolean;
  /** true when Amazon reported a bucket like "10K+" (a lower bound, not exact) */
  monthlySalesIsLowerBound: boolean;
  /** best sellers rank in its category */
  salesRank: number;
  /** rank improvement over the last snapshot (positive = climbing) */
  rankChange: number;
  /** % unit sales growth */
  salesGrowth: number;
  momentum: Momentum;
  /** where the momentum figure came from */
  trendBasis: 'history' | 'peer-relative' | 'new';
  competition: Competition;
  /** number of sellers/competing listings */
  competitorCount: number;
  rating: number;
  reviewCount: number;
  /** estimated FBA fulfilment fee in USD */
  fbaFee: number;
  /** product weight in kg (used for shipping estimate) */
  weightKg: number;
  /** false when the weight is a default assumption rather than a listed value */
  weightKnown: boolean;
  /** monthly demand seasonality score 0-100, higher = steadier demand */
  demandStability: number;
  /** tags */
  tags: string[];
  notes: string;
  sources: {
    amazon: string;
    wholesale: string;
    fetchedAt: string;
  };
};

export type OpportunityResponse = {
  opportunities: Product[];
  keyword: string;
  totalSearchResults: number | null;
  wholesaleOfferCount: number;
  errors: string[];
  fetchedAt: string;
  cachedAt?: string;
  stale?: boolean;
  refreshing?: boolean;
  error?: string;
};

export const CATEGORIES = [
  'Home & Kitchen',
  'Home & Garden',
  'Pet Supplies',
  'Kitchen & Dining',
  'Sports & Outdoors',
  'Beauty',
  'Office Products',
  'Automotive',
  'Tools & Home Improvement',
  'Toys & Games',
  'Lawn & Garden',
  'Industrial',
  'Marketplace',
];

export const COMPETITION_SCORE: Record<Competition, number> = {
  Low: 20,
  Medium: 55,
  High: 85,
};

/**
 * Momentum wording depends on where the figure came from. A product that is
 * "Falling" only relative to its peers has not actually declined, so it is
 * labelled as a peer comparison rather than a trend.
 */
export function momentumLabel(
  momentum: Momentum,
  trendBasis: 'history' | 'peer-relative' | 'new',
): string {
  if (trendBasis === 'peer-relative') {
    if (momentum === 'Rising') return 'Above peers';
    if (momentum === 'Falling') return 'Below peers';
    return 'In line';
  }
  if (trendBasis === 'new') return 'No history yet';
  return momentum;
}
