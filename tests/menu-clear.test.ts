/** A menu does not lie on the words it is about (src/frames/clear.ts; docs/PANACEA-SPEC.md, S-M1).
 *   npx tsx tests/menu-clear.test.ts */
import assert from "node:assert/strict";
import { besideOf, clearOf, type Box } from "../src/frames/clear";

const room: Box = { left: 8, top: 8, right: 992, bottom: 692 }, size = { w: 240, h: 260 };
const hides = (p: { left: number; top: number }, s: { w: number; h: number }, b: Box) => p.left < b.right && p.left + s.w > b.left && p.top < b.bottom && p.top + s.h > b.top;
let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ok  ${name}`); };

test("with nothing picked it is at the pointer, turned at the edges", () => {
  assert.deepEqual(clearOf(size, { x: 300, y: 200 }, room, null), { left: 302, top: 202 });
  assert.deepEqual(clearOf(size, { x: 900, y: 600 }, room, null), { left: 658, top: 338 });
});
test("on picked words it goes under them, or over them near the foot", () => {
  const line = { left: 200, top: 190, right: 500, bottom: 214 };
  assert.deepEqual(clearOf(size, { x: 300, y: 200 }, room, line), { left: 302, top: 220 });
  const low = { left: 200, top: 600, right: 500, bottom: 660 };
  const p = clearOf(size, { x: 300, y: 620 }, room, low);
  assert.ok(!hides(p, size, low) && p.top + size.h <= low.top, JSON.stringify(p));
});
test("a tall passage has it beside, and one that fills the window is hidden as little as can be", () => {
  const tall = { left: 200, top: 20, right: 600, bottom: 680 };
  const p = clearOf(size, { x: 400, y: 300 }, room, tall);
  assert.ok(!hides(p, size, tall), JSON.stringify(p));
  const all = { left: 8, top: 8, right: 900, bottom: 692 };
  assert.equal(clearOf(size, { x: 400, y: 300 }, room, all).left, room.right - size.w);
});
test("a group's list keeps off them too, on the other side or further down", () => {
  const menu = { left: 302, top: 220, right: 542, bottom: 480 }, line = { left: 200, top: 190, right: 900, bottom: 214 };
  const list = { w: 260, h: 560 };
  const p = besideOf({ w: 260, h: 300 }, { top: 210 }, menu, room, line);
  assert.ok(!hides(p, { w: 260, h: 300 }, line) && p.left === menu.right + 4, JSON.stringify(p));
  const short = { left: 560, top: 300, right: 700, bottom: 320 };
  assert.ok(!hides(besideOf(list, { top: 300 }, menu, room, short), list, short), "on the left of the menu");
  assert.deepEqual(besideOf({ w: 260, h: 300 }, { top: 250 }, menu, room, null), { left: 546, top: 250 });
});
console.log(`${passed} passed`);
