/**
 * Machines in Autora 3D that must really work: ready-made shapes, gas burning in cylinders, parts running through each other, and the
 * review of what a design forgot. The four-stroke engine in autora-3d/examples/engine is the whole of it at once.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/machines-3d.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const built = new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url);
if (!fs.existsSync(built)) {
  console.log("  skip  the 3D engine is not built (npm --prefix autora-3d run build:engine)");
  process.exit(0);
}
const core = await import(built.href);
await core.initManifold();
type Json = Record<string, any>;

const make = async (files: Json) => {
  const e = new core.Engine(core.emptyDoc());
  const set = await e.execute("design_set", { files });
  return { e, set, run: async (...what: string[]) => {
    const r = await e.execute("design_run", { what });
    assert.ok(r.ok, `${r.error} ${r.hint ?? ""}`);
    return r.result.ran as { pass: boolean; lines: string[] }[];
  } };
};
const parts = (shapes: Record<string, Json[]>, joints: Json[] = [], more: Json = {}): Json => ({
  "main.asm.json": { use: Object.keys(shapes).map((name) => ({ name, part: `${name}.json` })), joints },
  ...Object.fromEntries(Object.entries(shapes).map(([name, list]) => [`${name}.json`, { part: name, material: "steel", shapes: list, ...(name === "frame" ? { fixed: true } : {}) }])),
  ...more,
});
/** Clear of the ground. */
const UP = [0, 0, 60];
const mate = (u: number[]) => u.map((v, k) => v * 48 + UP[k]);
/** Two gears on a frame that follow each other, and a scene that turns them and looks whether they run into each other. */
const geared = (axis: number[], turn: number | null, u: number[]) => parts(
  {
    frame: [{ kind: "box", name: "base", x: 300, y: 0, width: 10, depth: 10, height: 10 }],
    small: [{ make: "gear", name: "teeth", teeth: 18, module: 2, width: 8, at: UP, axis, turn: 7 }],
    big: [{ make: "gear", name: "teeth", teeth: 30, module: 2, width: 8, at: mate(u), axis, ...(turn === null ? { meshes: { teeth: 18, at: UP, turn: 7 } } : { turn }) }],
  },
  [{ name: "one", kind: "revolute", a: "frame", b: "small", point: UP, axis }, { name: "two", kind: "revolute", a: "frame", b: "big", point: mate(u), axis, follows: "one", ratio: -18 / 30 }],
  { "run.tab.json": { format: "autora-3d/1", title: "Run", scenes: [{ title: "Turn", duration: 1, steps: [{ t: 0, for: 1, drive: "one", to: 200, most: 50 }], expect: ["no overlaps", "ratio of two to one near -0.6"] }] } },
);

await test("gears set their own teeth into their mate's, upright, level or slanting, and a scene sees when they clash", async () => {
  for (const [axis, u] of [[[0, 0, 1], [1, 0, 0]], [[0, 1, 0], [0.6, 0, 0.8]], [[0, 0.6, 0.8], [1, 0, 0]]]) {
    const [scene] = await (await make(geared(axis, null, u))).run("scenes");
    assert.ok(scene.pass, `${axis}: ${scene.lines.join("\n")}`);
  }
  const good = await make(geared([0, 0, 1], null, [1, 0, 0]));
  assert.ok((await good.run("review"))[0].pass);
  // Lying on the ground they turn as freely; too low to turn, what stops them is named.
  const low = (z: number, axis: number[]) => JSON.parse(JSON.stringify(geared(axis, null, [1, 0, 0])).replaceAll("0,60]", `0,${z}]`));
  assert.ok((await (await make(low(0, [0, 0, 1]))).run("scenes"))[0].pass);
  assert.match((await (await make(low(5, [0, 1, 0]))).run("scenes"))[0].lines.join("\n"), /Parts that stop each other: .*the ground/);
  // Turned half a tooth wrong, the teeth are in each other: the review says so before it moves, the scene once it does.
  const bad = await make(geared([0, 0, 1], 7, [1, 0, 0]));
  const [review, scene] = [(await bad.run("review"))[0], (await bad.run("scenes"))[0]];
  assert.ok(!review.pass && /WRONG: small and big are drawn .* into each other/.test(review.lines.join("\n")), review.lines.join("\n"));
  assert.ok(!scene.pass && /FAIL: no overlaps/.test(scene.lines.join("\n")));
});

await test("a ready-made shape says what it takes, and refuses what could not be made", async () => {
  const refused = async (shape: Json, words: RegExp) => {
    const { set } = await make(parts({ a: [shape] }));
    assert.ok(!set.ok && words.test(`${set.error} ${set.hint ?? ""}`), JSON.stringify(set).slice(0, 400));
  };
  await refused({ make: "gaer" }, /make is one of gear, cam/);
  await refused({ make: "gear", teeth: 20, module: 2, width: 5, meshes: { teeth: 30, at: [60, 0, 0] } }, /must be 50 mm apart; these are 60 mm/);
  await refused({ make: "cam", base: 10, lift: 12, opens: 90, width: 5 }, /Make base bigger/);
  await refused({ make: "gear", teeth: 20, module: 2, width: 5, bor: 3 }, /does not take bor.*gear takes teeth/s);
  const { e, set } = await make(parts({ a: [{ make: "rod", name: "r", diameter: 20, from: [0, 0, 10], to: [30, 40, 60] }, { make: "tube", name: "fin", at: [100, 0, 0], diameter: 90, bore: 80, length: 2, along: { count: 4, step: 6 } }] }));
  assert.ok(set.ok, set.error);
  const names = (await e.execute("scene_get", {})).result.bodies?.map((b: Json) => b.name) ?? [];
  if (names.length) assert.equal(names.length, 5);
});

await test("the review finds a part with no material, one nothing holds and a shape left hanging in the air", async () => {
  const files = parts({ frame: [{ kind: "box", name: "b", x: 0, y: 0, width: 50, depth: 50, height: 10 }], arm: [{ kind: "box", name: "b", x: 0, y: 0, elevation: 12, width: 50, depth: 10, height: 10 }], stray: [{ kind: "box", name: "b", x: 200, y: 0, width: 10, depth: 10, height: 10 }] },
    [{ name: "pin", kind: "revolute", a: "frame", b: "arm", point: [0, 0, 12], axis: [0, 0, 1] }]);
  delete files["stray.json"].material;
  files["frame.json"].shapes.push({ kind: "box", name: "bearing", x: 0, y: 100, elevation: 80, width: 10, depth: 10, height: 10 });
  const [r] = await (await make(files)).run("review");
  const text = r.lines.join("\n");
  assert.match(text, /WRONG: stray: no material said/);
  assert.match(text, /WRONG: frame: bearing touches nothing else of this part: it hangs in the air/);
  assert.match(text, /LOOK: stray: no joint holds it/);
  assert.match(text, /NOT PROVED: It has joints, but no scene that moves them/);
});

const engineFiles = async () => structuredClone((await new core.Engine(core.emptyDoc()).execute("design_get", { example: "engine" })).result.files) as Json;
const figure = (lines: string[], re: RegExp) => parseFloat(re.exec(lines.join("\n"))?.[1] ?? "NaN");

await test("the example engine starts, lets its starter go, and runs on its own burning petrol; its heat adds up", async () => {
  const m = await make(await engineFiles());
  assert.ok(m.set.ok, `${m.set.error} ${m.set.hint ?? ""}`);
  for (const r of await m.run("review", "tests")) assert.ok(r.pass, r.lines.join("\n"));
  const [scene] = await m.run("scenes");
  assert.ok(scene.pass, scene.lines.join("\n"));
  const L = scene.lines;
  const [work, walls, out, rest, all] = [/work ([\d.]+) kW, walls/, /walls ([\d.]+) kW/, /exhaust ([\d.]+) kW/, /split apart ([\d.]+) kW/, /out of ([\d.]+) kW/].map((re) => figure(L, re));
  assert.ok(Math.abs(work + walls + out + rest - all) < 0.05 * all, `${work} + ${walls} + ${out} + ${rest} is not ${all}`);
  assert.ok(work / all > 0.2 && work / all < 0.42, `it makes ${work} of ${all} kW`);
});

await test("the same engine with its cams wrong does not run, and one with a part in the way says which", async () => {
  const late = await engineFiles();
  late["run.tab.json"].scenes[0].engine.cylinders[0].fires = 0;
  const still = (await (await make(late)).run("scenes"))[0];
  assert.ok(!still.pass && /FAIL: settled_speed/.test(still.lines.join("\n")), still.lines.join("\n"));
  // A motor left on the crank would hold it back and pass for rubbing.
  const motored = await engineFiles();
  motored["main.asm.json"].joints[0].motor = { speed: 60, strength: 60 };
  const free = (await (await make(motored)).run("scenes"))[0];
  assert.ok(free.pass && /motor of its own .* switched off/.test(free.lines.join("\n")), free.lines.join("\n"));
  const blocked = await engineFiles();
  blocked["parts/case.json"].shapes.find((s: Json) => s.name === "deck").holes[0].diameter = 60;
  const m = await make(blocked);
  const stuck = (await m.run("scenes"))[0].lines.join("\n");
  assert.match(stuck, /STALLED/);
  assert.match(stuck, /Parts that stop each other: .*case/);
});

console.log("machines-3d: all passed");
