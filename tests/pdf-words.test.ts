/**
 * What the PDF editor says, against its real catalogue of strings (spectra-editor/src/autora/in-words.ts): sentence case, one spelling, panes
 * called as the menu entry that opens them, and nothing about a desktop program.
 *
 *   npx tsx tests/pdf-words.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { inWords, OUR_KEYS } from "../spectra-editor/src/autora/in-words";
import { TOOLS } from "../spectra-editor/src/autora/piece-menu";

let passed = 0;
const test = (name: string, body: () => void) => { body(); passed += 1; console.log(`  ok  ${name}`); };

test("labels are in sentence case; names, keys and whole sentences are left", () => {
  assert.equal(inWords("x", "Remove Hidden Information"), "Remove hidden information");
  assert.equal(inWords("x", "Save As…"), "Save as…");
  assert.equal(inWords("x", "Create PDF from Web Page"), "Create PDF from web page");
  assert.equal(inWords("x", "Hide the properties bar (Ctrl+E)"), "Hide the properties bar (Ctrl+E)");
  assert.equal(inWords("x", "Press Apply. Then Save."), "Press Apply. Then Save.");
});

test("one spelling, and what stands in braces is not a word", () => {
  assert.equal(inWords("x", "Use the color {{color}}"), "Use the colour {{color}}");
  assert.equal(inWords("x", "Top center, in gray"), "Top centre, in grey");
  assert.equal(inWords("x", "Resize, recognize and organize"), "Resize, recognise and organise");
});

const FILE = "spectra-editor/src/renderer/locales/en/chrome.json";
if (!fs.existsSync(FILE)) console.log("  skip  the editor's own words are not here (node scripts/prepare-spectra-editor.mjs)");
else {
  const theirs: Record<string, string> = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const holes = (text: string) => [...text.matchAll(/\{\{.*?\}\}/g)].map((m) => m[0]);

  test("every string Autora says differently is one the editor has, and asks for nothing the editor does not give it", () => {
    assert.deepEqual(OUR_KEYS.filter((key) => !Object.hasOwn(theirs, key)), []);
    for (const [key, text] of Object.entries(theirs)) for (const hole of holes(inWords(key, text))) assert.ok(holes(text).includes(hole), `${key}: ${hole}`);
  });

  test("a pane is called as the menu entry that opens it", () => {
    for (const [id, tool] of Object.entries(TOOLS)) {
      const key = `cmd.tools.open.${tool.opens}`;
      if (tool.opens) assert.equal(inWords(key, theirs[key]!), tool.label.replace(/…$/, ""), id);
    }
  });

  test("nothing it says calls itself a program with another name", () => {
    assert.deepEqual(Object.entries(theirs).filter(([key, text]) => /Spectra/.test(inWords(key, text))).map(([key]) => key), []);
  });
}

console.log(`\n${passed} passed`);
