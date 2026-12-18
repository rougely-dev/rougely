/**
 * Product specifications, read out of the two titles that have to be
 * compared: the Amazon listing and the supplier offer.
 *
 * Why this exists
 * ---------------
 * A supplier quote is only a quote for a product if it is the same product.
 * A 5 metre roll of LED strip priced at $4.50 is not a quote for a 100 foot
 * strip, and attaching it to one produced four-figure ROI figures on the
 * dashboard: the goods cost was six times too small, so the profit per unit
 * looked enormous.
 *
 * The fix has two halves:
 *
 * 1. Read the length (and the pack size, the voltage and the light type) out
 *    of both titles, so a mismatch can be seen.
 * 2. Put the quote on the same length as the product before it is compared.
 *    A supplier sells LED strip by the roll, so a 30.5 metre strip is priced
 *    at the roll rate times 30.5 metres. That is a like-for-like price and
 *    is the price a seller would actually pay.
 *
 * When the lengths cannot be compared at all, there is no quote. A missing
 * quote means no ROI, which is the honest outcome.
 */

/** A foot is 0.3048 metres. */
export const FEET_TO_METRES = 0.3048;

export type LightType = 'rgb' | 'rgbw' | 'rgbic' | 'cob' | 'single';

export type ProductSpec = {
  /** The length of the whole pack in metres, across every roll it holds. */
  lengthMetres: number | null;
  /** The length as it was written, for example "100ft". */
  lengthLabel: string | null;
  /** How many rolls or pieces the pack holds. */
  packCount: number | null;
  voltage: number | null;
  lightType: LightType | null;
};

export type OfferSpec = {
  /**
   * The length one piece of the offer holds, in metres.
   *
   * A supplier that lists "25m 50m" sells a roll of that length, so the
   * shortest length is the size of one piece.
   */
  pieceMetres: number | null;
  /** Every length the offer mentions, in metres. */
  lengthsMetres: number[];
  /**
   * True when the supplier sells by the metre, which it says in its minimum
   * order ("MOQ 50 Meters") or in the wording of the price.
   */
  soldByMetre: boolean;
  voltage: number | null;
  lightType: LightType | null;
};

export type LengthToken = {
  metres: number;
  label: string;
};

/**
 * Reads every length out of a title.
 *
 * Only lengths that could describe a real product are kept: a strip is
 * measured in feet or metres, and a length outside that range is a model
 * number or a piece count that was mistaken for a measurement.
 */
export function parseLengthTokens(text: string): LengthToken[] {
  const found: LengthToken[] = [];
  const seen = new Set<number>();

  const push = (value: number, label: string) => {
    const metres = Math.round(value * 100) / 100;
    if (metres < 0.2 || metres > 300) return;
    if (seen.has(metres)) return;
    seen.add(metres);
    found.push({ metres, label });
  };

  /**
   * Feet first, because "16.4ft" and "100 ft" are the common ones.
   */
  const feetPattern = /(\d+(?:\.\d+)?)\s*(ft|feet|foot)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = feetPattern.exec(text)) !== null) {
    push(Number(match[1]) * FEET_TO_METRES, match[0].trim());
  }

  /**
   * Metres. The word boundary keeps "5050" and "12v" out, because a unit
   * letter has to follow the number.
   */
  const metrePattern = /(\d+(?:\.\d+)?)\s*(m|mt|meter|meters|metre|metres)\b/gi;
  while ((match = metrePattern.exec(text)) !== null) {
    push(Number(match[1]), match[0].trim());
  }

  return found;
}

/** Reads the voltage out of a title, for example "12V" or "24 V". */
export function parseVoltage(text: string): number | null {
  const match = /(\d{1,2})\s*v(?:olt)?\b/i.exec(text);
  if (!match) return null;
  const voltage = Number(match[1]);
  if (voltage < 3 || voltage > 60) return null;
  return voltage;
}

/** Reads the type of light out of a title. */
export function parseLightType(text: string): LightType | null {
  if (/rgbic/i.test(text)) return 'rgbic';
  if (/rgbw/i.test(text)) return 'rgbw';
  if (/\brgb\b/i.test(text)) return 'rgb';
  if (/\bcob\b/i.test(text)) return 'cob';
  if (
    /\b(warm|cool)\s*white\b/i.test(text) ||
    /\bwhite\s+(led|light|strip|tape)\b/i.test(text)
  ) {
    return 'single';
  }
  return null;
}

/** Reads how many rolls or pieces a pack holds. */
export function parsePackCount(text: string): number | null {
  const match = /(\d{1,3})\s*[- ]?(?:packs?|rolls?|pcs?|pieces?|sets?|count)\b/i.exec(
    text,
  );
  if (!match) return null;
  const count = Number(match[1]);
  if (count < 2 || count > 50) return null;
  return count;
}

/**
 * Reads the specification of an Amazon listing.
 *
 * The total length is what the seller would have to buy. "200 ft (2 Rolls of
 * 100 ft)" is 60.96 metres in total, and "16.4ft 2 Pack" is 10 metres, so the
 * pack count is only applied when the title names a single length.
 */
/**
 * True when the old matching rules could have got this listing wrong.
 *
 * The old rules never looked at the length, the voltage or the type of
 * light, so a listing that names one of them may have been given a quote
 * for a different size of the same product. A listing that names none of
 * them was matched the same way as it is now, so its old quote still holds
 * and is kept.
 */
export function quoteRulesCouldDiffer(title: string): boolean {
  const spec = parseProductSpec(title);
  return (
    spec.lengthMetres != null ||
    spec.voltage != null ||
    spec.lightType != null
  );
}

export function parseProductSpec(title: string): ProductSpec {
  const lengths = parseLengthTokens(title);
  const packCount = parsePackCount(title);
  let lengthMetres: number | null = null;
  let lengthLabel: string | null = null;

  if (lengths.length) {
    /**
     * When several lengths are named, the longest one is the total. "200 ft
     * (2 Rolls of 100 ft)" names both, and the total is the 200 feet.
     */
    const longest = lengths.reduce((a, b) => (b.metres > a.metres ? b : a));
    lengthMetres = longest.metres;
    lengthLabel = longest.label;
    /**
     * A single length with a pack count means the pack holds several of
     * them, so the total is that many times the length.
     */
    if (lengths.length === 1 && packCount && packCount > 1) {
      lengthMetres = Math.round(lengthMetres * packCount * 100) / 100;
      lengthLabel = `${lengthLabel} x${packCount}`;
    }
  }

  return {
    lengthMetres,
    lengthLabel,
    packCount,
    voltage: parseVoltage(title),
    lightType: parseLightType(title),
  };
}

/**
 * Reads the minimum order of an offer.
 *
 * The number in front of "Meters" is how many metres have to be bought, and
 * it says how the supplier sells: by the metre or by the roll.
 */
function parseMoqMetres(moq?: string | null): number | null {
  const match = /(\d+(?:\.\d+)?)\s*(?:meters?|metres?)\b/i.exec(moq ?? '');
  if (!match) return null;
  const metres = Number(match[1]);
  if (!Number.isFinite(metres) || metres <= 0) return null;
  return metres;
}

/**
 * Reads the specification of a supplier offer.
 *
 * The price on a supplier page belongs to the unit the supplier sells.
 *
 * A supplier that sells LED strip by the metre says so in its minimum
 * order. "MOQ 100 Meters" with a 30 metre roll in the title means the price
 * is for one 30 metre roll, while "MOQ 50 Meters" with a 50 metre roll in
 * the title means the price is per metre. A minimum of a single metre is
 * only ever sold by the metre.
 *
 * A supplier that sells whole rolls says "MOQ 100 Pieces", and then the
 * price belongs to one piece, whose length comes from the title.
 *
 * When the offer names several lengths ("25m 50m"), one piece is the
 * shortest of them.
 */
export function parseOfferSpec(
  title: string,
  moq?: string | null,
): OfferSpec {
  const lengths = parseLengthTokens(title);
  const pieceMetres = lengths.length
    ? Math.min(...lengths.map((l) => l.metres))
    : null;
  const moqMetres = parseMoqMetres(moq);
  const soldByMetre =
    /per\s*(m|meter|metre|meters|metres)\b/i.test(title) ||
    /unit\s*price\s*\(?per\s*m/i.test(title) ||
    (moqMetres != null &&
      (pieceMetres == null ||
        moqMetres === 1 ||
        moqMetres % pieceMetres === 0));

  return {
    pieceMetres,
    lengthsMetres: lengths.map((l) => l.metres),
    soldByMetre,
    voltage: parseVoltage(title),
    lightType: parseLightType(title),
  };
}

/**
 * Two titles describe the same product only when they do not contradict each
 * other.
 *
 * A 24V strip and a 12V strip are different products, and an RGB strip is
 * not the same product as a COB strip. The comparison is one way on purpose:
 * an RGBIC strip can be served by an RGB strip, because RGBIC adds colours
 * to RGB, but not the other way round.
 */
export function specsConflict(
  product: ProductSpec,
  offer: OfferSpec,
): string | null {
  if (
    product.voltage != null &&
    offer.voltage != null &&
    product.voltage !== offer.voltage
  ) {
    return `voltage ${product.voltage}V against ${offer.voltage}V`;
  }

  const productLight = product.lightType;
  const offerLight = offer.lightType;
  if (!productLight || !offerLight) return null;
  if (productLight === offerLight) return null;

  const rgbish = (value: LightType) =>
    value === 'rgb' || value === 'rgbw' || value === 'rgbic';

  if (rgbish(productLight) && rgbish(offerLight)) {
    /**
     * RGB, RGBW and RGBIC sit on the same strip, so they only conflict when
     * the product has more colours than the offer.
     */
    const rank: Record<LightType, number> = {
      rgb: 1,
      rgbw: 2,
      rgbic: 3,
      cob: 0,
      single: 0,
    };
    return rank[productLight] > rank[offerLight]
      ? `${productLight} light against ${offerLight} light`
      : null;
  }

  return `${productLight} light against ${offerLight} light`;
}

export type QuoteBasis = 'listed' | 'same-length' | 'per-metre';

export type NormalisedQuote = {
  /** The price for the product's own length. */
  low: number;
  high: number;
  /** How the price was arrived at. */
  basis: QuoteBasis;
  /** The length the supplier's price was quoted for, in metres. */
  quoteMetres: number | null;
  /** The length of the product the price was made comparable to. */
  productMetres: number | null;
};

/**
 * The lowest price per metre a supplier quote can be believed to have.
 *
 * A quote that works out to less than this is not a real price for one
 * metre, so it is a price for something else and is refused. This is what
 * catches a $0.58 quote for a 30 metre roll: at that price a metre of strip
 * would cost two cents, which is not a price anybody sells at.
 */
export const MIN_METRE_RATE = 0.15;

/**
 * The highest price per metre a strip quote can be believed to have. Above
 * this the price belongs to a whole piece rather than to a metre.
 */
export const MAX_METRE_RATE = 20;

/**
 * Puts a supplier price on the same length as the product.
 *
 * A supplier's price belongs either to one piece ("a 5 metre roll for $4.50")
 * or to one metre ("$1.35 per metre"). Both readings are worked out, and
 * both are returned, so the caller can keep the one that survives the price
 * check. Where both survive, the dearer one is kept, because the danger is
 * a cost that is too small and a ROI that is too large.
 *
 * A quote is refused when the lengths cannot be compared, because a quote
 * for something else is worse than no quote at all.
 */
export function normaliseQuoteToProduct(
  offer: OfferSpec,
  low: number,
  high: number,
  product: ProductSpec,
): NormalisedQuote[] {
  const productMetres = product.lengthMetres;

  /**
   * The product does not name a length, so there is nothing to compare and
   * the price is used as it is listed.
   */
  if (productMetres == null) {
    return [
      {
        low,
        high,
        basis: 'listed',
        quoteMetres: offer.pieceMetres,
        productMetres: null,
      },
    ];
  }

  const quotes: NormalisedQuote[] = [];

  /**
   * The price is for one piece of the offer, and one piece is as long as the
   * shortest length the offer names.
   */
  if (offer.pieceMetres) {
    const rateLow = low / offer.pieceMetres;
    const rateHigh = high / offer.pieceMetres;
    if (
      rateLow >= MIN_METRE_RATE &&
      rateLow <= MAX_METRE_RATE &&
      rateHigh >= MIN_METRE_RATE &&
      rateHigh <= MAX_METRE_RATE
    ) {
      const scaled = scaleToProduct(
        rateLow,
        rateHigh,
        offer.pieceMetres,
        productMetres,
        'listed',
      );
      if (scaled) quotes.push(scaled);
    }
  }

  /**
   * The price is per metre, which the supplier states in its minimum order.
   */
  if (offer.soldByMetre && low >= MIN_METRE_RATE && low <= MAX_METRE_RATE) {
    const scaled = scaleToProduct(low, high, 1, productMetres, 'per-metre');
    if (scaled) quotes.push(scaled);
  }

  return quotes;
}

/**
 * Turns a price per metre into the price for the length of the listing.
 */
function scaleToProduct(
  rateLow: number,
  rateHigh: number,
  unitMetres: number,
  productMetres: number,
  basis: QuoteBasis,
): NormalisedQuote | null {
  /**
   * The listing is shorter than the supplier's smallest unit, so the seller
   * still has to buy that unit. The full price of the unit is kept, which is
   * the cautious side of the comparison.
   */
  if (productMetres < unitMetres) {
    return {
      low: Math.round(rateLow * unitMetres * 100) / 100,
      high: Math.round(rateHigh * unitMetres * 100) / 100,
      basis: 'listed',
      quoteMetres: unitMetres,
      productMetres,
    };
  }

  /**
   * A difference this large means the two are not the same kind of product
   * any more, so the quote is refused rather than scaled.
   */
  if (productMetres / unitMetres > 12) return null;

  const sameLength = Math.abs(productMetres / unitMetres - 1) <= 0.1;
  return {
    low: Math.round(rateLow * productMetres * 100) / 100,
    high: Math.round(rateHigh * productMetres * 100) / 100,
    basis: sameLength ? 'same-length' : basis,
    quoteMetres: unitMetres,
    productMetres,
  };
}
