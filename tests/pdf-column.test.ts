/**
 * How a PDF's pages are laid out on the canvas (spectra-editor/src/autora/column.ts): all as wide as the column, whatever their shape,
 * and the rows found again from a place in it.
 *
 *   npx tsx tests/pdf-column.test.ts
 */
import assert from "node:assert/strict";
import { columnOf, currentRow, fitZoom, realZoom, rowAt, rowsInView, type Row } from "../spectra-editor/src/autora/column";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const BASE = 960, GAP = 24;
/** A page of so many points, as the editor measures it. */
const page = (w: number, h: number): Row => ({ w: (BASE * w) / h, points: w, pages: 1 });
const A4 = page(595, 842), SIDE = page(842, 595);
const near = (a: number, b: number, by = 0.5) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test("pages of one shape stand under each other, with no gap after the last", () => {
  const c = columnOf([A4, A4, A4], BASE, GAP);
  assert.deepEqual(c.tops, [0, 984, 1968]);
  assert.deepEqual(c.heights, [960, 960, 960]);
  assert.equal(c.total, 3 * 960 + 2 * 24);
  near(c.width, A4.w);
});

test("a page on its side is as wide as the others, and lower", () => {
  const c = columnOf([A4, A4, SIDE, A4], BASE, GAP);
  near(c.width, A4.w);
  near(c.heights[2]!, (A4.w * 595) / 842);
  near(c.tops[3]!, c.tops[2]! + c.heights[2]! + GAP);
  // Whichever shape most pages have is the measure, also when the first page is another.
  near(columnOf([A4, SIDE, SIDE, SIDE], BASE, GAP).width, SIDE.w);
  assert.equal(columnOf([A4, SIDE], BASE, GAP).width, A4.w, "of two alike, the first");
});

test("two pages side by side fill the column, and a page alone among them keeps their size", () => {
  const pair: Row = { w: A4.w * 2 + GAP, points: 595 * 2, pages: 2 };
  const c = columnOf([A4, pair, pair, A4], BASE, GAP);
  assert.equal(c.width, pair.w);
  assert.deepEqual(c.heights, [960, 960, 960, 960]);
});

test("the rows in view and the row being read are found from the place", () => {
  const c = columnOf([A4, SIDE, A4, A4, A4], BASE, GAP), z = 1.5;
  for (const [i, top] of c.tops.entries()) { assert.equal(rowAt(c, top), i); assert.equal(rowAt(c, top + c.heights[i]! + GAP / 2), i); }
  assert.deepEqual(rowsInView(c, z, 0, 700, 0), { first: 0, last: 0 });
  assert.deepEqual(rowsInView(c, z, c.tops[1]! * z - 10, 900, 0), { first: 0, last: 2 });
  assert.deepEqual(rowsInView(c, z, c.tops[2]! * z, 700, 2), { first: 0, last: 4 });
  // Past the end, as for a moment after pages were deleted: the last rows, not none.
  assert.equal(rowsInView(c, z, 99_999, 700, 1).last, 4);
  assert.deepEqual(rowsInView(columnOf([], BASE, GAP), z, 0, 700, 1), { first: 0, last: -1 });
  assert.equal(currentRow(c, z, 0, 700), 0);
  assert.equal(currentRow(c, z, (c.tops[1]! + 5) * z, 700), 1);
  assert.equal(currentRow(c, z, (c.tops[2]! + 200) * z, 700), 2);
  assert.equal(currentRow(c, z, c.total * z, 700), 4, "at the very end, the last");
  assert.equal(currentRow(c, 0.2, 0, 700), 0, "all in view: the first");
});

test("a page is as wide as its room, up to 125% of its real size", () => {
  const c = columnOf([A4, A4], BASE, GAP);
  near(fitZoom(c, 374) * c.width, 374, 0.01);
  near(fitZoom(c, 834) * c.width, 834, 0.01);
  near(fitZoom(c, 1600) * c.width, 992, 0.4);
  near(realZoom(c) * c.width, 595 * (96 / 72), 0.01);
  // A plan fills a wide room, and a card is not left tiny in one.
  const plan = columnOf([page(2384, 1684)], BASE, GAP), card = columnOf([page(243, 153)], BASE, GAP);
  near(fitZoom(plan, 1600) * plan.width, 1600, 0.01);
  near(fitZoom(card, 1600) * card.width, 992, 0.01);
  assert.equal(fitZoom(c, 0), 1, "before the room is measured");
});

console.log(`\n${passed} passed`);
