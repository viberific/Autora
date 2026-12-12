/**
 * Files dropped on the canvas (docs/PANACEA-SPEC.md S-C7): every file is opened or named in a note, and each lands where it
 * was let go.
 *
 *   npx tsx tests/panacea-drop.test.ts
 */
import assert from "node:assert/strict";
import { DROP_MAX, dropSplit, dropSpot } from "../src/lib/panacea/drop";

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
