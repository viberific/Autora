/**
 * Which pictures are ink on nothing, a logo or an icon that is lost on a dark page or sheet, and so are turned light there on the screen
 * (office/shim/ink.js, `inkOnNothing`). A photo, a picture with a ground of its own and a logo in light colours are left as they are.
 *
 *   npx tsx tests/office-ink.test.ts
 */
import assert from "node:assert/strict";
import { rule } from "./office-shims";

let passed = 0;
const test = (name: string, body: () => void) => { body(); passed += 1; console.log(`  ok  ${name}`); };
const inkOnNothing = rule<(px: Uint8ClampedArray) => boolean>("inkOnNothing");
/** A picture of 32 by 32, each pixel as `at` says: red, green, blue, and how solid. */
const picture = (at: (x: number, y: number) => [number, number, number, number]) => { const px = new Uint8ClampedArray(32 * 32 * 4); for (let i = 0; i < 1024; i++) px.set(at(i % 32, i >> 5), i * 4); return px; };
const ring = (x: number, y: number) => { const d = Math.hypot(x - 16, y - 16); return d > 8 && d < 12; };

test("a dark icon on a clear ground is, also with soft edges", () => {
  assert.equal(inkOnNothing(picture((x, y) => (ring(x, y) ? [51, 51, 51, 255] : [0, 0, 0, 0]))), true);
  assert.equal(inkOnNothing(picture((x, y) => [51, 51, 51, Math.max(0, 255 - 60 * Math.abs(Math.hypot(x - 16, y - 16) - 10))])), true);
});
test("a logo in dark blue with a little dark red is", () => assert.equal(inkOnNothing(picture((x, y) => (ring(x, y) ? [20, 30, 90, 255] : y > 28 ? [120, 20, 20, 255] : [0, 0, 0, 0]))), true));
test("one in a colour that can be seen on dark is not", () => assert.equal(inkOnNothing(picture((x, y) => (ring(x, y) ? [237, 125, 49, 255] : [0, 0, 0, 0]))), false));
test("dark ink that stands on light of its own is not: turned round, the light would be dark", () => assert.equal(inkOnNothing(picture((x, y) => (ring(x, y) ? [30, 30, 30, 255] : Math.hypot(x - 16, y - 16) <= 8 ? [250, 250, 250, 255] : [0, 0, 0, 0]))), false));
test("a picture with no clear ground is not, and neither is an empty one", () => {
  assert.equal(inkOnNothing(picture((x, y) => (ring(x, y) ? [0, 0, 0, 255] : [255, 255, 255, 255]))), false);
  assert.equal(inkOnNothing(picture(() => [0, 0, 0, 0])), false);
});
test("a thing cut out of a photo is not, dark as it is: its many shades are what it looks like", () => {
  assert.equal(inkOnNothing(picture((x, y) => (Math.hypot(x - 16, y - 16) < 12 ? [20 + x * 2, 10 + y * 3, 15 + ((x * y) % 60), 255] : [0, 0, 0, 0]))), false);
});

console.log(`\n${passed} passed`);
