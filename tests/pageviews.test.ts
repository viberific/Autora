/**
 * The windows showing one browser page (server/pageviews.ts): the page is the size of the newest window with a room for it, goes back as
 * windows go or fall silent, holds a size that was chosen, and pictures are needed unless every window draws a live copy.
 *
 *   npx tsx tests/pageviews.test.ts
 */
import assert from "node:assert/strict";
import { PageViews } from "../server/pageviews";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const USUAL = { width: 1280, height: 800 }, PHONE = { width: 390, height: 650 }, DESK = { width: 1280, height: 1100 };
const start = () => { const clock = { now: 1_000 }; return { clock, views: new PageViews(USUAL, () => clock.now) }; };

test("the newest window's room has it, saying the same again takes nothing from another, and a window that goes gives it back", () => {
  const { clock, views } = start();
  assert.deepEqual(views.size(), USUAL);
  views.say("phone", "mirror", PHONE);
  clock.now += 10; views.say("desk", "mirror", DESK);
  clock.now += 10; views.say("phone", "mirror", PHONE);
  assert.deepEqual(views.size(), DESK);
  views.drop("desk");
  assert.deepEqual(views.size(), PHONE);
  views.drop("phone");
  assert.deepEqual(views.size(), USUAL);
});

test("a window that falls silent lapses, and one with no room of its own changes nothing", () => {
  const { clock, views } = start();
  views.say("phone", "picture", PHONE);
  clock.now += 30_000; views.say("card", "picture", null);
  assert.deepEqual(views.size(), PHONE);
  clock.now += 15_000;
  assert.deepEqual(views.size(), USUAL);
});

test("a chosen size holds whatever the windows are, and letting go of it follows them again; none is past what a page can be", () => {
  const { views } = start();
  views.say("phone", "mirror", PHONE);
  views.choose({ width: 820, height: 1180 });
  assert.deepEqual(views.size(), { width: 820, height: 1180 });
  views.choose(null);
  assert.deepEqual(views.size(), PHONE);
  views.say("odd", "mirror", { width: 9, height: 99_999 });
  views.drop("phone");
  assert.deepEqual(views.size(), { width: 240, height: 2560 });
});

test("pictures are needed unless there are windows and every one draws a live copy", () => {
  const { views } = start();
  assert.equal(views.allMirrored(), false, "no window has said");
  assert.equal(views.say("a", "mirror", null), true, "new here");
  assert.equal(views.say("a", "mirror", null), false, "said again");
  assert.equal(views.allMirrored(), true);
  views.say("b", "picture", null);
  assert.deepEqual([views.allMirrored(), views.mirrored()], [false, true]);
  assert.equal(views.say("b", "mirror", null), true, "another way than before");
  assert.equal(views.allMirrored(), true);
});

console.log(`\n${passed} passed`);
