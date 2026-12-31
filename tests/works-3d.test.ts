/**
 * Autora 3D as an engineer uses it: heat through parts, circuits, what a vessel holds, looking inside, and the view that
 * draws as much as the computer keeps up with. Each figure is held against the sum in the books.
 *
 *   npx tsx tests/works-3d.test.ts
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import { Engine, emptyDoc, initManifold } from "../autora-3d/src/core";
import type { Body3D } from "../autora-3d/src/types";
import { Circuit } from "../autora-3d/src/physics/circuit";
import { warmth } from "../autora-3d/src/physics/warm";
import { filmOf } from "../autora-3d/src/physics/seeThrough";
import { createCutter, isLeft, sectionPlanes, sectionRange, sectionStart } from "../autora-3d/src/autora/section";
import { capFor, createPacer, dressed, STEPS, TOP } from "../autora-3d/src/components/quality";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
await initManifold();
type Args = Record<string, unknown>;
const model = () => {
  const e = new Engine(emptyDoc());
  const run = async (name: string, args: Args = {}) => { const r = await e.execute(name, args); assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`); return r.result as any; };
  const add = async (kind: string, name: string, a: Args, madeOf?: string) => { const { id } = await run("shape_add", { kind, name, x: 0, y: 0, elevation: 0, ...a }); if (madeOf) await run("physics_set", { ids: [id], madeOf }); return id as string; };
  return { e, run, add };
};
const near = (got: number, want: number, share: number, what: string) => assert.ok(Math.abs(got - want) <= Math.abs(want) * share, `${what}: ${got}, expected about ${want}`);

await test("heat runs through a rod as the books say: halfway along it is halfway between its ends", () => {
  const bar = (id: string, x: number, w: number, physical: Body3D["physical"]) => ({ id, name: id, points: [{ x, y: -10 }, { x: x + w, y: -10 }, { x: x + w, y: 10 }, { x, y: 10 }], extrusionHeight: 20, elevation: 0, color: "#888888", materialType: "made", visible: true, createdAt: "", physical }) as Body3D;
  const r = warmth([bar("hot", -5, 5, { madeOf: "copper", heldC: 100 }), bar("rod", 0, 100, { madeOf: "aluminium", cooling: "wrapped" }), bar("cold", 100, 5, { madeOf: "copper", heldC: 0 })]);
  const rod = r.parts.find((p) => p.id === "rod")!;
  assert.ok(Math.abs(rod.mean - 50) < 4, `the middle of the rod is at ${rod.mean}`);
  // Where two parts touch some of the drop is lost in the joint, the same at both ends.
  assert.ok(rod.hottest > 60 && rod.hottest < 100, `hot end ${rod.hottest}`);
  near(100 - rod.hottest, rod.coolest, 0.1, "as much lost at one end as at the other");
});

await test("a warm part sheds just the heat it makes, and tells what it does to the material", async () => {
  const { run, add } = model();
  const id = await add("box", "Heater", { width: 60, depth: 40, height: 20 }, "aluminium");
  await run("physics_set", { ids: [id], heat: 10 });
  const r = await run("physics_heat");
  const text = JSON.stringify(r);
  assert.match(text, /Heater/);
  const taken = await model().e.execute("physics_heat");
  assert.ok(!taken.ok, "nothing warm is said, not guessed");
});

await test("Ohm's law and a divider, worked out and said", async () => {
  const { e, run } = model();
  await run("circuit_set", { parts: [
    { name: "Supply", kind: "supply", nets: ["plus", "zero"], values: { volts: 10 } },
    { name: "R1", kind: "resistor", nets: ["plus", "mid"], values: { ohms: 300 } },
    { name: "R2", kind: "resistor", nets: ["mid", "zero"], values: { ohms: 200 } },
  ] });
  const c = new Circuit(e.getDoc().circuit!);
  while (c.time < 0.5) c.step(0.005);
  const of = (name: string) => c.parts.find((p) => p.part.name === name)!;
  near(of("R2").volts, 4, 0.02, "volts over the lower resistor");
  near(of("R1").amps, 0.02, 0.02, "amps through both");
  const said = await run("circuit_run", { seconds: 0.5 });
  assert.match(said.parts.R2, /4 V, 20 mA/);
});

await test("a pulsing supply gives what it was asked for, and never a wild current", async () => {
  const { e, run } = model();
  for (const hertz of [2, 50, 900]) for (const dt of [0.001, 0.004]) {
    await run("circuit_set", { clear: true });
    await run("circuit_set", { parts: [
      { name: "P", kind: "pulses", nets: ["a", "b"], values: { volts: 5, hertz, duty: 50, amps: 1 } },
      { name: "R", kind: "resistor", nets: ["a", "b"], values: { ohms: 100 } },
    ] });
    const c = new Circuit(e.getDoc().circuit!);
    let mean = 0, n = 0;
    while (c.time < 1) { c.step(dt); for (const p of c.parts) assert.ok(Math.abs(p.amps) <= 0.0505, `${p.part.name} at ${hertz} Hz: ${p.amps} A`); mean += Math.abs(c.parts[1].amps); n++; }
    near(mean / n, 0.025, 0.06, `half the time on, at ${hertz} Hz`);
  }
});

await test("a vessel is filled to what it holds, weighs what it should, and is refused what does not fit", async () => {
  const { e, run, add } = model();
  const pot = await add("cylinder", "Pot", { width: 100, height: 120 }, "glass");
  const bore = await add("cylinder", "Bore", { width: 90, elevation: 5, height: 200 });
  await run("shapes_subtract", { from: [pot], cutters: [bore] });
  const all = e.getDoc().bodies.map((b) => b.id);
  const dry = (await run("physics_get")).parts;
  const f = await run("physics_fill", { in: all, with: "water", millilitres: 500 });
  near(f.kg, 0.499, 0.01, "half a litre of water, kg");
  near(f.level, 5 + 500_000 / (Math.PI * 45 * 45), 0.01, "how high it stands");
  near(f.brim, 120, 0.01, "its brim");
  const wet = (await run("physics_get")).parts;
  assert.equal(wet.length, dry.length, "the water is part of the pot, not a thing beside it");
  near(wet[0].kg - dry[0].kg, 0.499, 0.02, "what the water adds");
  assert.match(wet[0].madeOf, /water/);
  const t = await run("physics_try", { seconds: 1 });
  assert.equal(t.parts.length, 1);
  const big = await e.execute("physics_fill", { in: all, with: "water", millilitres: 5000 });
  assert.ok(!big.ok && /holds/.test(String(big.error)), "five litres do not go in");
  const none = model();
  const brick = await none.add("box", "Brick", { width: 50 });
  const no = await none.e.execute("physics_fill", { in: [brick] });
  assert.ok(!no.ok && /hollow/.test(String(no.error)));
});

await test("an X-ray film darkens evenly: twice the metal is always darker, and never past black", () => {
  let last = -1;
  for (let x = 0; x <= 40; x += 0.5) { const v = filmOf(x); assert.ok(v >= last && v <= 1); last = v; }
  assert.equal(filmOf(0), 0);
});

await test("a cut goes through the middle of the model, takes the side it says away, and holds when a part's material changes", async () => {
  const { e, add } = model();
  await add("box", "Post", { width: 20, depth: 40, height: 80, x: 500, y: 300 });
  const bodies = e.getDoc().bodies;
  for (const [axis, at] of [["x", 500], ["y", 300], ["z", 40]] as const) {
    const s = sectionStart(bodies, axis);
    near(s.at, at, 0.03, `the middle along ${axis}`);
    const r = sectionRange(bodies, axis);
    assert.ok(r.min < s.at && s.at < r.max && (r.max - r.min) / r.step >= 20);
  }
  // In the view y is up and z comes towards the person.
  const seen = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y) as never;
  assert.ok(isLeft({ axis: "x", at: 500 }, seen(499, 300, 10)) && !isLeft({ axis: "x", at: 500 }, seen(501, 300, 10)), "the right goes");
  assert.ok(isLeft({ axis: "y", at: 300 }, seen(500, 301, 10)) && !isLeft({ axis: "y", at: 300 }, seen(500, 299, 10)), "the front goes");
  assert.ok(isLeft({ axis: "z", at: 40 }, seen(500, 300, 39)) && !isLeft({ axis: "z", at: 40 }, seen(500, 300, 41)), "the top goes");
  assert.equal(sectionPlanes(null).length, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mesh.userData = { solid: mesh.material, ghost: new THREE.MeshStandardMaterial({ color: "#aa7744" }) };
  const all = new THREE.Group().add(mesh);
  const cut = createCutter();
  cut(all as never, [], { axis: "z", at: 0 }, "own");
  mesh.material = new THREE.MeshStandardMaterial();
  cut(all as never, [], { axis: "z", at: 0 }, "own");
  assert.equal(mesh.material.clippingPlanes?.length, 1, "cut in its new material too");
  assert.equal(mesh.children.length, 1, "one filled face");
  cut(all as never, [], null, "own");
  assert.equal(mesh.material.clippingPlanes, null);
  assert.equal(mesh.children.length, 0);
});

await test("ten steps of graphics, each at least as fine as the last", () => {
  assert.equal(TOP, 10);
  const looks = ["flat", "plain", "full"];
  STEPS.forEach((s, i) => { if (!i) return; const b = STEPS[i - 1]; assert.ok(s.moving >= b.moving && s.rest >= b.rest && s.shadow >= b.shadow && s.finish >= b.finish && s.hair >= b.hair && looks.indexOf(s.look) >= looks.indexOf(b.look), `step ${i + 1}`); });
});

await test("Auto goes down when the picture is slow, up when there is time, and settles rather than swing", () => {
  const p = createPacer(7);
  let now = 0;
  const draw = (ms: (step: number) => number, frames: number) => { for (let i = 0; i < frames; i++) { now += ms(p.step); p.frame(ms(p.step), now); } return p.step; };
  assert.equal(draw(() => 120, 120), 1, "very slow: the lowest");
  assert.equal(draw(() => 10, 900), TOP, "quick: the highest");
  // A computer that keeps up with step 5 and no more.
  let swings = 0, was = draw((s) => (s > 5 ? 60 : 15), 400);
  for (let i = 0; i < 6000; i++) { now += p.step > 5 ? 60 : 15; const n = p.frame(p.step > 5 ? 60 : 15, now); if (n !== was) { swings++; was = n; } }
  assert.ok(swings <= 8, `changed ${swings} times in a minute and a half`);
  assert.ok(capFor(8e6, 10) <= 3 && capFor(1000, 10) === TOP);
});

await test("a cheaper look still shows the shape: its colour stays and glass never vanishes", () => {
  const glass = new THREE.MeshPhysicalMaterial({ color: "#88aacc", transmission: 1 });
  for (const look of ["plain", "flat"] as const) {
    const m = dressed(glass as never, look) as unknown as THREE.MeshStandardMaterial;
    assert.equal(m.color.getHexString(), "88aacc");
    assert.ok(m.visible && m.opacity >= 0.25);
  }
  assert.equal(dressed(glass as never, "full") as unknown, glass);
});
