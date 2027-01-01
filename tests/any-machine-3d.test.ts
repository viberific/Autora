/**
 * Whole machines nobody wrote anything for: each is drawn by formulas and worked by the general physics (chambers, forces, joints,
 * solids), and held against what a book or a law says it should do. A rotary engine, a watch's balance, a rocket stage lifting off,
 * a press, a steam engine: from tenths of a millimetre to nine metres.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/any-machine-3d.test.ts [words in the name of the ones to run]
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const only = process.argv.slice(2).join(" ");
async function test(name: string, fn: () => Promise<void> | void) {
  if (only && !name.includes(only)) return;
  const began = performance.now();
  try { await fn(); console.log(`  ok  ${name} (${((performance.now() - began) / 1000).toFixed(1)} s)`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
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
  assert.ok(set.ok, `${set.error} ${set.hint ?? ""}`);
  return async (...what: string[]) => {
    const r = await e.execute("design_run", { what });
    assert.ok(r.ok, `${r.error} ${r.hint ?? ""}`);
    return r.result.ran as { pass: boolean; lines: string[] }[];
  };
};
/** Every scene of a design plays and does what is expected of it. */
const plays = async (files: Json) => {
  const ran = await (await make(files))("scenes");
  for (const s of ran) assert.ok(s.pass, s.lines.join("\n"));
  return ran.map((s) => s.lines.join("\n"));
};
const refused = async (files: Json, like: RegExp) => {
  const e = new core.Engine(core.emptyDoc());
  const set = await e.execute("design_set", { files });
  const r = set.ok ? await e.execute("design_run", { what: ["scenes"] }) : set;
  assert.match(r.ok ? r.result.ran.map((x: Json) => x.lines.join("\n")).join("\n") : `${r.error} ${r.hint ?? ""}`, like);
};
const workOut = async (sum: Json) => {
  const r = await new core.Engine(core.emptyDoc()).execute("design_calculate", { what: "work_out", with: sum });
  assert.ok(r.ok, `${r.error} ${r.hint ?? ""}`);
  return r.result as Json;
};
const design = (title: string, shapes: Record<string, Json[]>, joints: Json[], scenes: Json[], more: { fixed?: string[]; material?: string; params?: Json; let?: Json } = {}): Json => ({
  "design.json": { format: "autora-3d/1", title, assembly: "main.asm.json", params: more.params ?? {} },
  "main.asm.json": { assembly: title, use: Object.keys(shapes).map((name) => ({ name, part: `parts/${name}.json` })), joints },
  ...Object.fromEntries(Object.entries(shapes).map(([name, list]) => [`parts/${name}.json`, { part: name, material: more.material ?? "steel", shapes: list, ...((more.fixed ?? ["frame"]).includes(name) ? { fixed: true } : {}) }])),
  "run.tab.json": { format: "autora-3d/1", title: "Run", ...(more.let ? { let: more.let } : {}), scenes },
});
const box = (name: string, x: number, y: number, w: number, d: number, h: number, e: number) => ({ kind: "box", name, x, y, width: w, depth: d, height: h, elevation: e });
const example = async (name: string) => structuredClone((await new core.Engine(core.emptyDoc()).execute("design_get", { example: name })).result.files) as Json;

// ------------------------------------------------------------------------------- an engine that is not a piston engine --

await test("rotary engine: the whole of it in short files, no point worked out by hand; it starts, runs on its own fire and nothing touches", async () => {
  const files = await example("rotary");
  assert.ok(JSON.stringify(files).length < 10_000, "short enough to write in a few goes");
  const drawn = Object.keys(files).filter((f) => f.startsWith("parts/"));
  for (const part of ["cover", "plug", "seal", "shaft", "rotor"]) assert.ok(drawn.some((f) => f.includes(part)), `a rotary engine has its ${part}: ${drawn}`);
  const run = await make(files);
  const [review] = await run("review");
  assert.ok(review.pass, review.lines.join("\n"));
  const [scene] = await run("scenes");
  const said = scene.lines.join("\n");
  assert.ok(scene.pass, said);
  // One rotor of 654 cc: about 60 kW at 6000 rpm is what such an engine gives.
  const kw = Number(/together they give ([\d.]+) kW/.exec(said)![1]);
  assert.ok(kw > 45 && kw < 75, `${kw} kW`);
  assert.match(said, /rotor follows shaft at -0\.667: measured -0\.667 \(holds\)/);
  assert.doesNotMatch(said, /stopped|STALLED/, "a rotor that rolls round in its case is not taken for one that is jammed in it");
});

await test("rotary engine: a rotor drawn too big for its case is still caught", async () => {
  const files = await example("rotary");
  const body = files["parts/rotor.json"].shapes[0];
  body.against = { ...body.against, x: "throw_ * cos(3 * t) + (R + 1 mm) * cos(t)", y: "throw_ * sin(3 * t) + (R + 1 mm) * sin(t)" };
  body.gap = 0;
  delete files["run.tab.json"].scenes[0].chambers;
  files["run.tab.json"].scenes[0].duration = 0.5;
  await refused(files, /expect FAIL: no overlaps[^\n]*rotor/i);
});

// ------------------------------------------------------------------------------------------- gases and liquids shut in --

const rams = (scenes: Json[]) => design("Rams", { frame: [box("b", 0, 0, 400, 300, 10, 0)], ram: [box("r", 0, 0, 40, 40, 40, 30)], out: [box("o", 0, 100, 40, 40, 40, 30)] },
  [{ name: "ram", kind: "slider", a: "frame", b: "ram", point: [0, 0, 50], axis: [1, 0, 0], limit: [0, 95] }, { name: "out", kind: "slider", a: "frame", b: "out", point: [0, 100, 50], axis: [1, 0, 0], limit: [0, 95] }], scenes);

await test("air squeezed to a tenth follows the gas law, and pushes back as hard as it should", async () => {
  // Tenfold, no heat lost: 10^1.4 = 25.1 bar and 293 K x 10^0.4 = 736 K, so (25.1 - 1.013) bar on 1000 mm2.
  await plays(rams([{ title: "squeeze", duration: 1, step: "0.25 ms", steps: [{ t: 0, for: 0.9, drive: "ram", to: 90, most: 100000 }], chambers: [{ name: "a", volume: "1000 mm^2 * (100 mm - ram)", walls: false }],
    expect: ["peak_pressure of a near 25.4 bar", "peak_temperature of a near 463", "effort of ram near 2440 N"] }]));
});

await test("a press: oil pushed from a small ram to a big one gives four times the push for a quarter of the way", async () => {
  await plays(rams([{ title: "press", duration: 2, step: "0.25 ms", steps: [{ t: 0, for: 1, drive: "ram", to: 80, most: 3000 }],
    chambers: [{ name: "a", liquid: "VG 46", volume: "300 cc + 1000 mm^2 * -ram", openings: [{ area: "30 mm^2", to: "b" }] }, { name: "b", liquid: "VG 46", volume: "20 cc + 4000 mm^2 * out" }],
    loads: [{ joint: "out", viscous: 100000 }], forces: [{ joint: "out", effort: "-4000 N" }], expect: ["joint of out near 20 mm", "pressure of b near 11 bar", "effort of ram over 900 N"] }]));
});

await test("a steam engine, both sides of its piston: the work of a turn is the pressure times what it sweeps", async () => {
  const [throw_, rod, area] = [40, 160, 2000];
  const files = design("Steam", {
    frame: [box("base", 0, 0, 500, 200, 10, 0)],
    crank: [{ make: "rod", name: "wheel", axis: [0, 1, 0], diameter: 240, length: 20, at: [0, 30, 150] }, { make: "rod", name: "pin", axis: [0, 1, 0], diameter: 12, length: 30, at: [throw_, 0, 150] }],
    rod: [{ make: "link", name: "link", axis: [0, 1, 0], apart: rod, big: 26, small: 26, big_bore: 12.4, small_bore: 12.4, waist: 12, width: 8, at: [throw_, 2, 150] }],
    piston: [box("head", throw_ + rod + 40, 0, 40, 40, 30, 135), { make: "rod", name: "wrist", axis: [0, 1, 0], diameter: 12, length: 20, at: [throw_ + rod, 0, 150] }, box("neck", throw_ + rod + 14, 16, 40, 6, 12, 144)],
  }, [
    { name: "crank", kind: "revolute", a: "frame", b: "crank", point: [0, 0, 150], axis: [0, -1, 0] },
    { name: "big", kind: "revolute", a: "crank", b: "rod", point: [throw_, 0, 150], axis: [0, -1, 0] },
    { name: "stroke", kind: "slider", a: "frame", b: "piston", point: [throw_ + rod, 0, 150], axis: [1, 0, 0] },
    { name: "small", kind: "revolute", a: "rod", b: "piston", point: [throw_ + rod, 0, 150], axis: [0, -1, 0], close: true },
  ], [{
    title: "Under steam", duration: 3, step: "0.25 ms",
    chambers: [["front", "piston_area * (4 mm - stroke)", "sin(crank)"], ["back", "piston_area * (4 mm + 2 * throw_ + stroke)", "-sin(crank)"]].map(([name, volume, growing]) => ({
      name, gas: "steam", at: "180 °C", volume, walls: false,
      openings: [{ area: `if(${growing} > 0, 300 mm^2, 0 mm^2)`, to: { pressure: "4 bar", at: "180 °C" } }, { area: `if(${growing} > 0, 0 mm^2, 300 mm^2)` }],
    })),
    loads: [{ joint: "crank", viscous: "1.2 N·m·s" }], steps: [{ t: 0, for: 0.3, drive: "crank", to: 100, most: 60, starter: true }, { t: 0.3, release: "crank" }],
    // Full steam all the way, 4 bar in and the air outside against it: 2 x (4 - 1.013) bar x 2000 mm2 x 80 mm a turn, 95.6 J: 15.2 N·m on the whole, and it settles where the load asks as much.
    expect: ["settled_speed of crank over 95 rpm", "settled_speed of crank under 125 rpm"],
  }], { params: { throw_: "40 mm", piston_area: `${area} mm^2` } });
  const [said] = await plays(files);
  assert.match(said, /front: [\d.]+ bar to [34]\.?\d* bar/, said);
});

// --------------------------------------------------------------------------------------------------- the very small --

const WATCH = (more: Json = {}) => {
  const J = (name: string, at: number[], o: Json = {}) => ({ name, kind: "revolute", a: "plate", b: name, point: at, axis: [0, 0, 1], ...o });
  return design("Watch movement", {
    plate: [{ make: "rod", name: "plate", diameter: 26, length: 1, at: [0, 0, -1.5] }],
    fourth: [{ make: "gear", name: "wheel", teeth: 80, module: 0.1, width: 0.2, bore: 0.6, form: "clock", mate: 10 }, { make: "rod", name: "arbor", diameter: 0.6, length: 2, at: [0, 0, -0.4] }],
    escape: [{ make: "gear", name: "pinion", teeth: 10, module: 0.1, form: "clock", mate: 80, width: 0.4, at: [4.5, 0, -0.1], meshes: { teeth: 80, at: [0, 0, 0], turn: 0 } }, { make: "rod", name: "wheel", diameter: 4.5, length: 0.12, at: [4.5, 0, 0.4] }],
    balance: [
      { make: "tube", name: "rim", diameter: 9, bore: 7.8, length: 0.4, at: [-7, 0, 0.9] }, { make: "bar", name: "arms", width: 8.2, height: 0.5, length: 0.2, at: [-7, 0, 1] }, { make: "rod", name: "staff", diameter: 0.5, length: 2.2, at: [-7, 0, -0.4] },
      { make: "strip", name: "spring", at: [-7, 0, -0.35], length: 0.1, thick: 0.032, line: { x: "(0.5 mm + 0.14 mm * t / 1 rev) * cos(t)", y: "(0.5 mm + 0.14 mm * t / 1 rev) * sin(t)", t: ["0 rev", "11 rev"] } },
    ],
  }, [J("fourth", [0, 0, 0]), J("escape", [4.5, 0, 0], { follows: "fourth", ratio: "-80 / 10" }), J("balance", [-7, 0, 0], { spring: "6.24e-7 N·m", rest: 0, at: "270 deg" })], [{
    title: "Beats", duration: 2, step: "0.5 ms", steps: [{ t: 0, for: 2, drive: "fourth", to: 12, most: "0.001 N·m" }],
    forces: [{ joint: "balance", effort: "if(abs(balance) < 25 deg, 1, 0) * sign(balance.speed) * 1.5e-8 N·m" }],
    expect: ["no overlaps", "ratio of escape to fourth near -8", "period of balance near 0.25 s", "inertia of balance near 9.88e-10 kg·m^2", "travel of balance over 500 deg"],
  }], { fixed: ["plate"], material: "brass", ...more });
};

await test("a watch: teeth of a tenth of a millimetre turn without touching, and the balance keeps the time its spring and weight say", async () => {
  await plays(WATCH());
  // The same beat from the law alone: 2 pi sqrt(I / k).
  const law = await workOut({ given: { inertia: "9.88e-10 kg·m^2", spring: "6.24e-7 N·m" }, equations: ["period = 2 * pi * sqrt(inertia / spring)"], find: ["period in s"] });
  assert.ok(Math.abs(Number.parseFloat(JSON.stringify(law).match(/"period[^"]*":\s*"([\d.]+)/)![1]) - 0.25) < 0.002, JSON.stringify(law));
});

// ----------------------------------------------------------------------------------------------------- the very big --

await test("a rocket stage: sized in one sum, its climb followed in another, and nine metres of it lift off as the sum says", async () => {
  const size = await workOut({
    given: { thrust: "120 kN", still_pressure: "40 bar", still_temperature: "3300 K", gamma: 1.2, R: "378 J/kg·K", exit_pressure: "0.6 bar", skin: { material: "2024-T3" }, tank_pressure: "3 bar", radius: "800 mm", load: "90 kN" },
    laws: ["jet_nozzle", { law: "thin_wall", as: "tank", with: { pressure: "tank_pressure", radius: "radius", stiff: "skin.stiff" } }, { law: "shell_buckling", as: "side", with: { radius: "radius", wall: "tank.wall", stiff: "skin.stiff" } }],
    equations: ["tank.hoop = skin.strength / 1.5"], find: ["mass_flow", "tank.wall in mm", "side.force in kN"], check: ["side.force > 1.5 * load"],
  });
  assert.match(JSON.stringify(size), /side\.force[^"]*over","pass":false/, "a wall thick enough for the pressure still folds under the weight above it, and that is said");
  // Up for 3.5 s at a steady 60 kN: the scene and the bare sum agree.
  const tank = { make: "turned", name: "tank", at: [0, 0, 1500], profile: [
    { x: "Rt * cos(t)", y: "-0.5 * Rt * sin(t)", t: ["90 deg", "0 deg"] }, { x: "Rt * cos(t)", y: "H + 0.5 * Rt * sin(t)", t: ["0 deg", "90 deg"] },
    { x: "(Rt - wall) * cos(t)", y: "H + (0.5 * Rt - wall) * sin(t)", t: ["90 deg", "0 deg"] }, { x: "(Rt - wall) * cos(t)", y: "-(0.5 * Rt - wall) * sin(t)", t: ["0 deg", "90 deg"] }] };
  const fin = { make: "loft", name: "fin", at: [0, 0, 350], around: { count: 4 }, s: ["790 mm", "1500 mm"], axis: [1, 0, 0], turn: "90 deg", x: "(900 mm - 0.7 * (s - 790 mm)) * (foil_x(t) - 1)", y: "(900 mm - 0.7 * (s - 790 mm)) * foil_y(t, 0.06, 0)", steps: [24, 2] };
  const files = design("Stage", {
    pad: [{ make: "tube", name: "ring", diameter: "3000 mm", bore: "1500 mm", length: "300 mm" }],
    body: [tank, { make: "tube", name: "skirt", diameter: 1600, bore: 1590, length: 1200, at: [0, 0, 300] }, fin],
  }, [], [{
    title: "Lift off", duration: 4, forces: [{ on: "body", at: [0, 0, 1050], push: [0, 0, "if(time > 0.5 s, 2.5 * body.mass * g, 0 N)"], along: "part" }],
    // 1.5 g up for 3.5 s: 90.1 m.
    expect: ["rise of body near 90.1 m"],
  }], { fixed: ["pad"], material: "2024-T3", params: { Rt: "800 mm", wall: "4 mm", H: "7000 mm" } });
  await plays(files);
});

// ------------------------------------------------------------------------------------------------- shapes by formula --

const shaped = async (shape: Json, params: Json = {}) => {
  const e = new core.Engine(core.emptyDoc());
  const files = design("Shape", { frame: [shape] }, [], [], { params });
  delete files["run.tab.json"];
  const set = await e.execute("design_set", { files });
  assert.ok(set.ok, `${set.error} ${set.hint ?? ""}`);
  const id = (await e.execute("scene_get", {})).result.shapes[0].id;
  return (await e.execute("shape_measure", { id })).result as Json;
};

await test("curves by formula: a strip, a skin and a fitted part have the volume their formula has", async () => {
  const near = (got: number, want: number, part: number, what: string) => assert.ok(Math.abs(got / want - 1) < part, `${what}: ${got}, not ${want}`);
  const volume = (m: Json) => Number(m.volume);
  // A spiral r = 5 + 2 turns: its length is the integral of sqrt(r^2 + (dr/dt)^2), 251.45 mm for 4 turns.
  const spiral = await shaped({ make: "strip", name: "s", length: 10, thick: 1, line: { x: "(5 mm + 2 mm * t / 1 rev) * cos(t)", y: "(5 mm + 2 mm * t / 1 rev) * sin(t)", t: ["0 rev", "4 rev"] } });
  let long = 0;
  for (let i = 0; i < 40000; i++) { const t = ((i + 0.5) / 40000) * 8 * Math.PI; long += Math.hypot(5 + t / Math.PI, 1 / Math.PI) * ((8 * Math.PI) / 40000); }
  near(volume(spiral), long * 10, 0.01, "a spiral strip");
  // A round skin narrowing to half: a cut cone.
  near(volume(await shaped({ make: "loft", name: "c", t: ["0 deg", "360 deg"], s: ["0 mm", "60 mm"], x: "(20 mm - s / 6) * cos(t)", y: "(20 mm - s / 6) * sin(t)" })), (Math.PI * 60 / 3) * (400 + 200 + 100), 0.01, "a cut cone");
  // An ellipse's area by formula.
  near(volume(await shaped({ make: "outline", name: "e", length: 10, points: { x: "a * cos(t)", y: "b * sin(t)", t: ["0 deg", "360 deg"] } }, { a: "30 mm", b: "12 mm" })), Math.PI * 30 * 12 * 10, 0.005, "an ellipse");
});

await test("a chamber or a push that makes no sense is refused with what is wrong", async () => {
  const scene = (more: Json) => rams([{ title: "x", duration: 0.2, steps: [{ t: 0, for: 0.1, drive: "ram", to: 10, most: 100 }], ...more }]);
  await refused(scene({ chambers: [{ name: "a", volume: "1000 mm^2 * (5 mm - ram)", openings: [{ area: "500 mm^2" }] }] }), /volume came to nothing/);
  await refused(scene({ chambers: [{ name: "a", volume: "1000 mm * ram" }] }), /volume/i);
  await refused(scene({ chambers: [{ name: "a", volume: "1000 mm^2 * nothing_here" }] }), /nothing_here/);
  await refused(scene({ forces: [{ on: "nobody", push: [0, 0, "1 N"] }] }), /nobody/);
  await refused(scene({ forces: [{ on: "ram", push: [0, 0, "1 mm"] }] }), /force|N\b/i);
  await refused(scene({ forces: [{ on: "ram", times: 0, push: [0, 0, "1 N"] }] }), /times/);
});

console.log("any-machine-3d: ok");
