/**
 * What a misspelt word in a document was meant to be (server/spell.ts), for the top of the Documents menu (P2-C1).
 *
 *   npx tsx tests/spell.test.ts
 */
import assert from "node:assert/strict";
import { suggestions } from "../server/spell";

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

test("the word that was meant comes first", () => {
  for (const [typed, meant] of [["teh", "the"], ["recieve", "receive"], ["tommorow", "tomorrow"], ["seperate", "separate"], ["definately", "definitely"], ["Wich", "Which"]] as const) {
    assert.equal(suggestions(typed, "we will go there on Monday")[0], meant, `${typed}: ${suggestions(typed).join(", ")}`);
  }
});
test("nothing for a word that is right, in British or American English, for initials, or with digits", () => {
  for (const w of ["colour", "color", "organise", "don’t", "NHS", "xlsxq7", "ok"]) assert.deepEqual(suggestions(w), [], w);
});
test("nothing in another language", () => {
  assert.deepEqual(suggestions("aujourdhui", "nous sommes arrivés dans une petite ville près de la mer"), []);
});

console.log(`\n${passed} passed`);
