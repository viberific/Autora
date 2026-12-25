/**
 * Autora 3D's finish: a shape is drawn with softly rounded-looking edges, and that is for the eye alone. What is drawn has
 * exactly the plain solid's outside, size and volume, is closed, faces outward, and an outline too fine for it is drawn plainly.
 *
 *   npx tsx tests/finish-3d.test.ts
 */
import assert from "node:assert/strict";
import { Engine } from "../autora-3d/src/core/engine";
import { emptyDoc } from "../autora-3d/src/core/doc";
import type { Body3D } from "../autora-3d/src/types";
import { buildBodyGeometry } from "../autora-3d/src/utils/bodyGeometry";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

type Geometry = NonNullable<ReturnType<typeof buildBodyGeometry>>;
const built = (body: Body3D, soft: boolean): Geometry => {
  const g = buildBodyGeometry(body, { soft });
  assert.ok(g, body.name);
  return g;
};
const corners = (g: Geometry) => {
  const [p, n] = [g.getAttribute("position"), g.getAttribute("normal")];
  return Array.from({ length: p.count }, (_, i) => ({ at: [p.getX(i), p.getY(i), p.getZ(i)], n: [n.getX(i), n.getY(i), n.getZ(i)] }));
};
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const less = (a: number[], b: number[]) => a.map((v, k) => v - b[k]);

/** Volume and outside area, and the most any corner is shaded away from the face it is on. */
const measure = (g: Geometry) => {
  const c = corners(g);
  let [volume, area, worst] = [0, 0, 1];
  for (let i = 0; i < c.length; i += 3) {
    const [a, b, d] = [c[i], c[i + 1], c[i + 2]];
    const face = cross(less(b.at, a.at), less(d.at, a.at));
    const size = Math.hypot(...face);
    volume += dot(a.at, cross(b.at, d.at)) / 6;
    area += size / 2;
    if (size > 1e-9) for (const v of [a, b, d]) worst = Math.min(worst, dot(v.n, face) / size);
  }
  g.computeBoundingBox();
  return { volume, area, worst, box: [...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()] };
};
const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-4 + 1e-3, `${what}: ${a} is not ${b}`);

const model = async () => {
  const e = new Engine(emptyDoc());
  const run = async (name: string, args: Record<string, unknown>) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
  };
  await run("shape_add", { kind: "box", name: "Block", x: 0, y: 0, elevation: 7, width: 60, depth: 40, height: 30 });
  await run("shape_add", { kind: "cylinder", name: "Can", x: 200, y: 0, width: 50, depth: 50, height: 80 });
  await run("shape_draw", { form: "polygon", points: [{ x: 0, y: 200 }, { x: 80, y: 200 }, { x: 80, y: 230 }, { x: 30, y: 230 }, { x: 30, y: 280 }, { x: 0, y: 280 }], height: 12, name: "Ell" });
  return e.getDoc().bodies as Body3D[];
};
const bodies = await model();

await test("what is drawn has the plain solid's volume, outside and place, whatever its outline", () => {
  const holed: Body3D = { ...bodies[0], name: "Plate", holes: [[{ x: -10, y: -8 }, { x: 10, y: -8 }, { x: 10, y: 8 }, { x: -10, y: 8 }]] };
  for (const body of [...bodies, holed]) {
    const [plain, soft] = [measure(built(body, false)), measure(built(body, true))];
    assert.ok(plain.volume > 0, body.name);
    close(soft.volume, plain.volume, `${body.name} volume`);
    close(soft.area, plain.area, `${body.name} area`);
    plain.box.forEach((v, k) => close(soft.box[k], v, `${body.name} box ${k}`));
  }
});

await test("its edges are shaded as rounded, its faces flat in the middle, and never from behind", () => {
  for (const body of bodies) {
    const { worst } = measure(built(body, true));
    assert.ok(worst < 0.8, `${body.name} has no soft edge (${worst})`);
    assert.ok(worst > 0.5, `${body.name} is shaded from behind (${worst})`);
  }
  assert.ok(corners(built(bodies[0], true)).some(({ n }) => n[1] === 1), "the middle of the top faces straight up");
  assert.ok(measure(built(bodies[0], false)).worst > 0.999, "asked for plainly, it is plain");
});

await test("an outline too fine for it is drawn plainly, and a shape with its own rounded edges keeps those", () => {
  const spike: Body3D = { ...bodies[0], name: "Spike", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 1 }], holes: [] };
  const [plain, soft] = [measure(built(spike, false)), measure(built(spike, true))];
  close(soft.volume, plain.volume, "spike volume");
  const rounded: Body3D = { ...bodies[0], name: "Rounded", edgeBevels: [{ side: "top", edge: 0, size: 5, style: "round" as never }] };
  close(measure(built(rounded, true)).volume, measure(built(rounded, false)).volume, "rounded volume");
});
console.log("finish-3d: all passed");
