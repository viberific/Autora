/**
 * What every visit downloads before anything is opened: the main client chunk (dist/assets/index-*.js).
 *
 * October 2026 cut it from 620 to 448 KB by loading windows and pages when first opened (docs/REVIEW.md B3). By 0.9.508 it
 * had drifted back to 721 KB without anyone deciding so, mostly through value imports from lazily loaded modules
 * (docs/REVIEW-2026-12.md R13), which put the whole module back in the first download. A value import from a lazy page
 * or window is the thing to look for when this fails; move what is imported into src/lib/ instead.
 *
 * Raise the budget here on purpose, in the change that adds the weight. Needs `npm run build` (CI builds before the
 * tests); without a build it says so and checks nothing.
 *
 *   npx tsx tests/bundlebudget.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const assets = path.join(here, "..", "dist", "assets");

// 555 KB at 0.9.509, after R13. Set close on purpose, so the next large addition is caught.
const MAIN_CHUNK_BUDGET_KB = 590;

console.log("bundle budget");
if (!fs.existsSync(assets)) {
  console.log("  (not built: npm run build -- skipped)\n0 passed");
  process.exit(0);
}
const main = fs.readdirSync(assets).filter((name) => /^index-[\w-]+\.js$/.test(name));
assert.equal(main.length, 1, `expected one main chunk in dist/assets, found: ${main.join(", ") || "none"}`);
const kb = Math.round(fs.statSync(path.join(assets, main[0])).size / 1024);
assert.ok(kb <= MAIN_CHUNK_BUDGET_KB, `the main chunk is ${kb} KB, over its ${MAIN_CHUNK_BUDGET_KB} KB budget: look for a value import from a lazy page or window (see the comment at the top)`);
console.log(`  ok  the main chunk is ${kb} KB, within ${MAIN_CHUNK_BUDGET_KB} KB\n1 passed`);
