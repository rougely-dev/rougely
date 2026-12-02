import { COMPETITION_SCORE, Product } from '@/data/products';

export type Assumptions = {
  /** referral fee percent of selling price */
  referralFeePct: number;
  /** default FBA fee in USD when product has no data */
  defaultFbaFee: number;
  /** shipping cost per unit in USD (air/sea mix) */
  shippingPerUnit: number;
  /** extra handling / prep / packaging cost per unit */
  prepCostPerUnit: number;
  /** minimum acceptable margin percent of revenue */
  targetMarginPct: number;
  /** use FBA fulfilment */
  useFba: boolean;
  /** currency symbol */
  currency: string;
};

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  referralFeePct: 15,
  defaultFbaFee: 4.5,
  shippingPerUnit: 2.8,
  prepCostPerUnit: 0.35,
  targetMarginPct: 35,
  useFba: true,
  currency: '$',
};

export type RoiResult = {
  id: string;
  wholesaleCost: number;
  referralFee: number;
  fbaFee: number;
  shipping: number;
  prep: number;
  totalCost: number;
  profitPerUnit: number;
  roiPct: number;
  marginPct: number;
  monthlyRevenue: number;
  monthlyProfit: number;
  competitionScore: number;
  momentumScore: number;
  score: number;
};

export function calculateRoi(product: Product, a: Assumptions): RoiResult {
  /** Without a genuine supplier quote there is no honest ROI to show. */
  const hasQuote = product.wholesaleMatched && product.wholesaleLow > 0;
  const wholesaleCost = hasQuote
    ? (product.wholesaleLow + product.wholesaleHigh) / 2
    : 0;
  const referralFee = (product.amazonPrice * a.referralFeePct) / 100;
  const fbaFee = a.useFba ? product.fbaFee : 0;
  const shipping = a.shippingPerUnit + product.weightKg * 1.2;
  const prep = a.prepCostPerUnit;
  const totalCost = wholesaleCost + referralFee + fbaFee + shipping + prep;
  const profitPerUnit = product.amazonPrice - totalCost;
  /**
   * Return on the full landed cost of selling one unit (goods, fees, freight
   * and prep). Using only the goods cost produced four-figure "ROI" figures
   * that were mathematically true but meaningless to a seller.
   */
  const roiPct = hasQuote && totalCost > 0 ? (profitPerUnit / totalCost) * 100 : 0;
  const marginPct =
    product.amazonPrice > 0 ? (profitPerUnit / product.amazonPrice) * 100 : 0;
  const monthlyRevenue = product.amazonPrice * product.monthlySales;
  const monthlyProfit = hasQuote ? profitPerUnit * product.monthlySales : 0;
  const competitionScore = COMPETITION_SCORE[product.competition];
  const momentumScore =
    product.momentum === 'Rising'
      ? 90
      : product.momentum === 'Stable'
        ? 55
        : 20;

  const score = Math.min(
    100,
    roiPct * 0.45 +
      (100 - competitionScore) * 0.2 +
      momentumScore * 0.25 +
      product.demandStability * 0.1,
  );

  return {
    id: product.id,
    wholesaleCost,
    referralFee,
    fbaFee,
    shipping,
    prep,
    totalCost,
    profitPerUnit,
    roiPct,
    marginPct,
    monthlyRevenue,
    monthlyProfit,
    competitionScore,
    momentumScore,
    score,
  };
}

export type SortKey = 'roi' | 'volume' | 'competition' | 'growth' | 'profit';

export const SORT_LABELS: Record<SortKey, string> = {
  roi: 'Highest ROI',
  volume: 'Highest sales volume',
  competition: 'Lowest competition',
  growth: 'Best growth trend',
  profit: 'Highest monthly profit',
};

export type Filters = {
  minRoi: number;
  maxCompetitionScore: number;
  category: string | null;
  minPrice: number;
  maxPrice: number;
  onlyRising: boolean;
};

export const DEFAULT_FILTERS: Filters = {
  minRoi: 0,
  maxCompetitionScore: 100,
  category: null,
  minPrice: 0,
  maxPrice: 1000,
  onlyRising: false,
};

export function roiTone(roi: number) {
  if (roi >= 100) return 'gold';
  if (roi >= 60) return 'silver';
  if (roi >= 30) return 'bronze';
  return 'muted';
}

export function money(value: number, currency = '$') {
  const rounded = Math.round(value * 100) / 100;
  return `${currency}${rounded.toFixed(2)}`;
}

export function compactNumber(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return `${Math.round(value)}`;
}
