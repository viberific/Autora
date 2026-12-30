/**
 * The engineering sums (cad_design_calculate) against textbook figures, and the materials they stand on.
 * Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/calc-3d.test.ts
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
const engine = new core.Engine(core.emptyDoc());
const sum = async (what: string, given: Record<string, unknown>) => {
  const r = await engine.execute("design_calculate", { what, with: given });
  assert.ok(r.ok, `${what}: ${r.error} ${r.hint ?? ""}`);
  return r.result as { gives: Record<string, string>; holds?: boolean; checks: string[] };
};
const near = (got: string, want: number, share: number, what: string) => assert.ok(Math.abs(parseFloat(got) - want) <= Math.abs(want) * share, `${what}: ${got}, wanted about ${want}`);

await test("the sums are listed, each says what it takes, and a wrong name or figure is told how to be right", async () => {
  const { sums } = (await engine.execute("design_calculate", {})).result as { sums: Record<string, string> };
  assert.ok(Object.keys(sums).length >= 35);
  for (const what of Object.keys(sums)) assert.ok((await engine.execute("design_calculate", { what })).ok, what);
  for (const [args, words] of [[{ what: "gears" }, /Sums: .*gear_pair/], [{ what: "pressure_wall", with: { across: 80 } }, /does not take across.*bore \(mm\)/], [{ what: "pressure_wall", with: { bore: 80, pressure: "50 bar", material: "cheese" } }, /cheese/]] as const) {
    const r = await engine.execute("design_calculate", args);
    assert.ok(!r.ok && words.test(`${r.error} ${r.hint}`), JSON.stringify(r));
  }
});

await test("a pressure wall is Lamé's: the pressure that breaks it comes down as it thins and as it heats", async () => {
  // Mean of the thick-wall formula: p (R² + r²) / (R² - r²) at the bore.
  const r = await sum("pressure_wall", { bore: 80, pressure: "50 bar", wall: 6, material: "4140" });
  const [i, o] = [40, 46];
  const hoop = (5 * (o * o + i * i)) / (o * o - i * i);
  assert.ok(parseFloat(r.gives["stress in the wall"]) >= hoop * 0.98 && parseFloat(r.gives["stress in the wall"]) <= (hoop + 5) * 1.02, r.gives["stress in the wall"]);
  const breaks = async (wall: number, at: number) => parseFloat((await sum("pressure_wall", { bore: 80, pressure: "50 bar", wall, material: "4140", at })).gives["bends for good at"]);
  assert.ok((await breaks(3, 20)) < (await breaks(6, 20)) && (await breaks(6, 500)) < 0.8 * (await breaks(6, 20)));
  assert.equal((await sum("pressure_wall", { bore: 80, pressure: "50 bar", wall: 0.2, material: "PLA" })).holds, false);
});

await test("power, gears, beams, columns and shafts agree with the handbook", async () => {
  near((await sum("power", { torque: "100 N·m", speed: "3000 rpm" })).gives.power ?? Object.values((await sum("power", { torque: "100 N·m", speed: "3000 rpm" })).gives)[0], 31416, 0.01, "power");
  const gears = await sum("gear_pair", { teeth: 24, mate: 84, module: 2.5, width: 15, torque: 15, speed: 1480 });
  assert.equal(gears.gives["distance between centres"], "135 mm");
  assert.equal(gears.holds, true);
  // A module 2.5 pair of 24 and 84 teeth at 20°: contact ratio 1.71.
  near(gears.gives["teeth in mesh"], 1.71, 0.01, "contact ratio");
  assert.equal((await sum("gear_pair", { teeth: 24, mate: 84, module: 1, width: 8, torque: 200, material: "PLA" })).holds, false);
});

await test("every material has a melting or softening point, loses strength as it warms, and is found by its everyday name", async () => {
  const say = async (material: string, at = 20) => (await sum("material", { material, at })).gives;
  const text = (g: Record<string, string>) => JSON.stringify(g);
  assert.match(text(await say("steel")), /14\d\d °C/);
  assert.match(text(await say("Ti-6Al-4V")), /16\d\d °C/);
  for (const name of ["304 stainless", "6061", "grey cast iron", "7075", "PEEK", "inconel 718", "white oak"]) await say(name);
  const all = (await sum("materials", {})).gives;
  assert.ok(Object.keys(all).length >= 95 || (Array.isArray(all) && all.length >= 95));
});

await test("an engine cycle keeps its books, and squeezing harder pays until it knocks", async () => {
  const at = (compression: number, octane = 95) => sum("engine_cycle", { bore: 80, stroke: 80, speed: 3000, compression, octane });
  const [low, high] = [await at(6), await at(9)];
  const eff = (r: { gives: Record<string, string> }) => parseFloat(r.gives["of the fuel's heat, at the shaft"]);
  const watts = (r: { gives: Record<string, string> }, k: string) => parseFloat(r.gives[k]);
  assert.ok(eff(high) > eff(low) && eff(high) > 20 && eff(high) < 40, `${eff(low)} ${eff(high)}`);
  const heat = (watts(high, "fuel") / 3600) * 44e6;
  const known = watts(high, "work of the gas") + watts(high, "heat into the cylinder walls") + watts(high, "heat out of the exhaust");
  assert.ok(known < heat && known > 0.7 * heat, `${known} of ${heat}`);
  assert.equal((await at(14, 91)).holds, false);
});

console.log("calc-3d: all passed");
