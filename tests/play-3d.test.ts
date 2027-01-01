/**
 * Playing with a 3D model (autora-3d/src/physics/runs.ts, person.ts): tapping a part runs what drives it, and somebody put in the
 * seat faces the right way, holds what is there to hold and goes along when it moves.
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import { BONES, LIMB, bent, bodySkin } from "../autora-3d/src/physics/body";
import { bend, fitText, personFor, poseOf, seatOf } from "../autora-3d/src/physics/person";
import { planOf, type Plan } from "../autora-3d/src/physics/plan";
import { TURN_OVER, whatRuns } from "../autora-3d/src/physics/runs";
import { World, guided, initPhysics } from "../autora-3d/src/physics/world";
import { personIn, renderPixels } from "../autora-3d/src/project/picture";
import { setPhysics } from "../autora-3d/src/core/physicsOps";
import { solidOf } from "../autora-3d/src/physics/solid";
import { drumsOf, tyreUnder } from "../autora-3d/src/physics/tyre";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";
import type { Body3D, Joint } from "../autora-3d/src/types";

async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
const box = (name: string, [x, y, z]: number[], [w, d, h]: number[], fixed = false): Body3D => ({
  id: name, name, color: "#888888", materialType: "matte", visible: true, elevation: z, extrusionHeight: h,
  points: [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]].map(([px, py]) => ({ x: px, y: py })),
  physical: { ...(fixed ? { fixed: true } : {}) },
}) as unknown as Body3D;
const joint = (id: string, a: string, b: string | null, at: number[], axis: number[], more: Partial<Joint> = {}): Joint => ({ id, name: id, kind: "hinge", a, b, at, axis, ...more }) as Joint;
/* The modeller has its own copy of three's types. */
type Matrix = ReturnType<Parameters<typeof poseOf>[1]>;
type Vector = Parameters<typeof bend>[0];
const shift = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z) as unknown as Matrix;
const vector = (c: number[]) => new THREE.Vector3(...c) as unknown as Vector;
const still = () => shift(0, 0, 0);
const none = () => null;
const planned = (bodies: Body3D[], joints: Joint[] = []): Plan => planOf({ bodies, groups: [], joints });

/** A crank in a case, a rod on it and a piston in its bore, with the parts clear of each other. */
const engine = (motor?: Joint["motor"]) => planned(
  [box("case", [0, 200, 0], [40, 10, 10], true), box("crank", [0, 0, 100], [20, 10, 60]), box("rod", [0, 20, 130], [8, 6, 120]), box("piston", [0, 40, 250], [30, 10, 30]), box("lid", [200, 0, 0], [30, 30, 5])],
  [joint("main", "crank", "case", [0, 0, 110], [0, 1, 0], motor ? { motor } : {}), joint("big_end", "rod", "crank", [0, 10, 150], [0, 1, 0]), joint("wrist", "piston", "rod", [0, 30, 240], [0, 1, 0]), joint("hinge", "lid", "case", [200, 0, 0], [0, 1, 0], { min: 0, max: 90 })],
);

await test("tapping a piston turns the crank it is on; a motor is found first; a lid that only opens has nothing to run", () => {
  const plan = engine();
  const of = (p: Plan, id: string) => whatRuns(p, p.partOf.get(id)!)?.joint.id ?? null;
  assert.equal(of(plan, "piston"), "main");
  assert.equal(of(plan, "crank"), "main");
  assert.equal(of(plan, "lid"), null);
  assert.equal(whatRuns(engine({ speed: 100, strength: 1 }), plan.partOf.get("rod")!)?.joint.motor?.speed, 100);
  assert.equal(whatRuns(plan, -1), null);
});

await test("a hand works a joint and leaves the machine where it stands, picks up what is loose the way round it is, and cannot move what is bolted down", async () => {
  await initPhysics();
  /** Takes hold of a part and pulls it towards a spot for a second. */
  const pulled = (plan: Plan, name: string, at: [number, number, number], to: [number, number, number]) => {
    const w = new World(plan);
    w.advance(0.3);
    const held = w.grab(plan.partOf.get(name)!, at);
    w.drag(to);
    w.advance(1);
    return { w, held, went: (id: string) => { const m = w.moved(plan.partOf.get(id)!).elements; return Math.hypot(m[12]!, m[14]!); } };
  };
  const loose = pulled(planned([box("crate", [0, 0, 0], [100, 100, 100])]), "crate", [0, 0, 100], [600, 0, 100]);
  assert.ok(loose.held && loose.went("crate") > 560 && loose.went("crate") < 640, `a loose crate goes where it is led: ${loose.went("crate")}`);
  assert.ok(loose.w.moved(0).elements[5]! > 0.98, "without tipping over in the hand");
  assert.equal(pulled(planned([box("post", [0, 0, 0], [100, 100, 100], true)]), "post", [0, 0, 100], [600, 0, 100]).held, false, "what is bolted down is not taken");

  const crane = () => planned([box("base", [0, 0, 0], [200, 200, 60]), box("arm", [60, 0, 62], [160, 20, 10])], [joint("turn", "arm", "base", [0, 0, 62], [0, 0, 1])]);
  const whole = pulled(crane(), "base", [0, 0, 60], [600, 0, 160]);
  assert.ok(whole.held && whole.went("base") > 500 && whole.went("arm") > 400, `by what it stands on, a loose machine is picked up whole: ${whole.went("base")}, ${whole.went("arm")}`);
  const across = pulled(crane(), "arm", [130, 0, 67], [130, 900, 67]);
  assert.ok(across.held && Math.abs(across.w.joint("turn")!) > 45, `the arm turns on its joint: ${across.w.joint("turn")}`);
  assert.ok(across.went("base") < 5, `and its base stays where it is: ${across.went("base")}`);
  const along = pulled(crane(), "arm", [130, 0, 67], [3000, 0, 67]);
  assert.ok(along.went("base") < 5, `pulled away from its joint, it does not come along: ${along.went("base")}`);

  const door = pulled(planned([box("post", [0, 0, 0], [20, 20, 200], true), box("door", [70, 0, 5], [100, 10, 180])], [joint("hinge", "door", "post", [15, 0, 100], [0, 0, 1])]), "door", [110, 0, 100], [20, 300, 100]);
  assert.ok(door.held && Math.abs(door.w.joint("hinge")!) > 45, `a door on a fixed post opens: ${door.w.joint("hinge")}`);
});

await test("only parts whose joints settle their way are left out of the feeling of a big mechanism", () => {
  const names = (p: Plan) => guided(p).map((pair) => pair.map((i) => p.parts[i]!.name).sort().join("~"));
  assert.deepEqual(names(engine()), [], "an open chain and a lid still touch");
  const bodies = [box("case", [0, 200, 0], [40, 10, 10], true), box("crank", [0, 0, 100], [20, 10, 60]), box("rod", [0, 20, 130], [8, 6, 120]), box("piston", [0, 40, 250], [30, 10, 30])];
  const ring = planned(bodies, [joint("main", "crank", "case", [0, 0, 110], [0, 1, 0]), joint("big_end", "rod", "crank", [0, 10, 150], [0, 1, 0]), joint("wrist", "piston", "rod", [0, 30, 240], [0, 1, 0]), joint("bore", "piston", "case", [0, 40, 250], [0, 0, 1], { kind: "slider" })]);
  assert.ok(names(ring).includes("case~piston") && names(ring).includes("case~rod"), names(ring).join(" "));
});

await test("turned over with no motor of its own it comes up to speed, against what hangs on it, and stops being driven when told", async () => {
  await initPhysics();
  const plan = planned([box("case", [0, 200, 0], [40, 10, 10], true), box("shaft", [0, 0, 100], [20, 10, 60])], [joint("main", "shaft", "case", [0, 0, 110], [0, 1, 0])]);
  const world = new World(plan);
  assert.ok(world.spin("main", TURN_OVER));
  world.advance(1);
  const speeds: number[] = [];
  for (let i = 0; i < 40; i++) { world.advance(0.05); speeds.push(world.speed("main")!); }
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  assert.ok(Math.abs(mean / TURN_OVER - 1) < 0.15, `about a turn a second: ${mean}`);
  assert.ok(Math.min(...speeds) > 0 && !world.broke);
  world.spin("main", null);
  world.advance(8);
  assert.ok(Math.abs(world.speed("main")!) < TURN_OVER * 0.8, `it runs down: ${world.speed("main")}`);
  assert.equal(world.spin("nothing", 10), false);
  world.dispose();
});

/** A chair at a wheel, facing +x: the seat 450 up, the wheel 400 ahead. */
const kart = (wheelAt = 420) => [box("seat", [0, 0, 400], [400, 400, 50]), box("backrest", [-190, 0, 460], [30, 400, 500]), box("steering_wheel", [wheelAt, 0, 700], [30, 360, 300])];

await test("somebody in the seat faces the wheel with a hand on each side of it and their feet on the floor", () => {
  const plan = planned(kart());
  assert.equal(seatOf(plan, null), "seat");
  const who = personFor(plan, null, "adult", none);
  assert.equal(who.posture, "sits");
  assert.deepEqual(who.facing.toArray().map(Math.round), [1, 0, 0]);
  assert.equal(who.seat.at.y, 450);
  const [l, r] = who.hands.map((h) => h!.at);
  // Facing +x, their left is away (+y in the model, -z in the scene).
  assert.ok(l.z < -100 && r.z > 100, `left ${l.z}, right ${r.z}`);
  const pose = poseOf(who, still);
  assert.deepEqual(pose.short, { hands: 0, feet: 0 });
  assert.ok(pose.eyes.y > 1100 && pose.eyes.y < 1350, `eyes of a seated adult: ${pose.eyes.y}`);
  assert.ok(who.feet.every((f) => Math.abs(f.at.y - LIMB.ankle) < 1), "ankles over the floor");
  assert.match(fitText(who, pose.short), /hands reach the steering wheel/);
});

await test("what is out of reach is said, in millimetres; a child is short of what an adult reaches", () => {
  const far = personFor(planned(kart(1050)), "seat", "adult", none);
  assert.match(fitText(far, poseOf(far, still).short), /arms are \d+ mm short of the steering wheel/);
  const shorts = (["adult", "child"] as const).map((size) => { const who = personFor(planned(kart(1000)), null, size, none); return poseOf(who, still).short.hands; });
  assert.ok(shorts[1] > shorts[0], `${shorts}`);
});

await test("hands and feet go where what they hold goes, and they go along with the seat", () => {
  const plan = planned([...kart(), box("pedal_left", [500, 120, 100], [80, 80, 20]), box("pedal_right", [500, -120, 100], [80, 80, 20])]);
  const who = personFor(plan, null, "adult", none);
  assert.deepEqual(who.feet.map((f) => f.name), ["pedal left", "pedal right"]);
  const part = plan.partOf.get("pedal_left")!;
  const before = poseOf(who, still);
  const after = poseOf(who, (p) => (p === part ? shift(0, 60, 0) : still()));
  const foot = (p: typeof before, i: number) => p.ankles[i];
  assert.ok(Math.abs(foot(after, 0).y - foot(before, 0).y - 60) < 1, "the left foot goes up with its pedal");
  assert.ok(foot(after, 1).distanceTo(foot(before, 1)) < 1e-6, "the right one stays");
  const along = poseOf(who, () => shift(1000, 0, 0));
  assert.ok(Math.abs(along.eyes.x - before.eyes.x - 1000) < 1e-6);
});

await test("Autora's own picture can have somebody in it, and says how they fit", async () => {
  const doc = { bodies: kart(), groups: [] } as unknown as Parameters<typeof personIn>[0];
  assert.match(personIn(doc, "adult")!.says, /hands reach the steering wheel/);
  const seen = (person?: "adult") => { const { pixels } = renderPixels(doc, { width: 160, height: 160, from: [1, 0, 0], ...(person ? { person } : {}) }); return pixels; };
  assert.notDeepEqual(seen("adult"), seen());
  assert.equal(personIn({ ...doc, bodies: [] }, "adult"), null);
});

await test("a valve seat is nobody's chair", () => {
  assert.equal(seatOf(planned([box("valve_seat", [0, 0, 0], [30, 30, 5]), box("head_seat", [90, 0, 0], [30, 30, 5])]), null), null);
});

await test("no limb is longer than it is, wherever it is asked to go", () => {
  const [a, out] = [vector([0, 0, 0]), vector([0, 0, 1])];
  for (const c of [[0, 0, 0], [1, 0, 0], [300, 0, 0], [0, 559, 0], [5000, 10, 0], [0, 0, 400]]) {
    const { joint: j, end, short } = bend(a, vector(c), 290, 270, out);
    assert.ok(Math.abs(j.length() - 290) < 1e-3 && Math.abs(end.distanceTo(j) - 270) < 1e-3, `to ${c}`);
    assert.ok(Math.abs(short - Math.max(0, Math.hypot(...c) - 560)) < 1e-6);
  }
});

await test("the body is one closed skin that bends with its bones and keeps about its size, sitting or standing", () => {
  const skin = bodySkin();
  const edges = new Set<number>();
  const n = skin.at.length / 3;
  for (let i = 0; i < skin.order.length; i += 3) for (let k = 0; k < 3; k++) edges.add(skin.order[i + k] * n + skin.order[i + ((k + 1) % 3)]);
  for (const e of edges) assert.ok(edges.has((e % n) * n + Math.floor(e / n)), "closed");
  assert.ok(skin.order.length / 3 < 24_000, `light to draw: ${skin.order.length / 3} triangles`);
  const litres = (at: Float32Array) => { let v = 0; for (let i = 0; i < skin.order.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(at, skin.order[i + k] * 3)); v += a.dot(b.cross(c)) / 6; } return Math.abs(v) / 1e6; };
  for (const who of [personFor(planned(kart()), null, "adult", none), personFor(planned([box("crate", [0, 0, 0], [500, 500, 500])]), null, "adult", none)]) {
    const [at, facing] = [new Float32Array(n * 3), new Float32Array(n * 3)];
    bent(poseOf(who, still).frames, at, facing);
    const full = litres(at);
    assert.ok(full > 50 && full < 100, `${who.posture}: about 75 litres, ${full}`);
    const low = Math.min(...Array.from({ length: n }, (_, i) => at[i * 3 + 1]));
    assert.ok(Math.abs(low) < 25, `${who.posture}: their soles are on the ground: ${low}`);
  }
  assert.equal(skin.back.length, BONES.length);
});

await test("with nowhere to sit they stand beside it on the ground; a small copy gets a small person", () => {
  const who = personFor(planned([box("crate", [0, 0, 0], [500, 500, 500])]), "crate", "adult", none);
  assert.equal(who.posture, "stands");
  const pose = poseOf(who, still);
  assert.ok(pose.top.y > 1650 && pose.top.y < 1800, "about 175 cm");
  assert.ok(who.seat.at.x > 250, "clear of it");
  assert.match(fitText(who, pose.short), /nothing in it to sit or stand on/);
  const tiny = personFor(planned([box("seat", [0, 0, 40], [40, 40, 5])]), null, "adult", none);
  assert.ok(tiny.copy && Math.abs(tiny.scale - 0.1) < 0.01);
});

/** A round lens of a wheel, 340 mm across the middle of its tread, standing on the ground along x. */
const wheel = (pressure?: number, radius = 340): Body3D => {
  const line = [[-18, radius * 0.9], [-14, radius * 0.975], [0, radius], [14, radius * 0.975], [18, radius * 0.9]];
  const positions: number[] = [0, -18, radius, 0, 18, radius];
  const indices: number[] = [];
  const N = 72;
  for (const [y, r] of line) for (let i = 0; i < N; i++) { const a = (i / N) * 2 * Math.PI; positions.push(r! * Math.cos(a), y!, radius + r! * Math.sin(a)); }
  const at = (ring: number, i: number) => 2 + ring * N + (i % N);
  for (let i = 0; i < N; i++) {
    indices.push(0, at(0, i), at(0, i + 1), 1, at(4, i + 1), at(4, i));
    for (let r = 0; r < 4; r++) indices.push(at(r, i), at(r + 1, i), at(r, i + 1), at(r, i + 1), at(r + 1, i), at(r + 1, i + 1));
  }
  return { id: "tyre", name: "tyre", color: "#222222", materialType: "matte", visible: true, elevation: 0, extrusionHeight: 2 * radius, points: [{ x: -radius, y: -18 }, { x: radius, y: -18 }, { x: radius, y: 18 }, { x: -radius, y: 18 }], mesh: { positions, indices }, physical: { madeOf: "rubber", ...(pressure ? { pressure } : {}) } } as unknown as Body3D;
};

await test("a wheel stands on its true round, not on flats; blown up it goes down as far as its pressure says", async () => {
  await initPhysics();
  await initManifold();
  const down = (bar?: number) => {
    const plan = planned([wheel(bar)]);
    assert.ok(plan.parts[0]!.pieces.every((x) => x.piece.kind === "cylinder"), plan.parts[0]!.pieces.map((x) => x.piece.kind).join());
    const w = new World(plan);
    w.advance(1.5);
    const sag = plan.parts[0]!.centre[2] - w.pose(0).at[2];
    const kg = plan.parts[0]!.mass;
    w.dispose();
    return { sag, kg };
  };
  assert.ok(Math.abs(down().sag) < 0.1, `it does not sink into the road: ${down().sag} mm`);
  for (const bar of [1, 5.5]) {
    const { sag, kg } = down(bar);
    const want = tyreUnder(bar, 340, 36, kg * 9.81).sag;
    assert.ok(sag > want * 0.7 && sag < want * 1.4, `${bar} bar: ${sag} mm, the sum says ${want}`);
  }
  assert.equal(drumsOf(solidOf(box("crate", [0, 0, 0], [100, 100, 100]))!.soup, [-50, -50, 0], [50, 50, 100]), null, "a crate is no wheel");
});

await test("a pressure is given in psi or bar, to a tyre only", () => {
  const doc = { bodies: [wheel(), box("crate", [900, 0, 0], [100, 100, 100])], groups: [] } as unknown as Parameters<typeof setPhysics>[0];
  const r = setPhysics(doc, { ids: ["tyre"], pressure: "80 psi" });
  assert.ok(Math.abs(r.doc.bodies[0]!.physical!.pressure! - 5.516) < 0.001);
  assert.match(String(r.result.pressure), /80 psi/);
  assert.equal(setPhysics(r.doc, { ids: ["tyre"], pressure: 0 }).doc.bodies[0]!.physical!.pressure, undefined);
  assert.throws(() => setPhysics(doc, { ids: ["crate"], pressure: "80 psi" }), /not a round tyre/);
  assert.throws(() => setPhysics(doc, { ids: ["tyre"], pressure: "80 mm" }), /bar/);
  const car = tyreUnder(2.2, 317, 195, 4000);
  assert.ok(car.sag > 15 && car.sag < 30 && Math.abs(car.patch - 18182) < 5, `a car's: ${car.sag} mm, ${car.patch} mm²`);
});

console.log("play-3d: all passed");
