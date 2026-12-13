/**
 * How the Word window tells the agent what the person changed: paragraphs
 * compared, the difference said in words, and a real .docx read in-process.
 *
 *   npx tsx tests/officedesk.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-officedesk-test-"));
const { cuesFor, describeChange, fragment, docxParagraphs, isDocx, pptxParagraphs, xlsxCells, describeCells, isOffice } = await import("../server/officedesk");

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A zip of several deflated entries. */
function zipMany(entries: [string, string][]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of entries) {
    const raw = Buffer.from(body), data = zlib.deflateRawSync(raw), n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    parts.push(local, n, data); central.push(c, n);
    offset += local.length + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

/** A minimal zip with one deflated entry: enough for the reader. */
function zip(name: string, body: string): Buffer {
  const raw = Buffer.from(body), data = zlib.deflateRawSync(raw);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12); end.writeUInt32LE(local.length + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}

test("a reworded word is quoted whole, with where it is", () => {
  const out = fragment("Meet on Friday.", "Meet on Monday.");
  assert.match(out, /changed "Friday\." to "Monday\."/);
  assert.match(out, /paragraph starting "Meet on Friday\."/);
});

test("an insertion and a deletion are said as such", () => {
  assert.match(fragment("Hello world", "Hello big world"), /^added "big /);
  assert.match(fragment("Hello big world", "Hello world"), /^deleted "big /);
});

test("identical documents have nothing to tell", () => {
  assert.deepEqual(describeChange(["a", "b"], ["a", "b"]), []);
});

test("moved paragraphs are not reported as rewording", () => {
  const out = describeChange(["one", "two", "three"], ["three", "one", "two"]).join(" ");
  assert.doesNotMatch(out, /changed "|added|deleted/);
});

test("added and removed paragraphs are counted", () => {
  const added = describeChange(["intro"], ["intro", "second", "third"]).join(" ");
  assert.match(added, /added 2 paragraphs \(starting "second"\)/);
  const gone = describeChange(["intro", "second"], ["intro"]).join(" ");
  assert.match(gone, /second/);
});

test("a .docx is read in-process, entities and tabs included", () => {
  const xml = `<w:document><w:body><w:p><w:r><w:t>Tom &amp; Jerry</w:t></w:r></w:p><w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p></w:body></w:document>`;
  const data = zip("word/document.xml", xml);
  assert.equal(isDocx(Buffer.concat([data, Buffer.alloc(100)])), true);
  assert.deepEqual(docxParagraphs(data), ["Tom & Jerry", "a\tb"]);
  assert.equal(docxParagraphs(Buffer.from("not a zip")), null);
});

test("a deck is read slide by slide, in order", () => {
  const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
  const entries: [string, string][] = [["ppt/presentation.xml", "<p:presentation/>"], ["ppt/slides/slide2.xml", slide("Second")], ["ppt/slides/slide1.xml", slide("First &amp; best")]];
  const data = zipMany(entries);
  assert.deepEqual(pptxParagraphs(data), ["Slide 1: First & best", "Slide 2: Second"]);
  assert.ok(isOffice(data, "pptx") && !isOffice(data, "docx") && !isOffice(data, "xlsx"));
  assert.match(describeChange(pptxParagraphs(data)!, ["Slide 1: First & better", "Slide 2: Second"]).join(" "), /changed "best" to "better".*Slide 1/);
});

test("a workbook is read cell by cell, shared strings, formulas and values included, and changes are said as cells", () => {
  const book = '<workbook><sheets><sheet name="Data" sheetId="1"/></sheets></workbook>';
  const sheet = (b2: string) => `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="B2"><v>${b2}</v></c><c r="C2"><f>B2*2</f><v>${Number(b2) * 2}</v></c></row></sheetData></worksheet>`;
  const make = (b2: string) => zipMany([["xl/workbook.xml", book], ["xl/sharedStrings.xml", "<sst><si><t>Item</t></si></sst>"], ["xl/worksheets/sheet1.xml", sheet(b2)]]);
  const a = xlsxCells(make("3"))!, b = xlsxCells(make("4"))!;
  assert.equal(a.get("Data!A1"), "Item");
  assert.equal(a.get("Data!C2"), "=B2*2 (6)");
  assert.deepEqual(describeCells(a, a), ["changed the formatting or the structure"]);
  const said = describeCells(a, b).join("; ");
  assert.match(said, /changed Data!B2 from "3" to "4"/);
  assert.match(said, /Data!C2/);
  const gone = new Map(b); gone.delete("Data!A1"); gone.set("Data!D9", "new");
  assert.match(describeCells(b, gone).join("; "), /filled in Data!D9.*cleared Data!A1/);
});

const docx = (...paras: string[]) => zip("word/document.xml", `<w:document><w:body>${paras.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);

test("the cursor is sent to the paragraphs the agent changed or added, in order", () => {
  const was = docx("Intro", "Meet on Friday.", "Thanks");
  const now = docx("Intro", "Meet on Monday at noon.", "A new line", "Thanks");
  assert.deepEqual(cuesFor("docx", was, now), [
    { act: "type", text: "Meet on Monday at noon." },
    { act: "type", text: "A new line" },
  ]);
});

test("a document the agent made is typed in from its first lines, and a deletion is only pointed at", () => {
  assert.equal(cuesFor("docx", null, docx("One", "Two", "Three")).length, 3);
  assert.deepEqual(cuesFor("docx", docx("Keep", "Drop me", "End"), docx("Keep", "End")), [{ act: "point", text: "Keep" }]);
  assert.deepEqual(cuesFor("docx", docx("Same"), docx("Same")), []);
});

test("a workbook's cues name the cell and sheet, and type a formula as the formula", () => {
  const book = (cell: string) => zipMany([
    ["xl/workbook.xml", `<workbook><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Total</t></is></c>${cell}</row></sheetData></worksheet>`],
  ]);
  const cues = cuesFor("xlsx", book(""), book(`<c r="B1"><f>SUM(A2:A9)</f><v>42</v></c>`));
  assert.deepEqual(cues, [{ act: "type", text: "=SUM(A2:A9)", sheet: "Data", cell: "B1" }]);
});

test("a deck's cue is the words, without the \"Slide 1:\" the reader puts in front", () => {
  const deck = (t: string) => zipMany([["ppt/presentation.xml", "<p:presentation/>"], ["ppt/slides/slide1.xml", `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`]]);
  assert.deepEqual(cuesFor("pptx", deck("Quarterly review"), deck("Annual review")), [{ act: "type", text: "Annual review" }]);
});

// What the person has picked in the editor reaches the agent's next briefing, for a couple of minutes.
{
  const express = (await import("express")).default;
  const { officeRoutes, officeHooks, officeBriefing, PICK_FRESH_MS } = await import("../server/officedesk");
  const app = express();
  officeRoutes(app, { exists: () => true });
  const server = await new Promise<import("node:http").Server>((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const port = (server.address() as { port: number }).port;
  const post = (kind: string, text: string) =>
    fetch(`http://127.0.0.1:${port}/api/officedesk/pickme/pick?kind=${kind}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  officeHooks("pickme").open({ name: "Plan.docx", data: docx("One", "Two"), working: null, source: null, outName: "Plan.docx" });

  const brief = () => officeBriefing("pickme") ?? "";
  assert.ok(!brief().includes("picked"));
  assert.equal((await post("docx", "the quarterly   numbers")).status, 200);
  test("a pick is told to the agent, with its spaces tidied", () => assert.match(brief(), /picked these words in Plan\.docx: the quarterly numbers\./));
  await post("docx", "x".repeat(500));
  test("a pick is cut to 120 characters", () => assert.match(brief(), /Plan\.docx: x{120}\./));
  await post("xlsx", "A1:B3");
  test("a pick for a window that is not open is ignored", () => assert.ok(!brief().includes("A1:B3")));
  await post("docx", "");
  test("an empty pick clears it", () => assert.ok(!brief().includes("picked")));
  await post("docx", "late words");
  const realNow = Date.now;
  Date.now = () => realNow() + PICK_FRESH_MS + 1000;
  test("a pick that is two minutes old is not told", () => assert.ok(!brief().includes("late words")));
  Date.now = realNow;
  server.close();
}

// Several documents open at once (CV-16): a Pages document opened beside another gets a window of its own, each saved,
// read and named apart, and the agent finds each by its file.
{
  const express = (await import("express")).default;
  const { officeRoutes, officeHooks, officeState, officeBriefing, dropOfficeDesk } = await import("../server/officedesk");
  const app = express();
  officeRoutes(app, { exists: () => true });
  const server = await new Promise<import("node:http").Server>((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const port = (server.address() as { port: number }).port;
  const at = (path: string) => `http://127.0.0.1:${port}/api/officedesk/slots${path}`;
  const win = officeHooks("slots");
  const first = win.open({ name: "One.docx", data: docx("First"), working: null, source: "art-one", outName: "One.docx" });
  const beside = win.open({ name: "Two.docx", data: docx("Second"), working: null, source: "art-two", outName: "Two.docx", beside: true });

  test("a document opened beside another takes the next window, and both are open", () => {
    assert.equal(first, 1);
    assert.equal(beside, 2);
    const docs = officeState("slots").windows.filter((w) => w.kind === "docx");
    assert.deepEqual(docs.map((w) => [w.slot, w.name]), [[1, "One.docx"], [2, "Two.docx"]]);
  });
  test("the agent finds each document by its file, and the newest when it names none", () => {
    assert.equal(win.at("docx", { name: "One.docx" })?.slot, 1);
    assert.equal(win.at("docx", { id: "art-two" })?.slot, 2);
    assert.equal(win.at("docx")?.name, "Two.docx");
  });
  test("a change to a document already open goes to its own window, not a new one", () => {
    assert.equal(win.open({ name: "One.docx", data: docx("First, changed"), working: null, source: "art-one", outName: "One.docx", beside: true }), 1);
    assert.equal(officeState("slots").windows.filter((w) => w.kind === "docx").length, 2);
  });
  test("without beside, a third document replaces the first window, as before", () => {
    assert.equal(win.open({ name: "Three.docx", data: docx("Third"), working: null, source: "art-three", outName: "Three.docx" }), 1);
    assert.deepEqual(officeState("slots").windows.filter((w) => w.kind === "docx").map((w) => w.name).sort(), ["Three.docx", "Two.docx"]);
  });
  test("the briefing names every open document", () => {
    const told = officeBriefing("slots") ?? "";
    assert.match(told, /Three\.docx is open/);
    assert.match(told, /Two\.docx is open/);
  });
  const two = await fetch(at("/data?kind=docx&slot=2"));
  const one = await fetch(at("/data?kind=docx"));
  const twoBytes = Buffer.from(await two.arrayBuffer()), oneBytes = Buffer.from(await one.arrayBuffer());
  test("each window's document is read by its slot", () => {
    assert.equal(two.status, 200);
    assert.deepEqual(docxParagraphs(twoBytes), ["Second"]);
    assert.deepEqual(docxParagraphs(oneBytes), ["Third"]);
  });
  const saved = await fetch(at("/save?kind=docx&slot=2"), { method: "POST", body: new Uint8Array(docx("Second, typed")) });
  const renamed = await fetch(at("/rename?kind=docx&slot=2"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Second draft" }) });
  test("a save and a rename in the second window change only it", () => {
    assert.equal(saved.status, 200);
    assert.equal(renamed.status, 200);
    assert.deepEqual(docxParagraphs(win.at("docx", { name: "Second draft.docx" })!.data), ["Second, typed"]);
    assert.deepEqual(docxParagraphs(win.at("docx", { name: "Three.docx" })!.data), ["Third"]);
  });
  const closed = await fetch(at("/close?kind=docx&slot=2"), { method: "POST" });
  test("closing the second window leaves the first", () => {
    assert.equal(closed.status, 200);
    assert.deepEqual(officeState("slots").windows.filter((w) => w.kind === "docx").map((w) => [w.slot, w.name]), [[1, "Three.docx"]]);
  });
  const odd = await fetch(at("/data?kind=docx&slot=99"));
  test("a slot that is not one is the first window", () => assert.equal(odd.status, 200));
  test("a new document beside fills the closed window again", () => {
    assert.equal(win.open({ name: "Four.docx", data: docx("Fourth"), working: null, source: "art-four", outName: "Four.docx", beside: true }), 2);
  });
  dropOfficeDesk("slots");
  test("a deleted chat takes every window with it", () => assert.equal(officeState("slots").windows.length, 0));
  server.close();
}

console.log(`${passed} passed`);
