/**
 * Several picked pieces put in order together (src/lib/panacea/several.ts; docs/PANACEA-SPEC.md, S-C5, S-C5a).
 *
 *   npx tsx tests/panacea-several.test.ts
 */
import assert from "node:assert/strict";
import { arranged, type Arrange } from "../src/lib/panacea/several";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

const boxes = [
  { id: "sheet", x: 320, y: 100, w: 800, h: 500 },
  { id: "photo", x: 40, y: 160, w: 300, h: 200 },
  { id: "table", x: 500, y: 900, w: 400, h: 160 },
];
const placed = (how: Arrange) => { const at = arranged(boxes, how); return boxes.map((b) => ({ ...b, ...at.get(b.id)! })); };
const apart = (list: typeof boxes) => list.every((a, i) => list.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));

test("lined up by their left edges: one edge, in the order they were, none on another", () => {
  const list = placed("left");
  assert.deepEqual(list.map((b) => b.x), [40, 40, 40]);
  assert.ok(apart(list), JSON.stringify(list));
  assert.deepEqual([...list].sort((a, b) => a.y - b.y).map((b) => b.id), ["sheet", "photo", "table"]);
  assert.equal(list.find((b) => b.id === "table")!.y, 900, "one that is clear of the rest keeps its height");
});

test("lined up by their top edges the same way", () => {
  const list = placed("top");
  assert.deepEqual(list.map((b) => b.y), [100, 100, 100]);
  assert.ok(apart(list), JSON.stringify(list));
  assert.deepEqual([...list].sort((a, b) => a.x - b.x).map((b) => b.id), ["photo", "sheet", "table"]);
});

test("tidied: in rows from the corner the group had, none on another", () => {
  const list = placed("tidy");
  assert.ok(apart(list), JSON.stringify(list));
  assert.deepEqual([Math.min(...list.map((b) => b.x)), Math.min(...list.map((b) => b.y))], [40, 100]);
});

console.log(`\n${passed} passed`);
