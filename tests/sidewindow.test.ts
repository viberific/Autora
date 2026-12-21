/**
 * Which window beside the chat is shown, and the order of the tabs (src/lib/sideWindow.ts): Follow's wait keeps the
 * person where they are, following goes where the agent works, a pick sticks while its window is open, and otherwise
 * the newest is shown, a tie going to the later kind.
 *
 *   npx tsx tests/sidewindow.test.ts
 */
import assert from "node:assert/strict";
import { choosePane, tabsOf, type OpenWindow } from "../src/lib/sideWindow";
import type { WorkspaceMode } from "../src/lib/workspace";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const open: OpenWindow[] = [
  { pane: "app", since: 30 },
  { pane: "pdf", since: 10 },
  { pane: "pages", since: 20 },
];
const none = { yielding: false, held: null, followNow: false, changed: null, worked: null, picked: null };

test("nothing open: nothing shown", () => {
  assert.equal(choosePane({ ...none, open: [], picked: "pdf", held: "pdf" }), null);
  assert.deepEqual(tabsOf([]), []);
});

test("left alone, the newest window is shown, and a tie goes to the later kind", () => {
  assert.equal(choosePane({ ...none, open }), "app");
  assert.equal(choosePane({ ...none, open: [{ pane: "app", since: 5 }, { pane: "pdf", since: 5 }] }), "pdf");
  // The browser is live work: it is listed last and newest of all while it is open.
  assert.equal(choosePane({ ...none, open: [...open, { pane: "browser", since: Number.MAX_SAFE_INTEGER }] }), "browser");
});

test("the person's pick sticks while its window is open, and is let go when it is not", () => {
  assert.equal(choosePane({ ...none, open, picked: "pdf" }), "pdf");
  assert.equal(choosePane({ ...none, open, picked: "video" }), "app");
});

test("following, the window the agent changed or is working in comes before the pick", () => {
  assert.equal(choosePane({ ...none, open, picked: "pdf", followNow: true, changed: "pages" }), "pages");
  assert.equal(choosePane({ ...none, open, picked: "pdf", followNow: true, worked: "pages" }), "pages");
  assert.equal(choosePane({ ...none, open, picked: "pdf", followNow: true, changed: "pages", worked: "app" }), "pages");
  // A change to a window that is not open (put away since) moves nothing.
  assert.equal(choosePane({ ...none, open, picked: "pdf", followNow: true, changed: "video" }), "pdf");
  // Not following: a change does not take the screen.
  assert.equal(choosePane({ ...none, open, picked: "pdf", changed: "pages" }), "pdf");
});

test("while Follow waits for the person, the window they are in stays put", () => {
  assert.equal(choosePane({ ...none, open, yielding: true, held: "pdf", changed: "pages", worked: "app" }), "pdf");
  // ...unless it was put away meanwhile.
  assert.equal(choosePane({ ...none, open, yielding: true, held: "video", picked: "pages" }), "pages");
});

test("the tabs keep a settled order whatever opened first, one per window", () => {
  assert.deepEqual(tabsOf(open), ["pdf", "pages", "app"]);
  const every: WorkspaceMode[] = ["panacea", "pages", "sheets", "slides", "pdf", "photo", "video", "studio", "cad", "game", "app", "browser", "widget", "phone"];
  const tabs = tabsOf(every.map((pane, i) => ({ pane, since: i })));
  assert.equal(tabs.length, every.length, "every kind of window has a place in the order");
  assert.deepEqual(tabs, ["widget", "pdf", "video", "cad", "game", "phone", "photo", "studio", "panacea", "pages", "sheets", "slides", "browser", "app"]);
});

console.log(`\nsidewindow: ${passed} passed`);
