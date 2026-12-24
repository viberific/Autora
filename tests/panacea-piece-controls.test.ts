/**
 * The settings in a native piece's right-click menu (src/lib/panacea/pieceControls.ts; docs/PANACEA-SPEC.md, S-K6, S-M3, S-M6,
 * S-P7): the same groups every time, each of the piece's parameters in one of them and only once, and none that does nothing yet.
 *
 *   npx tsx tests/panacea-piece-controls.test.ts
 */
import assert from "node:assert/strict";
import { addCard, createBoard } from "../src/lib/panacea/board";
import { newCanvas, type Surface } from "../src/lib/panacea/canvas";
import { paramsOf } from "../src/lib/panacea/kinds";
import { controlGroups } from "../src/lib/panacea/pieceControls";
import { parseBind, type Node } from "../src/lib/panacea/recipe";
import { addSurfaceTo } from "../src/lib/panacea/rules";
import { splitDelimited, tableFrom } from "../src/lib/panacea/surfaces";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const CSV = "Region\tMonth\tUnit price\tSales\tCurrency\nEU\t2024-01\t4\t120\tEUR\nUS\t2024-02\t6\t90\tEUR\nEU\t2024-03\t5\t210\tEUR\n";
const canvas = newCanvas();
function put(input: Parameters<typeof addSurfaceTo>[1]): Surface {
  const made = addSurfaceTo(canvas, input);
  if ("error" in made) throw new Error(made.error);
  return made.surface;
}
const photo = put({ kind: "image", name: "a.png", px: { w: 300, h: 200 } });
const table = put({ kind: "data", name: "sales.csv", table: tableFrom(splitDelimited(CSV))! });
const board = put({ kind: "board", name: "Ideas", board: createBoard() });
const flow = put({ kind: "board", name: "Flow", board: createBoard("guide", "flowchart") });

/** Every parameter a piece's groups set, in the order they are drawn. */
function bound(s: Surface): string[] {
  const out: string[] = [];
  const walk = (n: Node) => { if (n.bind) { const b = parseBind(n.bind); assert.equal(b.surface, s.id, "set on this piece"); out.push(b.param); } n.children?.forEach(walk); };
  controlGroups(s).forEach((g) => walk(g.tree));
  return out;
}
const labels = (s: Surface, id: string) => {
  const out: string[] = [];
  const walk = (n: Node) => { if (typeof n.props?.label === "string") out.push(n.props.label); n.children?.forEach(walk); };
  walk(controlGroups(s).find((g) => g.id === id)!.tree);
  return out;
};

test("each of a photo's settings is in its menu once, in the same five groups every time", () => {
  assert.deepEqual(controlGroups(photo).map((g) => g.name), ["Light", "Colour", "Looks", "Detail & effects", "Crop & rotate"]);
  photo.params.look = "film";
  const all = bound(photo);
  assert.deepEqual([...all].sort(), [...new Set(all)].sort(), "none twice");
  // Before and after is an icon and an entry of the menu, not a control among the settings.
  assert.deepEqual([...all].sort(), paramsOf("image").map((p) => p.name).filter((n) => n !== "compare").sort());
  photo.params.exposure = 2.5;
  assert.deepEqual(controlGroups(photo).map((g) => g.name), ["Light", "Colour", "Looks", "Detail & effects", "Crop & rotate"], "and they do not move as it is worked on");
});

test("how strong a look is waits for a look", () => {
  photo.params.look = "none";
  assert.ok(!bound(photo).includes("look_amount"));
  photo.params.look = "warm";
  assert.ok(bound(photo).includes("look_amount"));
});

test("a table can be filtered by every column there is something to choose in, and each control is there once", () => {
  assert.deepEqual(controlGroups(table).map((g) => g.name), ["Filter", "Sort"]);
  const all = bound(table);
  assert.deepEqual(all, [...new Set(all)], "none twice");
  for (const c of ["Region", "Month", "Unit price", "Sales"]) assert.ok(all.includes(`filter.${c}`), `${c} in ${all.join(", ")}`);
  assert.ok(!all.includes("filter.Currency"), "a column that says the same on every row has nothing to filter");
  assert.ok(all.includes("search") && all.includes("sort"));
  assert.ok(!all.includes("descending"), "the order waits for a column to sort by");
});

test("a table's order is named by what it sorts, and Clear filters is there once something is filtered", () => {
  table.params.sort = "Sales";
  assert.ok(labels(table, "sort").includes("Largest first"));
  table.params.sort = "Region";
  assert.ok(labels(table, "sort").includes("Z to A"));
  table.params.sort = "Month";
  assert.ok(labels(table, "sort").includes("Newest first"));
  table.params.sort = "";
  assert.ok(!labels(table, "filter").includes("Clear filters"));
  table.params["filter.Region"] = ["EU"];
  assert.ok(labels(table, "filter").includes("Clear filters"));
  table.params["filter.Region"] = [];
  table.params["filter.Sales"] = [90, 210];
  assert.ok(!labels(table, "filter").includes("Clear filters"), "a range left whole filters nothing");
  table.params["filter.Sales"] = [100, 210];
  assert.ok(labels(table, "filter").includes("Clear filters"));
});

test("a board has the colour of its cards; a flowchart its nodes' colour and shape and its connectors' direction", () => {
  assert.deepEqual(bound(board), ["tone"]);
  assert.deepEqual(bound(flow), ["tone", "shape", "direction"]);
  // What a control is about is said: the card picked, or the next ones made.
  assert.deepEqual(labels(board, "style"), ["New cards"]);
  const made = addCard(board.board!, { text: "One", by: "person" });
  if (typeof made === "string") throw new Error(made);
  board.board = { ...made.board, sel: made.card.id };
  assert.deepEqual(labels(board, "style"), ["This card"]);
});

console.log(`panacea-piece-controls: ${passed} passed`);
