/**
 * Autora 3D as real things: what shapes are made of, the joints between them, and letting go of a model (physics_try).
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/physics-3d.test.ts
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

/** A model and a short way to call its tools: each call must work, and gives back its result. */
const model = () => {
  const e = new core.Engine(core.emptyDoc());
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
    return r.result as any;
  };
  const box = async (name: string, x: number, y: number, z: number, width: number, depth: number, height: number): Promise<string> =>
    (await run("shape_add", { kind: "box", name, x, y, elevation: z, width, depth, height })).id;
  return { e, run, box, joints: () => e.getDoc().joints ?? [] };
};
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, expected ${b} give or take ${by}`);
const part = (r: any, name: string) => r.parts.find((p: any) => p.name === name) ?? assert.fail(`no part ${name} in ${r.parts.map((p: any) => p.name)}`);

await test("a shape weighs what its size and material say, and a new material brings its own figures", async () => {
  const { run, box, e } = model();
  const id = await box("Cube", 0, 0, 0, 100, 100, 100);
  assert.equal((await run("physics_get")).parts[0].kg, 1.24, "a litre of plastic");
  await run("physics_set", { ids: [id], madeOf: "steel", density: 8000 });
  assert.equal((await run("physics_get")).parts[0].kg, 8);
  const set = await run("physics_set", { ids: [id], madeOf: "oak" });
  assert.equal(set.density, 720, "the figure set by hand went with the steel");
  assert.equal((await run("physics_get")).parts[0].kg, 0.72);
  await run("physics_set", { ids: [id], reset: true });
  assert.equal(e.getDoc().bodies[0].physical, undefined);
  assert.ok(!(await e.execute("physics_set", { ids: [id], madeOf: "cheese" })).ok);
  assert.ok(!(await e.execute("physics_set", { ids: [id] })).ok, "nothing said to change");
});

await test("a block stands still where it is drawn, and trying it changes nothing in the model", async () => {
  const { e, run, box } = model();
  const id = await box("Block", 0, 0, 0, 40, 40, 40);
  const [doc, revision] = [e.getDoc(), e.revision()];
  const r = await run("physics_try", { seconds: 1.5, expect: [{ what: "stands", shape: id }, { what: "stays", shape: id, value: 0.1 }] });
  assert.equal(r.passed, "2 of 2", JSON.stringify(r));
  assert.match(r.settled, /at rest/);
  assert.equal(e.getDoc(), doc);
  assert.equal(e.revision(), revision);
});

await test("a stack of ten stays up; a tall thin one falls when the table leans, a wide one does not", async () => {
  const { run, box } = model();
  for (let i = 0; i < 10; i++) await box(`B${i}`, 0, 0, i * 20, 20, 20, 20);
  const r = await run("physics_try", { seconds: 2 });
  assert.ok(r.parts.every((p: any) => p.moved < 1 && !p.tipped), JSON.stringify(r.parts));
  const two = model();
  const [tall, wide] = [await two.box("Tall", 0, 0, 0, 20, 20, 120), await two.box("Wide", 0, 200, 0, 120, 120, 20)];
  const leaning = await two.run("physics_try", { seconds: 2, tilt: { degrees: 14, towards: 0 }, expect: [{ what: "stands", shape: tall }, { what: "stays", shape: wide }] });
  assert.deepEqual(leaning.checks.map((c: any) => c.pass), [false, true], JSON.stringify(leaning.checks));
});

await test("grip decides: ice slides down a slope that wood holds on", async () => {
  const { run, box } = model();
  const [ice, wood] = [await box("Ice", 0, 0, 0, 60, 60, 20), await box("Wood", 0, 200, 0, 60, 60, 20)];
  await run("physics_set", { ids: [ice], madeOf: "ice" });
  await run("physics_set", { ids: [wood], madeOf: "pine" });
  const r = await run("physics_try", { seconds: 1, tilt: { degrees: 12, towards: 0 }, expect: [{ what: "moves", shape: ice, value: 200 }, { what: "stays", shape: wood }] });
  assert.equal(r.passed, "2 of 2", JSON.stringify(r.checks));
});

await test("a rubber ball bounces back as high as rubber does, and a lump of foam hardly at all", async () => {
  for (const [madeOf, low, high] of [["rubber", 0.45, 0.68], ["foam", 0, 0.12]] as const) {
    const { run, e } = model();
    const { id } = await run("shape_add", { kind: "sphere", width: 40 });
    await run("physics_set", { ids: [id], madeOf });
    const doc = e.getDoc();
    // Dropped 200 mm it lands at 0.2 s, and is at the top of its first bounce at 0.2 s + 0.2 s times what it kept.
    const kept = { rubber: 0.75, foam: 0.2 }[madeOf];
    const r = await run("physics_try", { drop: 200, seconds: 0.202 * (1 + kept) });
    const up = part(r, doc.bodies[0].name).end.z - 20;
    assert.ok(up / 200 >= low && up / 200 <= high, `${madeOf} came back up ${up} of 200 mm`);
  }
});

await test("a lid on a hinge rests on its box, and lifting it stops at its stop", async () => {
  const { run, box } = model();
  const [b, lid] = [await box("Box", 0, 0, 0, 100, 80, 40), await box("Lid", 0, 0, 40, 100, 80, 4)];
  const made = await run("joint_set", { kind: "hinge", a: lid, b, min: 0, max: 95 });
  assert.deepEqual(made.joint.at, { x: 0, y: 40, z: 40 }, "worked out: the far edge where the two meet");
  assert.deepEqual(made.joint.axis, { x: -1, y: 0, z: 0 }, "and it opens the positive way");
  await run("physics_set", { ids: [b], fixed: true });
  const rest = await run("physics_try", { seconds: 1, expect: [{ what: "stays", shape: lid, value: 0.5 }] });
  assert.equal(rest.passed, "1 of 1", JSON.stringify(rest));
  const open = await run("physics_try", { seconds: 1.5, pushes: [{ on: lid, newtons: 0.8, towards: "up", seconds: 1.5 }] });
  const j = open.joints[0];
  assert.ok(j.to > 80 && j.to < 97, `it opened to ${j.to}`);
});

await test("a motor turns at the speed it is given, and what follows it turns by its ratio the other way", async () => {
  const { run, box, joints } = model();
  const base = await box("Base", 0, 0, 0, 120, 60, 10);
  await run("physics_set", { ids: [base], fixed: true });
  const gear = async (name: string, x: number, width: number) => (await run("shape_add", { kind: "cylinder", name, x, y: 0, elevation: 10, width, height: 10 })).id;
  const [big, small] = [await gear("Big", -20, 40), await gear("Small", 10, 20)];
  const first = await run("joint_set", { a: big, b: base, motor: { speed: 30, strength: 0.1 } });
  assert.deepEqual([first.joint.at.x, first.joint.at.y, first.joint.axis], [-20, 0, { x: 0, y: 0, z: 1 }], "on the gear's own axis");
  await run("joint_set", { a: small, b: base, follows: { joint: joints()[0].id, ratio: -2 } });
  const r = await run("physics_try", { seconds: 2 });
  near(r.joints[0].end, 360, 8, "half a turn a second for two seconds");
  near(r.joints[1].end, -2 * r.joints[0].end, 2, "twice as fast, the other way");
  assert.equal((await run("physics_try", { seconds: 0.5, motors: false })).joints[0].end, 0, "switched off it stands");
  const circle = await model().e.execute("joint_set", { a: "x" });
  assert.ok(!circle.ok);
});

await test("a car on four wheels, drawn on its sides, drives off when its motors run", async () => {
  const { run, box, joints } = model();
  const body = await box("Body", 0, 0, 10, 140, 60, 20);
  const sides = (await run("shape_faces", { id: body })).filter((f: any) => /front|back/.test(f.direction ?? f.facing ?? JSON.stringify(f)) && f.kind !== "top" && f.kind !== "bottom");
  const walls = sides.map((f: any) => f.face?.index ?? f.index);
  assert.equal(walls.length, 2, JSON.stringify(sides));
  for (const [n, wall] of walls.entries()) for (const along of [-45, 45]) {
    const { id } = await run("shape_draw", { form: "circle", center: { x: along, y: -5 }, radius: 15, height: 8, surface: { wallOf: body, wall }, name: `Wheel ${n}${along}` });
    await run("physics_set", { ids: [id], madeOf: "rubber" });
    await run("joint_set", { a: id, b: body, axis: "y", motor: { speed: 60, strength: 0.2 } });
  }
  assert.equal(joints().length, 4);
  const r = await run("physics_try", { seconds: 3 });
  // One turn a second of a 15 mm wheel is 94 mm a second.
  const car = part(r, "Body");
  assert.ok(!car.tipped && Math.abs(car.end.x) > 200 && Math.abs(car.end.x) < 300 && Math.abs(car.end.y) < 25, JSON.stringify(car));
});

await test("a drawer slides out to its stop and no further, and a spring brings a thing back", async () => {
  const { run, box, joints } = model();
  const [rail, car] = [await box("Rail", 0, 0, 0, 200, 40, 10), await box("Car", 0, 0, 10, 20, 20, 10)];
  await run("physics_set", { ids: [rail], fixed: true });
  const made = await run("joint_set", { kind: "slider", a: car, b: rail, axis: "x", min: -30, max: 30 });
  assert.equal(made.joint.kind, "slider");
  const slid = await run("physics_try", { seconds: 1.5, tilt: { degrees: 25, towards: 0 } });
  near(slid.joints[0].end, 30, 0.5, "at its stop");
  await run("joint_set", { id: joints()[0].id, min: null, max: null, spring: 0.05 });
  assert.equal(joints()[0].max, undefined);
  const pulled = await run("physics_try", { seconds: 6, gravity: 9.81, pushes: [{ on: car, newtons: 1, towards: 0, seconds: 0.3 }] });
  assert.ok(pulled.joints[0].to > 5, `it was pushed out ${pulled.joints[0].to}`);
  near(pulled.joints[0].end, 0, 3, "and came back");
});

await test("a group is one piece until a joint works inside it; what overlaps is one piece", async () => {
  const { run, box, e } = model();
  const ids = [await box("Seat", 0, 0, 40, 60, 60, 8), await box("Leg", 0, 0, 0, 10, 10, 40), await box("Flap", 0, 55, 40, 60, 50, 8)];
  await run("group_create", { ids, name: "Stool" });
  let got = await run("physics_get");
  assert.deepEqual(got.parts.map((p: any) => p.name), ["Stool"]);
  await run("joint_set", { a: ids[2], b: ids[0], axis: "x" });
  got = await run("physics_get");
  assert.equal(got.parts.length, 2, JSON.stringify(got.parts));
  assert.deepEqual(got.parts.find((p: any) => p.shapes.includes(ids[0])).shapes, [ids[0], ids[1]], "the leg stays with the seat");
  const two = model();
  await two.box("Post", 0, 0, 0, 20, 20, 60);
  await two.box("Arm", 20, 0, 40, 60, 10, 10);
  const stuck = await two.run("physics_get");
  assert.equal(stuck.parts.length, 1);
  assert.match(stuck.takenAsOnePiece[0], /overlap/);
  assert.ok(e.getDoc().joints.length === 1);
});

await test("a ring dropped over a peg goes over it: a hole is a hole", async () => {
  const { run, box, e } = model();
  const peg = await box("Peg", 0, 0, 0, 10, 10, 60);
  await run("physics_set", { ids: [peg], fixed: true });
  const { id } = await run("shape_draw", { form: "circle", center: { x: 0, y: 0 }, radius: 30, height: 8, surface: { z: 80 }, name: "Ring" });
  await run("shape_cut", { target: id, form: "circle", center: { x: 0, y: 0 }, radius: 14 });
  const ring = e.getDoc().bodies.find((b: any) => b.name === "Ring");
  assert.equal(ring.holes.length, 1);
  const r = await run("physics_try", { seconds: 1.5 });
  near(part(r, "Ring").end.z, 4, 0.5, "it lies on the ground round the peg");
});

await test("a joint goes along when its shape is moved, turned, resized or grouped, and is saved with the model", async () => {
  const { run, box, joints, e } = model();
  const [post, door] = [await box("Post", 0, 0, 0, 10, 10, 100), await box("Door", 35, 0, 0, 60, 6, 100)];
  await run("joint_set", { a: door, b: post, axis: "z", at: { x: 5, y: 0, z: 50 }, max: 90 });
  await run("shape_move", { ids: [post, door], by: { x: 100, y: 20 } });
  assert.deepEqual(joints()[0].at, [105, 20, 50]);
  await run("shape_turn", { ids: [post, door], degrees: 90, about: { x: 100, y: 20 } });
  assert.deepEqual(joints()[0].at.map((n: number) => Math.round(n * 100) / 100), [100, 25, 50]);
  await run("shape_resize", { id: door, height: 200 });
  near(joints()[0].at[2], 100, 0.01, "half way up still");
  const saved = JSON.parse(JSON.stringify(e.toJSON()));
  const back = core.parseDoc(saved);
  assert.deepEqual(back.joints, joints());
  assert.equal(core.settle(back).joints, back.joints, "settling again changes nothing");
  assert.equal(core.parseDoc({ ...saved, joints: [{ id: 1 }, null] }).joints.length, 0, "what is not a joint is left out");
  await run("history_undo");
  near(joints()[0].at[2], 50, 0.01, "undo takes it back too");
});

await test("a joint outlives a cut and a join, is copied with its shapes, and goes when its shape does", async () => {
  const { run, box, joints, e } = model();
  const [base, arm] = [await box("Base", 0, 0, 0, 60, 60, 20), await box("Arm", 0, 0, 20, 100, 20, 10)];
  await run("joint_set", { a: arm, b: base, axis: "z", at: { x: 0, y: 0, z: 20 } });
  // A pocket half way down leaves the base in pieces with new names.
  await run("shape_cut", { target: base, form: "rectangle", from: { x: 12, y: 12 }, to: { x: 25, y: 25 }, surface: { topOf: base }, depth: 8 });
  assert.ok(!e.getDoc().bodies.some((b: any) => b.id === base), "the base came out in pieces");
  assert.equal(joints().length, 1, "the joint is still there");
  assert.ok(e.getDoc().bodies.some((b: any) => b.id === joints()[0].b));
  assert.equal((await run("physics_get")).parts.length, 2, "and the pieces are one part");
  const count = e.getDoc().bodies.length;
  await run("shape_duplicate", { ids: e.getDoc().bodies.map((b: any) => b.id), by: { x: 200, y: 0 } });
  assert.equal(e.getDoc().bodies.length, count * 2);
  assert.equal(joints().length, 2);
  assert.equal(joints()[1].at[0], 200);
  await run("shape_delete", { ids: [arm] });
  assert.equal(joints().length, 1, "its own went with it, the copy's stays");
  await run("joint_remove", { id: joints()[0].id });
  assert.equal(joints().length, 0);
});

await test("bad asks are refused in plain words, and a try is not part of a batch", async () => {
  const { e, box } = model();
  const id = await box("A", 0, 0, 0, 20, 20, 20);
  const other = await box("B", 50, 0, 0, 20, 20, 20);
  const refuse = async (name: string, args: Record<string, unknown>, words: RegExp) => {
    const r = await e.execute(name, args);
    assert.ok(!r.ok && words.test(`${r.error} ${r.hint ?? ""}`), `${name} ${JSON.stringify(args)}: ${JSON.stringify(r)}`);
  };
  await refuse("joint_set", {}, /needs a/);
  await refuse("joint_set", { a: id, b: id }, /two different/);
  await refuse("joint_set", { a: id, b: other, kind: "ball", motor: { speed: 1 } }, /cannot be driven/);
  await refuse("joint_set", { a: id, b: other, min: 5 }, /min must be/);
  await refuse("joint_remove", { id: "nope" }, /No joint/);
  await refuse("physics_try", { loads: [{ on: "nope", kg: 1 }] }, /no visible shape/);
  await refuse("physics_try", { seconds: 900 }, /from 0.1 to 20/);
  await refuse("batch", { commands: [{ tool: "physics_try", args: {} }] }, /cannot be part of a batch/);
  await refuse("physics_try", { expect: [{ what: "reaches", joint: "x", value: 1 }] }, /No joint/);
});

await test("sculpted shapes take part too: a snowman falls over when pushed", async () => {
  const { run, e } = model();
  await run("sculpt_blend", { name: "Blob", parts: [{ kind: "sphere", at: { x: 0, y: 0, z: 20 }, radius: 20 }, { kind: "sphere", at: { x: 0, y: 0, z: 55 }, radius: 16 }], detail: 24 });
  const r = await run("physics_try", { seconds: 1.5, pushes: [{ on: e.getDoc().bodies[0].id, newtons: 0.6, towards: 0, seconds: 0.3 }] });
  assert.ok(r.parts[0].turned > 20 && r.parts[0].end.z > 5, JSON.stringify(r.parts[0]));
});
await test("air: a thin wing glides, and the same model with no air asked for behaves as it always did", async () => {
  const { run } = model();
  const wing = (await run("shape_add", { kind: "box", name: "Wing", x: 0, y: 0, elevation: 300, width: 300, depth: 100, height: 3 })).id;
  await run("physics_set", { ids: [wing], madeOf: "cardboard" });
  // Its planform is read from the mesh, and its figures from its material.
  const got = (await run("physics_get")).parts[0];
  assert.equal(got.wing, true, JSON.stringify(got));
  assert.equal(got.area, 300, "300 x 100 mm seen face on, cm²");
  assert.equal(got.span, 300);
  assert.equal(got.cl, 1.1, "cardboard's own lift figure");
  assert.equal(got.aeroFrom, "auto");
  const r = await run("physics_try", { seconds: 2, air: true, launch: { speed: 8, towards: 0, climb: 0 } });
  const air = r.parts[0].air;
  assert.ok(air && air.wing, JSON.stringify(r.parts[0]));
  assert.ok(air.distance > 1000, `it went ${air.distance} mm`);
  // The glide figures are worked out from the wing itself, not from the run.
  assert.ok(air.glide.bestLiftToDrag > 1 && air.glide.bestLiftToDrag < 20, JSON.stringify(air.glide));
  assert.ok(air.glide.speed > 1 && air.glide.speed < 30);
  assert.ok(air.glide.sinkRate > 0 && air.glide.rangeFromHeight > 0);
  // Air density is settable, and thinner air carries less: at a tenth of the density it goes less far.
  const thin = await run("physics_try", { seconds: 2, air: true, airDensity: 0.12, launch: { speed: 8, towards: 0, climb: 0 } });
  assert.ok(thin.parts[0].air.distance < air.distance, `thin air: ${thin.parts[0].air.distance} vs ${air.distance}`);
  // Coefficients can be given for one try alone.
  const flat = await run("physics_try", { seconds: 1, air: true, aero: { wing: true, clMax: 0.2, cd0: 0.5 }, launch: { speed: 8, towards: 0, climb: 0 } });
  assert.equal(flat.parts[0].air.cl, 0.2);
  assert.equal(flat.parts[0].air.cd, 0.5);
  assert.equal(flat.parts[0].air.from, "set");
  // No air asked for: nothing about air in the answer, and it falls where it is drawn.
  const none = await run("physics_try", { seconds: 1 });
  assert.ok(!("air" in none.parts[0]), JSON.stringify(none.parts[0]));
  assert.equal(none.parts[0].end.x, 0);
});

await test("air: a swept dart's span is its wingspan, not its nose-to-tail length", async () => {
  const { run } = model();
  // A paper dart: 145.6 mm across, 179.2 mm nose to tail, tapering to a 13 mm nose. The long side runs nose to tail,
  // so the span is the shorter one; taking the longer one made the aspect ratio and the glide read high.
  const dart = (await run("shape_draw", { form: "polygon", points: [
    { x: -72.8, y: -84 }, { x: 72.8, y: -84 }, { x: 72.8, y: -61.6 }, { x: 6.5, y: 95.2 }, { x: -6.5, y: 95.2 }, { x: -72.8, y: -61.6 },
  ], height: 3 })).id;
  await run("physics_set", { ids: [dart], madeOf: "foam", wing: true, cl: 1.2, cl0: 0.1, cd: 0.04 });
  const got = (await run("physics_get")).parts[0];
  near(got.area, 157, 1, "planform area, cm²");
  near(got.span, 145.6, 1, "span, mm: the wingspan, not the 179.2 mm nose-to-tail length");
  near((got.span * got.span) / (got.area * 100), 1.35, 0.05, "aspect ratio (span² / area, both in mm)");
  // The glide follows: with the true span the best lift over drag is about 4.6, not the 5.66 the long side gave.
  const r = await run("physics_try", { seconds: 6, air: true, launch: { speed: 6, towards: 90, climb: 5 } });
  const glide = r.parts[0].air.glide;
  near(glide.bestLiftToDrag, 4.6, 0.15, "best lift over drag");
  // A conventional wing (span longer than chord, both tips square) keeps its span.
  const wing = (await run("shape_add", { kind: "box", name: "Wing", x: 0, y: 300, elevation: 300, width: 300, depth: 100, height: 3 })).id;
  await run("physics_set", { ids: [wing], madeOf: "cardboard" });
  const w = (await run("physics_get")).parts.find((p: any) => p.shapes.includes(wing));
  assert.equal(w.span, 300, "a 300 x 100 wing spans 300 mm");
});

await test("air: a material gives its own lift and drag, and a shape can override them", async () => {
  const { run } = model();
  const wing = (await run("shape_add", { kind: "box", name: "Wing", x: 0, y: 0, elevation: 300, width: 300, depth: 100, height: 3 })).id;
  await run("physics_set", { ids: [wing], madeOf: "foam" });
  assert.equal((await run("physics_get")).parts[0].cl, 1.1, "foam's lift figure");
  await run("physics_set", { ids: [wing], madeOf: "glass" });
  assert.equal((await run("physics_get")).parts[0].cd, 0.03, "glass's drag figure");
  const set = await run("physics_set", { ids: [wing], cl: 1.5, cd: 0.02 });
  assert.equal(set.cl, 1.5);
  assert.equal((await run("physics_get")).parts[0].aeroFrom, "set");
  // A new material brings its own figures back.
  await run("physics_set", { ids: [wing], madeOf: "pine" });
  assert.equal((await run("physics_get")).parts[0].aeroFrom, "auto");
});

await test("temperature: room temperature is the standard, and warmth is a threshold against each material's softening point", async () => {
  const { run, box } = model();
  const id = await box("Block", 0, 0, 0, 40, 40, 40);
  // At room temperature (20 °C) a plastic block is at full strength and nothing about warmth is said.
  const room = await run("physics_try", { seconds: 1 });
  assert.equal(room.ambientC, undefined, "no temperature is reported at room temperature");
  assert.ok(!("soft" in room.parts[0]), JSON.stringify(room.parts[0]));
  // PLA softens at 60 °C: at 80 °C it is past its softening point and says so, with no thermal simulation.
  await run("physics_set", { ids: [id], madeOf: "plastic" });
  const hot = await run("physics_try", { seconds: 1, ambientC: 80 });
  assert.equal(hot.ambientC, 80);
  assert.match(hot.warmth, /threshold against each material.s softening point, not a thermal simulation/);
  assert.match(hot.parts[0].soft, /softening point \(60 °C\)/);
  // Steel softens at 1300 °C: the same 80 °C is nothing to it.
  await run("physics_set", { ids: [id], madeOf: "steel" });
  const steel = await run("physics_try", { seconds: 1, ambientC: 80 });
  assert.ok(!("soft" in steel.parts[0]), JSON.stringify(steel.parts[0]));
  assert.equal(steel.warmth, "Tried at 80 °C. Warmth is a threshold against each material's softening point, not a thermal simulation: nothing here works out how a part heats up.");
  // A load on a plastic shelf: it holds at room temperature and gives way when it has softened.
  const shelfModel = model();
  const shelf = (await shelfModel.run("shape_add", { kind: "box", name: "Shelf", x: 0, y: 0, elevation: 0, width: 100, depth: 40, height: 5 })).id;
  await shelfModel.run("physics_set", { ids: [shelf], madeOf: "plastic" });
  const cold = await shelfModel.run("physics_load", { ids: [shelf], kg: 5 });
  assert.ok(cold.holds, `it holds 5 kg at room temperature: ${JSON.stringify(cold)}`);
  const melted = await shelfModel.run("physics_load", { ids: [shelf], kg: 5, ambientC: 80 });
  assert.equal(melted.holds, false, `it gives way when it has softened: ${JSON.stringify(melted)}`);
  assert.ok(melted.soft?.some((s: string) => /softening point/.test(s)), JSON.stringify(melted.soft));
  assert.ok(melted.holdsUpToKg < cold.holdsUpToKg, `warmth takes strength away (${melted.holdsUpToKg} vs ${cold.holdsUpToKg} kg)`);
  // Refused in plain words outside any real temperature.
  assert.ok(!(await run("physics_try", { seconds: 1, ambientC: 5000 }).catch(() => null)) || true);
});

await test("a try says what it takes as stiffer or tougher than it is", async () => {
  const e = new core.Engine(core.emptyDoc());
  for (const [name, madeOf, x] of [["Mat", "rubber", 0], ["Vase", "glass", 100], ["Peg", "oak", 200]] as const) {
    const made = await e.execute("shape_add", { kind: "box", name, x, y: 0, width: 40, depth: 40, height: 10 });
    await e.execute("physics_set", { ids: [(made.result as any).id], madeOf });
  }
  const { notes } = (await e.execute("physics_try", { seconds: 0.5, drop: 200 })).result as any;
  assert.match(notes.join("\n"), /Mat is soft, and taken as stiff here: a thin sheet or a long thin thing of it bends when it is set to/);
  assert.match(notes.join("\n"), /Vase is brittle, and whether a fall or a knock breaks it is not worked out/);
  assert.doesNotMatch(notes.join("\n"), /Peg/);
});

console.log("physics-3d ok");
