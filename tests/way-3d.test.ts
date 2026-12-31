/**
 * 3D's two ways in (autora-3d/src/autora/way.ts): which tools the menu holds follows the work, and what each side starts from
 * (core/starts.ts): clay that can be sculpted, and machine parts made to size.
 */
import assert from "node:assert/strict";
import { wayOf } from "../autora-3d/src/autora/way";
import { addShape } from "../autora-3d/src/core/ops";
import { emptyDoc, parseDoc, savedDoc, type Doc } from "../autora-3d/src/core/doc";
import { CLAYS, READY, addClay, addReady, toClay, type Clay } from "../autora-3d/src/core/starts";
import { solidOf } from "../autora-3d/src/physics/solid";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";

async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
let count = 0;
const ids = (kind: string) => `${kind}-${++count}`;
const none = new Set<string>();
const size = (doc: Doc, id: string) => { const { min, max } = solidOf(doc.bodies.find((b) => b.id === id)!)!.box; return max.map((v, k) => v - min[k]!); };
await initManifold();

await test("the way in follows what is picked, then what the model is, and the person's word before both", () => {
  const plain = addShape(emptyDoc(), ids, { kind: "box" }).doc;
  assert.equal(wayOf({ bodies: plain.bodies, selected: [], built: none }), null, "a plain box says nothing yet, so nothing is put away");
  const both = addReady(addClay(emptyDoc(), ids, "ball").doc, ids, { kind: "gear" });
  const [clay, gear] = both.doc.bodies;
  const of = (selected: typeof both.doc.bodies, chosen?: "form" | "machine") => wayOf({ bodies: both.doc.bodies, selected, built: none, chosen });
  assert.equal(of([]), null);
  assert.equal(of([clay!]), "form");
  assert.equal(of([gear!]), "machine");
  assert.equal(of([gear!], "form"), "form");
  const plus = addShape(addReady(both.doc, ids, { kind: "nut" }).doc, ids, { kind: "box" }).doc;
  assert.equal(wayOf({ bodies: plus.bodies, selected: [plus.bodies.at(-1)!], built: none }), "machine", "a plain box among parts goes with them");
  assert.equal(wayOf({ bodies: plus.bodies, selected: [clay!], built: none }), "form", "the clay among them is still clay");
  assert.equal(wayOf({ bodies: [clay!], selected: [], built: new Set([clay!.id]) }), "machine", "a surface that a joint holds is a part");
});

await test("the way that was asked for is kept with the model", () => {
  const doc = { ...emptyDoc(), way: "machine" as const };
  assert.equal(parseDoc(JSON.parse(JSON.stringify(savedDoc(doc))))?.way, "machine");
  assert.equal(parseDoc({ ...savedDoc(doc), way: "sideways" })?.way, undefined);
});

await test("every lump of clay is a closed shape to sculpt, standing on the ground beside what is there", () => {
  let doc = emptyDoc();
  for (const kind of Object.keys(CLAYS) as Clay[]) {
    const r = addClay(doc, ids, kind);
    const s = solidOf(r.doc.bodies.at(-1)!)!;
    assert.ok(r.doc.bodies.at(-1)!.mesh && s.volume > 1e4 && Math.abs(s.box.min[2]) < 1, kind);
    const others = doc.bodies.map((b) => solidOf(b)!.box.max[0]);
    if (others.length) assert.ok(s.box.min[0] > Math.max(...others), `${kind} stands clear`);
    doc = r.doc;
  }
});

await test("a shape made to size turns into clay of the same size, fine enough for the brush", () => {
  for (const kind of ["box", "cylinder"] as const) {
    const made = addShape(emptyDoc(), ids, { kind });
    const was = { size: size(made.doc, made.result.id), volume: solidOf(made.doc.bodies[0]!)!.volume };
    const { doc } = toClay(made.doc, ids, made.result.id);
    assert.equal(doc.bodies.length, 1);
    const b = doc.bodies[0]!;
    assert.ok(b.mesh!.indices.length / 3 > 2000, `${b.mesh!.indices.length / 3} triangles`);
    size(doc, b.id).forEach((v, k) => assert.ok(Math.abs(v - was.size[k]!) < 0.1));
    assert.ok(Math.abs(solidOf(b)!.volume - was.volume) < was.volume * 0.01, kind);
    const edges = new Map<string, number>();
    const t = b.mesh!.indices;
    for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) { const key = [t[i + e]!, t[i + ((e + 1) % 3)]!].sort((x, y) => x - y).join(); edges.set(key, (edges.get(key) ?? 0) + 1); }
    assert.ok([...edges.values()].every((n) => n === 2), `${kind} has no cracks to open under the brush`);
    assert.throws(() => toClay(doc, ids, b.id), /already/);
  }
});

await test("every ready-made part comes out whole, in steel and to the size asked for", () => {
  for (const kind of Object.keys(READY)) {
    const r = addReady(emptyDoc(), ids, { kind });
    for (const b of r.doc.bodies) assert.ok(solidOf(b)!.volume > 0 && b.physical?.madeOf === "steel", kind);
    assert.equal(r.doc.groups.length, r.result.ids.length > 1 ? 1 : 0, kind);
  }
  const gear = addReady(emptyDoc(), ids, { kind: "gear", numbers: { teeth: 30, module: 1.5 } });
  assert.ok(Math.abs(size(gear.doc, gear.result.ids[0]!)[0]! - 48) < 0.5, "30 teeth of 1.5 are 48 mm across their tips");
  assert.throws(() => addReady(emptyDoc(), ids, { kind: "gear", numbers: { teeth: 2 } }), /6 or more/);
  assert.throws(() => addReady(emptyDoc(), ids, { kind: "piston" }), /There are|No ready/);
});

console.log("way-3d: all passed");
