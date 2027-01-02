/**
 * A picture from Autora Photo linked into a PDF (server/linkedpdf.ts; the one table's live pair, S-L2, LK-3): it goes on a
 * page of its own at the end, the size of the first page, is made again in its place when the picture changes and only
 * then, and Make a copy / Unlink leave the page as the PDF's own or take it out (S-L8).
 *
 *   npx tsx tests/linkedpdf.test.ts
 */
import assert from "node:assert/strict";
import { PDFArray, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { hasLinkedPage, withLinkedPage, withoutLinkedPage } from "../server/linkedpdf";
import { pngFixture } from "./png-fixture";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const MARK = "autora-join:engine:photo";
async function pdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}
const pagesOf = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages();
const markOf = (p: { node: { get: (n: PDFName) => unknown } }) => {
  const v = p.node.get(PDFName.of("AutoraLink"));
  return v instanceof PDFString ? v.decodeText() : null;
};

await test("the picture goes on a page of its own at the end, the first page's size, marked; the same picture changes nothing", async () => {
  const out = (await withLinkedPage(await pdf(2), MARK, pngFixture(40, 20), "From Autora Photo"))!;
  assert.ok(out);
  const pages = await pagesOf(out);
  assert.equal(pages.length, 3);
  assert.deepEqual(pages[2]!.getSize(), { width: 595, height: 842 });
  assert.equal(markOf(pages[2]!), MARK);
  assert.equal(await hasLinkedPage(out, MARK), true);
  assert.equal(await withLinkedPage(out, MARK, pngFixture(40, 20), "From Autora Photo"), null, "no change, no write: the editor's save starts no loop");
});

await test("a new picture makes the same page again, in its place, not a second page", async () => {
  const one = (await withLinkedPage(await pdf(1), MARK, pngFixture(40, 20), "From Autora Photo"))!;
  // A page added after it by the person stays after it.
  const doc = await PDFDocument.load(one);
  doc.addPage([595, 842]);
  const two = Buffer.from(await doc.save());
  const next = (await withLinkedPage(two, MARK, pngFixture(20, 40), "From Autora Photo"))!;
  const pages = await pagesOf(next);
  assert.equal(pages.length, 3, "still three pages");
  assert.equal(markOf(pages[1]!), MARK, "in its place");
  assert.equal(markOf(pages[2]!), null);
});

await test("notes put on the page stay when the photo changes, and its size and what points at it (P2-B10)", async () => {
  const one = (await withLinkedPage(await pdf(1), MARK, pngFixture(40, 20), "Lake"))!;
  const doc = await PDFDocument.load(one);
  const page = doc.getPage(1);
  const note = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: PDFString.of("Crop this") }));
  page.node.set(PDFName.of("Annots"), doc.context.obj([note]));
  const ref = page.ref.toString();
  const next = (await withLinkedPage(Buffer.from(await doc.save()), MARK, pngFixture(20, 40), "Lake"))!;
  const after = (await PDFDocument.load(next)).getPage(1);
  assert.equal(after.ref.toString(), ref, "the same page");
  const annots = after.node.lookup(PDFName.of("Annots"), PDFArray);
  assert.equal(annots.size(), 1, "the note is there");
  assert.equal(after.node.Resources()!.lookup(PDFName.of("XObject"))!.toString().match(/Image/g)?.length, 1, "one picture, not one over the other");
});

await test("a photo renamed is captioned anew; one page, the same picture (P2-B11)", async () => {
  const one = (await withLinkedPage(await pdf(1), MARK, pngFixture(40, 20), "Lake"))!;
  assert.equal(await withLinkedPage(one, MARK, pngFixture(40, 20), "Lake"), null);
  const two = (await withLinkedPage(one, MARK, pngFixture(40, 20), "Ólafur's lake"))!;
  assert.ok(two, "the page is drawn again");
  assert.equal((await pagesOf(two)).length, 2);
  assert.equal(await withLinkedPage(two, MARK, pngFixture(40, 20), "Ólafur's lake"), null);
});

await test("Make a copy leaves the page as the PDF's own; Unlink takes it out; a PDF without it has nothing to change (S-L8)", async () => {
  const linked = (await withLinkedPage(await pdf(1), MARK, pngFixture(40, 20), "From Autora Photo"))!;
  const copy = (await withoutLinkedPage(linked, MARK, "copy"))!;
  assert.equal(await hasLinkedPage(copy, MARK), false);
  assert.equal((await pagesOf(copy)).length, 2, "the page stays");
  const gone = (await withoutLinkedPage(linked, MARK, "unlink"))!;
  assert.equal((await pagesOf(gone)).length, 1);
  assert.equal(await withoutLinkedPage(await pdf(1), MARK, "unlink"), null);
  assert.equal(await withLinkedPage(Buffer.from("not a pdf"), MARK, pngFixture(4, 4), "x"), null, "what is not a PDF is left alone");
});

console.log(`\n${passed} passed`);
