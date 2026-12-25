/**
 * Autora 3D: what a model is told to be from its parts (wheels, which way it rolls, where it is at home), how it comes apart,
 * holding a two-wheeler upright, a part held by its joints, and shapes on a wall cut and joined.
 * Needs the engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/apart-3d.test.ts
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
await core.initPhysics();

type V3 = [number, number, number];
const model = () => {
  const e = new core.Engine(core.emptyDoc());
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
    return r.result as any;
  };
  const box = async (name: string, at: V3, size: V3): Promise<string> =>
    (await run("shape_add", { kind: "box", name, x: at[0], y: at[1], elevation: at[2], width: size[0], depth: size[1], height: size[2] })).id;
  const about = () => core.aboutOf(core.planOf(e.getDoc()), e.getDoc().groups);
  return { e, run, box, about };
};

/** Something drawn on the front of an upright board (numbers from the board's middle) and pushed out of it. */
const onWall = async (m: ReturnType<typeof model>, wall: string, sketch: Record<string, unknown>, height: number, name: string): Promise<string> => {
  const made = await m.run("shape_draw", { ...sketch, surface: { wallOf: wall, wall: 0 }, height, name });
  return made.id ?? made.shapes[0].id;
};

/** Two wheels in line, drawn on a wall's face, and a board beside them. */
const scooter = async () => {
  const m = model();
  const board = await m.box("Board", [0, 0, 180], [1000, 60, 40]);
  const wall = await m.box("Wall", [0, 0.5, 0], [2000, 1, 400]);
  const wheels: string[] = [];
  for (const [name, x] of [["Back wheel", -400], ["Front wheel", 400]] as const) {
    const id = await onWall(m, wall, { form: "circle", center: { x, y: -60 }, radius: 140 }, 30, name);
    await m.run("shape_move", { ids: [id], by: { x: 0, y: -35, z: 0 } });
    wheels.push(id);
  }
  await m.run("shape_delete", { ids: [wall] });
  return { ...m, board, wheels };
};

await test("where a thing is at home follows its size, its name and its wheels", async () => {
  const toy = model();
  await toy.box("Car", [0, 0, 0], [120, 60, 40]);
  assert.equal(toy.about().place, "bench", "a toy is a thing on a table, whatever it is called");
  const table = model();
  await table.box("Table top", [0, 0, 700], [1300, 700, 30]);
  await table.box("Foot", [0, 0, 0], [600, 400, 700]);
  assert.equal(table.about().place, "room");
  const shed = model();
  await shed.box("Walls", [0, 0, 0], [3000, 2400, 2100]);
  assert.equal(shed.about().place, "park");
  assert.equal(shed.about().balances, false);
});

await test("taken apart, no two parts are in each other's way, the biggest stays, and nothing is under the ground", async () => {
  const m = model();
  const ids = [await m.box("Case", [0, 0, 0], [200, 120, 60]), await m.box("Lid", [0, 0, 60], [200, 120, 8]), await m.box("Drawer", [0, -50, 10], [60, 100, 30]), await m.box("Knob", [0, 0, 68], [20, 20, 12])];
  await m.run("joint_set", { kind: "slider", a: ids[2], b: ids[0], axis: "y" });
  await m.run("joint_set", { kind: "hinge", a: ids[1], b: ids[0] });
  for (const into of ["parts", "shapes"] as const) {
    const plan = core.planOf(m.e.getDoc());
    const { far, parts } = core.apartOf(plan, into);
    assert.equal(far.size, 4);
    assert.equal(parts.length, plan.parts.length);
    const boxes = plan.parts.flatMap((p: any) => p.bodies.map((b: any) => {
      const off = far.get(b.id) as V3;
      const xs = b.points.map((q: any) => q.x), ys = b.points.map((q: any) => q.y);
      const lo = b.elevation ?? 0;
      return { name: b.name, min: [Math.min(...xs) + off[0], Math.min(...ys) + off[1], lo + off[2]], max: [Math.max(...xs) + off[0], Math.max(...ys) + off[1], lo + b.extrusionHeight + off[2]] };
    }));
    for (const a of boxes) {
      assert.ok(a.min[2] > -0.01, `${a.name} is under the ground`);
      if (into === "shapes") for (const b of boxes) assert.ok(a === b || [0, 1, 2].some((k) => a.min[k] >= b.max[k] - 0.01 || b.min[k] >= a.max[k] - 0.01), `${a.name} is in ${b.name}`);
    }
  }
  const { far } = core.apartOf(core.planOf(m.e.getDoc()), "parts");
  const [home, drawer] = [far.get(ids[0]) as V3, far.get(ids[2]) as V3];
  assert.deepEqual([home[0], home[1]], [0, 0], "the case stays");
  assert.ok(drawer[1] < -50 && Math.abs(drawer[0]) < 0.01, `the drawer comes out along its slide: ${drawer}`);
});

await test("a two-wheeler is known as one, falls over by itself, stays up with a rider, and still rolls", async () => {
  const m = await scooter();
  const [back, front] = m.wheels as [string, string];
  await m.run("joint_set", { kind: "hinge", name: "Back axle", a: back, b: m.board, axis: "y", motor: { speed: 60, strength: 5 } });
  await m.run("joint_set", { kind: "hinge", name: "Front axle", a: front, b: m.board, axis: "y" });
  const about = m.about();
  assert.equal(about.wheels.length, 2, JSON.stringify(about));
  assert.ok(about.balances && about.place === "road", JSON.stringify(about));
  assert.ok(Math.min(about.heading, 180 - about.heading) < 1, `it rolls along x: ${about.heading}`);
  const expect = [{ what: "stands", shape: m.board }];
  const pushes = [{ on: m.board, newtons: 5, towards: 90, seconds: 0.3 }];
  const alone = await m.run("physics_try", { seconds: 3, pushes, expect });
  assert.equal(alone.checks[0].pass, false, JSON.stringify(alone.checks));
  assert.match(alone.balance, /upright: true/);
  const ridden = await m.run("physics_try", { seconds: 3, pushes, upright: true, expect: [...expect, { what: "moves", shape: m.board, value: 1000 }] });
  assert.deepEqual(ridden.checks.map((c: any) => c.pass), [true, true], JSON.stringify(ridden.checks));
});

await test("a lever is tested where its joint holds it, not by the ground far below", async () => {
  const m = model();
  const post = await m.box("Post", [0, 0, 0], [60, 60, 500]);
  const lever = await m.box("Lever", [180, -45, 400], [400, 30, 20]);
  await m.run("physics_set", { ids: [post, lever], madeOf: "steel" });
  await m.run("joint_set", { kind: "hinge", a: lever, b: post, axis: "y", at: { x: 0, y: -45, z: 410 } });
  const r = await m.run("physics_load", { ids: [lever], kg: 5, at: { x: 375, y: -45, z: 420 } });
  assert.equal(r.held, "joints", JSON.stringify(r));
  // A steel cantilever 375 long, 30 x 20: d = F L^3 / (3 E I) = 0.22 mm.
  assert.ok(r.bendsMm > 0.13 && r.bendsMm < 0.32, `bends ${r.bendsMm}`);
  const r2 = await m.e.execute("physics_load", { ids: [post], kg: 5, held: "joints" });
  assert.ok(!r2.ok && /No joint/.test(r2.error), JSON.stringify(r2));
});

await test("a shape drawn on a wall is cut and joined like any other", async () => {
  const m = model();
  const wall = await m.box("Wall", [0, 0, 0], [400, 20, 400]);
  const plate = await onWall(m, wall, { form: "rectangle", from: { x: -80, y: -80 }, to: { x: 80, y: 80 } }, 10, "Plate");
  const hole = await onWall(m, wall, { form: "circle", center: { x: 0, y: 0 }, radius: 20 }, 10, "Hole");
  await m.run("shapes_subtract", { from: [plate], cutters: [hole] });
  const cut = m.e.getDoc().bodies.find((b: any) => b.id !== wall && (b.holes?.length || b.mesh));
  assert.ok(cut, "the plate has a hole in it");
  assert.ok(cut.frame, "and still stands on its wall");
  const more = await onWall(m, wall, { form: "rectangle", from: { x: 60, y: -20 }, to: { x: 140, y: 20 } }, 10, "Tab");
  await m.run("shapes_join", { ids: [cut.id, more] });
  const left = m.e.getDoc().bodies.filter((b: any) => b.id !== wall);
  assert.equal(left.length, 1);
  assert.ok(left[0].frame && Math.max(...left[0].points.map((p: any) => p.x)) - Math.min(...left[0].points.map((p: any) => p.x)) > 219, "one plate, out to the end of the tab");
});
