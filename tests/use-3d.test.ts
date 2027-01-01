/**
 * Autora 3D: what is built works as the real thing does (physics/workings.ts), and somebody put on it finds out how to use it from the
 * thing itself (physics/use.ts). Nothing here is told what it is but by the names of its parts.
 *
 *   npx tsx tests/use-3d.test.ts
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import { Engine } from "../autora-3d/src/core/engine";
import { emptyDoc, type Doc } from "../autora-3d/src/core/doc";
import { aboutOf } from "../autora-3d/src/physics/about";
import { fitText, personFor, poseOf, riderOf } from "../autora-3d/src/physics/person";
import { planOf } from "../autora-3d/src/physics/plan";
import { useOf } from "../autora-3d/src/physics/use";
import { World, initPhysics } from "../autora-3d/src/physics/world";

let failed = 0;
const test = async (name: string, fn: () => unknown) => {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e instanceof Error ? e.message : String(e)}`); }
};
type V3 = [number, number, number];
type Body = Doc["bodies"][number];
const shape = (id: string, points: { x: number; y: number }[], high: number, more: Partial<Body> = {}) => ({ id, name: id, points, holes: [], extrusionHeight: high, elevation: 0, visible: true, color: "#888888", materialType: "matte", ...more }) as unknown as Body;
/** A block by the middle of its foot and its size. */
const box = (id: string, [x, y, z]: V3, [w, d, h]: V3, fixed = false) => shape(id, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: x + (i! * w) / 2, y: y + (j! * d) / 2 })), h, { elevation: z, ...(fixed ? { physical: { fixed: true } } : {}) });
/** A wheel standing on the ground, its axle along y. */
const wheel = (id: string, x: number, y: number, r: number, w: number, up = 0) => shape(id, Array.from({ length: 32 }, (_, i) => ({ x: Math.cos((i / 16) * Math.PI) * r, y: Math.sin((i / 16) * Math.PI) * r })), w, { frame: { x, y: y + w / 2, h: r + up, angle: -Math.PI / 2 } });
const hinge = (a: string, b: string, at: V3, axis: V3 = [0, 1, 0]) => ({ id: `${a}-${b}`, name: `${a} on ${b}`, kind: "hinge" as const, a, b, at, axis });
const model = (bodies: Body[], joints: unknown[] = [], groups: string[][] = []): Doc => ({ ...emptyDoc(), bodies: bodies.map((b) => { const g = groups.findIndex((ids) => ids.includes(b.id)); return g < 0 ? b : { ...b, groupId: `g${g}` }; }), joints, groups: groups.map((bodyIds, i) => ({ id: `g${i}`, name: bodyIds[0], bodyIds })) }) as unknown as Doc;

const spots: [number, number][] = [[-250, -80], [-250, 80], [250, -80], [250, 80]];
/** A skateboard: `how` its wheels are on. */
const board = (how: "hinged" | "welded" | "bolted") => {
  const bodies = [box("deck", [0, 0, 70], [800, 200, 12], how === "bolted"), ...[-250, 250].map((x, i) => box(`truck ${i + 1}`, [x, 0, 40], [30, 120, 30])), ...spots.map(([x, y], i) => wheel(`wheel ${i + 1}`, x, y, 27, 32))];
  const all = [["deck", "truck 1", "truck 2"]];
  return model(bodies, how === "hinged" ? spots.map(([x, y], i) => hinge(`wheel ${i + 1}`, "deck", [x, y, 27])) : [], how === "hinged" ? all : [bodies.map((b) => b.id)]);
};
const car = (x: number, y: number, r: number, w: number, on: string): { bodies: Body[]; joints: unknown[] } => {
  const at = [[-x, -y], [-x, y], [x, -y], [x, y]] as const;
  return { bodies: at.map(([a, b], i) => wheel(`wheel ${i + 1}`, a, b, r, w)), joints: at.map(([a, b], i) => hinge(`wheel ${i + 1}`, on, [a, b, r])) };
};

/** Somebody uses it for so long: what they do, where it got to, and how far short their hands and feet fell on the way. */
async function used(doc: Doc, seconds: number, each?: (world: World, pose: ReturnType<typeof poseOf>) => void) {
  await initPhysics();
  const plan = planOf(doc);
  const about = aboutOf(plan, doc.groups);
  const who = personFor(plan, null, "adult", () => null, about);
  const use = useOf(plan, about, who);
  assert.ok(use, `they find something to do: ${fitText(who, { hands: 0, feet: 0 })}`);
  const rider = riderOf(who);
  const world = new World(plan, { riders: rider ? [rider] : [], ...(about.floats ? { water: about.floats } : {}) });
  if (use.level) world.setUpright(about.body);
  world.before = (dt) => use.step(world, dt);
  const short = { hands: 0, feet: 0 };
  const from = plan.parts[about.body]!.centre;
  for (let t = 0; t < seconds; t += 0.05) {
    world.advance(0.05);
    const pose = poseOf(who, (i) => (i < 0 ? (new THREE.Matrix4() as never) : world.moved(i)));
    short.hands = Math.max(short.hands, pose.short.hands);
    short.feet = Math.max(short.feet, pose.short.feet);
    each?.(world, pose);
  }
  const at = world.pose(about.body).at;
  const went = at.map((v, k) => v - from[k]!) as V3;
  const joints = Object.fromEntries(plan.joints.map(({ joint: j }) => [j.id, world.joint(j.id) ?? 0]));
  const broke = world.broke;
  world.dispose();
  assert.ok(!broke, "it holds together");
  return { says: use.says, who, went, joints, short };
}

await test("a skateboard is kicked along: a foot goes down to the ground beside it, and back", async () => {
  let low = Infinity, high = -Infinity;
  const r = await used(board("hinged"), 4, (_w, pose) => { const feet = pose.ankles.map((a) => a.y); low = Math.min(low, ...feet); high = Math.max(high, Math.min(...feet)); });
  assert.match(r.says, /kick it along with one foot/);
  assert.ok(Math.abs(r.went[0]) > 2500 && Math.abs(r.went[1]) < 200, `it goes along itself: ${r.went.map(Math.round)}`);
  assert.ok(Math.abs(r.joints["wheel 1-deck"]!) > 3000, "on its wheels, which turn");
  assert.ok(low < 100 && high > 150, `a foot to the ground (${Math.round(low)}) and both back on the deck (${Math.round(high)})`);
  assert.ok(r.short.feet < 30, `and the leg is long enough for it: ${Math.round(r.short.feet)} mm short`);
});

await test("a cart is pushed from behind by its handle, a boat is rowed by its oars, a raft paddled, a swing pumped higher, a crank turned", async () => {
  const wheels = car(300, 280, 140, 40, "tray");
  const cart = await used(model([box("tray", [0, 0, 300], [900, 500, 40]), box("handle", [-470, 0, 340], [30, 460, 600]), ...wheels.bodies], wheels.joints, [["tray", "handle"]]), 4);
  assert.match(cart.says, /behind it and push/);
  assert.ok(cart.went[0] > 2000, `away from its handle: ${Math.round(cart.went[0])}`);
  assert.ok(cart.short.hands < 20 && cart.short.feet < 40, `walking in reach of it: ${JSON.stringify(cart.short)}`);

  const oar = (id: string, s: number) => box(id, [450, s * 1000, 600], [40, 1700, 40]);
  const boat = await used(model([box("hull", [0, 0, 0], [3000, 1200, 400]), box("seat", [0, 0, 400], [250, 900, 40]), oar("oar left", 1), oar("oar right", -1)], [hinge("oar left", "hull", [450, 600, 600], [0, 0, 1]), hinge("oar right", "hull", [450, -600, 600], [0, 0, 1])], [["hull", "seat"]]), 8);
  assert.match(boat.says, /row it with both oars/);
  assert.ok(boat.went[0] < -500 && Math.abs(boat.went[2]) < 120, `backwards, as rowers go, and it floats: ${boat.went.map(Math.round)}`);
  assert.ok(boat.short.hands < 120, `hands on the oars: ${Math.round(boat.short.hands)}`);

  const raft = await used(model([box("raft", [0, 0, 0], [2000, 1000, 250])]), 6);
  assert.match(raft.says, /paddle it along with their hands/);
  assert.ok(Math.hypot(raft.went[0], raft.went[1]) > 500, `it goes: ${raft.went.map(Math.round)}`);

  let most = 0;
  const swing = await used(model([box("post", [0, 900, 0], [100, 60, 2200], true), box("seat", [0, 0, 450], [200, 450, 30]), box("rope a", [0, 200, 480], [20, 20, 1600]), box("rope b", [0, -200, 480], [20, 20, 1600])], [hinge("seat", "post", [0, 0, 2080])], [["seat", "rope a", "rope b"]]), 8, (w) => { most = Math.max(most, Math.abs(w.joint("seat-post") ?? 0)); });
  assert.match(swing.says, /higher with each swing/);
  assert.ok(most > 20 && most < 70, `high, and not over the top: ${Math.round(most)} degrees`);

  const crank = await used(model([box("post", [0, 0, 0], [200, 200, 1100], true), box("crank", [0, -140, 800], [40, 40, 300])], [hinge("crank", "post", [0, -140, 1000])]), 4);
  assert.match(crank.says, /by hand/);
  assert.ok(Math.abs(crank.joints["crank-post"]!) > 360, `round and round: ${Math.round(crank.joints["crank-post"]!)}`);
});

await test("an aeroplane rolls off and takes to the air; a car is started and driven", async () => {
  const at: [number, number][] = [[500, -500], [500, 500], [-1200, 0]];
  const plane = await used(model([box("fuselage", [0, 0, 330], [3000, 500, 500]), box("seat", [0, 0, 830], [300, 400, 40]), box("wing", [300, 0, 700], [900, 7000, 60]), box("propeller", [1540, 0, 450], [40, 800, 100]), ...at.map(([x, y], i) => wheel(`wheel ${i + 1}`, x, y, 150, 60))], [...at.map(([x, y], i) => hinge(`wheel ${i + 1}`, "fuselage", [x, y, 150])), hinge("propeller", "fuselage", [1540, 0, 500], [1, 0, 0])], [["fuselage", "seat", "wing"]]), 7);
  assert.ok(plane.went[0] > 20_000 && plane.went[2] > 800, `off the ground: ${plane.went.map(Math.round)}`);
  const w = car(900, 650, 280, 120, "chassis");
  const drive = await used(model([box("chassis", [0, 0, 150], [2500, 1200, 300]), box("seat", [0, 0, 450], [450, 500, 50]), ...w.bodies], w.joints, [["chassis", "seat"]]), 4);
  assert.match(drive.says, /start it up and drive/);
  assert.ok(drive.went[0] > 5000, `it goes: ${Math.round(drive.went[0])}`);
});

const engine = (doc: Doc) => new Engine(doc);
type Check = { works: boolean; wrong?: string[]; right?: string[]; mended?: string[] };
const checked = async (e: Engine, args = {}) => { const r = await e.execute("physics_check", args); assert.ok(r.ok, r.error); return r.result as Check; };

await test("a skateboard whose wheels are welded on, or that is bolted down, is caught, put right in one go, and then goes", async () => {
  for (const how of ["welded", "bolted"] as const) {
    const e = engine(board(how));
    const before = await checked(e);
    assert.equal(before.works, false, how);
    assert.match(before.wrong!.join(" "), /wheel 1, wheel 2, wheel 3 and wheel 4: welded/);
    const look = await e.execute("physics_get");
    assert.match(look.cannotWorkYet!.join(" "), /welded/, "and looking at it says so");
    const after = await checked(e, { fix: true });
    assert.ok(after.works, `${how}: ${after.wrong?.join(" ")}`);
    assert.ok(after.mended!.length > 0 && after.right!.some((x) => /kick it along.*goes/.test(x)), after.right!.join(" "));
    assert.equal(e.getDoc().joints!.length, 4);
    assert.equal((await e.execute("physics_get")).cannotWorkYet, undefined);
    e.undo();
    assert.equal(e.getDoc().joints?.length ?? 0, 0, "one step back takes it all back");
  }
});

await test("a wheel off its axle, one nothing reaches, a door stuck shut, a part in the air and a jammed joint are each said; what is right is left alone", async () => {
  const off = board("hinged");
  off.joints![0] = { ...off.joints![0]!, at: [-250, -80, 45] };
  const e = engine(off);
  assert.match((await checked(e)).wrong!.join(" "), /wheel 1 does not turn about its own middle/);
  assert.ok((await checked(e, { fix: true })).works);

  const bare = car(300, 400, 100, 40, "tray");
  const far = await checked(engine(model([box("tray", [0, 0, 260], [800, 300, 30]), ...bare.bodies], bare.joints)));
  assert.match(far.wrong!.join(" "), /An axle, a truck or a fork is missing/);

  const house = await checked(engine(model([box("wall", [0, 0, 0], [1000, 100, 2200], true), box("front door", [300, -60, 0], [800, 60, 2000])], [], [["wall", "front door"]])));
  assert.match(house.wrong!.join(" "), /front door is welded to the rest of it/);

  const air = await checked(engine(model([box("base", [0, 0, 0], [300, 300, 50]), box("lamp shade", [0, 600, 700], [200, 200, 100])])));
  assert.match(air.wrong!.join(" "), /lamp shade: in the air with nothing holding it/);

  const jam = await checked(engine(model([box("frame", [0, 0, 0], [400, 400, 40], true), box("arm", [0, 0, 41], [300, 30, 30]), box("stop a", [100, 17, 40], [30, 4, 60], true), box("stop b", [100, -17, 40], [30, 4, 60], true)], [hinge("arm", "frame", [0, 0, 40], [0, 0, 1])])));
  assert.match(jam.wrong?.join(" ") ?? "nothing", /jammed/);

  for (const doc of [board("hinged"), model([box("shelf", [0, 0, 0], [600, 200, 20]), box("vase", [0, 0, 20], [80, 80, 200])]), model([box("cog wheel cover", [0, 0, 0], [100, 100, 20]), box("door handle", [0, 0, 20], [20, 20, 20])])]) {
    const r = await engine(doc).execute("physics_get");
    assert.equal(r.cannotWorkYet, undefined, r.cannotWorkYet?.join(" "));
  }
});

await test("physics_try puts somebody on it, and says what they do and how far it went", async () => {
  const r = await engine(board("hinged")).execute("physics_try", { seconds: 3, person: "adult" });
  assert.ok(r.ok, r.error);
  const { person } = r.result as { person: { does: string; carriedIt: string } };
  assert.match(person.does, /kick it along/);
  assert.ok(parseInt(person.carriedIt) > 1000, person.carriedIt);
});

process.exit(failed ? 1 : 0);
