/**
 * A piece is as big as its work (src/lib/panacea/kinds.ts; docs/PANACEA-SPEC.md, S-W1): a photo's is its picture, cropped and
 * turned as it is, with no bare bands beside it, and a short table's ends at its last row.
 *
 *   npx tsx tests/panacea-shape.test.ts
 */
import assert from "node:assert/strict";
import { newCanvas, normalizeCanvas, setValue, surfaceBox, type Surface } from "../src/lib/panacea/canvas";
import { addSurfaceTo } from "../src/lib/panacea/rules";
import { splitDelimited, tableFrom } from "../src/lib/panacea/surfaces";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const canvas = newCanvas();
function photo(w: number, h: number): Surface {
  canvas.surfaces = [];
  const made = addSurfaceTo(canvas, { kind: "image", name: "a.png", px: { w, h } });
  if ("error" in made) throw new Error(made.error);
  return made.surface;
}
/** How far a piece is from its picture's shape, in pixels of its height. */
const off = (s: Surface, shape: number) => Math.abs(s.w / shape - s.h);

test("a photo arrives in its picture's shape, wide, tall or as long as a scrolled page", () => {
  for (const [w, h] of [[1600, 1067], [900, 1600], [1080, 7200], [4000, 500], [512, 512]] as const) {
    const s = photo(w, h);
    assert.ok(off(s, w / h) <= 1, `${w}x${h} became ${s.w}x${s.h}`);
    assert.equal(s.w % 16, 0, "its width is on the grid");
  }
});

test("cropped to another shape or turned, it takes that shape and stays about as big", () => {
  const s = photo(1500, 1000), area = s.w * s.h;
  for (const [param, value, shape] of [["aspect", "9:16", 9 / 16], ["aspect", "1:1", 1], ["aspect", "original", 1.5], ["rotate", "90", 1000 / 1500], ["rotate", "0", 1.5]] as const) {
    setValue(canvas, `@${s.id}.${param}`, value);
    assert.ok(off(s, shape) <= 1, `${param} ${value}: ${s.w}x${s.h}`);
    assert.ok(Math.abs(s.w * s.h - area) / area < 0.12, `${param} ${value}: ${s.w * s.h} against ${area}`);
  }
});

test("asked to be any box it is the biggest of its shape inside it, and saving and reading it changes nothing", () => {
  const s = photo(1500, 1000);
  for (const [w, h] of [[900, 400], [400, 900], [1000, 1000]] as const) {
    const to = surfaceBox(s, w, h);
    assert.ok(to.w <= w + 8 && to.h <= h + 8, `${to.w}x${to.h} in ${w}x${h}`);
    Object.assign(s, to);
    assert.ok(off(s, 1.5) <= 1);
    let again = normalizeCanvas(structuredClone(canvas))!;
    for (let i = 0; i < 3; i++) again = normalizeCanvas(structuredClone(again))!;
    assert.deepEqual([again.surfaces[0]!.w, again.surfaces[0]!.h], [s.w, s.h]);
  }
});

test("a table is as tall as its rows, up to a dozen", () => {
  const rows = (n: number) => {
    canvas.surfaces = [];
    const made = addSurfaceTo(canvas, { kind: "data", name: "t.csv", table: tableFrom(splitDelimited(`A,B\n${Array.from({ length: n }, (_, i) => `x${i},${i}`).join("\n")}`))! });
    if ("error" in made) throw new Error(made.error);
    return made.surface.h;
  };
  assert.ok(rows(3) < rows(6) && rows(6) < rows(11));
  assert.equal(rows(40), rows(400), "a long one scrolls");
});

console.log(`\n${passed} passed`);
