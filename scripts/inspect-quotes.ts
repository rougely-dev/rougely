/**
 * Looks up a supplier phrase and prints what the offers look like once the
 * length rules are applied.
 *
 * Run it with:
 *
 *   npx esbuild scripts/inspect-quotes.ts --bundle --platform=node --format=cjs \
 *     --outfile=/tmp/inspect-quotes.js && node /tmp/inspect-quotes.js "30m strip light"
 */
import { searchWholesale } from '../server/lib/wholesale';
import { parseOfferSpec } from '../server/lib/specs';

async function main() {
  const phrases = process.argv.slice(2);
  for (const phrase of phrases) {
    const result = await searchWholesale(phrase, { deadlineMs: 60000 });
    console.log(`=== "${phrase}" -> ${result.offers.length} offers`);
    for (const offer of result.offers.slice(0, 8)) {
      const spec = parseOfferSpec(offer.title, offer.moq);
      console.log(
        `  ${offer.low}-${offer.high} USD  piece ${
          spec.pieceMetres ?? '?'} m  ${
          spec.soldByMetre ? 'sold by the metre' : 'sold by the piece'
        }  MOQ ${offer.moq || 'n/a'}  ${offer.title.slice(0, 50)}`,
      );
    }
    console.log('');
  }
}

main();
