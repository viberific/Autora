/**
 * Machines nobody has built before, and machines that have to be like a real one: what the plan asks for, what the checks find
 * missing or wrong, and that the whole of it then runs. The petrol skateboard and the bicycle worked by arms and legs are here as
 * tests only: nothing in Autora 3D knows them, and the agent cannot get at them.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/new-machines-3d.test.ts [words in the name of the ones to run]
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

const machine = (name: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/machines/${name}.json`, import.meta.url), "utf8")) as Json;
const example = async (name: string) => structuredClone((await new core.Engine(core.emptyDoc()).execute("design_get", { example: name })).result.files) as Json;
const sheet = async (what: string, given: unknown) => (await new core.Engine(core.emptyDoc()).execute("design_calculate", { what, with: given })).result as Json;
const make = async (files: Json) => {
  const e = new core.Engine(core.emptyDoc());
  const set = await e.execute("design_set", { files });
  assert.ok(set.ok, `${set.error} ${set.hint ?? ""}`);
  const run = async (...what: string[]) => {
    const r = await e.execute("design_run", { what });
    assert.ok(r.ok, `${r.error} ${r.hint ?? ""}`);
    return r.result.ran as { name: string; pass: boolean; lines: string[] }[];
  };
  return { e, run, said: set.result as Json, plan: async () => (await run("plan"))[0].lines.join("\n") };
};
/** Every scene plays and does what is expected of it. */
const runs = async (files: Json) => {
  const m = await make(files);
  const [review] = await m.run("review");
  assert.ok(review.pass, review.lines.join("\n"));
  const scenes = await m.run("scenes");
  for (const s of scenes) assert.ok(s.pass, s.lines.join("\n"));
  return scenes.map((s) => s.lines.join("\n"));
};
const shorter = (files: Json, seconds: number) => { for (const s of files["run.tab.json"].scenes) s.duration = Math.min(s.duration, seconds); return files; };

// ----------------------------------------------------------------------------------------- things that do not exist yet --

await test("a petrol skateboard: every job has its parts, the sums hold, and it carries its rider up to speed", async () => {
  const files = shorter(machine("petrol-skateboard"), 9);
  const m = await make(files);
  const plan = await m.plan();
  assert.match(plan, /(\d+) of \1 jobs done/, plan);
  assert.doesNotMatch(plan, /MISSING|WRONG/, plan);
  const [ride] = await runs(files);
  assert.match(ride, /speed of deck over 25 km\/h \(got/);
});

await test("a bicycle worked by arms and legs: both push, round the whole turn, and the plan says what was not drawn", async () => {
  const files = shorter(machine("arm-and-leg-bike"), 6);
  files["run.tab.json"].scenes[0].expect[0] = "speed of rear over 45 rpm"; // it is still gathering speed: 20 s gets it to 171
  const plan = await (await make(files)).plan();
  assert.match(plan, /MISSING: steer: .*not drawn yet/);
  assert.match(plan, /MISSING: guard: /);
  const [ride] = await runs(files);
  const given = (joint: string) => Number(new RegExp(`Force on ${joint}: .* giving (-?[\\d.]+) W`).exec(ride)![1]);
  assert.ok(given("crank") > 60 && given("crank") < 220, `legs ${given("crank")} W`);
  assert.ok(given("lever") > 20 && given("lever") < 90, `arms ${given("lever")} W`);
});

await test("a linkage whose bars cannot go all the way round is told before it is tried", async () => {
  const files = machine("arm-and-leg-bike");
  files["design.json"].params.arm_crank = "-60 mm";
  files["design.json"].params.bar_throw = "50 mm";
  const review = (await (await make(files)).run("review"))[0].lines.join("\n");
  assert.match(review, /only rocks/, review);
});

await test("the same board on electricity: a remote, a battery and a program ride it, hold its speed down, and stop it", async () => {
  const files = machine("petrol-skateboard");
  const asm = files["main.asm.json"];
  for (const p of ["engine", "silencer", "tank", "output", "chain", "trigger"]) {
    delete files[`parts/${p}.json`];
    asm.use = asm.use.filter((u: Json) => u.name !== p);
    asm.joints = asm.joints.filter((j: Json) => j.a !== p && j.b !== p);
  }
  delete files["plan.json"];
  const axle = asm.joints.find((j: Json) => j.name === "axle");
  delete axle.follows; delete axle.ratio;
  for (const [name, from, to, width, height, mass] of [["pack", -120, 150, 190, 50, "2.2 kg"], ["box", -240, -125, 120, 40]] as const) {
    asm.use.push({ name, part: `parts/${name}.json` });
    asm.joints.push({ name: `${name}_on`, kind: "fixed", a: "deck", b: name });
    const z = `top - ${height / 2 + 0.5} mm`;
    files[`parts/${name}.json`] = { material: "abs", ...(mass ? { mass } : {}), shapes: [{ make: "bar", name, width, height, from: [from, 0, z], to: [to, 0, z] }] };
  }
  files["electronics.json"] = {
    does: "a trigger in the hand sets how hard it pulls and brakes, smoothly",
    power: { cells: "10s2p 18650", bms: "30 A", charger: "42 V lithium charger", at: "pack" }, board_at: "box",
    controls: [{ name: "throttle", kind: "stick", range: [-1, 1], on: "remote" }], remote: { by: "esp-now", lost_after: "0.3 s" },
    sensors: [{ name: "speed", is: "hall_switch", reads: "axle.speed", per_turn: 14 }, { name: "volts", is: "battery_volts", reads: "battery.volts", range: ["0 V", "50 V"] }],
    outputs: [{ name: "motor", turns: "axle", volts: "36 V", kv: "14 rpm/V", ohms: "0.25 ohm", most: "20 A", brushless: true, by: "amps", driver: "speed_controller", at: "rear_axle", from: "hub motor sheet" }],
    program: { every: "10 ms", keeps: { level: 0 }, does: [
      "goal = if(remote.lost, 0, throttle)",
      "level = level + clamp(goal - level, -3 * dt / 1 s, 0.7 * dt / 1 s)",
      "room = clamp((30 km/h - speed * wheel_d / 2) / 3 km/h, 0, 1)",
      "weak = clamp((volts - 30 V) / 3 V, 0, 1)",
      "motor = if(level > 0, level * 20 A * room * weak, if(speed > 1 rad/s, level * 15 A, 0 A))",
    ] },
  };
  const rider = { rider: { model: "man", at: ["deck", 0, 0, 0], pose: "stand" } };
  files["run.tab.json"] = { format: "autora-3d/1", title: "Ride", scenes: [
    { title: "Away and brake", duration: 8, hands: { throttle: "if(time < 4.5 s, 1, -0.8)" }, actors: rider, expect: ["highest of speed over 120 rpm", "speed of deck under 5 km/h", "no overlaps"] },
    { title: "The radio drops out", duration: 4, hands: { throttle: 1 }, radio: "time < 2 s", actors: rider, expect: ["value of level near 0"] },
  ] };
  const [both] = await runs(files);
  assert.match(both, /PASS: speed of deck under 5 km\/h/);
  assert.match(both, /PASS: value of level near 0/);
  assert.match(both, /battery/i);
});

// ------------------------------------------------------------------------------------------ the whole of it, like the real --

await test("the basic part is not the machine: a rotor in a ring is told all that a rotary engine still needs", async () => {
  const files = await example("rotary");
  for (const name of Object.keys(files)) if (name.startsWith("parts/") && !/case|housing|rotor|shaft/.test(name)) delete files[name];
  const kept = new Set(Object.keys(files));
  const asm = files["main.asm.json"];
  asm.use = asm.use.filter((u: Json) => kept.has(u.part));
  const names = new Set(asm.use.map((u: Json) => u.name));
  asm.joints = asm.joints.filter((j: Json) => names.has(j.a) && names.has(j.b));
  const scene = files["run.tab.json"].scenes[0];
  delete scene.chambers;
  files["run.tab.json"].scenes = [scene];
  const { plan } = await make(files);
  const said = await plan();
  assert.match(said, /MISSING: .*not drawn yet/, said);
  assert.match(said, /WRONG: It is meant to work by gas, and no scene has any gas in it/, said);
});

await test("a named thing is held to the real one: nothing looked up, a wrong size and a system left out are all told", async () => {
  const body = { kind: "box", name: "body", x: 0, y: 0, width: 5000, depth: 1000, height: 1200, elevation: 0 };
  const files: Json = {
    "plan.json": { what: "Cessna 172", real: "Cessna 172S", kinds: ["fly"], targets: { speed: "230 km/h" }, jobs: { carry: { how: "four seats", parts: ["body"] } } },
    "design.json": { format: "autora-3d/1", title: "Cessna", assembly: "main.asm.json" },
    "main.asm.json": { assembly: "Cessna", use: [{ name: "body", part: "parts/body.json" }] },
    "parts/body.json": { part: "body", material: "6061-T6", shapes: [body] },
  };
  let said = await (await make(files)).plan();
  assert.match(said, /MISSING: It is meant to be Cessna 172S, and nothing says where they come from/);
  assert.match(said, /lift/); assert.match(said, /yaw/);
  const from = "https://en.wikipedia.org/wiki/Cessna_172";
  files["plan.json"].facts = [{ what: "length", is: "8.28 m", from }, { what: "wingspan", is: "11 m", from }, { what: "height", is: "2.72 m", from }, { what: "empty weight", is: "767 kg", from }];
  said = await (await make(files)).plan();
  assert.doesNotMatch(said, /where they come from/);
  assert.match(said, /WRONG: The real one's wingspan is 11 m, and the model measures/);
});

await test("a plan starts from what was said, and a plain thing is not sent to be looked up", async () => {
  const plane = await sheet("plan", { for: "a Cessna 172, a light aircraft with one piston engine" });
  assert.deepEqual(plane["plan.json"].kinds, ["push_with_gas", "fly"]);
  for (const job of ["lift", "steady", "roll", "pitch", "yaw", "push", "land", "light", "cool"]) assert.match(plane["plan.json"].jobs[job], /^TO DO: /, job);
  const board = await sheet("plan", { for: "a gas powered skateboard" });
  assert.ok(board["plan.json"].kinds.includes("roll_along") && board["plan.json"].kinds.includes("push_with_gas"), String(board["plan.json"].kinds));
  const bracket = await make({ "main.asm.json": { assembly: "Bracket", use: [{ name: "bracket", part: "parts/bracket.json" }] }, "parts/bracket.json": { part: "bracket", material: "steel", shapes: [{ make: "bar", name: "bracket", width: 30, height: 4, from: [0, 0, 2], to: [60, 0, 2] }] } });
  assert.equal(bracket.said.plan, undefined, "one part that only holds needs no plan");
});

await test("a mechanism for each step: from one motion to another, with what each is good for", async () => {
  const ways = JSON.stringify(await sheet("mechanism", { from: "turning", to: "to and fro" }));
  for (const way of [/crank/i, /cam/i]) assert.match(ways, way);
  const own = await sheet("mechanism", { from: "pulling a bar", to: "turning a wheel" });
  assert.deepEqual(own.read, ['from "pulling a bar" read as hands', 'to "turning a wheel" read as turning']);
  assert.match(JSON.stringify(own.in_steps), /lever -> crank_and_rod/);
});

// ----------------------------------------------------------------------------------------------- what the sizes rest on --

await test("a sum that does not hold says which size to change, and to what", async () => {
  const files = await example("winch");
  const sum = files["plan.json"].sums.find((s: Json) => s.check?.length)!;
  const good = await (await make(files)).plan();
  assert.doesNotMatch(good, /WRONG/, good);
  for (const k of Object.keys(files["plan.json"].targets)) if (/load|lift|weight/.test(k)) files["plan.json"].targets[k] = `20 * (${files["plan.json"].targets[k]})`;
  const bad = await (await make(files)).plan();
  assert.match(bad, /WRONG: Sum \w+: /, `${sum.name}\n${bad}`);
});

await test("parts on joints that are drawn clear of each other do not jam on the rough shapes used for touching", async () => {
  // A wheel's tyre is touched as a full drum, which fills the hole that the standing spindle goes through.
  const files: Json = {
    "main.asm.json": { assembly: "Wheel", use: [{ name: "fork", part: "parts/fork.json" }, { name: "wheel", part: "parts/wheel.json" }], joints: [{ name: "spin", kind: "revolute", a: "fork", b: "wheel", point: [0, 0, 100], axis: [0, 1, 0] }] },
    "parts/fork.json": { part: "fork", fixed: true, material: "steel", shapes: [{ make: "rod", name: "spindle", diameter: 12, from: [0, -60, 100], to: [0, 60, 100] }] },
    "parts/wheel.json": { part: "wheel", material: "rubber", shapes: [{ make: "turned", name: "tyre", profile: [[20, -25], [80, -25], [90, 0], [80, 25], [20, 25]], at: [0, 0, 100], axis: [0, 1, 0] }, { make: "tube", name: "hub", diameter: 40, bore: 12.4, length: 44, at: [0, 0, 100], axis: [0, 1, 0], middle: true }] },
    "run.tab.json": { title: "Run", scenes: [{ title: "Spin", duration: 1, forces: [{ joint: "spin", effort: "0.2 N·m" }], expect: ["turns of spin over 0.5", "no overlaps"] }] },
  };
  const scenes = await (await make(files)).run("scenes");
  assert.ok(scenes[0].pass, scenes[0].lines.join("\n"));
});

await test("a belt goes round its wheels, whichever way it is set up", async () => {
  const m = await make({
    "main.asm.json": { assembly: "Belt", use: [{ name: "belt", part: "parts/belt.json" }] },
    "parts/belt.json": { part: "belt", material: "rubber", shapes: [{ make: "belt", name: "loop", wheels: [[0, 0, 40], [200, 0, 80]], thick: 4, length: 10, at: [0, 0, 50], axis: [0, 0, 1] }] },
  });
  const shapes = (await m.e.execute("scene_get", {})).result as Json;
  const size = JSON.stringify(shapes);
  assert.match(size, /26[0-9]/, "20 before the one wheel and 40 past the other, and its own thickness");
});
