/**
 * Closing work (src/lib/panacea/closeWork.ts; docs/PANACEA-SPEC.md, S-W8): it always asks; work that is not saved gets
 * Save, Don't save and Cancel, and Save closes only once the save went through; the question says how many other pieces
 * show the work. Without the app's dialog the browser's confirm() stands in, which is what this drives.
 *
 *   npx tsx tests/close-work.test.ts
 */
import assert from "node:assert/strict";

const asked: string[] = [];
let answers: boolean[] = [];
(globalThis as unknown as { window: unknown }).window = { confirm: (m: string) => { asked.push(m); return answers.shift() ?? false; } };
const { closeAsking } = await import("../src/lib/panacea/closeWork");
const { onPieceAction, setPieceStatus } = await import("../src/lib/pieceBus");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

await test("saved work asks once, and says how many other pieces show it", async () => {
  asked.length = 0; answers = [true];
  setPieceStatus("sheets", { unsaved: false, saving: false });
  let closed = 0;
  await closeAsking("sheets", "Budget", 2, () => { closed += 1; });
  assert.equal(closed, 1);
  assert.match(asked[0]!, /^Close Budget\? It is shown in 2 other pieces/);
});

await test("work that is not saved: Cancel keeps it, Don't save closes it", async () => {
  setPieceStatus("pages", { unsaved: true, saving: false });
  let closed = 0;
  asked.length = 0; answers = [false, false];
  await closeAsking("pages", "Plan", 0, () => { closed += 1; });
  assert.equal(closed, 0, "Cancel");
  assert.match(asked[0]!, /Plan has changes that are not saved/);
  answers = [false, true];
  await closeAsking("pages", "Plan", 0, () => { closed += 1; });
  assert.equal(closed, 1, "Don't save");
});

await test("Save closes once the save went through", async () => {
  setPieceStatus("slides", { unsaved: true, saving: false });
  const off = onPieceAction("slides", (action) => {
    if (action !== "save") return false;
    setPieceStatus("slides", { saving: true });
    setTimeout(() => setPieceStatus("slides", { saving: false, unsaved: false }), 100);
    return true;
  });
  let closed = 0;
  answers = [true];
  await closeAsking("slides", "Deck", 0, () => { closed += 1; });
  off();
  assert.equal(closed, 1);
});

console.log(`close-work: ${passed} passed`);
