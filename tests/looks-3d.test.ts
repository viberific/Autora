/**
 * What a 3D shape looks like: a shape said to be of steel looks like steel (the finish "As made"), a finish somebody chose is
 * never overruled, a pipe bends smoothly, and the picture drawn with no graphics chip is lit: metal mirrors, parts throw shade, glass is seen through.
 *
 *   npx tsx tests/looks-3d.test.ts
 */
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { Engine } from "../autora-3d/src/core/engine";
import { emptyDoc, parseDoc, type Doc } from "../autora-3d/src/core/doc";
import { MATTER } from "../autora-3d/src/physics/matter";
import { makeShapes } from "../autora-3d/src/project/makers";
import { makePNG, renderPixels } from "../autora-3d/src/project/png";
import { renderSteps } from "../autora-3d/src/project/picture";
import type { Body3D } from "../autora-3d/src/types";
import { finishOfMatter, hasFinish } from "../autora-3d/src/utils/made";
import { resolveSurface } from "../autora-3d/src/utils/surface";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function run(e: Engine, name: string, args: Record<string, unknown>) {
  const r = await e.execute(name, args);
  assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
  return r.result as Record<string, unknown>;
}
const one = async (args: Record<string, unknown> = {}) => {
  const e = new Engine(emptyDoc());
  const { id } = await run(e, "shape_add", { kind: "box", width: 40, depth: 40, height: 40, ...args });
  return { e, id: String(id), body: () => (e.getDoc().bodies as Body3D[])[0] };
};

await test("every material in the library has a look of its own", () => {
  assert.deepEqual(MATTER.filter((m) => !hasFinish(m.id)).map((m) => m.id), []);
  for (const m of MATTER) assert.equal(finishOfMatter(m.id).metalness > 0.8, m.family === "metal" || m.id === "mercury", `${m.id} is drawn as ${m.family}`);
});

await test("a shape said to be of steel looks like steel, and changes when its material does", async () => {
  const { e, id, body } = await one();
  assert.equal(body().materialType, "matte");
  await run(e, "physics_set", { ids: [id], madeOf: "steel" });
  assert.equal(body().materialType, "made");
  assert.equal(resolveSurface(body()).metalness, 1);
  assert.equal(body().color, finishOfMatter("steel").color);
  await run(e, "physics_set", { ids: [id], madeOf: "oak" });
  const oak = resolveSurface(body());
  assert.equal(oak.metalness, 0);
  assert.equal(oak.pattern?.kind, "wood");
  assert.equal(body().color, finishOfMatter("oak").color);
});

await test("a colour somebody gave stays: on a metal it is paint, near black is a coat", async () => {
  const { e, id, body } = await one({ color: "#c03a21" });
  await run(e, "physics_set", { ids: [id], madeOf: "steel" });
  assert.equal(body().color, "#c03a21");
  assert.equal(resolveSurface(body()).metalness, 0);
  const black = await one({ color: "#25272b" });
  await run(black.e, "physics_set", { ids: [black.id], madeOf: "steel" });
  assert.ok(resolveSurface(black.body()).metalness < 0.5);
});

await test("a finish somebody chose is not overruled, not even after the model is saved and opened", async () => {
  const { e, id, body } = await one({ material: "glossy" });
  await run(e, "physics_set", { ids: [id], madeOf: "steel" });
  assert.equal(body().materialType, "glossy");
  await run(e, "surface_set", { ids: [id], preset: "matte" });
  const opened = parseDoc(JSON.parse(JSON.stringify(e.getDoc())))!;
  assert.equal(opened.bodies[0].materialType, "matte");
  assert.equal(resolveSurface(opened.bodies[0]).metalness, 0.1);
});

await test("a model saved before there was this look gets it when it is opened, in its own colours", async () => {
  const { e, id } = await one({ color: "#aab0b8" });
  await run(e, "physics_set", { ids: [id], madeOf: "steel" });
  const old = JSON.parse(JSON.stringify(e.getDoc())) as Doc;
  old.bodies[0].materialType = "matte";
  const opened = parseDoc(old)!;
  assert.equal(opened.bodies[0].materialType, "made");
  assert.equal(opened.bodies[0].color, "#aab0b8");
});

/** Brightness of the picture, 0 to 255, at a share of its width and height. */
const picture = (doc: Doc, extra: Record<string, unknown> = {}) => {
  const p = renderPixels(doc, { width: 200, height: 160, ...extra });
  const at = (x: number, y: number) => { const i = (Math.floor(y * p.height) * p.width + Math.floor(x * p.width)) * 4; return (p.pixels[i] + p.pixels[i + 1] + p.pixels[i + 2]) / 3; };
  return { ...p, at };
};
const range = (values: number[]) => Math.max(...values) - Math.min(...values);

await test("in a picture polished metal mirrors the studio where rubber stays even, and the same is drawn every time", async () => {
  const { e, id } = await one({ kind: "cylinder", height: 60 });
  const across = (doc: Doc) => { const p = picture(doc, { from: [0, -1, 0] }); return range(Array.from({ length: 41 }, (_, i) => p.at(0.25 + i * 0.0125, 0.5)).filter((v) => v > 0)); };
  await run(e, "physics_set", { ids: [id], madeOf: "steel-bearing" });
  const metal = across(e.getDoc());
  assert.deepEqual(renderPixels(e.getDoc(), { width: 80, height: 60 }).pixels, renderPixels(e.getDoc(), { width: 80, height: 60 }).pixels);
  await run(e, "physics_set", { ids: [id], madeOf: "foam" });
  assert.ok(metal > 90, `metal has bright and dark in it: ${metal}`);
});

await test("a part throws its shadow on the floor and on what it stands over", async () => {
  const e = new Engine(emptyDoc());
  await run(e, "shape_add", { kind: "box", width: 100, depth: 100, height: 5, color: "#9a9a9a" });
  const bare = picture(e.getDoc(), { from: [0, 0, 1] });
  await run(e, "shape_add", { kind: "box", width: 30, depth: 30, height: 40, elevation: 5, x: 0, y: 0, color: "#9a9a9a" });
  const under = picture(e.getDoc(), { from: [0, 0, 1] });
  const darkest = (p: typeof bare) => { let d = 255; for (let i = 0; i < 100; i++) d = Math.min(d, p.at(0.3 + 0.4 * (i % 10) / 10, 0.2 + 0.6 * Math.floor(i / 10) / 10)); return d; };
  assert.ok(darkest(under) < darkest(bare) - 40, `${darkest(under)} against ${darkest(bare)}`);
});

await test("glass is seen through, and an empty model is a picture all the same", async () => {
  const e = new Engine(emptyDoc());
  assert.equal(picture(e.getDoc()).pixels.length, 200 * 160 * 4);
  await run(e, "shape_add", { kind: "box", width: 20, depth: 20, height: 20, y: 60, elevation: 10, color: "#d01010" });
  const { id } = await run(e, "shape_add", { kind: "box", width: 60, depth: 4, height: 40, y: 0 });
  await run(e, "physics_set", { ids: [id], madeOf: "glass" });
  const p = renderPixels(e.getDoc(), { width: 120, height: 90, from: [0, -1, 0] });
  const i = (45 * 120 + 60) * 4;
  assert.ok(p.pixels[i] > p.pixels[i + 1] + 40, `red behind the glass: ${[...p.pixels.slice(i, i + 3)].join(", ")}`);
});

await test("the file is a PNG that unpacks to the picture's size, much smaller than its dots", async () => {
  const { e } = await one();
  const png = Buffer.from(makePNG(e.getDoc(), { width: 320, height: 240 }));
  assert.equal(png.readUInt32BE(16), 320);
  const from = png.indexOf("IDAT");
  const data = png.subarray(from + 4, from + 4 + png.readUInt32BE(from - 4));
  assert.equal(zlib.inflateSync(data).length, 240 * (320 * 3 + 1));
  assert.ok(png.length < 320 * 240, `${png.length} bytes`);
});

await test("the render to keep goes a little at a time, always forwards, and may be bigger", async () => {
  const { e } = await one();
  const steps = renderSteps(e.getDoc(), { width: 240, height: 180, fine: true });
  let [last, count, s] = [0, 0, steps.next()];
  for (; !s.done; s = steps.next()) { assert.ok(s.value >= last); last = s.value; count++; }
  assert.ok(count > 30, `${count} steps`);
  assert.equal(s.value.pixels.length, 240 * 180 * 4);
});
await test("a pipe is bent as a pipe is: smooth, closed, as heavy as it should be, and refused where it cannot bend", () => {
  const solid = (spec: Record<string, unknown>) => {
    const [m] = makeShapes({ make: "pipe", ...spec }, "p", "test", () => undefined);
    assert.ok("mesh" in m);
    const { vertices: v, triangles } = m.mesh;
    const edges = new Set(triangles.flatMap(([a, b, c]) => [`${a},${b}`, `${b},${c}`, `${c},${a}`]));
    for (const e of edges) assert.ok(edges.has(e.split(",").reverse().join(",")), "closed");
    return triangles.reduce((s, [a, b, c]) => s + (v[a][0] * (v[b][1] * v[c][2] - v[b][2] * v[c][1]) + v[a][1] * (v[b][2] * v[c][0] - v[b][0] * v[c][2]) + v[a][2] * (v[b][0] * v[c][1] - v[b][1] * v[c][0])) / 6, 0);
  };
  const near = (got: number, want: number) => assert.ok(Math.abs(got / want - 1) < 0.02, `${got} is not ${want}`);
  // A ring: the section times the way its middle goes. An elbow: two legs, less what the bend cuts off.
  near(solid({ loop: 347, diameter: 38 }), Math.PI * 19 ** 2 * 2 * Math.PI * 347);
  near(solid({ loop: 347, diameter: 38, bore: 34 }), Math.PI * (19 ** 2 - 17 ** 2) * 2 * Math.PI * 347);
  near(solid({ path: [[0, 0, 0], [100, 0, 0], [100, 0, 100]], bend: 30, diameter: 20, bore: 16 }), Math.PI * (100 - 64) * (140 + 15 * Math.PI));
  assert.throws(() => solid({ path: [[0, 0, 0], [20, 0, 0], [20, 0, 100]], bend: 30, diameter: 20 }), /does not fit the 20 mm leg/);
  assert.throws(() => solid({ path: [[0, 0, 0], [100, 0, 0], [100, 0, 100]], bend: 5, diameter: 20 }), /at least 10 mm/);
});

console.log("looks-3d: all passed");
