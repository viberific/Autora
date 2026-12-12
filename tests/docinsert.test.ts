/**
 * Insert (server/docinsert.ts; Brian's answer 5): a document dropped on the open one goes in at its end, keeping its words
 * and run formatting, before the open document's own section settings; what hangs on the dropped file's own parts
 * (pictures, list numbering, comments) is left behind, and a link keeps its words.
 *
 *   npx tsx tests/docinsert.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { insertDocx } from "../server/docinsert";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const docx = (body: string) => Buffer.from(zipSync({
  "[Content_Types].xml": strToU8("<Types/>"),
  "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
}));
const para = (t: string) => `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${t}</w:t></w:r></w:p>`;
const SECT = `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>`;
const bodyOf = (b: Buffer) => strFromU8(unzipSync(new Uint8Array(b))["word/document.xml"]!);

test("the dropped document's paragraphs go in at the end, before the open one's section settings", () => {
  const out = insertDocx(docx(`${para("Open")}${SECT}`), docx(`${para("Dropped")}<w:sectPr><w:pgSz w:w="1"/></w:sectPr>`));
  assert.ok(out);
  const xml = bodyOf(out!);
  assert.ok(xml.indexOf("Open") < xml.indexOf("Dropped"));
  assert.ok(xml.indexOf("Dropped") < xml.indexOf("<w:sectPr"), "before the section settings");
  assert.equal((xml.match(/<w:sectPr/g) ?? []).length, 1, "the dropped file's section settings are not brought");
  assert.ok(xml.includes("<w:b/>"), "run formatting is kept");
  assert.ok(unzipSync(new Uint8Array(out!))["[Content_Types].xml"], "the open document's other parts are kept");
});

test("pictures, numbering and comments are left behind; a link keeps its words", () => {
  const dropped = `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>Item</w:t></w:r></w:p>` +
    `<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r><w:hyperlink r:id="rId9"><w:r><w:t>Site</w:t></w:r></w:hyperlink></w:p>`;
  const xml = bodyOf(insertDocx(docx(para("Open")), docx(dropped))!);
  assert.ok(xml.includes("Item") && xml.includes("Site"));
  assert.ok(!/<w:numPr|<w:drawing|<w:hyperlink/.test(xml));
});

test("nothing to put in, or a file that is not a document, gives null", () => {
  assert.equal(insertDocx(docx(para("Open")), docx(SECT)), null);
  assert.equal(insertDocx(docx(para("Open")), Buffer.from("not a zip")), null);
  assert.equal(insertDocx(Buffer.from("not a zip"), docx(para("x"))), null);
});

console.log(`docinsert: ${passed} passed`);
