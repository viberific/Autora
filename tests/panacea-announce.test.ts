/**
 * What the canvas says aloud (docs/PANACEA-SPEC.md, S-Y2): a piece arriving, a join made or taken away, work going between
 * apps. One plain sentence, and nothing when nothing worth saying changed.
 *
 *   npx tsx tests/panacea-announce.test.ts
 */
import assert from "node:assert/strict";
import { arrivalNews, linkNews } from "../src/lib/panacea/announce";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const names: Record<string, string> = { s1: "Sales", s2: "My story", "engine:pages": "Q3 summary" };
const name = (id: string) => names[id] ?? "";

test("a piece that arrives is said by its name", () => {
  assert.equal(arrivalNews(["s1"], ["s1", "s2"], name), "My story is on the canvas.");
  assert.equal(arrivalNews([], ["s1", "s2", "engine:pages"], name), "Sales, My story and Q3 summary are on the canvas.");
});

test("nothing is said when nothing arrived, or a piece only went", () => {
  assert.equal(arrivalNews(["s1", "s2"], ["s1", "s2"], name), "");
  assert.equal(arrivalNews(["s1", "s2"], ["s1"], name), "");
});

test("a join made or taken away is said", () => {
  const j = { from: "engine:sheets", to: "engine:pages", at: 1 };
  assert.match(linkNews({ joins: [] }, { joins: [j] }), /^Joined .+ into .+\.$/);
  assert.match(linkNews({ joins: [j] }, { joins: [] }), /^Unjoined .+ from .+\.$/);
  assert.equal(linkNews({ joins: [j] }, { joins: [j] }), "");
});

test("work going between apps says the newest and how many more", () => {
  const a = { from: "sheets" as const, to: "pages" as const, what: "Budget.xlsx", at: 1 };
  const b = { from: "photo" as const, to: "panacea" as const, what: "Cat.png", at: 2 };
  assert.match(linkNews({ flows: [] }, { flows: [a] }), /^Budget\.xlsx went from \S.* to \S.*\.$/);
  const two = linkNews({ flows: [] }, { flows: [a, b] });
  assert.ok(two.startsWith("Cat.png went from ") && two.endsWith(", with 1 more."), two);
  assert.equal(linkNews({ flows: [a] }, { flows: [a] }), "");
});

console.log(`\n${passed} passed`);
