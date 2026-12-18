/**
 * Checks the wholesale quotes against the cached live data.
 *
 * The bug this guards against: a supplier quote for a 5 metre roll of LED
 * strip was attached to a 100 foot listing, so the goods cost was six times
 * too small and the ROI came back as a four-figure number.
 *
 * Run it with:
 *
 *   npx esbuild scripts/verify-quotes.ts --bundle --platform=node --format=cjs \
 *     --outfile=/tmp/verify-quotes.js && node /tmp/verify-quotes.js
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { matchWholesale, pickQuote } from '../server/lib/pipeline';
import type { WholesaleOffer } from '../server/lib/wholesale';
import { parseProductSpec, parseOfferSpec } from '../server/lib/specs';

type BoardOpportunity = {
  asin: string;
  title: string;
  niche: string;
  amazonPrice: number;
  wholesaleLow: number;
  wholesaleHigh: number;
  wholesaleMatched: boolean;
  monthlySales: number;
  fbaFee: number;
  weightKg: number;
};

const readJson = (path: string) =>
  JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));

/** The same maths the app uses, so the numbers can be compared directly. */
function roi(price: number, wholesale: number, fbaFee: number, weightKg: number) {
  if (!wholesale) return 0;
  const referral = (price * 15) / 100;
  const shipping = 2.8 + weightKg * 1.2;
  const prep = 0.35;
  const total = wholesale + referral + fbaFee + shipping + prep;
  if (total <= 0) return 0;
  return Math.round(((price - total) / total) * 100);
}

function main() {
  const board = readJson('.data/board.json');
  const opportunities: BoardOpportunity[] = (board.opportunities ?? []).filter(
    (item: BoardOpportunity) => item.niche === 'led strip lights',
  );

  const pages: string[] = [
    '.data/amazon-pages/wholesale-led-strip-lights.json',
    '.data/amazon-pages/wholesale-led-strip.json',
    '.data/amazon-pages/wholesale-strip-lights.json',
  ];
  const offers: WholesaleOffer[] = [];
  for (const path of pages) {
    try {
      const page = readJson(path);
      offers.push(...(page.value?.offers ?? []));
    } catch {
      /** A missing cache file is not a problem. */
    }
  }

  console.log(`board listings: ${opportunities.length}, supplier offers: ${offers.length}`);
  console.log('');

  for (const item of opportunities) {
    const spec = parseProductSpec(item.title);
    const matched = matchWholesale(offers, item.title);
    const quote = pickQuote(matched.candidates, item.amazonPrice);
    const oldCost = (item.wholesaleLow + item.wholesaleHigh) / 2;
    const newCost = quote.offer ? (quote.low + quote.high) / 2 : 0;

    console.log(item.title.slice(0, 68));
    console.log(
      `  amazon ${item.amazonPrice.toFixed(2)}  length ${spec.lengthMetres ?? '?'} m` +
        `  (${spec.lengthLabel ?? 'no length in title'})`,
    );
    console.log(
      `  before: ${item.wholesaleMatched ? `${oldCost.toFixed(2)}` : 'no quote'}` +
        `  ROI ${roi(item.amazonPrice, oldCost, item.fbaFee, item.weightKg)}%`,
    );
    console.log(
      `  after:  ${quote.offer ? `${newCost.toFixed(2)}` : 'no quote'}` +
        `  ROI ${roi(item.amazonPrice, newCost, item.fbaFee, item.weightKg)}%` +
        (quote.offer
          ? `  [${quote.basis}, quoted for ${quote.quoteMetres} m -> ${quote.productMetres} m]`
          : ''),
    );
    if (quote.offer) {
      const offerSpec = parseOfferSpec(quote.offer.title, quote.offer.moq);
      console.log(`  offer:  ${quote.offer.title.slice(0, 58)}`);
      console.log(
        `          piece ${offerSpec.pieceMetres ?? '?'} m, sold by the metre ${
          offerSpec.soldByMetre}, MOQ ${quote.offer.moq || 'n/a'}`,
      );
    }
    console.log('');
  }
}

main();
