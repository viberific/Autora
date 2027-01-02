/**
 * A sheet joined into a deck (server/joinedslide.ts, server/officejoin.ts; the one table's live pair, S-L2): the sheet's
 * table goes on a slide of its own at the end the first time, is rewritten in place when the sheet changes and only then,
 * and Make a copy / Unlink leave an ordinary slide or take it out.
 *
 *   npx tsx tests/joinedslide.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { hasJoinedSlide, joinedSlideTouched, slideTableWords, withJoinedSlide, withoutJoinedSlide } from "../server/joinedslide";

function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
/** A deck as the Office tools make a blank one: one empty slide on one layout. */
function deck(): Buffer {
  const x = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
  return Buffer.from(zipSync({
    "[Content_Types].xml": x('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>'),
    "ppt/presentation.xml": x(`<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>'),
    "ppt/slides/slide1.xml": x(`<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sld>`),
    "ppt/slides/_rels/slide1.xml.rels": x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'),
    "ppt/slideLayouts/slideLayout1.xml": x(`<p:sldLayout ${NS}/>`),
  }));
}
const MARK = "autora-join:engine:sheets";
const table = (rows: string[][]) => ({ sheet: "Sheet1", rows, clipped: false });
const parts = (b: Buffer) => unzipSync(new Uint8Array(b));
const text = (b: Buffer, part: string) => strFromU8(parts(b)[part]!);

test("the first time, the table goes on a new slide at the end, listed, related and typed as a slide", () => {
  const out = withJoinedSlide(deck(), table([["Item", "Cost"], ["Paper", "12"]]), MARK, "From budget")!;
  assert.ok(out, "the deck changed");
  const files = parts(out);
  assert.ok(files["ppt/slides/slide2.xml"], "slide 2 is there");
  assert.match(text(out, "ppt/presentation.xml"), /<p:sldId id="256" r:id="rId2"\/><p:sldId id="257" r:id="rId3"\/>/);
  assert.match(text(out, "ppt/_rels/presentation.xml.rels"), /Id="rId3"[^>]*Target="slides\/slide2\.xml"/);
  assert.match(text(out, "[Content_Types].xml"), /PartName="\/ppt\/slides\/slide2\.xml"/);
  assert.match(text(out, "ppt/slides/_rels/slide2.xml.rels"), /slideLayout1\.xml/);
  const slide = text(out, "ppt/slides/slide2.xml");
  assert.deepEqual(slideTableWords(slide), [["Item", "Cost"], ["Paper", "12"]]);
  assert.match(slide, /From budget/);
  assert.equal(hasJoinedSlide(out, MARK), true);
  assert.equal(hasJoinedSlide(deck(), MARK), false);
});

test("a change to the sheet rewrites the table in place; the same words change nothing (no loop with the editor's save)", () => {
  const one = withJoinedSlide(deck(), table([["Item", "Cost"], ["Paper", "12"]]), MARK, "From budget")!;
  assert.equal(withJoinedSlide(one, table([["Item", "Cost"], ["Paper", "12"]]), MARK, "From budget"), null);
  const two = withJoinedSlide(one, table([["Item", "Cost"], ["Paper", "15"], ["Ink & toner", "30"]]), MARK, "From budget")!;
  assert.ok(two);
  assert.equal(Object.keys(parts(two)).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).length, 2, "no third slide");
  assert.deepEqual(slideTableWords(text(two, "ppt/slides/slide2.xml")), [["Item", "Cost"], ["Paper", "15"], ["Ink & toner", "30"]]);
});

test("the caption follows the sheet's new name, until the person writes their own (P2-B11)", () => {
  const rows = table([["Item"], ["Paper"]]);
  const one = withJoinedSlide(deck(), rows, MARK, "budget")!;
  const two = withJoinedSlide(one, rows, MARK, "Costs & more")!;
  assert.match(text(two, "ppt/slides/slide2.xml"), /<a:t>Costs &amp; more<\/a:t>/);
  assert.equal(withJoinedSlide(two, rows, MARK, "Costs & more"), null);
  const files = parts(two);
  files["ppt/slides/slide2.xml"] = strToU8(text(two, "ppt/slides/slide2.xml").replace("<a:t>Costs &amp; more</a:t>", "<a:t>What it takes</a:t>"));
  const own = Buffer.from(zipSync(files));
  assert.equal(withJoinedSlide(own, rows, MARK, "Spending"), null, "the person's own title stays");
  assert.doesNotMatch(text(withoutJoinedSlide(two, MARK, "copy")!, "ppt/slides/slide2.xml"), /Linked from/);
});

test("Make a copy leaves an ordinary slide with the table; Unlink takes the slide out of the deck (S-L8)", () => {
  const one = withJoinedSlide(deck(), table([["A"], ["1"]]), MARK, "From s")!;
  const copy = withoutJoinedSlide(one, MARK, "copy")!;
  assert.equal(hasJoinedSlide(copy, MARK), false, "no longer the link's");
  assert.deepEqual(slideTableWords(text(copy, "ppt/slides/slide2.xml")), [["A"], ["1"]], "the table stays as it was");
  const gone = withoutJoinedSlide(one, MARK, "unlink")!;
  assert.equal(parts(gone)["ppt/slides/slide2.xml"], undefined);
  assert.doesNotMatch(text(gone, "ppt/presentation.xml"), /rId3/);
  assert.doesNotMatch(text(gone, "ppt/_rels/presentation.xml.rels"), /slide2\.xml/);
  assert.doesNotMatch(text(gone, "[Content_Types].xml"), /slide2\.xml/);
  assert.equal(withoutJoinedSlide(deck(), MARK, "unlink"), null, "nothing to take out");
});

test("an edit that changes the linked slide's table, or takes the slide out, is seen; one elsewhere in the deck is not (S-L3)", () => {
  const one = withJoinedSlide(deck(), table([["A"], ["1"]]), MARK, "From s")!;
  const changed = withJoinedSlide(one, table([["A"], ["2"]]), MARK, "From s")!;
  assert.deepEqual(joinedSlideTouched(one, changed), [MARK]);
  assert.deepEqual(joinedSlideTouched(one, withoutJoinedSlide(one, MARK, "unlink")!), [MARK]);
  const files = parts(one);
  files["ppt/slides/slide1.xml"] = strToU8(strFromU8(files["ppt/slides/slide1.xml"]!).replace("</p:spTree>", "<p:sp/></p:spTree>"));
  assert.deepEqual(joinedSlideTouched(one, Buffer.from(zipSync(files))), []);
});
