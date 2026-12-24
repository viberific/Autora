/** Ask Autora's search in a right-click menu (src/lib/panacea/menuSearch.ts, S-M9): what typing finds, and what it leaves to Autora. */
import assert from "node:assert/strict";
import { matchScore, topMatches } from "../src/lib/panacea/menuSearch";

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ok ${name}`); };

const POOL = [
  { label: "Auto fix" }, { label: "Export PNG" }, { label: "Light" }, { label: "Black & white", group: "Looks" },
  { label: "Split at the playhead", group: "Clip" }, { label: "Delete", group: "Clip" }, { label: "Delete track", group: "Track" },
  { label: "Export audio (.wav)", group: "File" }, { label: "Rename", group: "File" },
];

test("a few letters find a tool by the start of a word in its name", () => {
  assert.deepEqual(topMatches("exp", POOL).map((f) => f.label), ["Export PNG", "Export audio (.wav)"]);
  assert.deepEqual(topMatches("bl wh", POOL).map((f) => f.label), ["Black & white"]);
  assert.deepEqual(topMatches("playhead", POOL).map((f) => f.label), ["Split at the playhead"]);
});

test("a name that starts with what was typed comes before one that only holds it", () => {
  assert.deepEqual(topMatches("del", POOL).map((f) => f.label), ["Delete", "Delete track"]);
  assert.ok(matchScore("audio", { label: "Export audio (.wav)" }) < matchScore("export", { label: "Export audio (.wav)" }));
});

test("the name itself comes before a longer one that starts with it, wherever they stand in the menu", () => {
  const pool = [{ label: "History brush", group: "Retouch" }, { label: "Text track", group: "Add" }, { label: "History", group: "File" }, { label: "Text", group: "Add" }];
  assert.deepEqual(topMatches("history", pool).map((f) => f.label), ["History", "History brush"]);
  assert.equal(topMatches("text", pool)[0]!.label, "Text");
  assert.equal(topMatches("history b", pool)[0]!.label, "History brush");
});

test("the group's name helps find an entry in it", () => {
  assert.deepEqual(topMatches("file ren", POOL).map((f) => f.label), ["Rename"]);
  assert.ok(matchScore("clip delete", { label: "Delete", group: "Clip" }) > 0);
});

test("a question matches nothing, so it goes to Autora", () => {
  for (const q of ["make the sky brighter", "delete the red ones", "what is this", ""]) assert.deepEqual(topMatches(q, POOL), [], q);
});

test("another word for a thing finds it, only when the words as typed name nothing", () => {
  const pool = [...POOL, { label: "Picture", group: "New" }, { label: "Volume", group: "Clip" }, { label: "Transparency", group: "Text" }];
  assert.deepEqual(topMatches("add a photo", pool).map((f) => f.label), ["Picture"]);
  assert.deepEqual(topMatches("louder", pool).map((f) => f.label), ["Volume"]);
  assert.deepEqual(topMatches("opacity", pool).map((f) => f.label), ["Transparency"]);
  assert.deepEqual(topMatches("save the picture and make it louder", pool), [], "a sentence");
  assert.deepEqual(topMatches("remove", pool), [], "what is done, and to nothing");
});

test("three at most, each once", () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ label: `Export ${i}` }));
  assert.equal(topMatches("export", [...many, ...many]).length, 3);
  assert.equal(topMatches("light", [{ label: "Light" }, { label: "Light" }]).length, 1);
});

test("accents and case do not matter", () => {
  assert.ok(matchScore("cafe", { label: "Café" }) > 0);
  assert.ok(matchScore("EXPORT", { label: "export png" }) > 0);
});

console.log(`\n${passed} passed`);
