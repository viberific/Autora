/**
 * What the person does to linked content's look in the piece that shows it is theirs, and stays when the source changes (server/keeplook.ts;
 * docs/PANACEA-SPEC.md S-L2, S-L3): a table keeps its place, its widths and its rows' colours, a picture its size and place, a slide its
 * title and whatever else was put on it. Only the words and the picture are the source's.
 *
 *   npx tsx tests/keeplook.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { looksFrom } from "../server/keeplook";
import { withJoinedSlide, withLinkSlide, slideTableWords } from "../server/joinedslide";
import { withJoinedTable } from "../server/officejoin";
import { tableWords } from "../server/joinedtable";
import { linkedWords, pictureLinkSlide, withLinkedPicture, wordsLinkSlide, wordsOf } from "../server/linkedwork";
import { deck, doc, docXml, png } from "./linkfiles";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const parts = (b: Buffer) => unzipSync(new Uint8Array(b));
const text = (b: Buffer, part: string) => strFromU8(parts(b)[part]!);
/** The file as the person left it: one of its parts changed by hand. */
function edited(b: Buffer, part: string, change: (xml: string) => string): Buffer {
  const files = parts(b), was = strFromU8(files[part]!), now = change(was);
  assert.notEqual(now, was, "the edit took");
  files[part] = strToU8(now);
  return Buffer.from(zipSync(files));
}
/** The document as a Word in another language saves it: numbers for the styles' ids, their names in the styles part. */
function withStyles(b: Buffer, names: Record<string, string>): Buffer {
  const files = parts(b), ids = Object.keys(names);
  files[DOC] = strToU8(ids.reduce((x, id, n) => x.replaceAll(`w:val="${id}"`, `w:val="${n + 1}"`), strFromU8(files[DOC]!)));
  files["word/styles.xml"] = strToU8(`<w:styles>${ids.map((id, n) => `<w:style w:type="paragraph" w:styleId="${n + 1}"><w:name w:val="${names[id]}"/></w:style>`).join("")}</w:styles>`);
  return Buffer.from(zipSync(files));
}
const SHEET = "autora-join:engine:sheets", PHOTO = "autora-join:engine:photo", PAGES = "autora-join:engine:pages";
const table = (rows: string[][]) => ({ sheet: "Costs", rows, clipped: false });
const COSTS = [["Item", "Cost"], ["Paper", "12"], ["Ink", "30"], ["Total", "42"]];
const SLIDE = "ppt/slides/slide2.xml", DOC = "word/document.xml";

test("a row put in, taken out or changed: every other row keeps its own look, and the new one takes its neighbour's, never the heading's", () => {
  assert.deepEqual(looksFrom(["Item", "Paper", "Ink", "Total"], ["Item", "Paper", "Glue", "Ink", "Total"]), [0, 1, 1, 2, 3]);
  assert.deepEqual(looksFrom(["Item", "Paper", "Ink", "Total"], ["Item", "Ink", "Total"]), [0, 2, 3]);
  assert.deepEqual(looksFrom(["Item", "Paper", "Ink"], ["Item", "Card", "Ink"]), [0, 1, 2], "a word changed in place");
  assert.deepEqual(looksFrom(["Item", "Paper"], ["Item", "Glue", "Paper"]), [0, 1, 1]);
  assert.deepEqual(looksFrom(["Item"], ["Item", "Glue"]), [0, 0], "nothing else to go by");
});

test("a table on a slide stays where it was put, with its widths, its style and its rows' colours, and the slide keeps its own title", () => {
  let one = withJoinedSlide(deck(), table(COSTS), SHEET, "budget")!;
  one = edited(one, SLIDE, (x) => x.replace("<a:t>budget</a:t>", "<a:t>What it costs</a:t>")
    .replace(/(<p:graphicFrame>[\s\S]*?<p:xfrm>)<a:off [^>]*\/><a:ext cx="\d+"/, '$1<a:off x="5000000" y="2000000"/><a:ext cx="4000000"')
    .replace(/<a:gridCol w="\d+"\/><a:gridCol w="\d+"\/>/, '<a:gridCol w="3000000"/><a:gridCol w="1000000"/>')
    .replace(/(<a:t>Total<\/a:t><\/a:r><\/a:p><\/a:txBody>)<a:tcPr\/>/, '$1<a:tcPr><a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill></a:tcPr>')
    .replace(/<a:rPr [^>]*\/>(<a:t>42<\/a:t>)/, '<a:rPr lang="en-US" sz="1800" b="1"/>$1')
    .replace("</p:spTree>", '<p:sp><p:nvSpPr><p:cNvPr id="9" name="A note"/></p:nvSpPr></p:sp></p:spTree>'));
  const next = text(withJoinedSlide(one, table([COSTS[0]!, COSTS[1]!, ["Glue", "5"], COSTS[2]!, ["Total", "47"]]), SHEET, "budget")!, SLIDE);
  assert.deepEqual(slideTableWords(next), [["Item", "Cost"], ["Paper", "12"], ["Glue", "5"], ["Ink", "30"], ["Total", "47"]]);
  assert.match(next, /What it costs/); assert.match(next, /name="A note"/);
  assert.match(next, /<a:off x="5000000" y="2000000"\/><a:ext cx="4000000" cy="1524000"\/>/, "its place and width; as tall as its five rows");
  assert.match(next, /<a:gridCol w="3000000"\/><a:gridCol w="1000000"\/>/);
  assert.match(next, /<a:t>Total<\/a:t><\/a:r><\/a:p><\/a:txBody><a:tcPr><a:solidFill><a:srgbClr val="FFCC00"\/>/, "the total's colour went with the total");
  assert.match(next, /<a:rPr lang="en-US" sz="1800" b="1"\/><a:t>47<\/a:t>/, "and its larger figures");
  assert.equal((next.match(/FFCC00/g) ?? []).length, 1);
});

test("numbers are set to the right the first time, under a heading that is too; dates and words are not", () => {
  const rows = [["Day", "Boats", "Full", "Price", "Note"], ["1 May 2026", "1,234", "13%", "$1,200.50", "7 late"], ["2 May 2026", "", "90%", "-$3.00", "12"]];
  const slide = text(withJoinedSlide(deck(), table(rows), SHEET, "s")!, SLIDE), right = (w: string) => slide.includes(`<a:pPr algn="r"/><a:r><a:rPr lang="en-US" sz="1200"${rows[0]!.includes(w) ? ' b="1"' : ""} dirty="0"/><a:t>${w}<`);
  assert.deepEqual(["Day", "Boats", "Full", "Price", "Note", "1 May 2026", "1,234", "-$3.00", "12"].map(right), [false, true, true, true, false, false, true, true, false]);
  assert.match(text(withJoinedTable(doc(["x"]), table(rows), SHEET, "s")!, DOC), /<w:jc w:val="right"\/><\/w:pPr><w:r><w:t xml:space="preserve">1,234</);
});

test("a column more in the sheet: the table on the slide keeps its width and shares it", () => {
  const one = withJoinedSlide(deck(), table([["A", "B"], ["1", "2"]]), SHEET, "s")!;
  const before = /<a:ext cx="(\d+)" cy="\d+"\/><\/p:xfrm><a:graphic>/.exec(text(one, SLIDE))![1];
  const next = text(withJoinedSlide(one, table([["A", "B", "C"], ["1", "2", "3"]]), SHEET, "s")!, SLIDE);
  assert.deepEqual(slideTableWords(next), [["A", "B", "C"], ["1", "2", "3"]]);
  const cols = [...next.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(cols.length, 3);
  assert.ok(Math.abs(cols.reduce((n, w) => n + w, 0) - Number(before)) < 4);
});

test("a table in a document keeps its borders, widths, alignment and coloured rows; an empty cell filled in reads like its row", () => {
  let one = withJoinedTable(doc(["Costs"]), table([["Item", "Cost"], ["Paper", ""], ["Ink", "30"]]), SHEET, "budget")!;
  one = edited(one, DOC, (x) => x.replace(/w:val="single" w:sz="4"/g, 'w:val="double" w:sz="12"').replace(/<w:gridCol w:w="\d+"\/><w:gridCol w:w="\d+"\/>/, '<w:gridCol w:w="7000"/><w:gridCol w:w="2360"/>')
    .replace(/<w:pPr>(?:(?!<w:p>).)*?<\/w:pPr><w:r>(<w:t xml:space="preserve">Paper<)/, '<w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/></w:rPr>$1'));
  const next = text(withJoinedTable(one, table([["Item", "Cost"], ["Paper & card", "12"], ["Ink", "31"], ["Glue", "5"]]), SHEET, "budget")!, DOC);
  assert.deepEqual(tableWords(next), [["Item", "Cost"], ["Paper & card", "12"], ["Ink", "31"], ["Glue", "5"]]);
  assert.match(next, /w:val="double" w:sz="12"/); assert.match(next, /<w:gridCol w:w="7000"\/><w:gridCol w:w="2360"\/>/);
  assert.match(next, /<w:p><w:pPr><w:jc w:val="center"\/><\/w:pPr><w:r><w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">Paper &amp; card</);
  assert.match(next, /<w:r><w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">12</, "the cell that was empty");
  assert.equal(withJoinedTable(Buffer.from(zipSync(parts(withJoinedTable(one, table([["A"]]), SHEET, "b")!))), table([["A"]]), SHEET, "b"), null, "written once, then nothing to do");
});

test("a table whose cells were merged there is written afresh, in the place it was given", () => {
  const one = edited(withJoinedSlide(deck(), table(COSTS), SHEET, "budget")!, SLIDE, (x) => x.replace("<a:tc>", '<a:tc gridSpan="2">')
    .replace(/(<p:graphicFrame>[\s\S]*?<p:xfrm>)<a:off [^>]*\/>/, '$1<a:off x="77" y="88"/>'));
  const next = text(withJoinedSlide(one, table([["Item", "Cost"], ["Paper", "13"]]), SHEET, "budget")!, SLIDE);
  assert.deepEqual(slideTableWords(next), [["Item", "Cost"], ["Paper", "13"]]);
  assert.doesNotMatch(next, /gridSpan/); assert.match(next, /<a:off x="77" y="88"\/>/);
});

test("a picture made smaller in a document or moved on a slide stays so when the photo changes; one of another shape fits where it was", () => {
  const small = edited(withLinkedPicture(doc(["Hello"]), PHOTO, png(800, 400, 1))!, DOC, (x) => x.replace(/cx="5943600" cy="2971800"/g, 'cx="2000000" cy="1000000"'));
  assert.match(text(withLinkedPicture(small, PHOTO, png(1600, 800, 2))!, DOC), /<wp:extent cx="2000000" cy="1000000"\/>/);
  const tall = text(withLinkedPicture(small, PHOTO, png(400, 800, 3))!, DOC);
  assert.equal((tall.match(/cx="2000000" cy="4000000"/g) ?? []).length, 2, "the drawing and the picture in it");

  const moved = edited(withLinkSlide(deck(), PHOTO, pictureLinkSlide(PHOTO, "Harbour", png(800, 400, 1)))!, SLIDE, (x) => x
    .replace(/(<p:pic>[\s\S]*?)<a:off [^>]*\/><a:ext [^>]*\/>/, '$1<a:off x="11" y="22"/><a:ext cx="3000000" cy="1500000"/>').replace("<a:t>Harbour</a:t>", "<a:t>Where we meet</a:t>"));
  const next = withLinkSlide(moved, PHOTO, pictureLinkSlide(PHOTO, "Harbour", png(400, 400, 2)))!;
  assert.match(text(next, SLIDE), /<a:off x="750011" y="22"\/><a:ext cx="1500000" cy="1500000"\/>/, "a square one in the middle of the room the wide one had");
  assert.match(text(next, SLIDE), /Where we meet/);
  const media = Object.entries(parts(next)).filter(([k]) => k.startsWith("ppt/media/"));
  assert.deepEqual(media.map(([, v]) => [...v]), [[...png(400, 400, 2)]], "the new picture, once");
  assert.equal(withLinkSlide(next, PHOTO, pictureLinkSlide(PHOTO, "Harbour", png(400, 400, 2))), null);
});

test("a document's words on a slide keep their shape: its heading is the slide's, lists have their marks, a table's rows stay rows", () => {
  const p = (t: string, pr = "") => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`;
  const item = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  const cell = (t: string) => `<w:tc><w:tcPr/>${p(t)}</w:tc>`;
  const source = docXml(p("Evening walk", '<w:pStyle w:val="Title"/>') + p("We meet at six.") + p("What to bring", '<w:pStyle w:val="Heading1"/>') + p("A coat", item) + p("A torch", item)
    + `<w:tbl><w:tblPr/><w:tr>${cell("Stop")}${cell("Time")}</w:tr><w:tr>${cell("Pier")}${cell("18:10")}</w:tr></w:tbl>` + p("The way back"));
  const words = wordsOf(source)!;
  assert.deepEqual(words.lines.map((l) => [l.text, l.as]), [["Evening walk", "title"], ["We meet at six.", "text"], ["What to bring", "heading"], ["A coat", "item"], ["A torch", "item"], ["Stop · Time", "text"], ["Pier · 18:10", "text"], ["The way back", "text"]]);
  const one = withLinkSlide(deck(), PAGES, wordsLinkSlide(PAGES, "walk", words))!, slide = text(one, SLIDE);
  assert.doesNotMatch(slide, /<a:t>walk<\/a:t>/, "a document with a title of its own needs no caption");
  const german = withStyles(source, { Title: "Title", Heading1: "heading 1" }), named = wordsOf(german)!;
  assert.deepEqual(named.lines.slice(0, 3).map((l) => l.as), ["title", "text", "heading"], "a style is known by its name, whatever its id");
  assert.match(slide, /<a:buChar char="•"\/><\/a:pPr><a:r><a:rPr [^>]*\/><a:t>A coat/);
  assert.match(slide, /<a:rPr [^>]*b="1"[^>]*\/><a:t>What to bring/);
  // The person moves the box, and colours the first line; then the document gets another line.
  const theirs = edited(one, SLIDE, (x) => x.replace(/<a:off x="457200" y="\d+"\/>/, '<a:off x="33" y="44"/>').replace(/(<a:rPr [^>]*)\/>(<a:t>Evening walk)/, '$1><a:solidFill><a:srgbClr val="336699"/></a:solidFill></a:rPr>$2'));
  const more = { ...words, lines: [...words.lines.slice(0, 5), { text: "A flask", as: "item" as const }, ...words.lines.slice(5)] };
  const next = text(withLinkSlide(theirs, PAGES, wordsLinkSlide(PAGES, "walk", more))!, SLIDE);
  assert.deepEqual(linkedWords(next, PAGES), more.lines.map((l) => l.text));
  assert.match(next, /<a:off x="33" y="44"\/>/); assert.match(next, /336699[\s\S]*Evening walk/);
  assert.match(next, /<a:buChar char="•"\/><\/a:pPr><a:r><a:rPr [^>]*\/><a:t>A flask/);
});

console.log(`\n${passed} passed`);
