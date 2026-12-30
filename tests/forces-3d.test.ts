/**
 * What joints carry, how their bearings rub, and the weight of somebody on it (autora-3d/src/physics/world.ts, bearing.ts), held
 * against the sums anyone can do by hand.
 */
import assert from "node:assert/strict";
import { gripAt } from "../autora-3d/src/physics/bearing";
import { planOf, type Plan } from "../autora-3d/src/physics/plan";
import { World, initPhysics, type WorldOptions } from "../autora-3d/src/physics/world";
import { lastsText, wearOf } from "../autora-3d/src/calc/wear";
import { matterNamed } from "../autora-3d/src/physics/matter";
import { Engine } from "../autora-3d/src/core/engine";
import { emptyDoc } from "../autora-3d/src/core/doc";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";
import type { Body3D, Joint } from "../autora-3d/src/types";

async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
const G = 9.81;
const box = (name: string, [x, y, z]: number[], [w, d, h]: number[], fixed = false): Body3D => ({
  id: name, name, color: "#888888", materialType: "matte", visible: true, elevation: z, extrusionHeight: h,
  points: [[x! - w! / 2, y! - d! / 2], [x! + w! / 2, y! - d! / 2], [x! + w! / 2, y! + d! / 2], [x! - w! / 2, y! + d! / 2]].map(([px, py]) => ({ x: px, y: py })),
  physical: { madeOf: "steel", ...(fixed ? { fixed: true } : {}) },
}) as unknown as Body3D;
const joint = (id: string, a: string, b: string | null, at: number[], axis: number[], more: Partial<Joint> = {}): Joint => ({ id, name: id, kind: "hinge", a, b, at, axis, ...more }) as Joint;
const planned = (bodies: Body3D[], joints: Joint[]): Plan => planOf({ bodies, groups: [], joints });
/** Lets a plan go for a while and gives back what is asked of it. */
const run = <T,>(plan: Plan, seconds: number, ask: (w: World) => T, options: WorldOptions = {}, each?: (w: World) => void): T => {
  const w = new World(plan, options);
  try {
    while (w.time < seconds - 1e-9) { each?.(w); w.advance(0.01); }
    return ask(w);
  } finally { w.dispose(); }
};
const near = (got: number, want: number, off: number, what: string) => assert.ok(Math.abs(got - want) <= Math.abs(want) * off, `${what}: ${got}, by hand ${want}`);
await Promise.all([initPhysics(), initManifold()]);

await test("what hangs on a hinge pulls on it with its weight; swinging, with more", () => {
  const still = planned([box("bob", [0, 0, 200], [40, 40, 40])], [joint("pivot", "bob", null, [0, 0, 420], [0, 1, 0])]);
  const kg = still.parts[0]!.mass;
  near(run(still, 0.5, (w) => w.bears("pivot")!.now), kg * G, 0.02, "at rest");
  // Let go level with its pivot: at the bottom it pulls with three times its weight.
  const swung = planned([box("bob", [300, 0, 600], [40, 40, 40])], [joint("pivot", "bob", null, [0, 0, 620], [0, 1, 0])]);
  const found = run(swung, 1, (w) => w.bears("pivot")!);
  near(found.peak, 3 * kg * G, 0.05, "at the bottom of its swing");
  // Then the hinge pulls it along its arm, towards the pivot, which it is drawn with to the left.
  assert.ok(found.way[0] < -0.97, `it pulls the bob towards the pivot: ${found.way.join(", ")}`);
});

await test("a beam on two pins puts half its weight on each, the one that closes the ring too", () => {
  const plan = planned([box("beam", [0, 0, 300], [400, 20, 20])], [joint("left", "beam", null, [-150, 0, 310], [0, 1, 0]), joint("right", "beam", null, [150, 0, 310], [0, 1, 0], { close: true })]);
  const [l, r] = run(plan, 0.5, (w) => [w.bears("left")!, w.bears("right")!]);
  const half = (plan.parts[0]!.mass * G) / 2;
  // Up and down is shared; what the two pins pull against each other sideways is nobody's to say.
  near(l!.now * l!.way[2], half, 0.1, "left");
  near(r!.now * r!.way[2], half, 0.1, "right");
});

const wheel = (bearing?: Joint["bearing"]) => planned([box("wheel", [0, 0, 100], [100, 40, 100])], [joint("axle", "wheel", null, [0, 0, 150], [0, 1, 0], bearing ? { bearing } : {})]);
await test("a dry bearing stops a wheel as its load says; ball bearings and oil let it run on", () => {
  const plan = wheel();
  const I = plan.parts[0]!.inertia[1]! * 1e-6;
  const weight = plan.parts[0]!.mass * G;
  /** How much slower it is after half a second of being let go, rad/s. */
  const loses = (bearing?: Joint["bearing"]) => run(wheel(bearing), 1, (w) => (3000 - w.speed("axle")!) * (Math.PI / 180), {}, (w) => { if (w.time < 0.495) { w.spin("axle", 3000); } else if (w.time < 0.505) w.spin("axle", null); });
  const free = loses();
  const dry = loses({ kind: "dry", across: 20 });
  near(dry - free, (gripAt("dry", 52 * 0.01) * weight * 0.01 * 0.5) / I, 0.15, "dry");
  assert.ok(loses({ kind: "ball", across: 20 }) - free < (dry - free) * 0.05);
  assert.ok(loses({ kind: "oiled", across: 20 }) - free < (dry - free) * 0.1);
});

await test("it takes more to get a joint going than to keep it going", () => {
  const plan = wheel({ kind: "dry", across: 20 });
  const weight = plan.parts[0]!.mass * G;
  const turned = (grip: number) => run(plan, 0.5, (w) => Math.abs(w.joint("axle")!), {}, (w) => w.effortOn("axle", grip * weight * 0.01));
  assert.ok(turned(0.185) < 1, "less than its still grip: it stays");
  assert.ok(turned(0.23) > 5, "more: it goes, and goes on");
  assert.ok(gripAt("oiled", 0) > 5 * gripAt("oiled", 1));
});

await test("somebody on it weighs on what carries them", () => {
  const plan = planned([box("seat", [0, 0, 400], [300, 300, 20])], [joint("post", "seat", null, [0, 0, 300], [0, 0, 1])]);
  const load = (kg: number) => run(plan, 0.4, (w) => w.bears("post")!.now, kg ? { riders: [{ part: 0, at: [0, 0, 650], kg }] } : {});
  near(load(75) - load(0), 75 * G, 0.03, "75 kg");
});

await test("how often a load may come and go: for good when it is small, seldom when it is near breaking", () => {
  const steel = matterNamed("steel")!;
  assert.equal(wearOf(steel, steel.fatigue! * 0.5, 0)!.times, Infinity);
  const [some, few] = [0.75, 0.98].map((x) => wearOf(steel, x * steel.ultimate!, 0)!.times);
  assert.ok(few! < some! && Number.isFinite(some!), `${some} then ${few}`);
  assert.match(lastsText(steel, 0.05)!, /for good/);
});

/** The same through the tools an agent has. */
const session = async (files?: Record<string, unknown>) => {
  const s = new Engine(emptyDoc());
  const call = async (name: string, args: unknown = {}) => {
    const r = await s.execute(name, args as Record<string, unknown>);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return r.result as any;
  };
  if (files) await call("design_set", { files });
  return { s, call };
};

await test("a strength test takes its load from a joint of the running model, and says how long it lasts", async () => {
  const { s, call } = await session();
  const post = (await call("shape_add", { kind: "box", name: "arm", x: 0, y: 0, elevation: 400, width: 20, depth: 20, height: 20 })).id;
  const bob = (await call("shape_add", { kind: "box", name: "bob", x: 200, y: 0, elevation: 390, width: 60, depth: 60, height: 60 })).id;
  await call("physics_set", { ids: [post], madeOf: "6061-T6", fixed: true });
  await call("physics_set", { ids: [bob], madeOf: "steel" });
  const pin = await call("joint_set", { name: "pin", a: bob, b: post, kind: "hinge", at: { x: 0, y: 0, z: 420 }, axis: "y", bearing: { kind: "oiled" } });
  const kept = s.getDoc().joints!.find((j: Joint) => j.name === "pin")!;
  assert.equal(kept.bearing?.kind, "oiled", JSON.stringify(pin));
  assert.ok(kept.bearing!.across > 1, "it is given a size when none is said");
  const kg = 60 * 60 * 60 * 7.85e-6;
  const r = await call("physics_load", { ids: [post], from_joint: "pin", seconds: 1.5, held: "bottom" });
  const n = Number(/([\d.,]+) N: the hardest pin/.exec(r.load)![1]!.replace(/,/g, ""));
  near(n, 3 * kg * G, 0.12, "a bob let go level pulls three times its weight at the bottom");
  assert.match(r.comingAndGoing, /./);
  const no = await s.execute("physics_load", { ids: [post, bob], from_joint: "pin" });
  assert.ok(!no.ok && /inside what is tested/.test(no.error!), "a joint inside what is tested pushes on nothing");
});

await test("a design's scene says what a joint carries, its test takes that as its load, and its bearing comes back in the files", async () => {
  const { call } = await session({
    "design.json": { format: "autora-3d/1", title: "Swing", assembly: "main.asm.json" },
    "main.asm.json": { assembly: "Swing", use: [{ name: "arm", part: "parts/arm.json", at: ["0 mm", "0 mm", "400 mm"] }, { name: "bob", part: "parts/bob.json", at: ["200 mm", "0 mm", "390 mm"] }],
      joints: [{ name: "pin", kind: "revolute", a: "arm", b: "bob", point: [0, 0, 420], axis: [0, 1, 0], bearing: { kind: "ball", across: "8 mm" } }] },
    "parts/arm.json": { part: "arm", material: "6061-T6", fixed: true, shapes: [{ kind: "box", name: "arm", width: 20, depth: 20, height: 20 }] },
    "parts/bob.json": { part: "bob", material: "steel", shapes: [{ kind: "box", name: "bob", width: 60, depth: 60, height: 60 }] },
    "run.tab.json": { format: "autora-3d/1", title: "Run", scenes: [{ title: "Let go", duration: "1.5 s", expect: ["load of pin under 60 N", "load of pin over 40 N"] }] },
    "arm.test.json": { title: "Arm", target: 2, body: "arm", clamps: [{ name: "foot", faces: [[[-10, -10, 400], [10, 10, 400]]] }], forces: [{ name: "swing", faces: [[[0, 0, 420]]], from: { scene: "run.tab.json", joint: "pin" } }] },
  });
  const ran = await call("design_run", { what: ["scenes", "tests"] });
  const words = JSON.stringify(ran);
  assert.match(words, /Carried at the hardest[^"]*pin/);
  assert.ok(!/"passed":false/.test(words), words.slice(0, 3000));
  const files = JSON.stringify(await call("design_get", { file: "main.asm.json" }));
  assert.match(files, /ball/);
});

console.log("forces-3d: all passed");
