/**
 * A part of a sheet linked on its own (server/sheetpart.ts; S-L1, S-L4, LK-5): the workbook keeps a name for the picked
 * cells, the link reads where the name points now, a deleted range reads as gone (the document keeps its last table), and
 * the name goes with the link.
 *
 *   npx tsx tests/sheetpart.test.ts
 */
import assert from "node:assert/strict";
import { strToU8, unzipSync, strFromU8, zipSync } from "fflate";
import { sheetTable } from "../server/officejoin";
import { partNameIn, partNow, partTable, withoutPartName, withPartName } from "../server/sheetpart";
import { joinKeyOf, joinMark, newPartId, PART_RANGE, readJoins, removeJoin, sameJoin } from "../src/lib/panacea/joins";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const row = (r: number, cells: [string, string][]) => `<row r="${r}">${cells.map(([at, v]) => `<c r="${at}" t="inlineStr"><is><t>${v}</t></is></c>`).join("")}</row>`;
function book(names = ""): Buffer {
  return Buffer.from(zipSync({
    "xl/workbook.xml": strToU8(`<workbook><sheets><sheet name="Costs" sheetId="1" r:id="rId1"/><sheet name="Plan B" sheetId="2" r:id="rId2"/></sheets>${names}<calcPr/></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${row(1, [["A1", "Item"], ["B1", "Cost"]])}${row(2, [["A2", "Paint"], ["B2", "40"]])}${row(3, [["A3", "Wood"], ["B3", "90"]])}</sheetData></worksheet>`),
    "xl/worksheets/sheet2.xml": strToU8(`<worksheet><sheetData>${row(1, [["A1", "Other"]])}</sheetData></worksheet>`),
  }));
}
const workbookXml = (b: Buffer) => strFromU8(unzipSync(new Uint8Array(b))["xl/workbook.xml"]!);

test("a picked range gets a name of its own, on the first sheet unless the range names one", () => {
  const named = withPartName(book(), "ab12cd", "A2:B3")!;
  assert.match(workbookXml(named), /<definedNames><definedName name="AutoraLink_ab12cd">'Costs'!\$A\$2:\$B\$3<\/definedName><\/definedNames><calcPr\/>/);
  assert.deepEqual(partNow(named, "ab12cd"), { sheet: "Costs", range: "A2:B3" });
  assert.equal(withPartName(named, "ab12cd", "A2:B3"), null, "once is enough");
  const other = withPartName(book(), "zz99", "Plan B!A1:A1")!;
  assert.deepEqual(partNow(other, "zz99"), { sheet: "Plan B", range: "A1:A1" });
  assert.equal(withPartName(book(), "nope", "Nowhere!A1:B2"), null, "a sheet the workbook lacks is not named");
});

test("the part follows where the name points now (rows put in above it move it), and reads gone when deleted", () => {
  const moved = book(`<definedNames><definedName name="${partNameIn("ab12cd")}">'Costs'!$A$3:$B$3</definedName></definedNames>`);
  assert.deepEqual(partNow(moved, "ab12cd"), { sheet: "Costs", range: "A3:B3" });
  assert.deepEqual(partTable(moved, { sheet: "Costs", range: "A3:B3" })?.rows, [["Wood", "90"]]);
  const gone = book(`<definedNames><definedName name="${partNameIn("ab12cd")}">#REF!</definedName></definedNames>`);
  assert.equal(partNow(gone, "ab12cd"), "gone");
  assert.equal(partNow(book(), "ab12cd"), null, "no name yet");
});

test("the part's table is its own cells, values as shown", () => {
  assert.deepEqual(partTable(book(), { sheet: "Costs", range: "A1:B2" }), { sheet: "Costs", rows: [["Item", "Cost"], ["Paint", "40"]], clipped: false });
});

test("dates, percentages and money are read as the sheet writes them, not as the numbers behind them", () => {
  const cell = (at: string, v: string, s: number, t = "") => `<c r="${at}" s="${s}"${t}><v>${v}</v></c>`;
  const made = (pr = "") => Buffer.from(zipSync({
    "xl/workbook.xml": strToU8(`<workbook>${pr}<sheets><sheet name="Trips" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/styles.xml": strToU8(`<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="d mmm yyyy"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00;[Red]-&quot;$&quot;#,##0.00"/></numFmts>`
      + `<cellStyleXfs count="1"><xf numFmtId="9"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="9"/><xf numFmtId="165"/><xf numFmtId="3"/><xf numFmtId="20"/></cellXfs></styleSheet>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData><row r="1">${cell("A1", "46143", 1)}${cell("B1", "0.125", 2)}${cell("C1", "1200.5", 3)}${cell("D1", "1234567", 4)}</row>`
      + `<row r="2">${cell("A2", "0.30000000000000004", 0)}${cell("B2", "-3", 3)}${cell("C2", "0.75", 5)}${cell("D2", "1", 0, ' t="b"')}</row></sheetData></worksheet>`),
  }));
  const rows = [["1 May 2026", "13%", "$1,200.50", "1,234,567"], ["0.3", "-$3.00", "18:00", "TRUE"]];
  assert.deepEqual(partTable(made(), { sheet: "Trips", range: "A1:D2" })!.rows, rows);
  assert.deepEqual(sheetTable(made())!.rows, rows, "a whole sheet too");
  assert.equal(partTable(made('<workbookPr date1904="1"/>'), { sheet: "Trips", range: "A1:B1" })!.rows[0]!.join(), "2 May 2030,13%", "days counted from 1904");
});

test("the name goes with the link, and the workbook keeps its other names", () => {
  const two = book(`<definedNames><definedName name="Mine">'Costs'!$A$1</definedName><definedName name="${partNameIn("ab12cd")}">'Costs'!$A$2:$B$3</definedName></definedNames>`);
  const after = workbookXml(withoutPartName(two, "ab12cd")!);
  assert.doesNotMatch(after, /AutoraLink_/);
  assert.match(after, /name="Mine"/);
  assert.equal(withoutPartName(book(), "ab12cd"), null);
});

test("a join can hold a part: its own key and mark, kept apart from the whole and from other parts", () => {
  assert.ok(PART_RANGE.test("B2:D9") && PART_RANGE.test("Plan B!B2:D9") && !PART_RANGE.test("A:A") && !PART_RANGE.test("B2"));
  const whole = { from: "engine:sheets", to: "engine:pages", at: 1 };
  const part = { ...whole, part: { id: "ab12cd", range: "B2:D9" } };
  const other = { ...whole, part: { id: "ef34gh", range: "A1:A3" } };
  assert.deepEqual(readJoins([whole, part, other, { ...part, at: 9 }]).map(joinKeyOf),
    ["engine:sheets>engine:pages", "engine:sheets>engine:pages#ab12cd", "engine:sheets>engine:pages#ef34gh"]);
  assert.equal(joinMark("engine:sheets", part.part), "autora-join:engine:sheets#ab12cd");
  assert.ok(!sameJoin(whole, part) && sameJoin(part, { from: part.from, to: part.to, part: { ...part.part } }));
  assert.deepEqual(removeJoin([whole, part, other], "engine:sheets", "engine:pages", "ab12cd"), [whole, other]);
  assert.equal(readJoins([{ ...part, part: { id: "ab12cd", range: "A:A" } }])[0]?.part, undefined, "a whole column is not a part");
  assert.match(newPartId([part]), /^[a-z0-9]{6,8}$/);
});

console.log(`sheetpart: ${passed} passed`);
