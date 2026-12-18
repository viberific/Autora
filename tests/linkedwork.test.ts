/**
 * The live links besides a sheet's table (server/linkedwork.ts; the one table's live pairs, S-L2, LK-3): a photo's picture
 * in a document or on a slide of its own, and a document's words on a slide of their own. Each goes in the first time, is
 * written again when the source changes and only then (so the editor's own save starts no loop), is found again by its mark
 * whatever the editor named its parts, and Make a copy / Unlink leave it as the receiver's own or take it out (S-L8).
 *
 *   npx tsx tests/linkedwork.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { withLinkSlide, withoutJoinedSlide, hasJoinedSlide } from "../server/joinedslide";
import { hasLinkedPicture, linkedWords, pictureLinkSlide, pngSize, withLinkedPicture, withoutLinkedPicture, wordsLinkSlide, wordsOf } from "../server/linkedwork";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A PNG's signature and header, `w` by `h`, then a byte that tells two pictures apart. */
function png(w: number, h: number, tag: number): Uint8Array {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w); v.setUint32(20, h);
  b[39] = tag;
  return b;
}
const parts = (b: Buffer) => unzipSync(new Uint8Array(b));
const text = (b: Buffer, part: string) => strFromU8(parts(b)[part]!);
const x = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
function doc(words: string[]): Buffer {
  return Buffer.from(zipSync({
    "[Content_Types].xml": x('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'),
    "word/document.xml": x(`<w:document ${W}><w:body>${words.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join("")}<w:sectPr/></w:body></w:document>`),
    "word/_rels/document.xml.rels": x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'),
  }));
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
function deck(): Buffer {
  return Buffer.from(zipSync({
    "[Content_Types].xml": x('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'),
    "ppt/presentation.xml": x(`<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>'),
    "ppt/slides/slide1.xml": x(`<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sld>`),
    "ppt/slides/_rels/slide1.xml.rels": x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'),
    "ppt/slideLayouts/slideLayout1.xml": x(`<p:sldLayout ${NS}/>`),
  }));
}
const PHOTO = "autora-join:engine:photo";
const PAGES = "autora-join:engine:pages";

/** The bytes behind the first picture a part's relationships list. */
function firstMedia(b: Buffer, rels: string, base: string): Uint8Array {
  const target = /Target="([^"]*media[^"]*)"/.exec(text(b, rels))![1]!;
  return parts(b)[`${base}/${target}`.replace(/[^/]+\/\.\.\//g, "")]!;
}

test("a PNG's size is read from its header", () => {
  assert.deepEqual(pngSize(png(800, 600, 1)), { w: 800, h: 600 });
  assert.equal(pngSize(strToU8("not a picture")), null);
});

test("a photo into a document: the picture goes in at the end, related, typed and marked; the same picture changes nothing", () => {
  const out = withLinkedPicture(doc(["Hello"]), PHOTO, png(800, 400, 1))!;
  assert.ok(out && hasLinkedPicture(out, PHOTO));
  const xml = text(out, "word/document.xml");
  assert.match(xml, /<w:t>Hello<\/w:t><\/w:r><\/w:p><w:p><w:r><w:drawing>/, "after the words, before the section properties");
  assert.match(xml, /<\/w:drawing><\/w:r><\/w:p><w:sectPr\/>/);
  assert.match(xml, /wp:docPr[^>]*descr="autora-join:engine:photo"/);
  // Its shape is kept: twice as wide as it is tall, as wide as the page's text.
  assert.match(xml, /<wp:extent cx="5943600" cy="2971800"\/>/);
  assert.match(text(out, "word/_rels/document.xml.rels"), /Id="rIdAutoraLink1"[^>]*Target="media\/autora-link-[0-9a-f]+\.png"/);
  assert.match(text(out, "[Content_Types].xml"), /<Default Extension="png" ContentType="image\/png"\/>/);
  assert.deepEqual([...firstMedia(out, "word/_rels/document.xml.rels", "word")], [...png(800, 400, 1)]);
  assert.equal(withLinkedPicture(out, PHOTO, png(800, 400, 1)), null, "no change, no write: the editor's save starts no loop");
});

test("a change to the photo replaces the picture behind the mark, even where the editor renamed its part", () => {
  const first = withLinkedPicture(doc(["Hello"]), PHOTO, png(800, 400, 1))!;
  // The editor saved it with its own names: the picture is image1.png under rId9.
  const files = parts(first);
  const media = Object.keys(files).find((k) => k.startsWith("word/media/"))!;
  files["word/media/image1.png"] = files[media]!; delete files[media];
  files["word/_rels/document.xml.rels"] = strToU8(strFromU8(files["word/_rels/document.xml.rels"]!).replace(/Id="rIdAutoraLink1"/, 'Id="rId9"').replace(/media\/autora-link-[0-9a-f]+\.png/, "media/image1.png"));
  files["word/document.xml"] = strToU8(strFromU8(files["word/document.xml"]!).replace(/r:embed="rIdAutoraLink1"/, 'r:embed="rId9"'));
  const saved = Buffer.from(zipSync(files));
  assert.equal(withLinkedPicture(saved, PHOTO, png(800, 400, 1)), null, "found again by its mark");
  const next = withLinkedPicture(saved, PHOTO, png(400, 400, 2))!;
  assert.deepEqual([...parts(next)["word/media/image1.png"]!], [...png(400, 400, 2)], "the same part, the new picture");
  assert.equal((text(next, "word/document.xml").match(/<w:drawing>/g) ?? []).length, 1, "still one picture");
  assert.match(text(next, "word/document.xml"), /<wp:extent cx="5943600" cy="5943600"\/>/, "its new shape");
});

test("Make a copy leaves the picture as the document's own; Unlink takes its paragraph out (S-L8)", () => {
  const linked = withLinkedPicture(doc(["Hello"]), PHOTO, png(800, 400, 1))!;
  const copy = withoutLinkedPicture(linked, PHOTO, "copy")!;
  assert.equal(hasLinkedPicture(copy, PHOTO), false);
  assert.match(text(copy, "word/document.xml"), /<w:drawing>/, "the picture stays");
  const gone = withoutLinkedPicture(linked, PHOTO, "unlink")!;
  assert.doesNotMatch(text(gone, "word/document.xml"), /<w:drawing>/);
  assert.match(text(gone, "word/document.xml"), /<w:t>Hello<\/w:t><\/w:r><\/w:p><w:sectPr\/>/, "the words stay as they were");
  assert.equal(withoutLinkedPicture(doc(["Hello"]), PHOTO, "unlink"), null, "nothing to take out");
});

const pictureSlide = (data: Uint8Array) => ({
  caption: "From Autora Photo",
  shapes: () => `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Linked picture" descr="${PHOTO}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr/></p:pic>`,
  same: (slide: string, picture: (rid: string) => Uint8Array | null) => slide.includes(`descr="${PHOTO}"`) && Buffer.from(picture("rId2") ?? []).equals(Buffer.from(data)),
  media: { name: "autora-link-test.png", data },
});

test("a photo into a deck: a slide of its own at the end with the picture, rewritten only when the picture changes", () => {
  const out = withLinkSlide(deck(), PHOTO, pictureSlide(png(800, 400, 1)))!;
  assert.ok(out && hasJoinedSlide(out, PHOTO));
  assert.match(text(out, "ppt/presentation.xml"), /<p:sldId id="257" r:id="rId3"\/>/);
  assert.match(text(out, "ppt/slides/_rels/slide2.xml.rels"), /Id="rId2"[^>]*image"[^>]*Target="\.\.\/media\/autora-link-test\.png"/);
  assert.match(text(out, "[Content_Types].xml"), /<Default Extension="png"/);
  assert.deepEqual([...firstMedia(out, "ppt/slides/_rels/slide2.xml.rels", "ppt/slides")], [...png(800, 400, 1)]);
  assert.equal(withLinkSlide(out, PHOTO, pictureSlide(png(800, 400, 1))), null, "the same picture changes nothing");
  const next = withLinkSlide(out, PHOTO, pictureSlide(png(800, 400, 2)))!;
  assert.equal(Object.keys(parts(next)).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length, 2, "the same slide, not another");
  assert.deepEqual([...firstMedia(next, "ppt/slides/_rels/slide2.xml.rels", "ppt/slides")], [...png(800, 400, 2)]);
  assert.match(text(next, "ppt/slides/_rels/slide2.xml.rels"), /slideLayout1\.xml/, "its layout kept");
  const gone = withoutJoinedSlide(next, PHOTO, "unlink")!;
  assert.equal(hasJoinedSlide(gone, PHOTO), false);
  assert.doesNotMatch(text(gone, "ppt/presentation.xml"), /rId3/);
});

test("a document's words onto a slide: its first paragraphs, the rest said to be there, rewritten only when they change", () => {
  const words = wordsOf(doc(["Plan", "", "We ship on Friday.", ...Array.from({ length: 14 }, (_, i) => `Point ${i + 1}`)]))!;
  assert.equal(words.lines[0], "Plan", "the empty paragraph is left out");
  assert.equal(words.lines.length, 12);
  assert.equal(words.clipped, true);
  const slide = (lines: string[]) => ({
    caption: "From plan",
    shapes: () => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Linked words" descr="${PAGES}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${lines.map((t) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`,
    same: (xml: string) => JSON.stringify(linkedWords(xml, PAGES)) === JSON.stringify(lines),
  });
  const out = withLinkSlide(deck(), PAGES, slide(["Plan", "We ship on Friday."]))!;
  assert.deepEqual(linkedWords(text(out, "ppt/slides/slide2.xml"), PAGES), ["Plan", "We ship on Friday."]);
  assert.equal(withLinkSlide(out, PAGES, slide(["Plan", "We ship on Friday."])), null);
  const next = withLinkSlide(out, PAGES, slide(["Plan", "We ship on Monday."]))!;
  assert.deepEqual(linkedWords(text(next, "ppt/slides/slide2.xml"), PAGES), ["Plan", "We ship on Monday."]);
  // Make a copy: an ordinary slide, its words kept.
  const copy = withoutJoinedSlide(next, PAGES, "copy")!;
  assert.equal(hasJoinedSlide(copy, PAGES), false);
  assert.match(text(copy, "ppt/slides/slide2.xml"), /We ship on Monday\./);
});

test("the slides the links really make: the picture fitted under the caption, the words with a line for the rest", () => {
  const pic = withLinkSlide(deck(), PHOTO, pictureLinkSlide(PHOTO, png(800, 400, 1)))!;
  const slide = text(pic, "ppt/slides/slide2.xml");
  assert.match(slide, /<p:pic>[\s\S]*descr="autora-join:engine:photo"[\s\S]*r:embed="rId2"/);
  assert.match(slide, /<a:t>From Autora Photo<\/a:t>/);
  assert.equal(withLinkSlide(pic, PHOTO, pictureLinkSlide(PHOTO, png(800, 400, 1))), null, "its own picture is recognised as the same");
  const words = wordsOf(doc(["Plan", ...Array.from({ length: 14 }, (_, i) => `Point ${i + 1}`)]))!;
  const out = withLinkSlide(deck(), PAGES, wordsLinkSlide(PAGES, "plan", words))!;
  const said = linkedWords(text(out, "ppt/slides/slide2.xml"), PAGES)!;
  assert.equal(said[0], "Plan");
  assert.equal(said.at(-1), "… more in plan");
  assert.equal(said.length, 13);
  assert.equal(withLinkSlide(out, PAGES, wordsLinkSlide(PAGES, "plan", words)), null, "the same words change nothing");
});

console.log(`\n${passed} passed`);
