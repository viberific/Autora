/**
 * The Logs page's live tail (src/lib/logTail.ts, used by src/components/pages/LogsPage.tsx).
 *
 * It asked for "lines after the last one seen" every 2 s and moved "the last one seen" only when an answer came back, so
 * a slow answer let the next request go out with the same mark, both returned the same lines, and both were appended:
 * the page showed them twice (docs/REVIEW-2026-12.md R2).
 *
 *   npx tsx tests/logtail.test.ts
 */
import assert from "node:assert/strict";
import { appendTail, TAIL_KEEP } from "../src/lib/logTail";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const line = (id: number) => ({ id, ts: id, level: "info" as const, component: "agent", message: `line ${id}` });

console.log("logs live tail");

test("two answers carrying the same lines add them once", () => {
  const first = appendTail([line(1), line(2)], [line(3), line(4)]);
  const again = appendTail(first, [line(3), line(4), line(5)]);
  assert.deepEqual(again.map((l) => l.id), [1, 2, 3, 4, 5]);
});

test("an answer with nothing new returns the same list, so nothing redraws", () => {
  const list = [line(1), line(2)];
  assert.equal(appendTail(list, [line(1), line(2)]), list);
  assert.equal(appendTail(list, []), list);
});

test("the page keeps only the newest lines", () => {
  const many = Array.from({ length: TAIL_KEEP + 10 }, (_, i) => line(i + 1));
  const kept = appendTail([], many);
  assert.equal(kept.length, TAIL_KEEP);
  assert.equal(kept[0].id, 11);
});

console.log(`logtail: ${passed} passed`);
