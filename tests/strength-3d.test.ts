/**
 * Autora 3D's strength test (physics_load): how far a load bends a part, how much it takes, and when it tips over instead,
 * against what beam theory and plain balance say. Needs the engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/strength-3d.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

if (!fs.existsSync(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url))) {
  console.log("  skip  the 3D engine is not built (npm --prefix autora-3d run build:engine)");
  process.exit(0);
}
const core = await import(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url).href);
await core.initManifold();

const G = 9.81;
/** Stiffness and strength, MPa, as in autora-3d/src/physics/matter.ts. */
const PINE = { stiff: 9000, strength: 40 };

const model = () => {
  const e = new core.Engine(core.emptyDoc());
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
    return r.result as any;
  };
  const made = async (madeOf: string, args: Record<string, unknown>): Promise<string> => {
    const { id } = await run("shape_add", { kind: "box", ...args });
    await run("physics_set", { ids: [id], madeOf });
    return id;
  };
  return { e, run, made };
};
/** Within this part of what was expected. */
const about = (a: number, b: number, part: number, what: string) => assert.ok(Math.abs(a - b) <= part * Math.abs(b), `${what}: ${a}, expected ${b} give or take ${part * 100}%`);

await test("a shelf bolted at one end bends and gives way where beam theory says", async () => {
  const { run, made } = model();
  const id = await made("pine", { x: 0, y: 0, width: 400, depth: 100, height: 12 });
  const r = await run("physics_load", { ids: [id], newtons: 40, held: "left", at: { x: 195, y: 0, z: 12 } });
  const across = (100 * 12 ** 3) / 12;
  const own = r.tested.kg * G;
  about(r.bendsMm, (40 * 395 ** 3) / (3 * PINE.stiff * across) + (own * 400 ** 3) / (8 * PINE.stiff * across), 0.08, "the bend");
  // What bends it at the wall is the load and its own weight; it gives way when that comes to the strength of the wood.
  about(r.holdsUpToKg * G, (PINE.strength * across) / 6 / 395 - (own * 200) / 395, 0.1, "what it takes");
  assert.ok(r.weakest.at.x < -170, `weakest by the wall: ${JSON.stringify(r.weakest)}`);
  assert.equal(r.holds, true);
});

await test("a board laid across two blocks sags as one that is free to turn at its ends", async () => {
  const { run, made } = model();
  await made("pine", { name: "Left", x: -190, y: 0, width: 20, depth: 100, height: 80 });
  await made("pine", { name: "Right", x: 190, y: 0, width: 20, depth: 100, height: 80 });
  const board = await made("pine", { name: "Board", x: 0, y: 0, width: 400, depth: 100, height: 12, elevation: 80 });
  const spot = await run("physics_load", { ids: [board], newtons: 200 });
  const free = (200 * 360 ** 3) / (48 * PINE.stiff * ((100 * 12 ** 3) / 12));
  assert.ok(spot.bendsMm > free * 0.85 && spot.bendsMm < free * 1.2, `${spot.bendsMm}, expected about ${free}`);
  const spread = await run("physics_load", { ids: [board], newtons: 200, over: "face" });
  about(spread.bendsMm / spot.bendsMm, 0.625, 0.12, "spread out, it bends five eighths as far");
  assert.ok(spread.holdsUpToKg > spot.holdsUpToKg * 1.5);
});

await test("a small table tips where its balance says, before it breaks", async () => {
  const { run, made } = model();
  await made("oak", { name: "Foot", x: 0, y: 0, width: 200, depth: 200, height: 20 });
  await made("oak", { name: "Post", x: 0, y: 0, width: 60, depth: 60, height: 280, elevation: 20 });
  await made("oak", { name: "Top", x: 0, y: 0, width: 400, depth: 400, height: 20, elevation: 300 });
  const edge = await run("physics_load", { kg: 50, at: { x: 190, y: 0, z: 320 } });
  // Its weight turns it back about the foot's edge, 100 mm from the middle; the load turns it over, 90 mm outside.
  about(edge.tipsAtKg, (edge.tested.kg * 100) / 90, 0.05, "tips");
  assert.equal(edge.holds, false);
  assert.match(edge.why, /tips/);
  const middle = await run("physics_load", { kg: 50 });
  assert.equal(middle.holds, true, JSON.stringify(middle));
  assert.equal(middle.tipsAtKg, undefined, "on its middle it never would");
  const bolted = await run("physics_load", { kg: 1, at: { x: 190, y: 0, z: 320 }, held: "bottom" });
  assert.equal(bolted.tipsAtKg, undefined, "nor when it is bolted down");
});

await test("what it is made of decides: steel takes more than pine, glass breaks where it is pulled", async () => {
  const { run, made, e } = model();
  const id = await made("pine", { x: 0, y: 0, width: 200, depth: 50, height: 8 });
  const holds = async () => (await run("physics_load", { ids: [id], kg: 1, held: "left", at: { x: 95, y: 0, z: 8 } })).holdsUpToKg;
  const pine = await holds();
  await run("physics_set", { ids: [id], madeOf: "steel" });
  about((await holds()) / pine, 250 / PINE.strength, 0.1, "steel against pine");
  await run("physics_set", { ids: [id], madeOf: "glass" });
  about((await holds()) / pine, 35 / PINE.strength, 0.15, "glass against pine");
  assert.equal(e.getDoc().bodies.length, 1);
});

await test("something long and thin that is squeezed folds long before its material gives way (Euler)", async () => {
  // Bolted at the foot and free at the top it folds at pi^2 E I / 4 L^2.
  const euler = (E: number, w: number, t: number, L: number) => (Math.PI ** 2 * E * ((w * t ** 3) / 12)) / (4 * L * L);
  for (const [madeOf, E, w, t, L] of [["steel", 200000, 10, 10, 1000], ["plastic", 3000, 20, 5, 300]] as const) {
    const { run, made } = model();
    const id = await made(madeOf, { x: 0, y: 0, width: w, depth: t, height: L });
    const r = await run("physics_load", { ids: [id], kg: 100, held: "bottom" });
    about(r.holdsUpToKg * G, euler(E, w, t, L), 0.12, `${madeOf} strut`);
    assert.equal(r.holds, false);
    assert.match(r.why, /buckles/);
    assert.ok(r.materialHoldsKg > r.bucklesAtKg * 20, "far less than the material would take");
  }
  const { run, made } = model();
  const id = await made("pine", { x: 0, y: 0, width: 50, depth: 50, height: 50 });
  assert.equal((await run("physics_load", { ids: [id], kg: 10 })).bucklesAtKg, undefined, "a block does not");
});

await test("a sculpted shape is tested as well as an exact one, and testing changes nothing", async () => {
  const { run, e } = model();
  // A square bar turned about its length: none of its long faces runs along x, y or z, and a square is as stiff every way.
  await run("sculpt_blend", { name: "Bar", parts: [{ kind: "box", at: { x: 0, y: 0, z: 30 }, radii: { x: 100, y: 12, z: 12 }, turn: { x: 30, y: 0, z: 0 } }], detail: 96 });
  const before = JSON.stringify(e.getDoc());
  const id = e.getDoc().bodies[0].id;
  const r = await run("physics_load", { ids: [id], newtons: 100, held: "left", at: { x: 95, y: 0, z: 45 } });
  about(r.bendsMm, (100 * 195 ** 3) / (3 * 3000 * (24 ** 4 / 12)), 0.2, "the bend");
  assert.equal(JSON.stringify(e.getDoc()), before);
});

await test("bad asks are refused in plain words", async () => {
  const { e, made } = model();
  const refuse = async (args: Record<string, unknown>, words: RegExp, name = "physics_load") => {
    const r = await e.execute(name, args);
    assert.ok(!r.ok && words.test(`${r.error} ${r.hint ?? ""}`), `${JSON.stringify(args)}: ${JSON.stringify(r)}`);
  };
  await refuse({ kg: 1 }, /nothing visible/);
  const one = await made("pine", { x: 0, y: 0, width: 20, depth: 20, height: 20 });
  await made("pine", { x: 100, y: 0, width: 20, depth: 20, height: 20 });
  await refuse({}, /kg or newtons/);
  await refuse({ kg: -1 }, /more than nothing/);
  await refuse({ kg: 1 }, /Box 2 does not touch the rest/); // it says which
  await refuse({ kg: 1, ids: ["nope"] }, /No visible shape/);
  await refuse({ kg: 1, ids: [one], held: "sideways" }, /held must be/);
  await refuse({ commands: [{ tool: "physics_load", args: { kg: 1 } }] }, /cannot be part of a batch/, "batch");
});
console.log("strength-3d ok");
