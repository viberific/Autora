/**
 * Two changes made to one document at the same time, both kept (src/lib/together.ts).
 *
 *   npx tsx tests/together.test.ts
 */
import assert from "node:assert/strict";
import { together } from "../src/lib/together";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed++; console.log(`  ok  ${name}`); }

const piece = (id: string, more: Record<string, unknown> = {}) => ({ id, x: 0, y: 0, title: id, ...more });
const doc = { name: "Canvas", pieces: [piece("a"), piece("b"), piece("c")], values: { speed: 1 } as Record<string, unknown> };
type Doc = typeof doc;
const change = (fn: (d: Doc) => void): Doc => { const d = structuredClone(doc); fn(d); return d; };
const ids = (d: Doc) => d.pieces.map((p) => p.id).join("");

test("one piece moved here, another changed there: both are kept, and nothing is lost", () => {
  const r = together(doc, change((d) => { d.pieces[0]!.x = 40; }), change((d) => { d.pieces[1]!.title = "Boats"; d.values.wind = 3; }));
  assert.deepEqual(r.doc, change((d) => { d.pieces[0]!.x = 40; d.pieces[1]!.title = "Boats"; d.values.wind = 3; }));
  assert.deepEqual(r.lost, []);
});

test("one piece moved here and renamed there is moved and renamed", () => {
  const r = together(doc, change((d) => { d.pieces[0]!.x = 40; }), change((d) => { d.pieces[0]!.title = "Boats"; }));
  assert.deepEqual([r.doc.pieces[0], r.lost], [piece("a", { x: 40, title: "Boats" }), []]);
});

test("the same value changed by both is theirs, and it is said which", () => {
  const r = together(doc, change((d) => { d.pieces[0]!.x = 40; d.pieces[2]!.y = 9; }), change((d) => { d.pieces[0]!.x = 80; }));
  assert.deepEqual([r.doc.pieces[0]!.x, r.doc.pieces[2]!.y, r.lost], [80, 9, ["pieces.a.x"]]);
});

test("what either added is there, beside what it was put beside", () => {
  const r = together(doc, change((d) => { d.pieces.splice(1, 0, piece("m")); }), change((d) => { d.pieces.splice(2, 0, piece("t")); d.pieces.push(piece("u")); }));
  assert.deepEqual([ids(r.doc), r.lost], ["ambtcu", []]);
  assert.equal(ids(together(doc, change((d) => { d.pieces.unshift(piece("m")); }), change((d) => { d.pieces[0]!.x = 1; })).doc), "mabc");
});

test("what either took away is gone, unless the other had worked on it", () => {
  assert.equal(ids(together(doc, change((d) => { d.pieces.shift(); }), change((d) => { d.pieces.pop(); })).doc), "b");
  const mineGone = together(doc, change((d) => { d.pieces.shift(); }), change((d) => { d.pieces[0]!.title = "Boats"; }));
  assert.deepEqual([ids(mineGone.doc), mineGone.lost], ["abc", ["pieces.a"]]);
  const theirsGone = together(doc, change((d) => { d.pieces[0]!.title = "Boats"; }), change((d) => { d.pieces.shift(); }));
  assert.deepEqual([ids(theirsGone.doc), theirsGone.lost], ["abc", []], "the work done here stays");
});

test("an order changed by one is kept with what the other added", () => {
  assert.equal(ids(together(doc, change((d) => { d.pieces.reverse(); }), change((d) => { d.pieces.push(piece("t")); })).doc), "ctba");
  assert.equal(ids(together(doc, change((d) => { d.pieces.push(piece("m")); }), change((d) => { d.pieces.reverse(); })).doc), "cmba");
});

test("a list of plain values, or of things with nothing to tell them apart, is one value", () => {
  const rows = { rows: [["Amble", 12], ["Blyth", 7]] };
  assert.deepEqual(together(rows, { rows: [...rows.rows, ["Craster", 2]] }, rows).doc.rows.length, 3);
  const r = together(rows, { rows: [...rows.rows, ["Craster", 2]] }, { rows: [["Amble", 13]] });
  assert.deepEqual([r.doc, r.lost], [{ rows: [["Amble", 13]] }, ["rows"]]);
  const twins = { list: [{ name: "x", v: 1 }, { name: "x", v: 2 }] };
  assert.deepEqual(together(twins, { list: [{ name: "x", v: 9 }, { name: "x", v: 2 }] }, { list: [{ name: "x", v: 1 }] }).lost, ["list"]);
});

test("a game's things are known by their uuid or their name", () => {
  const game = { layouts: [{ name: "Scene", instances: [{ persistentUuid: "u1", x: 0 }, { persistentUuid: "u2", x: 0 }], objects: [{ name: "Player", speed: 1 }] }] };
  const here = structuredClone(game), there = structuredClone(game);
  here.layouts[0]!.instances[1]!.x = 50;
  there.layouts[0]!.objects.push({ name: "Coin", speed: 0 });
  const r = together(game, here, there);
  assert.deepEqual([r.doc.layouts[0]!.instances[1]!.x, r.doc.layouts[0]!.objects.length, r.lost], [50, 2, []]);
});

console.log(`\n${passed} passed`);
