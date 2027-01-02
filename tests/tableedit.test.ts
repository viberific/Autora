/**
 * Writing in a table on the canvas (src/lib/panacea/tableEdit.ts): cells, headings, rows and columns, a pasted block, and
 * what follows the table when it changes.
 *
 *   npx tsx tests/tableedit.test.ts
 */
import assert from "node:assert/strict";
import { newCanvas, normalizeCanvas, type Canvas } from "../src/lib/panacea/canvas";
import { addSurfaceTo } from "../src/lib/panacea/rules";
import { tableCsv, tableFrom } from "../src/lib/panacea/surfaces";
import { addColumn, addRow, blankTable, cellText, removeColumn, removeRow, renameColumn, retable, writeCells } from "../src/lib/panacea/tableEdit";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const costs = () => tableFrom([["Item", "Price"], ["Rope", "$12.5"], ["Tent", "$1,200"]])!;

test("a cell typed in a blank table is kept as what it reads as: a price, a date, words, a code with its zeros", () => {
  let t = blankTable();
  t = writeCells(t, 0, 0, [["$900"]]);
  assert.deepEqual([t.columns[0], t.rows[0]![0]], [{ name: "Column 1", type: "number", unit: "$" }, 900]);
  t = writeCells(t, 0, 1, [["2027-01-02"]]);
  assert.equal(t.columns[1]!.type, "date");
  t = writeCells(t, 0, 2, [["007"]]);
  assert.equal(t.rows[0]![2], "007");
  assert.equal(t.rows.length, 5);
});

test("a cell opens with every digit it has, and writing one leaves the others as they were", () => {
  let t = writeCells(tableFrom([["n"], ["1.23456789"], ["2"]])!, 1, 0, [["3"]]);
  assert.equal(cellText(t, 0, 0), "1.23456789");
  t = writeCells(costs(), 0, 1, [["$13"]]);
  assert.deepEqual(t.rows, [["Rope", 13], ["Tent", 1200]]);
  assert.equal(cellText(t, 1, 1), "$1200");
});

test("a word among numbers turns the column to words without losing one, and emptying a cell empties it", () => {
  const t = writeCells(costs(), 0, 1, [["ask"]]);
  assert.deepEqual([t.columns[1]!.type, t.rows.map((r) => r[1])], ["text", ["ask", "$1200"]]);
  assert.equal(writeCells(costs(), 0, 1, [[""]]).rows[0]![1], null);
});

test("a pasted block fills from the cell, and the table grows to hold it", () => {
  const t = writeCells(costs(), 1, 1, [["5", "blue"], ["6", "red"]]);
  assert.deepEqual(t.columns.map((c) => c.name), ["Item", "Price", "Column 3"]);
  assert.deepEqual(t.rows, [["Rope", 12.5, null], ["Tent", 5, "blue"], [null, 6, "red"]]);
});

test("rows and columns come and go where they were asked for; names stay apart; the last column stays", () => {
  assert.deepEqual(addRow(costs(), 1).rows.map((r) => r[0]), ["Rope", null, "Tent"]);
  const wide = addColumn(costs(), 1);
  assert.deepEqual([wide.columns.map((c) => c.name), wide.rows[0]], [["Item", "Column 3", "Price"], ["Rope", null, 12.5]]);
  assert.equal(renameColumn(costs(), 0, "Price").columns[0]!.name, "Price 2");
  assert.equal(removeRow(costs(), 0).rows.length, 1);
  const one = removeColumn(costs(), 0);
  assert.deepEqual(one.columns.map((c) => c.name), ["Price"]);
  assert.equal(removeColumn(one, 0), one);
});

const on = (): { c: Canvas; id: string } => {
  const c = newCanvas();
  const r = addSurfaceTo(c, { kind: "data", name: "c.csv", title: "Costs", table: costs() });
  assert.ok(!("error" in r));
  return { c, id: r.surface.id };
};

test("a bigger number just typed is not hidden by the range that held every number, and a range the person set stays", () => {
  const { c, id } = on();
  const s = c.surfaces.find((x) => x.id === id)!;
  retable(c, s, writeCells(s.table!, 0, 1, [["$5000"]]));
  assert.deepEqual(s.params["filter.Price"], [1200, 5000]);
  s.params["filter.Price"] = [1300, 5000];
  retable(c, s, writeCells(s.table!, 1, 1, [["$2000"]]));
  assert.equal((s.params["filter.Price"] as number[])[1], 5000);
});

test("a renamed heading is followed by the sort and survives being saved and read again", () => {
  const { c, id } = on();
  const s = c.surfaces.find((x) => x.id === id)!;
  s.params.sort = "Price";
  retable(c, s, renameColumn(s.table!, 1, "Cost"));
  assert.equal(s.params.sort, "Cost");
  const back = normalizeCanvas(JSON.parse(JSON.stringify(c)))!.surfaces[0]!;
  assert.equal(tableCsv(back.table!.columns, back.table!.rows), "Item,Cost\nRope,$12.5\nTent,$1200");
  assert.equal(back.params.sort, "Cost");
});

console.log(`\n${passed} passed`);
