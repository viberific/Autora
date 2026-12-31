/**
 * Autora 3D's solids, put to the test: hundreds of random models cut out of and joined to each other, each held against the
 * volume worked out another way, and all of it saved, opened, undone, redone and exported again.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/solid-3d.test.ts
 *   SEEDS=2000 npx tsx tests/solid-3d.test.ts   (more of them)
 */
import assert from "node:assert/strict";
import fs from "node:fs";

let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { failed++; console.error(`  FAIL ${name}\n${(err as Error).message.slice(0, 3500)}`); }
}

if (!fs.existsSync(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url))) {
  console.log("  skip  the 3D engine is not built (npm --prefix autora-3d run build:engine)");
  process.exit(0);
}
const core = await import(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url).href);
await core.initManifold();
const SEEDS = Number(process.env.SEEDS ?? 120);

type Args = Record<string, unknown>;
const model = (doc = core.emptyDoc()) => {
  const e = new core.Engine(doc);
  const run = async (name: string, args: Args = {}) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name} ${JSON.stringify(args)}: ${r.error} ${r.hint ?? ""}`);
    return r.result as any;
  };
  return { e, run };
};
/** The same numbers every time. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const near = (got: number, want: number, share: number, what: string) => assert.ok(Math.abs(got - want) <= Math.max(1, Math.abs(want)) * share, `${what}: ${got}, expected ${want}`);

/** Volume and closedness of an STL, from its bytes alone: every edge met once each way. */
const readStl = (base64: string) => {
  const b = Buffer.from(base64, "base64");
  const n = b.readUInt32LE(80);
  assert.equal(b.length, 84 + n * 50, "an STL of the size it says");
  let volume = 0;
  const edges = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((c) => b.readFloatLE(84 + t * 50 + 12 + k * 12 + c * 4)));
    assert.ok(p.flat().every(Number.isFinite), "only real numbers");
    const [a, q, r] = p;
    volume += (a[0] * (q[1] * r[2] - q[2] * r[1]) - a[1] * (q[0] * r[2] - q[2] * r[0]) + a[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
    const key = (v: number[]) => v.map((x) => Math.round(x * 1e3)).join();
    for (let k = 0; k < 3; k++) {
      const [x, y] = [key(p[k]), key(p[(k + 1) % 3])];
      if (x === y) continue;
      const fwd = x < y;
      const id = fwd ? `${x}|${y}` : `${y}|${x}`;
      edges.set(id, (edges.get(id) ?? 0) + (fwd ? 1 : -1));
    }
  }
  return { volume, triangles: n, open: [...edges.values()].filter((v) => v !== 0).length };
};

interface Block { x: number; y: number; z: number; w: number; d: number; h: number }
type Part = { id: string; has: (x: number, y: number, z: number) => boolean };
const inside = (b: Block) => (x: number, y: number, z: number) => Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.d / 2 && z > b.z && z < b.z + b.h;
const asMesh = (b: Block) => ({
  vertices: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [b.x + (n & 1 ? b.w : -b.w) / 2, b.y + (n & 2 ? b.d : -b.d) / 2, b.z + (n & 4 ? b.h : 0)]),
  triangles: [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]],
});
/** Exact: every cell between the faces of all the blocks is wholly in or wholly out. */
const volumeOf = (blocks: Block[], has: Part["has"]) => {
  const cuts = (f: (b: Block) => [number, number]) => [...new Set(blocks.flatMap(f))].sort((a, b) => a - b);
  const [X, Y, Z] = [cuts((b) => [b.x - b.w / 2, b.x + b.w / 2]), cuts((b) => [b.y - b.d / 2, b.y + b.d / 2]), cuts((b) => [b.z, b.z + b.h])];
  let v = 0;
  for (let i = 1; i < X.length; i++) for (let j = 1; j < Y.length; j++) for (let k = 1; k < Z.length; k++) {
    if (has((X[i] + X[i - 1]) / 2, (Y[j] + Y[j - 1]) / 2, (Z[k] + Z[k - 1]) / 2)) v += (X[i] - X[i - 1]) * (Y[j] - Y[j - 1]) * (Z[k] - Z[k - 1]);
  }
  return v;
};

const total = async (run: (n: string, a?: Args) => Promise<any>, ids: string[]) => {
  let volume = 0;
  for (const id of ids) { const m = await run("shape_measure", { id }); assert.ok(m.watertight !== false, `${id} is not closed: ${JSON.stringify(m)}`); volume += m.volume; }
  return volume;
};

for (const mesh of [false, true]) await test(`${SEEDS} random models of blocks, joined and cut ${mesh ? "as meshes" : "as drawn shapes"}, weigh what they should`, async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = dice(seed * 7919 + (mesh ? 1 : 0));
    const { e, run } = model();
    const said: string[] = [];
    try {
      const blocks: Block[] = [];
      const add = async () => {
        // Whole numbers, so that faces often lie exactly on each other, where solids go wrong.
        const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
        const b = { x: int(-15, 15), y: int(-15, 15), z: int(0, 20), w: int(3, 20) * 2, d: int(3, 20) * 2, h: int(4, 30) };
        blocks.push(b);
        // A mesh among them, and they are worked as solids rather than as outlines with a height.
        const { id } = mesh && blocks.length === 1 ? await run("mesh_build", asMesh(b)) : await run("shape_add", { kind: "box", x: b.x, y: b.y, elevation: b.z, width: b.w, depth: b.d, height: b.h });
        said.push(`${id}=${JSON.stringify(b)}`);
        return { id, has: inside(b) } as Part;
      };
      let whole = await add();
      let ids = [whole.id];
      for (let k = 0; k < 4; k++) {
        const other = await add();
        const before = whole.has;
        // One that misses changes nothing, and is left where it was.
        if (volumeOf(blocks, (x, y, z) => before(x, y, z) && other.has(x, y, z)) === 0) { await run("shape_delete", { ids: [other.id] }); continue; }
        if (r() < 0.5) {
          said.push(`join ${ids} ${other.id}`);
          await run("shapes_join", { ids: [...ids, other.id] });
          whole = { id: "", has: (x, y, z) => before(x, y, z) || other.has(x, y, z) };
        } else {
          if (volumeOf(blocks, (x, y, z) => before(x, y, z) && !other.has(x, y, z)) < 1) { await run("shape_delete", { ids: [other.id] }); continue; }
          said.push(`cut ${other.id} from ${ids}`);
          await run("shapes_subtract", { from: ids, cutters: [other.id] });
          whole = { id: "", has: (x, y, z) => before(x, y, z) && !other.has(x, y, z) };
        }
        ids = e.doc.bodies.map((b: { id: string }) => b.id);
      }
      const want = volumeOf(blocks, whole.has);
      near(await total(run, ids), want, 1e-4, "volume");
      const stl = readStl((await run("export", { format: "stl" })).data);
      near(stl.volume, want, 1e-3, "volume of the STL");
      const again = model(core.parseDoc(JSON.parse(JSON.stringify(e.doc))));
      near(await total(again.run, ids), want, 1e-4, "volume once saved and opened");
    } catch (err) { wrong.push(`seed ${seed}: ${(err as Error).message.slice(0, 200)}\n    ${said.join("; ").slice(0, 700)}`); }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${SEEDS} are wrong\n  ${wrong.slice(0, 4).join("\n  ")}`);
});

await test("round shapes, holes, bevels and tilts come to the sums in the books", async () => {
  const { e, run } = model();
  const add = async (a: Args) => (await run("shape_add", { x: 0, y: 0, elevation: 0, ...a })).id as string;
  const size = async (id: string) => { const m = await run("shape_measure", { id }); assert.ok(m.watertight, `${id} is closed`); return m.volume as number; };
  near(await size(await add({ kind: "cylinder", width: 40, height: 50 })), Math.PI * 400 * 50, 0.001, "a cylinder");
  near(await size(await add({ kind: "sphere", width: 40, height: 40 })), (4 / 3) * Math.PI * 8000, 0.01, "a ball");
  const plate = await add({ kind: "box", width: 80, depth: 50, height: 10 });
  await run("shape_cut", { target: plate, form: "circle", center: { x: 20, y: 5 }, radius: 6 });
  near(await size(plate), 80 * 50 * 10 - Math.PI * 36 * 10, 0.001, "a plate with a hole through it");
  const block = await add({ kind: "box", width: 40, depth: 40, height: 40 });
  await run("edge_bevel", { id: block, group: "corner", size: 5, style: "chamfer" });
  near(await size(block), 64000 - 4 * 12.5 * 40, 0.001, "a block with its corners cut");
  const round = await add({ kind: "box", width: 40, depth: 40, height: 40 });
  await run("edge_bevel", { id: round, group: "corner", size: 5, style: "round" });
  near(await size(round), 64000 - (100 - Math.PI * 25) * 40, 0.002, "a block with its corners rounded");
  for (const style of ["round", "chamfer"]) {
    const all = await add({ kind: "box", width: 40, depth: 30, height: 20 });
    await run("edge_bevel", { id: all, group: "all", size: 3, style });
    const v = await size(all);
    assert.ok(v < 24000 && v > 24000 * 0.93, `every edge ${style}: ${v}`);
  }
  assert.ok(e.doc.bodies.length > 0);
});

await test(`${SEEDS} random plates with holes, rounds and turns stay closed, keep their size when turned, and undo to what they were`, async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = dice(seed * 104729);
    const { e, run } = model();
    const said: string[] = [];
    const go = async (name: string, a: Args) => {
      said.push(`${name} ${JSON.stringify(a)}`);
      const before = JSON.stringify(e.doc);
      const res = await e.execute(name, a);
      // A hole beside the shape is refused, and leaves nothing behind.
      if (!res.ok && /does not meet/.test(res.error)) { assert.equal(JSON.stringify(e.doc), before, "a refused cut changed the model"); return null; }
      assert.ok(res.ok, `${name}: ${res.error}`);
      return res.result as any;
    };
    try {
      // Rounding a corner sets its radius, so what is round already is left out: a smaller one would make it a box again, and bigger.
      const kinds = ["box", "hexagon", "star", "triangle", "octagon", "wedge"];
      await go("shape_add", { kind: kinds[Math.floor(r() * kinds.length)], x: 0, y: 0, width: 40 + Math.round(r() * 60), depth: 40 + Math.round(r() * 60), height: 5 + Math.round(r() * 30) });
      const steps = [JSON.stringify(e.doc)];
      // A pocket that does not go through leaves two shapes, floor and rim, in one group: they are one thing.
      const all = () => e.doc.bodies.map((b: { id: string }) => b.id) as string[];
      const vol = () => total(run, all());
      let v = await vol();
      const blank = v;
      for (let k = 0; k < 4; k++) {
        const what = Math.floor(r() * 4);
        if (what === 0) await go("shape_cut", { target: all()[all().length - 1], form: "circle", center: { x: Math.round(r() * 16 - 8), y: Math.round(r() * 16 - 8) }, radius: 1 + Math.round(r() * 6), ...(r() < 0.5 ? { depth: 2 } : {}) });
        else if (what === 1) await go("edge_bevel", { id: all()[all().length - 1], group: ["top", "bottom", "corner"][Math.floor(r() * 3)], size: 0.5 + Math.round(r() * 4) / 2, style: r() < 0.5 ? "round" : "chamfer" });
        else if (what === 2) await go("shape_turn", { ids: all(), degrees: Math.round(r() * 360) });
        else await go("shape_move", { ids: all(), by: { x: Math.round(r() * 200 - 100), y: Math.round(r() * 200 - 100) } });
        if (JSON.stringify(e.doc) !== steps[steps.length - 1]) steps.push(JSON.stringify(e.doc));
        const now = await vol();
        if (what > 1) near(now, v, 2e-3, "size after moving it"); else assert.ok(now <= blank * 1.0005, `cutting made it bigger: ${blank} to ${now}`);
        v = now;
        if (what === 3) await go("shape_move", { ids: all(), to: { x: 0, y: 0 } }).then(() => { if (JSON.stringify(e.doc) !== steps[steps.length - 1]) steps.push(JSON.stringify(e.doc)); });
      }
      for (let k = steps.length - 2; k >= 0; k--) { await run("history_undo"); assert.equal(JSON.stringify(e.doc), steps[k], `undo ${steps.length - 1 - k}`); }
      for (let k = 1; k < steps.length; k++) { await run("history_redo"); assert.equal(JSON.stringify(e.doc), steps[k], `redo ${k}`); }
    } catch (err) { wrong.push(`seed ${seed}: ${(err as Error).message.slice(0, 260)}\n    ${said.join("; ").slice(0, 700)}`); }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${SEEDS} are wrong\n  ${wrong.slice(0, 4).join("\n  ")}`);
});

await test("hours of bevelling do not fill the memory", async () => {
  const { run } = model();
  const { id } = await run("shape_add", { kind: "box", width: 40, depth: 30, height: 20 });
  const bevel = async (times: number) => { for (let k = 0; k < times; k++) { await run("edge_bevel", { id, group: "all", size: 1 + (k % 9) / 4 }); await run("shape_measure", { id }); } };
  await bevel(40);
  const before = process.memoryUsage().rss;
  await bevel(160);
  const more = (process.memoryUsage().rss - before) / 1e6;
  assert.ok(more < 80, `160 bevels kept ${Math.round(more)} MB (it was 390 when solids were never let go)`);
});

if (failed) process.exit(1);
