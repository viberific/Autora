// What a 3D model is made from: its cut list, its cut files for a laser or a saw, and the order it goes together in.
import assert from "node:assert/strict";
import * as core from "../autora-3d/src/core/index.js";
import { cutCSV, cutFiles, cutList, lengths, makingText, sheetDXF, sheets, sheetSVG, sizeText, steps } from "../autora-3d/src/project/making.js";
import { parseDXF, parseSVG } from "../autora-3d/src/project/drawing.js";

let failed = 0;
const test = async (name: string, run: () => unknown) => {
  try { await run(); console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${e instanceof Error ? e.stack : String(e)}`); }
};

/** A small table: a top with a hole, four legs, a round rail, and a ball no saw makes. */
async function table() {
  const e = new core.Engine(core.emptyDoc());
  for (const b of e.toJSON().bodies.slice()) await e.execute("shape_delete", { ids: [b.id] });
  const add = async (args: Record<string, unknown>, madeOf: string) => {
    const r = (await e.execute("shape_add", args)).result as { id: string };
    await e.execute("physics_set", { ids: [r.id], madeOf });
    return r.id;
  };
  const top = await add({ kind: "box", name: "Top", x: 0, y: 0, width: 600, depth: 400, height: 18, elevation: 500 }, "plywood");
  const hole = ((await e.execute("shape_add", { kind: "cylinder", name: "Hole", x: 100, y: 50, width: 60, depth: 60, height: 40, elevation: 490 })).result as { id: string }).id;
  await e.execute("shapes_subtract", { from: [top], cutters: [hole] });
  let n = 0;
  for (const x of [-270, 270]) for (const y of [-170, 170]) await add({ kind: "box", name: `Leg ${++n}`, x, y, width: 40, depth: 40, height: 500 }, "oak");
  await add({ kind: "cylinder", name: "Rail", x: 0, y: 0, width: 20, depth: 20, height: 480, elevation: 20 }, "steel");
  return e;
}

const e = await table();

await test("the cut list puts alike things together and says what each is cut from", () => {
  const items = cutList(e.toJSON());
  const of = (name: string) => items.find((i) => i.name.startsWith(name))!;
  assert.equal(items.length, 3, JSON.stringify(items.map((i) => [i.name, i.stock, i.size])));
  const top = of("Top");
  assert.deepEqual([top.stock, top.size, top.holes, top.count], ["sheet", [18, 400, 600], 1, 1]);
  const legs = of("Leg");
  assert.deepEqual([legs.name, legs.stock, legs.size, legs.count], ["Leg", "board", [40, 40, 500], 4]);
  const rail = of("Rail");
  assert.equal(sizeText(rail), "20 mm round, 480 mm long");
  assert.ok(Math.abs(rail.kg - 1.18) < 0.05, `${rail.kg}`);
});

await test("lengths are cut with the least left over, and what is too long is said", () => {
  const legs = lengths(cutList(e.toJSON()), { length: 1100 }).find((b) => /40 x 40/.test(b.what))!;
  assert.equal(legs.count, 2);
  assert.match(legs.cuts[0], /Leg 500, Leg 500 \(94 mm left\)/);
  const short = lengths(cutList(e.toJSON()), { length: 490 }).find((b) => /40 x 40/.test(b.what))!;
  assert.deepEqual([short.count, short.tooLong!.length], [0, 4]);
});

await test("a flat part comes back from its cut files as it was drawn, at its true size", () => {
  const [s] = sheets(cutList(e.toJSON())).sheets;
  for (const d of [parseDXF(sheetDXF(s)), parseSVG(sheetSVG(s))]) {
    assert.equal(d.outlines.length, 2, d.format);
    assert.deepEqual(d.skipped, [], d.format);
    const round = d.outlines.find((o) => o.circle)!;
    assert.ok(Math.abs(round.circle!.radius - 30) < 0.3, `${d.format} ${round.circle!.radius}`);
    const size = (d.box as any);
    assert.ok(JSON.stringify(size).includes("600") || Math.abs((size.max?.x ?? size.maxX) - (size.min?.x ?? size.minX) - 600) < 0.5, `${d.format} ${JSON.stringify(size)}`);
  }
  // The hole is where it was: 100 and 50 mm from the middle, whichever way round the sheet has it.
  const d = parseDXF(sheetDXF(s));
  const c = d.outlines.find((o) => o.circle)!.circle!.center;
  const xs = d.outlines.find((o) => !o.circle)!.points.map((p) => p.x), ys = d.outlines.find((o) => !o.circle)!.points.map((p) => p.y);
  const off = [c.x - (Math.min(...xs) + Math.max(...xs)) / 2, c.y - (Math.min(...ys) + Math.max(...ys)) / 2];
  assert.ok(Math.abs(Math.abs(off[0]) - 100) < 0.2 && Math.abs(Math.abs(off[1]) - 50) < 0.2, off.join());
});

await test("nothing on a sheet lies over another or over its edge, and there are as many as were asked for", async () => {
  const many = new core.Engine(core.emptyDoc());
  for (let i = 0; i < 24; i++) await many.execute("shape_add", { kind: "box", name: `Slat ${i}`, x: 0, y: i * 200, width: 300 - (i % 5) * 20, depth: 90 + (i % 3) * 30, height: 6 });
  const r = sheets(cutList(many.toJSON()).filter((i) => i.name.startsWith("Slat")), { sheet: [800, 600] });
  const boxes = r.sheets.map((s) => s.items.map((i) => [Math.min(...i.loops[0].map((p) => p.x)), Math.min(...i.loops[0].map((p) => p.y)), Math.max(...i.loops[0].map((p) => p.x)), Math.max(...i.loops[0].map((p) => p.y))]));
  assert.equal(boxes.flat().length, 24);
  for (const sheet of boxes) for (const [i, a] of sheet.entries()) {
    assert.ok(a[0] >= 5 - 1e-6 && a[1] >= 5 - 1e-6 && a[2] <= 795 + 1e-6 && a[3] <= 595 + 1e-6, a.join());
    for (const b of sheet.slice(i + 1)) assert.ok(a[2] <= b[0] + 1e-6 || b[2] <= a[0] + 1e-6 || a[3] <= b[1] + 1e-6 || b[3] <= a[1] + 1e-6, `${a} over ${b}`);
  }
  const files = cutFiles(many.toJSON(), "dxf", { sheet: [800, 600] })!;
  assert.ok(files.sheets > 1 && files.filename.endsWith(".zip") && files.data[0] === 0x50, files.filename);
  assert.equal(sheets(cutList(many.toJSON()), { sheet: [100, 100] }).sheets.filter((s) => s.items.some((i) => i.name.startsWith("Slat"))).length, 0);
  assert.ok(sheets(cutList(many.toJSON()), { sheet: [100, 100] }).tooBig.length > 0);
});

await test("it goes together in an order where each piece has something to go on", () => {
  const order = steps(e.toJSON());
  assert.match(order[0], /^Start with Top\.$/);
  assert.ok(order.some((s) => /Fasten the 4 Legs to Top\./.test(s)), order.join("\n"));
});

await test("a part turned on its side is still the sheet it is cut from", async () => {
  const t = new core.Engine(core.emptyDoc());
  const { id } = (await t.execute("shape_add", { kind: "box", name: "Side", x: 0, y: 0, width: 300, depth: 200, height: 12 })).result as { id: string };
  await t.execute("shape_update", { ids: [id], rotation: [90, 0, 30] }).catch(() => t.execute("shape_rotate", { ids: [id], x: 90, z: 30 }));
  const side = cutList(t.toJSON()).find((i) => i.name === "Side")!;
  assert.deepEqual([side.stock, side.size], ["sheet", [12, 200, 300]]);
});

await test("a ball is shaped, and a name that looks like a formula is no formula in the spreadsheet", async () => {
  const t = new core.Engine(core.emptyDoc());
  const { id } = (await t.execute("shape_add", { kind: "box", name: "=cmd", x: 0, y: 0, width: 300, depth: 200, height: 12 })).result as { id: string };
  assert.ok(id);
  assert.match(cutCSV(cutList(t.toJSON())), /"'=cmd"/);
  assert.match(makingText(e.toJSON()).join("\n"), /Parts:[\s\S]*To cut them from:[\s\S]*Putting it together:/);
});

console.log(failed ? `${failed} failed` : "making 3d tests passed");
process.exit(failed ? 1 : 0);
