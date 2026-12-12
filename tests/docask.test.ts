/**
 * A message from a document's own menu (server/docask.ts): the picked words are read back whole, with the words either side, and
 * the agent is told to change only them, quickly; with nothing picked, the whole document is the subject (Brian, 2026-12-12).
 *
 *   npx tsx tests/docask.test.ts
 */
import assert from "node:assert/strict";
import { docAskNote, parseDocAsk } from "../server/docask";
import { askLine } from "../src/lib/docBubbles";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const picked = "the launch moves to Friday, and the venue stays the same as last year's with the same caterer, " +
  "the same stage and the same running order, which everyone agreed in the spring meeting, " +
  "and the tickets already sold stay good for the new day, so nobody has to buy again or ask for their money back, " +
  "and the doors open an hour earlier than the old day so the crowd can settle before the first talk";
const message = `[Autora Pages: the launch moves to Friday] make it shorter\n<selection before="As agreed, " after=" until further notice.">\n${picked}\n</selection>`;

test("the picked words come back whole, past the 120 letters the menu's label keeps, with the words either side", () => {
  const ask = parseDocAsk(message)!;
  assert.equal(ask.app, "Pages");
  assert.equal(ask.instruction, "make it shorter");
  assert.equal(ask.picked, picked);
  assert.ok(ask.picked.length > 300);
  assert.equal(ask.before, "As agreed, ");
  assert.equal(ask.after, " until further notice.");
  assert.equal(ask.range, "the launch moves to Friday");
});

test("the agent is told to change those words only, where they are, and to be quick", () => {
  const note = docAskNote(parseDocAsk(message)!);
  assert.match(note, /Change those words and nothing else/);
  assert.match(note, /Leave every other word, paragraph and page/);
  assert.match(note, /just after "As agreed,/);
  assert.match(note, /just before "until further notice\."/);
  assert.match(note, /be quick/);
  assert.match(note, /track:false/);
  assert.ok(note.includes("…"), "a long pick is shown by its ends; the whole of it is in the message");
});

test("with nothing picked the message is about the whole document", () => {
  const ask = parseDocAsk("[Autora Pages] fix the spelling")!;
  assert.equal(ask.picked, "");
  assert.match(docAskNote(ask), /about the whole document/);
});

test("an older message, with a bare <selection> and no words around it, still reads", () => {
  const ask = parseDocAsk("[Autora Pages: Friday] make it Monday\n<selection>\nFriday\n</selection>")!;
  assert.equal(ask.picked, "Friday");
  assert.equal(ask.before, "");
  assert.doesNotMatch(docAskNote(ask), /just after/);
});

test("the PDF's, the sheet's and the deck's are read too; any other message is not one", () => {
  assert.equal(parseDocAsk("[Autora PDF] summarise\n<selection>\nTerms\n</selection>")!.picked, "Terms");
  assert.match(docAskNote(parseDocAsk("[Autora Sheets: A1:B3] add a total")!), /cells they picked there: A1:B3/);
  assert.match(docAskNote(parseDocAsk("[Autora Slides] tidy it")!), /about the deck/);
  assert.equal(parseDocAsk("make it Monday"), null);
  assert.equal(parseDocAsk("[Autora: the person reviewed the app preview] fix it"), null);
});

test("a phone's bubble still shows only what was typed when the pick carries the words around it", () => {
  assert.equal(askLine(message), "make it shorter");
});

console.log(`\n${passed} passed`);
