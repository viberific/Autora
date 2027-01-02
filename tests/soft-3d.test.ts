/**
 * Things that bend in the 3D maker (autora-3d/src/physics/soft.ts): a cloth drapes over what is under it, a flag hangs from its pole,
 * a rope swings from its hook and holds a weight up, and the surface that is drawn goes along with them.
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import type { Doc } from "../autora-3d/src/core/doc";
import { runDocTool } from "../autora-3d/src/core/tools";
import { springsOf, stretched } from "../autora-3d/src/physics/coils";
import { tryOut } from "../autora-3d/src/physics/tryout";
import { planOf, type Plan } from "../autora-3d/src/physics/plan";
import { softOf, tieSkin } from "../autora-3d/src/physics/soft";
import { solidOf } from "../autora-3d/src/physics/solid";
import { World, initPhysics } from "../autora-3d/src/physics/world";
import { initManifold } from "../autora-3d/src/utils/manifoldBoolean";
import type { Body3D, Joint } from "../autora-3d/src/types";

async function test(name: string, fn: () => void | Promise<void>) {
  const began = performance.now();
  try { await fn(); console.log(`  ok  ${name}${process.env.TIMES ? ` (${Math.round(performance.now() - began)} ms)` : ""}`); } catch (e) { console.error(`  FAIL ${name}`); throw e; }
}
const shape = (name: string, points: number[][], z: number, h: number, physical: Body3D["physical"] = {}): Body3D => ({
  id: name, name, color: "#888888", materialType: "matte", visible: true, elevation: z, extrusionHeight: h, points: points.map(([x, y]) => ({ x, y })), physical,
}) as unknown as Body3D;
const box = (name: string, [x, y, z]: number[], [w, d, h]: number[], physical: Body3D["physical"] = {}) =>
  shape(name, [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]], z, h, physical);
const round = (name: string, [x, y, z]: number[], r: number, h: number, physical: Body3D["physical"] = {}, sides = 32) =>
  shape(name, Array.from({ length: sides }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / sides), y + r * Math.sin((2 * Math.PI * i) / sides)]), z, h, physical);
const plan = (bodies: Body3D[], joints: Joint[] = []): Plan => planOf({ bodies, groups: [], joints }, { bends: true });
const cloth = { soft: true, madeOf: "foam" };
const heights = (w: World, i = 0) => { const p = w.bent(i); return Array.from({ length: p.length / 3 }, (_, k) => p[k * 3 + 2]); };
/** The furthest two neighbours of a net are from where they were, as a share. */
const stretch = (w: World, i = 0) => {
  const { form } = w.plan.soft[i];
  const p = w.bent(i);
  return Math.max(...form.elements.flatMap((e) => e.map((a, k) => {
    const b = e[(k + 1) % e.length];
    const was = Math.hypot(...form.points[a].map((v, c) => v - form.points[b][c]));
    return Math.abs(Math.hypot(...[0, 1, 2].map((c) => p[a * 3 + c] - p[b * 3 + c])) / was - 1);
  })));
};

await initManifold();
await initPhysics();

await test("a sheet is a cloth, a long thin thing is a rope, and a block stays stiff and says so", () => {
  const of = (b: Body3D) => softOf(b, solidOf(b)!);
  const sheet = of(box("sheet", [0, 0, 100], [400, 300, 2]));
  assert.ok(typeof sheet === "object" && sheet.kind === "cloth" && Math.abs(sheet.radius - 1) < 0.05 && sheet.points.length > 80 && sheet.points.length < 220, JSON.stringify(sheet).slice(0, 200));
  const disc = of(round("disc", [0, 0, 50], 200, 2));
  assert.ok(typeof disc === "object" && disc.kind === "cloth" && disc.points.every(([x, y]) => Math.hypot(x, y) < 250), "a round cloth is round");
  const rope = of(round("rope", [0, 0, 0], 5, 600));
  assert.ok(typeof rope === "object" && rope.kind === "rope" && rope.points.length > 20 && rope.points.length < 45);
  const ends = [rope.points[0][2], rope.points.at(-1)![2]].sort((a, b) => a - b);
  assert.ok(ends[0] < 12 && ends[1] > 588 && rope.points.every(([x, y]) => Math.hypot(x, y) < 1), JSON.stringify(ends));
  assert.match(String(of(box("block", [0, 0, 0], [50, 50, 50]))), /neither a flat sheet nor something long and thin/);
  const stiff = plan([box("block", [0, 0, 0], [50, 50, 50], { soft: true })]);
  assert.ok(stiff.parts.length === 1 && !stiff.soft.length && stiff.notes.some((t) => /stiff/.test(t)));
});

await test("asked about for anything else, a cloth is a shape like any other", () => {
  const p = planOf({ bodies: [box("sheet", [0, 0, 100], [400, 300, 2], cloth)], groups: [], joints: [] });
  assert.ok(p.parts.length === 1 && p.soft.length === 0);
});

await test("a cloth let go over a ball drapes over it, without stretching", () => {
  const w = new World(plan([round("post", [0, 0, 0], 60, 150, { fixed: true }), box("cloth", [0, 0, 155], [400, 400, 2], cloth)]));
  w.advance(0.8);
  assert.ok(!w.broke);
  const z = heights(w);
  assert.ok(Math.max(...z) > 145 && Math.max(...z) < 165, `its middle stays on the post: ${Math.max(...z)}`);
  assert.ok(Math.min(...z) < 60 && Math.min(...z) > -3, `its corners hang: ${Math.min(...z)}`);
  assert.ok(stretch(w) < 0.06, `it does not stretch: ${stretch(w)}`);
  w.dispose();
});

await test("a flag drawn into its pole hangs from it", () => {
  const w = new World(plan([round("pole", [0, 0, 0], 6, 500, { fixed: true }), box("flag", [100, 0, 300], [200, 2, 150], cloth)]));
  assert.ok(w.plan.soft[0].held.some((h) => h === 0) && w.plan.soft[0].held.some((h) => h === null));
  w.advance(1);
  const [p, { form, held }] = [w.bent(0), w.plan.soft[0]];
  held.forEach((h, k) => h !== null && form.points[k].forEach((v, c) => assert.ok(Math.abs(p[k * 3 + c] - v) < 0.5, "what the pole holds stays there")));
  const far = form.points.map((q, k) => [q[0], k]).sort((a, b) => b[0] - a[0])[0][1];
  assert.ok(p[far * 3 + 2] < form.points[far][2] - 40, "its free end has dropped");
  assert.ok(stretch(w) < 0.08, `${stretch(w)}`);
  w.setWind({ speed: 8 });
  w.advance(1);
  const out = w.bent(0);
  const reach = Math.max(...Array.from({ length: out.length / 3 }, (_, k) => out[k * 3]));
  assert.ok(reach > 170 && Math.max(...heights(w)) > 430, `in a wind it flies: ${reach}`);
  assert.ok(!w.still);
  w.dispose();
});

await test("a rope tied at both ends holds a weight up, and lets it swing", () => {
  const w = new World(plan(
    [box("beam", [0, 0, 700], [100, 100, 20], { fixed: true }), box("weight", [0, 0, 80], [60, 60, 60], { madeOf: "steel" }), round("rope", [0, 0, 135], 4, 570, { soft: true, madeOf: "nylon" })],
  ));
  const { held } = w.plan.soft[0];
  assert.deepEqual([held[0], held.at(-1)].sort(), [0, 1], "its ends are in the beam and in the weight");
  const part = w.plan.partOf.get("weight")!;
  w.push(part, w.plan.parts[part].centre, [6, 0, 0], 0, 0.4);
  let far = 0;
  for (let i = 0; i < 50; i++) { w.advance(0.02); far = Math.max(far, w.pose(part).at[0]); }
  assert.ok(w.pose(part).at[2] > 95, `it does not drop: ${w.pose(part).at[2]}`);
  assert.ok(far > 20, `it swings: ${far}`);
  assert.ok(stretch(w) < 0.05, `${stretch(w)}`);
  w.dispose();
});

await test("a joint ties a rope where there is nothing to be drawn into", () => {
  const tie = { id: "tie", name: "Tie", kind: "fixed", a: "rope", b: null, at: [0, 0, 600], axis: [0, 0, 1] } as unknown as Joint;
  const w = new World(plan([round("rope", [0, 0, 100], 4, 500, cloth)], [tie]));
  assert.equal(w.plan.soft[0].held.filter((h) => h === -1).length, 1);
  w.advance(0.5);
  assert.ok(Math.min(...heights(w)) > 90, "it hangs and does not fall");
  w.dispose();
});

await test("a cloth held at its corners carries what is dropped on it", () => {
  const posts = [[-150, -150], [150, -150], [150, 150], [-150, 150]].map(([x, y], i) => box(`post${i}`, [x, y, 0], [30, 30, 220], { fixed: true }));
  const w = new World(plan([...posts, box("net", [0, 0, 198], [310, 310, 4], cloth), box("load", [0, 0, 230], [60, 60, 40], { density: 3500 })]));
  const part = w.plan.partOf.get("load")!;
  let least = Infinity;
  for (let i = 0; i < 50; i++) { w.advance(0.02); least = Math.min(least, w.pose(part).at[2]); }
  assert.ok(!w.broke && least > 90 && w.pose(part).at[2] < 240, `${least} ${w.pose(part).at[2]}`);
  w.dispose();
});

await test("over a smooth bar, the heavier of two weights on a rope pulls the other up", () => {
  const points: number[][] = [];
  const arc = (r: number) => Array.from({ length: 25 }, (_, i) => [r * Math.cos((Math.PI * i) / 24), r * Math.sin((Math.PI * i) / 24)]);
  points.push([46, -262], ...arc(46), [-46, -262], [-38, -262], ...arc(38).reverse(), [38, -262]);
  const up = (b: Body3D, y: number): Body3D => ({ ...b, frame: { x: 0, y, h: 400, angle: Math.PI / 2 } });
  const rope = up(shape("rope", points, 0, 8, { soft: true, madeOf: "nylon", friction: 0.05 }), -4);
  const bar = up(round("bar", [0, 0, 0], 36, 48, { fixed: true, friction: 0.05 }), -24);
  const w = new World(plan([rope, bar, box("heavy", [42, 0, 112], [40, 40, 40], { madeOf: "steel" }), box("light", [-42, 0, 112], [40, 40, 40], { madeOf: "aluminium" })]));
  const [heavy, light] = ["heavy", "light"].map((id) => w.plan.partOf.get(id)!);
  assert.equal(new Set(w.plan.soft[0].held.filter((h) => h !== null)).size, 2, JSON.stringify(w.plan.soft[0].held));
  w.advance(0.14);
  const [down, rose] = [w.pose(heavy).at[2] - 132, w.pose(light).at[2] - 132];
  assert.ok(down < -25 && rose > 25 && Math.abs(down + rose) < 15, `${down} ${rose}`);
  w.dispose();
});

await test("the drawn surface is where it was at first, and goes along after", () => {
  for (const body of [box("cloth", [0, 0, 155], [300, 300, 2], cloth), round("rope", [150, 0, 155], 5, 300, cloth)]) {
    const w = new World(plan([round("post", [20, 0, 0], 60, 150, { fixed: true }), body]));
    const soup = Float32Array.from(solidOf(body)!.soup);
    const up = soup.map((_, i) => (i % 3 === 2 ? 1 : 0));
    const skin = tieSkin(w.plan.soft[0].form, soup, up);
    const [at, normal] = [new Float32Array(soup.length), new Float32Array(soup.length)];
    skin.place(Float32Array.from(w.plan.soft[0].form.points.flat()), at, normal);
    at.forEach((v, i) => assert.ok(Math.abs(v - soup[i]) < 0.01, `${body.name}: ${v} ${soup[i]}`));
    normal.forEach((v, i) => assert.ok(Math.abs(v - up[i]) < 0.01));
    w.advance(0.4);
    skin.place(w.bent(0), at, normal);
    assert.ok(at.every(Number.isFinite) && normal.every(Number.isFinite));
    assert.ok(Math.min(...at.filter((_, i) => i % 3 === 2)) < 140);
    w.dispose();
  }
});

await test("a hand on a cloth pulls it along, and lets it drop", () => {
  const w = new World(plan([box("cloth", [0, 0, 0], [200, 200, 2], { soft: true, madeOf: "fabric" })]));
  const k = w.nearest(0, [0, 0, 0]);
  w.tug(0, k, [0, 0, 150]);
  w.advance(0.8);
  const up = w.bent(0)[k * 3 + 2];
  assert.ok(up > 110 && up < 160 && !w.broke, `${up}`);
  w.tug(0, k, null);
  w.advance(1.6);
  assert.ok(w.bent(0)[k * 3 + 2] < 80, `${w.bent(0)[k * 3 + 2]}`);
  w.dispose();
});

await test("a spring drawn round its slider closes up and opens out with it", () => {
  const slide = (way: number) => ({ id: "s", name: "Plunge", kind: "slider", a: "plunger", b: "case", at: [0, 0, 100], axis: [0, 0, way], spring: 2 }) as unknown as Joint;
  for (const way of [1, -1]) {
    const p = planOf({ bodies: [box("case", [0, 0, 0], [60, 60, 20], { fixed: true }), round("spring", [0, 0, 20], 12, 60), box("plunger", [0, 0, 82], [30, 30, 10])], groups: [{ id: "g", name: "Case", bodyIds: ["case", "spring"] }], joints: [slide(way)] });
    const [s, ...more] = springsOf(p);
    assert.ok(s && !more.length && s.shape === "spring" && Math.abs(s.length - 60) < 1, JSON.stringify(s));
    const at = (z: number, mm: number) => new THREE.Vector3(5, z, -3).applyMatrix4(stretched(s, mm) as never);
    assert.ok(Math.abs(at(20, -30 * way).y - 20) < 0.5, "the end on the case stays");
    assert.ok(Math.abs(at(80, -30 * way).y - 50) < 0.5, "the other goes with the plunger");
    assert.ok(Math.abs(at(80, 0).x - 5) < 1e-6 && Math.abs(at(80, -30 * way).x - 5) < 1e-6, "it gets no thinner");
  }
});

await test("Autora sets it, tries it and reads how it hangs; what cannot bend is refused with a reason", async () => {
  const ids = { next: (k: string) => `${k}x` } as never;
  const doc = { bodies: [round("pole", [0, 0, 0], 6, 500, { fixed: true }), box("flag", [100, 0, 300], [200, 2, 150]), box("brick", [300, 0, 0], [50, 50, 50])], groups: [], joints: [] } as never as Doc;
  const set = runDocTool({ doc, ids }, "physics_set", { ids: ["flag"], soft: true, madeOf: "fabric" });
  assert.equal((set.result as { soft?: boolean }).soft, true);
  assert.throws(() => runDocTool({ doc, ids }, "physics_set", { ids: ["brick"], soft: true }), /neither a flat sheet/);
  const out = await tryOut(set.doc, { seconds: 1 });
  const [flag] = out.bends!;
  assert.ok(flag.as === "cloth" && flag.lowest < 300 && "heldBy" in flag && flag.heldBy![0] === "pole", JSON.stringify(flag));
  await assert.rejects(async () => tryOut(set.doc, { expect: [{ what: "stays", shape: "flag" }] }), /bends/);
});

await test("it can be worked out about as fast as it is watched", () => {
  const w = new World(plan([round("post", [0, 0, 0], 60, 150, { fixed: true }), box("cloth", [0, 0, 155], [400, 400, 2], cloth)]), { light: true });
  w.advance(0.3);
  const began = performance.now();
  w.advance(0.2);
  const ratio = (performance.now() - began) / 200;
  if (process.env.TIMES) console.log("      times as long as it takes", ratio.toFixed(2), "step", w.step);
  assert.ok(ratio < 6, `${ratio}`);
  w.dispose();
});
console.log("\nsoft 3d tests passed");
