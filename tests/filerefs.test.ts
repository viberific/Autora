/**
 * "/" file references: finding the "/word" being typed, offering saved files for it, and putting the pick's name in
 * the text. A path or a slash inside a word must never turn into a reference.
 *
 *   npx tsx tests/filerefs.test.ts
 */
import assert from "node:assert/strict";
import { applyFileRef, fileMatches, fileRefAt } from "../src/lib/filerefs";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

const files = [
  { id: "a1", name: "Lease agreement.pdf", mime: "application/pdf", size: 2048, ts: 100 },
  { id: "a2", name: "budget.xlsx", mime: "application/vnd.ms-excel", size: 4096, ts: 300 },
  { id: "a3", name: "2026 budget notes.md", mime: "text/markdown", size: 512, ts: 200 },
  { id: "a4", name: "logo.png", mime: "image/png", size: 9000, ts: 400 },
];

test("the word after a / just before the caret is the one being typed", () => {
  assert.deepEqual(fileRefAt("/", 1), { from: 0, query: "" });
  assert.deepEqual(fileRefAt("read /bud", 9), { from: 5, query: "bud" });
  assert.deepEqual(fileRefAt("line one\n/le", 12), { from: 9, query: "le" });
  assert.deepEqual(fileRefAt("read /bud and more", 9), { from: 5, query: "bud" }, "a caret in the middle still counts");
  assert.equal(fileRefAt("read /bud and more", 18), null, "the caret has moved on");
});

test("a path past its second slash, a slash inside a word and a web address are not references", () => {
  assert.equal(fileRefAt("/etc/hosts", 10), null);
  assert.equal(fileRefAt("look at /etc/", 13), null);
  assert.equal(fileRefAt("and/or", 6), null);
  assert.equal(fileRefAt("https://example.com", 19), null);
  assert.equal(fileRefAt("no slash", 8), null);
});

test("names that start with it come first, then names that contain it, newest first", () => {
  assert.deepEqual(fileMatches(files, "bud").map((f) => f.id), ["a2", "a3"]);
  assert.deepEqual(fileMatches(files, "BUD").map((f) => f.id), ["a2", "a3"], "whatever the case");
  assert.deepEqual(fileMatches(files, "").map((f) => f.id), ["a4", "a2", "a3", "a1"], "a bare / lists the newest");
  assert.deepEqual(fileMatches(files, "", new Set(), 2).map((f) => f.id), ["a4", "a2"], "no more than asked for");
  assert.deepEqual(fileMatches(files, "zzz"), []);
});

test("files already on the message are not offered again", () => {
  assert.deepEqual(fileMatches(files, "bud", new Set(["a2"])).map((f) => f.id), ["a3"]);
});

test("picking replaces the /word with the file's name and a space", () => {
  assert.deepEqual(applyFileRef("read /bud", 9, 5, "budget.xlsx"), { text: "read budget.xlsx ", caret: 17 });
  assert.deepEqual(applyFileRef("read /bud please", 9, 5, "budget.xlsx"), { text: "read budget.xlsx please", caret: 17 }, "no double space");
  assert.deepEqual(applyFileRef("/le", 3, 0, "Lease agreement.pdf"), { text: "Lease agreement.pdf ", caret: 20 }, "at the start the slash goes too");
});

console.log(`filerefs: ${passed} passed`);
