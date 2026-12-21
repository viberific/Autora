/**
 * Talk mode's two layers (server/voiceline.ts): which written replies can be said just as they are, and the line said
 * for one that cannot when the voice has nothing of its own.
 *
 *   npx tsx tests/voiceline.test.ts
 */
import assert from "node:assert/strict";
import { leadOf, sayableAsIs } from "../server/voiceline";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("one or two plain sentences are said as they are", () => {
  assert.equal(sayableAsIs("It is ten past four."), true);
  assert.equal(sayableAsIs("Done. The file is saved."), true);
  assert.equal(sayableAsIs("The disk is 82.5 percent full, e.g. mostly photos."), true, "a decimal or e.g. ends no sentence");
});

test("anything longer, or written to be read, is not", () => {
  assert.equal(sayableAsIs("One. Two. Three."), false);
  assert.equal(sayableAsIs("Here:\n\n- one\n- two"), false);
  assert.equal(sayableAsIs("Run `npm test` first."), false);
  assert.equal(sayableAsIs("It is at https://example.com today."), false);
  assert.equal(sayableAsIs("See [the docs](https://example.com)."), false);
  assert.equal(sayableAsIs("First paragraph.\n\nSecond one."), false);
  assert.equal(sayableAsIs("word ".repeat(80)), false);
  assert.equal(sayableAsIs("   "), false);
});

test("the lead of a written answer is its first sentence or two, in plain words", () => {
  const written =
    "## Result\n\nHere is what I found:\n\n- The port is set in `server/state.ts` as **8817**.\n" +
    "- It listens on 127.0.0.1.\n- Nothing else changed.\n\n```ts\nconst port = 8817;\n```";
  const lead = leadOf(written);
  assert.equal(lead, "Result. Here is what I found: The port is set in server/state.ts as 8817.");
  assert.ok(!/[`*#]/.test(lead));
});

test("a link is said by its words, and a table is left to be read", () => {
  assert.equal(leadOf("Read [the guide](https://x.y/z) first.\n\n| a | b |\n|---|---|\n| 1 | 2 |"), "Read the guide first.");
});

test("a lead that runs long ends at a word, with an ellipsis", () => {
  const lead = leadOf(`${"very ".repeat(100)}long sentence.`);
  assert.ok(lead.length <= 281, String(lead.length));
  assert.ok(lead.endsWith("very…"), lead.slice(-20));
});

test("nothing written leads to nothing said", () => {
  assert.equal(leadOf(""), "");
  assert.equal(leadOf("```\ncode only\n```"), "");
});

console.log(`voiceline: ${passed} passed`);
