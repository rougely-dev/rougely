/**
 * Runs the live pipeline for one keyword and prints what a seller would see.
 *
 * Run it with:
 *
 *   npx esbuild scripts/live-check.ts --bundle --platform=node --format=cjs \
 *     --outfile=/tmp/live-check.js && node /tmp/live-check.js "led strip lights"
 */
import { buildOpportunities } from '../server/lib/pipeline';

function roi(price: number, wholesale: number, fbaFee: number, weightKg: number) {
  if (!wholesale) return 0;
  const total =
    wholesale + (price * 15) / 100 + fbaFee + 2.8 + weightKg * 1.2 + 0.35;
  if (total <= 0) return 0;
  return Math.round(((price - total) / total) * 100);
}

async function main() {
  const keyword = process.argv[2] ?? 'led strip lights';
  const result = await buildOpportunities(keyword, { limit: 8, deadlineMs: 60000 });
  console.log(
    `keyword "${keyword}": ${result.opportunities.length} listings, ${result.wholesaleOfferCount} quotes, errors: ${result.errors.join(' | ') || 'none'}`,
  );
  console.log('');
  for (const item of result.opportunities) {
    const cost = (item.wholesaleLow + item.wholesaleHigh) / 2;
    console.log(`${item.title.slice(0, 66)}`);
    console.log(
      `  amazon ${item.amazonPrice.toFixed(2)}  ${
        item.wholesaleMatched ? `wholesale ${cost.toFixed(2)}` : 'no quote'
      }  ROI ${roi(
        item.amazonPrice,
        item.wholesaleMatched ? cost : 0,
        item.fbaFee,
        item.weightKg,
      )}%  length ${
        item.wholesaleLengthMetres ?? '?'
      } m  basis ${item.wholesaleBasis}${
        item.wholesaleQuoteMetres != null
          ? ` (quoted for ${item.wholesaleQuoteMetres} m)`
          : ''
      }`,
    );
    if (item.wholesaleMatched) {
      console.log(`  ${item.supplierCompany ?? ''} ${item.supplierMoq ?? ''}`);
    }
  }
}

main();
