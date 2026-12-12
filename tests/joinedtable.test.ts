/**
 * A table joined from Sheets is read-only in the document (server/joinedtable.ts; docs/PANACEA-SPEC.md, S-L3, S-L11):
 * an edit that changes its words or takes it out is told apart from one that leaves it alone.
 *
 *   npx tsx tests/joinedtable.test.ts
 */
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { joinedTouched, joinedWords } from "../server/joinedtable";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const MARK = "autora-join:engine:sheets";
const table = (cell: string) =>
  `<w:tbl><w:tblPr><w:tblDescription w:val="${MARK}"/></w:tblPr><w:tr><w:tc><w:p><w:r><w:t>${cell}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
const docx = (intro: string, body: string) =>
  Buffer.from(zipSync({ "word/document.xml": strToU8(`<w:document><w:body><w:p><w:r><w:t>${intro}</w:t></w:r></w:p>${body}<w:p/></w:body></w:document>`) }));

test("a joined table is read by its mark, as its cells' words", () => {
  assert.equal(joinedWords(docx("Intro", table("5"))).get(MARK), JSON.stringify([["5"]]));
  assert.equal(joinedWords(docx("Intro", "")).size, 0);
  assert.equal(joinedWords(Buffer.from("not a document")).size, 0);
});

test("an edit elsewhere in the document leaves the joined table alone", () => {
  assert.deepEqual(joinedTouched(docx("Intro", table("5")), docx("Hello", table("5"))), []);
});

test("an edit that changes the joined table's words, or takes the table out, touches it", () => {
  assert.deepEqual(joinedTouched(docx("Intro", table("5")), docx("Intro", table("6"))), [MARK]);
  assert.deepEqual(joinedTouched(docx("Intro", table("5")), docx("Intro", "")), [MARK]);
});

console.log(`joinedtable: ${passed} passed`);
