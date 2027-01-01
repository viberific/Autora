/**
 * Taking hold of a part while a 3D model is tried (autora-3d/src/components/tryView.ts, handView.ts, physics/hand.ts): pressed and
 * held, by a mouse or a finger, a grey hand closes round it and it goes where it is led; what drives it stops for the hand. And
 * somebody who uses it: they stand on a deck, push pedals round and work a bar, and a design runs as its own first scene says.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { createTryView, type TryOptions } from "../autora-3d/src/components/tryView";
import { emptyDoc, type Doc } from "../autora-3d/src/core/doc";
import { HAND_LONG, handShape, openHand, takeHold } from "../autora-3d/src/physics/hand";
import { deckOf, personFor, poseOf, weightOn } from "../autora-3d/src/physics/person";
import { planOf, type Plan } from "../autora-3d/src/physics/plan";
import { solidOf } from "../autora-3d/src/physics/solid";
import { worker } from "../autora-3d/src/physics/worked";
import { World, initPhysics } from "../autora-3d/src/physics/world";
import { compile } from "../autora-3d/src/project/design";
import { liveOf, ridden } from "../autora-3d/src/project/live";
import type { Body3D, Joint } from "../autora-3d/src/types";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";

async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
const box = (name: string, [x, y, z]: number[], [w, d, h]: number[], physical: object = {}): Body3D => ({
  id: name, name, color: "#888888", materialType: "matte", visible: true, elevation: z, extrusionHeight: h,
  points: [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]].map(([px, py]) => ({ x: px, y: py })), physical,
}) as unknown as Body3D;
const joint = (id: string, a: string, b: string | null, at: number[], axis: number[], more: Partial<Joint> = {}): Joint => ({ id, name: id, kind: "hinge", a, b, at, axis, ...more }) as Joint;
const machine = (name: string) => compile(Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(new URL(`./fixtures/machines/${name}.json`, import.meta.url), "utf8"))).map(([k, v]) => [k, JSON.stringify(v)]))).doc;
await initManifold();
await initPhysics();

/* The window, as far as trying a model needs one: a view from in front, straight at the middle, 400 dots square. */
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false }), requestAnimationFrame: (fn: (t: number) => void) => setTimeout(() => fn(performance.now()), 0) });
function open(doc: Doc, options: Partial<TryOptions> = {}, toward: [number, number, number] = [0, 0, 0], far = 2000) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e5);
  camera.position.set(toward[0], toward[2], far - toward[1]);
  camera.lookAt(toward[0], toward[2], -toward[1]);
  camera.updateMatrixWorld(true);
  const bodyGroup = new THREE.Group();
  scene.add(bodyGroup);
  const entries = new Map(doc.bodies.map((body) => {
    const root = new THREE.Group();
    const soup = solidOf(body)!.soup;
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(Float32Array.from(soup, (v, i) => (i % 3 === 0 ? v : i % 3 === 1 ? soup[i + 1] : -soup[i - 1])), 3));
    root.matrixAutoUpdate = false;
    root.userData.bodyId = body.id;
    root.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
    bodyGroup.add(root);
    return [body.id, { body, root }] as const;
  }));
  const captured = new Set<number>();
  const dom = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400 }), style: {}, setPointerCapture: (i: number) => captured.add(i), hasPointerCapture: (i: number) => captured.has(i), releasePointerCapture: (i: number) => captured.delete(i) };
  const controls = { enabled: true, target: new THREE.Vector3(...[toward[0], toward[2], -toward[1]]), update() {}, minDistance: 1 };
  const told: string[] = [];
  const seen = { taps: 0, label: "", ended: "" };
  const host = {
    api: { scene, camera, controls, dom, bodyGroup, invalidate() {}, bodies: () => doc.bodies, setLabel: (l: { text: string } | null) => { if (l) seen.label = l.text; } },
    entries: () => entries, model: () => ({ bodies: doc.bodies, groups: doc.groups, joints: doc.joints, circuit: doc.circuit ?? [] }), doc: () => doc,
    picked: () => [], several: () => false, onPick() {}, onHover() {}, onEnd: (why?: string) => { seen.ended = why ?? ""; }, accent: () => "#8877ff", onFollow() {}, onRoom() {}, onTap: () => { seen.taps++; }, onLit() {}, onCarried() {},
  } as unknown as Parameters<typeof createTryView>[0];
  const view = createTryView(host, { gravity: "earth", slow: false, air: false, motors: true, again: 0, run: {}, balance: true, person: null, eyes: false, place: null, ambientC: 20, ...options } as unknown as TryOptions);
  const hand = scene.getObjectByName("hand") as THREE.Mesh;
  let now = performance.now();
  const clock = performance.now.bind(performance);
  performance.now = () => now + (clock() % 1e-3);
  const at = (p: [number, number, number]) => { const v = new THREE.Vector3(p[0], p[2], -p[1]).project(camera); return { clientX: (v.x + 1) * 200, clientY: (1 - v.y) * 200 }; };
  const event = (p: [number, number, number], type: string) => ({ ...at(p), pointerId: 1, pointerType: type, isPrimary: true, button: 0, buttons: 1, shiftKey: false }) as unknown as PointerEvent;
  return {
    view, scene, hand, seen, told, controls,
    /** Goes on by so long, in the window's own frames. */
    run(ms: number, each?: () => void) { for (let t = 0; t < ms; t += 16) { now += 16; each?.(); view.frame(now); } },
    down: (p: [number, number, number], type = "mouse") => view.down(event(p, type)),
    move: (p: [number, number, number], type = "mouse") => view.move(event(p, type)),
    up: (p: [number, number, number], type = "mouse") => view.up(event(p, type)),
    /** Where a shape's middle is now, in the model. */
    at: (id: string) => { const e = entries.get(id)!; e.root.updateMatrixWorld(true); const c = new THREE.Box3().setFromObject(e.root).getCenter(new THREE.Vector3()); return [c.x, -c.z, c.y].map(Math.round); },
    close() { view.leave(true); performance.now = clock; },
  };
}
const ready = async (w: ReturnType<typeof open>) => { for (let i = 0; i < 200 && !w.view.state(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(w.view.state(), "the mechanics are ready"); };

const loose = (): Doc => ({ ...emptyDoc(), bodies: [box("bench", [0, 0, -60], [800, 400, 20], { fixed: true }), box("brick", [0, 0, -40], [60, 60, 120])] });
for (const how of ["mouse", "touch"]) await test(`${how}: a loose part pressed and held is picked up in a grey hand, goes where it is led, and is let go of`, async () => {
  const w = open(loose());
  await ready(w);
  w.run(100);
  assert.equal(w.hand.visible, false, "no hand until something is held");
  w.down([0, -30, 20], how);
  assert.equal(w.view.takes, true, "so a finger held there asks for no menu");
  w.run(200);
  assert.equal(w.hand.visible, false, "a short press is no grip yet");
  w.run(400);
  assert.equal(w.hand.visible, true, "held still: the hand has it");
  assert.equal(w.controls.enabled, false, "and the view does not turn meanwhile");
  for (let i = 1; i <= 40; i++) { w.move([0, -30, 20 + 5 * i], how); w.run(16); }
  w.run(700);
  const [x, , z] = w.at("brick");
  assert.ok(z > 150 && z < 260 && Math.abs(x) < 40, `it was lifted to ${z}`);
  const on = new THREE.Vector3().setFromMatrixPosition(w.hand.matrix);
  assert.ok(Math.abs(on.y - z) < 160 && on.length() < 500, `and the hand is on it: ${on.toArray().map(Math.round)}`);
  w.up([0, -30, 220], how);
  w.run(1200);
  assert.equal(w.hand.visible, false, "the hand has opened and gone");
  assert.equal(w.controls.enabled, true);
  assert.ok(w.at("brick")[2] < 60, `and it fell: ${w.at("brick")[2]}`);
  assert.equal(w.seen.taps, 0);
  w.close();
});

await test("the hand is as grey and as clear as somebody who uses the model, and fades as it lets go", async () => {
  const w = open(loose(), { person: { shape: null, size: "adult" } });
  await ready(w);
  w.run(100);
  const looks = (o: THREE.Object3D) => o.children.map((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const shader = { uniforms: {} as Record<string, { value: number }>, fragmentShader: "#include <opaque_fragment>", vertexShader: "" };
    m.onBeforeCompile(shader as never, null as never);
    return { shader, look: [c.renderOrder, c.castShadow, c.receiveShadow, m.type, m.color.getHexString(), m.roughness, m.metalness, m.envMapIntensity, m.transparent, m.opacity, m.depthWrite, m.colorWrite, shader.fragmentShader] };
  });
  const somebody = w.scene.children.find((o) => o.type === "Group" && o !== w.hand && o.children.length === 2 && o.children.every((c) => (c as THREE.Mesh).isMesh));
  assert.ok(somebody, "somebody is there");
  const [hand, body] = [looks(w.hand), looks(somebody)];
  assert.deepEqual(hand.map((h) => h.look), body.map((b) => b.look));
  assert.ok(hand[1].look.includes(true) && /diffuseColor\.a/.test(hand[1].shader.fragmentShader), "and what is held shows through it");
  const much = () => hand[1].shader.uniforms.shown.value;
  w.down([0, -30, 20]);
  w.run(700);
  assert.equal(much(), 1);
  w.up([0, -30, 20]);
  w.run(60);
  assert.ok(much() < 1 && much() > 0, `half gone: ${much()}`);
  assert.equal(body[1].shader.uniforms.shown.value, 1, "and nobody else fades with it");
  w.close();
});

await test("a tap is still a tap, a drag pulls a loose part along the ground, and what is bolted down is not taken", async () => {
  const w = open(loose());
  await ready(w);
  w.down([0, -30, 20]); w.run(50); w.up([0, -30, 20]); w.run(600);
  assert.equal(w.hand.visible, false);
  const [x0, , z0] = w.at("brick");
  w.down([0, -30, 20]);
  for (let i = 1; i <= 30; i++) { w.move([5 * i, -30, 20]); w.run(16); }
  w.run(500);
  assert.equal(w.hand.visible, true, "dragged off at once: the hand has it");
  assert.equal(w.controls.enabled, false, "and the view stays");
  const [x1, , z1] = w.at("brick");
  assert.ok(x1! - x0! > 110 && x1! - x0! < 190 && Math.abs(z1! - z0!) < 6, `it slid along with it, upright: ${x0},${z0} to ${x1},${z1}`);
  w.up([150, -30, 20]);
  w.run(600);
  assert.equal(w.controls.enabled, true);
  w.down([300, -200, -50]);
  assert.equal(w.view.takes, false, "bolted down: a finger held there opens the menu");
  w.move([360, -200, -50]);
  w.run(600);
  assert.equal(w.hand.visible, false, "and a drag on it is the view's");
  assert.equal(w.controls.enabled, true);
  w.up([360, -200, -50]);
  w.close();
});

await test("something on wheels rolls where it is pulled, by its deck or by a wheel, and a wheel in the air only spins", async () => {
  const round = (id: string, x: number, y: number) => ({ ...box(id, [0, 0, 0], [10, 10, 20]), points: Array.from({ length: 32 }, (_, i) => ({ x: Math.cos((i / 16) * Math.PI) * 30, y: Math.sin((i / 16) * Math.PI) * 30 })), frame: { x, y: y + 10, h: 30, angle: -Math.PI / 2 } });
  const at: [number, number][] = [[-100, -60], [-100, 60], [100, -60], [100, 60]];
  const doc = (): Doc => ({ ...emptyDoc(), bodies: [box("deck", [0, 0, 62], [300, 90, 12]), ...at.map(([x, y], i) => round(`w${i}`, x, y))], joints: at.map(([x, y], i) => joint(`j${i}`, `w${i}`, "deck", [x, y, 30], [0, 1, 0])) }) as unknown as Doc;
  for (const [by, from] of [["deck", [0, -45, 68]], ["wheel", [100, -70, 30]]] as [string, [number, number, number]][]) {
    const w = open(doc());
    await ready(w);
    w.run(100);
    const [x0, , z0] = w.at("deck");
    w.down(from, "touch");
    for (let i = 1; i <= 30; i++) { w.move([from[0] + 5 * i, from[1], from[2]], "touch"); w.run(16); }
    w.run(500);
    const [x1, , z1] = w.at("deck");
    assert.ok(x1! - x0! > 100 && x1! - x0! < 200, `by the ${by} it went ${x1! - x0!}`);
    assert.ok(Math.abs(z1! - z0!) < 8, `on the ground: ${z0} to ${z1}`);
    assert.ok(Math.abs(w.view.state()!.joints[0]!.value as number) > 90, "and its wheels turned");
    w.up([from[0] + 150, from[1], from[2]], "touch");
    w.close();
  }
});

await test("a motor lets go of the part a hand takes, which is led by hand, and takes it up again after", async () => {
  const doc: Doc = { ...emptyDoc(), bodies: [box("post", [0, 60, -400], [60, 40, 500], { fixed: true }), box("arm", [100, 0, -15], [260, 20, 30])], joints: [joint("pin", "arm", "post", [0, 0, 0], [0, 1, 0], { motor: { speed: 20, strength: 20 } })] };
  const w = open(doc);
  await ready(w);
  const angle = () => { const [x, , z] = w.at("arm"); return Math.round((Math.atan2(z, x) * 180) / Math.PI); };
  const first = angle(); w.run(500);
  assert.notEqual(angle(), first, "it runs");
  const [x, , z] = w.at("arm");
  w.down([x, -10, z], "touch");
  w.run(380);
  const held = angle();
  w.run(600);
  assert.ok(w.hand.visible && Math.abs(angle() - held) < 25, `it stands still in the hand: ${held} then ${angle()}`);
  w.up([x, -10, z], "touch");
  const from = angle(); w.run(600);
  assert.ok(Math.abs(angle() - from) > 20, "and goes on when let go");
  w.close();
});

await test("an engine on its stand is slowed until it can be seen, and says so; what turns slowly goes at its own pace", async () => {
  const spun = async (speed: number) => {
    const w = open({ ...emptyDoc(), bodies: [box("post", [0, 60, -400], [60, 40, 500], { fixed: true }), box("arm", [0, 0, -15], [200, 20, 30])], joints: [joint("pin", "arm", "post", [0, 0, 0], [0, 1, 0], { motor: { speed, strength: 50 } })] });
    await ready(w);
    w.run(1500);
    const { time, slower } = w.view.state()!;
    w.run(1000);
    const gone = w.view.state()!.time - time;
    w.close();
    return { gone, slower };
  };
  const [quick, calm] = [await spun(6000), await spun(60)];
  assert.ok(quick.slower > 12 && quick.slower < 28 && quick.gone < 0.1, `100 turns a second, shown ${quick.slower} times slower: ${quick.gone} s in one`);
  assert.ok(calm.slower === 1 && calm.gone > 0.9, `one turn a second: ${calm.gone} s in one`);
});

await test("the fingers close round what is there: on its skin and not through it, round a bar, a ball and flat on a wall", () => {
  const bar = (() => { const g = new THREE.CylinderGeometry(16, 16, 600, 32).toNonIndexed(); return Float32Array.from(g.getAttribute("position").array); })();
  const ball = Float32Array.from(new THREE.SphereGeometry(35, 32, 24).toNonIndexed().getAttribute("position").array);
  const wall = Float32Array.from(new THREE.BoxGeometry(900, 900, 40).toNonIndexed().getAttribute("position").array);
  const view = { up: new THREE.Vector3(0, 1, 0), right: new THREE.Vector3(1, 0, 0) };
  const V = (...c: number[]) => new THREE.Vector3(...c) as unknown as Parameters<typeof takeHold>[1];
  const eyes = { up: V(...view.up.toArray()), right: V(...view.right.toArray()) };
  const bent = (curl: ReturnType<typeof openHand>) => curl.slice(1).reduce((s, f) => s + f.reduce((a, b) => a + b, 0), 0) / 4;
  const rest = bent(openHand());
  const [b, o, w] = [takeHold([bar], V(0, 0, 16), V(0, 0, 1), eyes, 1), takeHold([ball], V(0, 0, 35), V(0, 0, 1), eyes, 1), takeHold([wall], V(0, 0, 20), V(0, 0, 1), eyes, 1)];
  assert.ok(bent(b.curl) > rest + 1, `round a bar they bend: ${bent(b.curl).toFixed(2)} from ${rest.toFixed(2)}`);
  assert.ok(bent(o.curl) > rest + 0.5, `round a ball: ${bent(o.curl).toFixed(2)}`);
  assert.ok(bent(w.curl) < bent(b.curl) / 2, `flat on a wall: ${bent(w.curl).toFixed(2)}`);
  // Nothing of it deep inside what it holds.
  const deep = (held: typeof b, inside: (p: THREE.Vector3) => number) => { const s = handShape(held.curl); let worst = 0; const p = new THREE.Vector3(); for (let i = 0; i < s.at.length; i += 3) worst = Math.max(worst, inside(p.fromArray(s.at, i).applyMatrix4(held.place as unknown as THREE.Matrix4))); return worst; };
  assert.ok(deep(b, (p) => (Math.abs(p.y) < 300 ? 16 - Math.hypot(p.x, p.z) : 0)) < 7, "not through the bar");
  assert.ok(deep(w, (p) => 20 - p.z) < 7, "not through the wall");
  assert.ok(HAND_LONG > 160 && HAND_LONG < 210);
});

await test("somebody stands on a deck, feet apart across it, and behind a handlebar they face it and hold it", () => {
  const none = () => null;
  const board: Plan = planOf({ bodies: [box("deck", [0, 0, 90], [800, 220, 12]), box("wheel", [300, 0, 0], [40, 40, 80])], groups: [], joints: [] });
  assert.equal(deckOf(board, null), "deck");
  assert.equal(deckOf(planOf({ bodies: [box("board", [0, 0, 0], [400, 300, 20])], groups: [], joints: [] }), null), null, "nobody stands on a bread board");
  assert.equal(deckOf(planOf({ bodies: [box("board", [0, 0, 60], [700, 200, 12]), box("wheel", [250, 0, 0], [40, 40, 50])], groups: [], joints: [] }), null), "board", "but on one with wheels they do");
  const who = personFor(board, null, "adult", none);
  assert.equal(who.posture, "stands");
  assert.equal(who.seat.part, board.partOf.get("deck"), "on the deck, not beside it");
  assert.ok(Math.abs(who.feet[0].at.x - who.feet[1].at.x) > 300 && Math.abs(who.feet[0].at.z - who.feet[1].at.z) < 20, "a skater's feet, along the board");
  assert.ok(Math.abs(who.facing.z) > 0.9, "and they look across it");
  const pose = poseOf(who, () => new THREE.Matrix4() as never);
  assert.ok(pose.short.feet < 5 && pose.eyes.y > 1500 && pose.eyes.y < 1800, `eyes at ${Math.round(pose.eyes.y)}`);
  const scooter = planOf({ bodies: [box("footboard", [0, 0, 90], [600, 150, 12]), box("stem", [380, 0, 90], [30, 30, 900]), box("handlebar", [380, 0, 990], [30, 440, 30])], groups: [], joints: [] });
  const rider = personFor(scooter, null, "adult", none);
  assert.ok(rider.facing.x > 0.9, "facing the bar");
  assert.ok(rider.hands[0] && rider.hands[1] && Math.abs(rider.hands[0].at.z - rider.hands[1].at.z) > 250, "a hand at each end of it");
});

await test("legs press the pedals round and get no faster than legs do; arms work a bar that rocks; a handlebar that steers is not rowed", () => {
  const bike = (axis: number[]) => planOf({
    bodies: [box("foot", [-400, 0, 0], [60, 400, 30], { fixed: true }), box("frame", [0, 0, 300], [500, 40, 40], { fixed: true }), box("seat", [-200, 0, 800], [200, 160, 40], { fixed: true }), box("crank", [0, 40, 280], [30, 20, 340]), box("left pedal", [0, 120, 260], [90, 90, 20]), box("right pedal", [0, -90, 620], [90, 90, 20]), box("handlebar", [350, 0, 1000], [30, 460, 30]), box("post", [350, 0, 400], [30, 30, 590])],
    groups: [], joints: [joint("bottom bracket", "crank", "frame", [0, 0, 450], [0, 1, 0]), joint("l", "left pedal", "crank", [0, 120, 270], [0, 1, 0], { kind: "fixed" }), joint("r", "right pedal", "crank", [0, -60, 630], [0, 1, 0], { kind: "fixed" }), joint("bar", "handlebar", "post", [350, 0, 990], [0, 1, 0], { kind: "fixed" }), joint("column", "post", "frame", [350, 0, 400], axis, { min: -30, max: 30 })],
  });
  for (const axis of [[0, 1, 0], [0.2, 0, 1]]) {
    const plan = bike(axis);
    const who = personFor(plan, null, "adult", () => null);
    const does = worker(plan, who);
    assert.ok(does, "there is work for them");
    const world = new World(plan, { riders: [weightOn(who)] });
    world.before = (dt) => does(world, dt);
    let [far, most] = [0, 0];
    for (let i = 0; i < 400; i++) { world.advance(0.01); far = Math.max(far, Math.abs(world.joint("column") ?? 0)); most = Math.max(most, Math.abs(world.rate("bottom bracket") ?? 0)); }
    const turned = world.joint("bottom bracket")!;
    assert.ok(Math.abs(turned) > 720, `the cranks went round: ${Math.round(turned)} degrees`);
    assert.ok(most < 12, `at a pace legs have: ${most.toFixed(1)} rad/s`);
    if (axis[1]) assert.ok(far > 10, `the lever is worked: ${Math.round(far)}`); else assert.ok(far < 8, `a handlebar is held: ${Math.round(far)}`);
    world.dispose();
  }
});

await test("a design tried in the window runs as its own first scene says, with somebody on it, and goes on after a hand has held it", async () => {
  const doc = machine("petrol-skateboard");
  assert.ok(ridden(doc) && liveOf(doc));
  const w = open(doc, { person: { shape: null, size: "adult" } }, [0, 0, 100], 3000);
  await ready(w);
  const first = w.view.state()!.parts;
  w.run(2500);
  const state = w.view.state()!;
  assert.match(state.person?.says ?? "", /stand on the/);
  const moved = Math.max(...state.parts.map((p, i) => Math.hypot(...p.at.map((v, k) => v - first[i].at[k]))));
  assert.ok(moved > 100, `it drives off: ${Math.round(moved)} mm`);
  assert.equal(w.seen.ended, "");
  w.close();
});
await test("what has no scene is tried by its motors, and a scene that cannot be played does not stop it", () => {
  assert.equal(liveOf(loose()), null);
  assert.equal(liveOf({ ...loose(), design: { files: { "run.tab.json": "{ nonsense" } } } as unknown as Doc), null);
});

await test("somebody in a boat goes on paddling after it has lain still, and does not stop as it slows", async () => {
  const raft = { ...emptyDoc(), bodies: [box("raft", [0, 0, 0], [2000, 1000, 250])] } as unknown as Doc;
  const w = open(raft, {}, [0, 0, 100], 6000);
  await ready(w);
  w.run(3000);
  w.view.set({ ...w.view.state(), gravity: "earth", motors: true, slow: false, run: {}, place: "auto", ambientC: 20, person: { shape: null, size: "adult" }, eyes: false } as never);
  w.run(6000);
  const far = (ms: number) => { const a = w.at("raft"); w.run(ms); const b = w.at("raft"); return Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!); };
  const [first, later] = [far(4000), far(4000)];
  assert.ok(first > 150 && later > 150, `it keeps going: ${Math.round(first)}, then ${Math.round(later)} mm`);
  w.close();
});
