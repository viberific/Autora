/**
 * Ask Autora autocomplete (office/shim/rail.js, the box `#` opens in Pages): while typing, up to three suggestions,
 * earlier requests that start with the text first, then matching commands, then earlier requests that contain it.
 * Pure helpers only, read out of rail.js between their markers.
 *
 *   npx tsx tests/ask-autocomplete.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");

const m = /\/\* askSuggest:begin \*\/([\s\S]*?)\/\* askSuggest:end \*\//.exec(shim);
assert.ok(m, "rail.js marks the Ask Autora suggestion helpers between askSuggest:begin and askSuggest:end");
type Sug = { kind: "ask"; text: string } | { kind: "cmd"; e: { id: string; label: string } };
const { askCommandWord, askSuggest, rememberAskList } = new Function(
  `${m[1]}\nreturn { askCommandWord, askSuggest, rememberAskList };`,
)() as {
  askCommandWord: (text: string) => string;
  askSuggest: (text: string, past: unknown, cmdHits: unknown, limit?: number) => Sug[];
  rememberAskList: (list: unknown, text: string) => string[];
};

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("askCommandWord: one word as typed, then the last word of three letters or more", () => {
  assert.equal(askCommandWord(""), "");
  assert.equal(askCommandWord("b"), "", "one letter offers nothing");
  assert.equal(askCommandWord("bo"), "bo");
  assert.equal(askCommandWord("  bold "), "bold", "one word, spaces around it");
  assert.equal(askCommandWord("make this bold"), "bold");
  assert.equal(askCommandWord("make it bo"), "", "a short last word is not matched");
  assert.equal(askCommandWord("make this bold "), "", "a word already finished is not matched");
});

test("askSuggest: three at most, earlier requests that start with the text, then commands, then ones containing it", () => {
  const past = ["summarise this paragraph", "make it shorter", "summarise in one line", "can you summarise it", "make it formal"];
  const cmds = [{ id: "bold", label: "Bold" }, { id: "bullets", label: "Bullets" }];
  const out = askSuggest("summ", past, cmds);
  assert.equal(out.length, 3, "three suggestions at most");
  assert.deepEqual(
    out.map((s) => (s.kind === "ask" ? s.text : s.e.id)),
    ["summarise this paragraph", "summarise in one line", "bold"],
    "requests starting with the text first, newest first, then commands",
  );
  const mixed = askSuggest("make it", ["make it shorter"], cmds);
  assert.deepEqual(mixed.map((s) => s.kind), ["ask", "cmd", "cmd"]);
  const contains = askSuggest("it", ["make it shorter"], []);
  assert.deepEqual(contains, [{ kind: "ask", text: "make it shorter" }], "a request that only contains the text comes last");
});

test("askSuggest: nothing for one letter, the exact text is not offered back, and junk is ignored", () => {
  assert.deepEqual(askSuggest("m", ["make it shorter"], [{ id: "bold", label: "Bold" }]), []);
  assert.deepEqual(askSuggest("Make it shorter", ["make it shorter"], []), [], "what is typed is not suggested back");
  assert.deepEqual(askSuggest("ma", null, null), []);
  assert.deepEqual(askSuggest("ma", [42, "", "make"], [null, { label: "no id" }]), [{ kind: "ask", text: "make" }]);
});

test("rememberAskList: newest first, each request once (any case), twenty at most", () => {
  assert.deepEqual(rememberAskList(["a", "b"], " Make it shorter "), ["Make it shorter", "a", "b"]);
  assert.deepEqual(rememberAskList(["make it SHORTER", "a"], "Make it shorter"), ["Make it shorter", "a"]);
  assert.deepEqual(rememberAskList(["a"], "  "), ["a"], "an empty request is not kept");
  const many = Array.from({ length: 25 }, (_, i) => `ask ${i}`);
  assert.equal(rememberAskList(many, "new").length, 20);
  assert.deepEqual(rememberAskList("not a list", "x"), ["x"]);
});

test("rail.js wires the suggestions into the # box and keeps what is sent", () => {
  assert.match(shim, /className = "ask-sugs"/, "the popover has a suggestion list");
  assert.match(shim, /if \(!filesMode\) askPop\.appendChild\(sugBox\)/, "only Ask Autora, not the file picker, shows it");
  assert.match(shim, /rememberAsk\(instruction\)/, "a sent request is kept for next time");
});

console.log(`\n${passed} passed`);
