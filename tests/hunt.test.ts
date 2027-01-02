/** When a piece's menu offers to show the person how (src/frames/hunt.ts, docs/LEARN.md). npx tsx tests/hunt.test.ts */
import assert from "node:assert/strict";
import { hunt, SHORT_WHILE, showMe } from "../src/frames/hunt";

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

test("a menu opened again and again with nothing used offers once, and ignored the offer is gone", () => {
  const h = hunt();
  assert.deepEqual([0, 5, 10, 15, 20, 25].map((s) => h.opened(s * 1000)), [false, false, false, true, false, false]);
});
test("using something, or a good while between, is not hunting", () => {
  const h = hunt();
  h.opened(0); h.opened(1000); h.opened(2000); h.used();
  assert.equal(h.opened(3000), false);
  const slow = hunt();
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => slow.opened(n * SHORT_WHILE)), [false, false, false, false, false]);
});
test("what is said asks to be shown, with the words typed when there are any", () => {
  assert.equal(showMe("crop"), "Show me how: crop");
  assert.match(showMe(), /show me how/);
});
console.log(`\n${passed} passed`);
