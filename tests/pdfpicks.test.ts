/**
 * What the PDF editor may ask a file for, and what it is answered with (src/lib/pdfPicks.ts).
 *
 *   npx tsx tests/pdfpicks.test.ts
 */
import assert from "node:assert/strict";
import { asPages, pdfPick, pickAccept, pickAnswer, pickFits } from "../src/lib/pdfPicks";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

test("a command that asks for no file asks the person nothing", () => {
  assert.equal(pdfPick("send_to_engine"), null);
  assert.equal(pdfPick("constructor"), null, "nor does a name every object has");
});

test("each takes what the editor's own dialog took, whatever case the ending is in, and tells the device the same", () => {
  const picture = pdfPick("pick_image_file")!;
  assert.ok(pickFits(picture, "Seal.PNG"));
  assert.ok(!pickFits(picture, "seal.svg"), "an SVG only where the editor can take one");
  assert.ok(pickFits(pdfPick("pick_image_file", { includeSvg: true })!, "seal.svg"));
  assert.equal(pickAccept(pdfPick("pick_certificate_file")!), ".pfx,.p12");
  assert.ok(pickFits(pdfPick("pick_any_file")!, "anything"));
  assert.equal(pickAccept(pdfPick("pick_any_file")!), undefined);
});

test("where the editor wants PDFs, a Word file, a sheet and a deck may be picked too, and are asked for as their pages; what nothing here can turn into pages is not offered", () => {
  for (const command of ["open_files_dialog", "pick_create_pdf_sources"]) {
    const pick = pdfPick(command)!;
    for (const name of ["a.pdf", "b.docx", "c.xlsx", "d.pptx"]) assert.ok(pickFits(pick, name), `${command}: ${name}`);
    for (const name of ["a.odt", "b.doc", "c.rtf", "d.html"]) assert.ok(!pickFits(pick, name), `${command}: ${name}`);
    assert.deepEqual(["a.pdf", "b.docx", "C.XLSX", "d.png"].map((name) => asPages(pick, name)), [false, true, true, false]);
  }
  assert.ok(pickFits(pdfPick("pick_create_pdf_sources")!, "photo.jpg"));
  assert.ok(!asPages(pdfPick("pick_any_file")!, "b.docx"), "attached to a PDF, a Word file stays one");
  assert.ok(!pickFits(pdfPick("pick_watermark_pdf")!, "b.docx"));
});

test("nothing picked is answered in the editor's own words for each: null for one file, none of several, null for the dictionaries", () => {
  assert.equal(pickAnswer(pdfPick("pick_watermark_pdf")!, []), null);
  assert.deepEqual(pickAnswer(pdfPick("open_files_dialog")!, []), []);
  assert.equal(pickAnswer(pdfPick("pick_dictionary_files")!, []), null);
  assert.equal(pickAnswer(pdfPick("pick_watermark_pdf")!, ["/a.pdf"]), "/a.pdf");
  assert.deepEqual(pickAnswer(pdfPick("open_files_dialog")!, ["/a.pdf", "/b.pdf"]), ["/a.pdf", "/b.pdf"]);
});

console.log(`\n${passed} passed`);
