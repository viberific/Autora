/**
 * The bubbles over a document full screen on a phone (src/lib/docBubbles.ts, components/DocBubbles.tsx; docs/PANACEA-SPEC.md,
 * S-F6): the person's ask reads as they typed it, and Autora's reply as its first sentence.
 *
 *   npx tsx tests/doc-bubbles.test.ts
 */
import assert from "node:assert/strict";
import { askLine, replyLine } from "../src/lib/docBubbles";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("an ask from the document's menu reads as typed, without the range and the picked words", () => {
  assert.equal(askLine("[Autora Pages: Friday] make it Monday\n<selection>\nFriday\n</selection>"), "make it Monday");
  assert.equal(askLine("[Autora Pages] add a title"), "add a title");
  assert.equal(askLine("[Autora Sheets: B2:C4] sum these"), "sum these");
  assert.equal(askLine("[Autora Images: Lake] make the sky warmer"), "make the sky warmer");
});

test("an ask typed in the conversation reads as it is", () => {
  assert.equal(askLine("Tighten the second paragraph"), "Tighten the second paragraph");
});

test("a long ask is cut short with an ellipsis", () => {
  const long = "[Autora Pages] " + "word ".repeat(60);
  const line = askLine(long);
  assert.ok(line.length <= 110 && line.endsWith("…"), line);
});

test("a reply shows its first sentence, without its formatting", () => {
  assert.equal(replyLine("**Done.** I changed Friday to Monday in the second line.\n\n- one\n- two"), "Done. I changed Friday to Monday in the second line.");
  assert.equal(replyLine(""), "");
});

console.log(`doc-bubbles: ${passed} passed`);
