/**
 * A piece's History (server/piecehistory.ts, docs/PANACEA-SPEC.md S-G7): the log each window keeps, said to the person: who, what in plain words,
 * and only what can be gone back to offered. No server and no browser.
 *
 *   npx tsx tests/history.test.ts
 */
import assert from "node:assert/strict";
import type { OfficeCommand } from "../server/commandlog";
import { historyRows, plainly, wentBack } from "../server/piecehistory";
import { cadPlainly } from "../server/caddesk";
import { photoStepsPlainly } from "../server/photolog";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}
const cmd = (n: number, more: Partial<OfficeCommand>): OfficeCommand => ({ n, who: "agent", name: "agent_edit", summary: "changed a word", at: 1000 + n, rev: n, before: n - 1, ...more });

test("the newest is first, and only what is still kept can be gone back to, with its file", () => {
  const rows = historyRows([cmd(1, { name: "open", summary: "Made by Autora", before: null }), cmd(2, {}), cmd(3, { who: "person", name: "person_edit", summary: "added a line" })],
    (c) => c.before === 2, (c) => `/version/${c.before}`);
  assert.deepEqual(rows.map((r) => [r.n, r.who, r.back, r.file]), [[3, "person", true, "/version/2"], [2, "agent", false, undefined], [1, "agent", false, undefined]]);
  assert.equal(rows[0]!.what, "Added a line");
});

test("what the person opened or began is theirs, and a live link's update is nobody's edit", () => {
  const rows = historyRows([cmd(1, { summary: "Opened by you", name: "open" }), cmd(2, { who: "person", name: "linked", summary: "the table from costs.xlsx (joined from Autora Sheets) was brought up to date" })], () => true);
  assert.deepEqual(rows.map((r) => [r.who, r.what]), [["link", "The table from costs.xlsx was brought up to date"], ["person", "Opened"]]);
});

test("going back says what it went back to before, not a command's number", () => {
  assert.equal(plainly({ name: "revert", summary: 'went back to before command 12 (changed Costs!B2 from "40" to "55")' }), 'Went back to before: Changed Costs!B2 from "40" to "55"');
  assert.equal(plainly({ name: "revert", summary: "went back to before command 3 (made clip ct4 on Keys)", plain: wentBack(cmd(3, { summary: "made clip ct4 on Keys", plain: "added 1 clip to Keys (32 notes)" })) }),
    "Went back to before: Added 1 clip to Keys (32 notes)");
});

test("3D's steps are said by what was done and to what", () => {
  assert.equal(cadPlainly({ name: "shape_add", summary: "shape_add (kind box, width 80, name Base)" }), "Shape added: Base");
  assert.equal(cadPlainly({ name: "shape_add", summary: "shape_add (kind cylinder, width 20)" }), "Shape added: cylinder");
  assert.equal(cadPlainly({ name: "history_revert", summary: "back to before command 4 (shape_add)" }), "Went back to before: Shape added");
  assert.equal(cadPlainly({ name: "person_edit", summary: "sculpted Head" }), "Sculpted Head");
});

test("a picture's steps are the layers they changed, or what they are called", () => {
  assert.equal(photoStepsPlainly(["layer.new.layer"], ["added the layer Glow"]), "added the layer Glow");
  assert.equal(photoStepsPlainly(["filter.blur.gaussianBlur", "image.adjust.auto_tone"], ["changed the picture"]), "changed the picture: gaussian blur, auto tone");
});

console.log(`\n${passed} passed`);
