/**
 * Files dropped on the canvas (docs/PANACEA-SPEC.md S-C7): every file is opened or named in a note, and each lands where it
 * was let go, never on another piece (S-C5).
 *
 *   npx tsx tests/panacea-drop.test.ts
 */
import assert from "node:assert/strict";
import { newCanvas } from "../src/lib/panacea/canvas";
import { DROP_MAX, dropBox, dropSplit, dropSpot } from "../src/lib/panacea/drop";
import { addSurfaceTo } from "../src/lib/panacea/rules";

function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const files = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i + 1}.pdf` }));

test("a drop of up to four files opens them all and says nothing more", () => {
  for (const n of [1, DROP_MAX]) {
    const { take, note } = dropSplit(files(n));
    assert.equal(take.length, n);
    assert.equal(note, null);
  }
});

test("a bigger drop opens four and names every file it left, so none is lost without a word (CV-15)", () => {
  const { take, note } = dropSplit(files(6));
  assert.deepEqual(take.map((f) => f.name), ["f1.pdf", "f2.pdf", "f3.pdf", "f4.pdf"]);
  assert.ok(note, "a note");
  assert.match(note!, /first 4 of the 6 files/);
  assert.match(note!, /f5\.pdf, f6\.pdf\.$/);
});

test("each file lands at the drop point, the next ones a step down and right (CV-14)", () => {
  assert.deepEqual(dropSpot({ x: 100, y: 200 }, 0), { x: 100, y: 200 });
  assert.deepEqual(dropSpot({ x: 100, y: 200 }, 2), { x: 196, y: 296 });
});

test("a dropped document's window goes round the point it was let go, or to the free spot nearest it", () => {
  const size = { w: 800, h: 560 }, at = { x: 1000, y: 600 };
  const canvas = newCanvas();
  assert.deepEqual(dropBox(canvas, "engine:pages", size, at), { x: 608, y: 320, ...size }, "its middle where it was let go, on the grid");
  // Already on the canvas there (the server's answer came first): its own window is not in its own way.
  canvas.windows = [{ id: "engine:pages", x: 608, y: 320, w: 800, h: 560, z: 1 }];
  assert.deepEqual(dropBox(canvas, "engine:pages", size, at), { x: 608, y: 320, ...size });
  const beside = dropBox(canvas, "engine:pages~2", size, at);
  const clear = beside.x + beside.w <= 608 || beside.x >= 1408 || beside.y + beside.h <= 320 || beside.y >= 880;
  assert.ok(clear, `a second one never lands on the first: ${JSON.stringify(beside)}`);
});

test("a piece put above or below another leaves room for the handle between them (S-W2, S-C5)", () => {
  /** What a handle takes above its piece at 70 %, the furthest out a canvas frames its work: 38 pixels of the screen. */
  const HANDLE = 38 / 0.7;
  const canvas = newCanvas();
  canvas.windows = [{ id: "engine:pages", x: 0, y: 0, w: 800, h: 560, z: 1 }];
  for (const y of [-300, -20, 20, 540, 600, 860]) {
    const box = dropBox(canvas, "engine:pages~2", { w: 640, h: 400 }, { x: 400, y });
    const apart = box.x + box.w <= 0 || box.x >= 800;
    const between = box.y < 0 ? 0 - (box.y + box.h) : box.y - 560;
    assert.ok(apart || between >= HANDLE, `let go at ${y}: ${between} between the two pieces is less than a handle`);
  }
  const photo = addSurfaceTo(canvas, { kind: "image", name: "lake.jpg", px: { w: 1200, h: 800 }, at: { x: 400, y: -120 } });
  assert.ok("surface" in photo);
  const s = photo.surface, apart = s.x + s.w <= 0 || s.x >= 800;
  assert.ok(apart || (s.y < 0 ? -(s.y + s.h) : s.y - 560) >= HANDLE, `a photo too: ${JSON.stringify([s.x, s.y, s.w, s.h])}`);
});
