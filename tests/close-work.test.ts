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
const { closeAsking, closeManyAsking } = await import("../src/lib/panacea/closeWork");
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

await test("what an editor still holds is kept before the piece goes, and not after Don't save", async () => {
  const { beforeLeaving } = await import("../src/lib/leaving");
  const seen: string[] = [];
  const off = beforeLeaving(async () => { await new Promise((r) => setTimeout(r, 30)); seen.push("written"); });
  setPieceStatus("sheets", { unsaved: false, saving: false });
  answers = [true];
  await closeAsking("sheets", "Budget", 0, () => { seen.push("closed"); });
  answers = [true];
  await closeManyAsking([{ key: "sheets", title: "Budget", close: () => { seen.push("closed"); } }]);
  assert.deepEqual(seen, ["written", "closed", "written", "closed"]);
  seen.length = 0;
  setPieceStatus("pages", { unsaved: true, saving: false });
  answers = [false, true];
  await closeAsking("pages", "Plan", 0, () => { seen.push("closed"); });
  assert.deepEqual(seen, ["closed"]);
  off();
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

await test("several pieces at once: one question for all of them (S-C5a)", async () => {
  setPieceStatus("sheets", { unsaved: false, saving: false });
  const closed: string[] = [];
  const three = [{ title: "Photo", close: () => { closed.push("photo"); } }, { key: "sheets" as const, title: "Budget", close: () => { closed.push("sheets"); } }, { title: "Plot", close: () => { closed.push("plot"); } }];
  asked.length = 0; answers = [false];
  assert.equal(await closeManyAsking(three), false);
  assert.deepEqual(closed, [], "Cancel keeps every one");
  answers = [true];
  assert.equal(await closeManyAsking(three), true);
  assert.deepEqual(closed, ["photo", "sheets", "plot"]);
  assert.deepEqual(asked, ["Close 3 pieces?", "Close 3 pieces?"]);
});

await test("several pieces, some not saved: they are named, and a save that fails keeps its piece open", async () => {
  setPieceStatus("pages", { unsaved: true, saving: false });
  setPieceStatus("slides", { unsaved: true, saving: false });
  const offs = [
    onPieceAction("pages", (action) => {
      if (action !== "save") return false;
      setPieceStatus("pages", { saving: true });
      setTimeout(() => setPieceStatus("pages", { saving: false, unsaved: false }), 100);
      return true;
    }),
    // This one cannot be saved at all: nothing takes the action.
    onPieceAction("slides", () => false),
  ];
  const closed: string[] = [];
  const both = [{ key: "pages" as const, title: "Plan", close: () => { closed.push("pages"); } }, { key: "slides" as const, title: "Deck", close: () => { closed.push("slides"); } }];
  asked.length = 0; answers = [true];
  await closeManyAsking(both);
  for (const off of offs) off();
  assert.match(asked[0]!, /^Close 2 pieces\? Plan and Deck have changes that are not saved\./);
  assert.deepEqual(closed, ["pages"], "saved and closed; the one that could not be saved stays");
});

console.log(`close-work: ${passed} passed`);
