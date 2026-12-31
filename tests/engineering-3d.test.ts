/**
 * The maths every machine shares (cad_design_calculate's laws, work_out and find) against published answers: every law's units
 * balance, about a hundred worked examples and tables from the usual books come out, and sums can be asked for any way round,
 * over time, and for the best. Needs the modeller's engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/engineering-3d.test.ts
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
const engine = new core.Engine(core.emptyDoc());
const ask = async (what?: string, given?: unknown) => engine.execute("design_calculate", given === undefined ? { ...(what ? { what } : {}) } : { what, with: given });
const sum = async (given: Record<string, unknown>) => {
  const r = await ask("work_out", given);
  assert.ok(r.ok, `${JSON.stringify(given)}: ${r.error} ${r.hint ?? ""}`);
  return r.result as Record<string, any>;
};
const refused = async (given: Record<string, unknown>, words: RegExp) => {
  const r = await ask("work_out", given);
  assert.ok(!r.ok && words.test(`${r.error} ${r.hint}`), JSON.stringify(r));
};

/** Laws, what is given, what is found ("name in unit": answer, and how near it must be), and who says so. */
type Row = [laws: unknown, given: Record<string, unknown>, want: Record<string, [number, number?]>, source: string, equations?: string[]];
async function agree(rows: Row[]) {
  for (const [laws, given, want, source, equations] of rows) {
    const r = await sum({ laws, given, find: Object.keys(want), ...(equations ? { equations } : {}) });
    for (const [name, [answer, share = 0.01]] of Object.entries(want)) {
      const got = parseFloat(r.found[name.replace(/ in \S+$/, "")]);
      assert.ok(Math.abs(got - answer) <= Math.abs(answer) * share, `${JSON.stringify(laws)} ${name}: ${got}, ${source} has ${answer}`);
    }
    assert.ok(!r.DISAGREES, `${JSON.stringify(laws)}: ${r.DISAGREES}`);
  }
}

await test("every law reads, its names are all used, and both sides of every equation are the same kind of thing", async () => {
  const { laws } = (await ask("find", {})).result as { laws: Record<string, string> };
  const ids = Object.values(laws).flatMap((l) => l.split(", "));
  assert.ok(ids.length >= 180 && new Set(ids).size === ids.length, `${ids.length} laws`);
  for (const id of ids) {
    const said = (await ask(id)).result as { says: string[]; names: Record<string, string> };
    assert.ok(said.says.length && Object.keys(said.names).length, id);
    // Worked out with nothing given: what is still open is told by name, and an equation that does not balance would be refused.
    const r = await ask("work_out", { laws: [id] });
    assert.ok(r.ok, `${id}: ${r.error}`);
  }
});

await test("strength: sections, beams, columns, shells, plates, contact and wear on the parts of any structure", async () => {
  await agree([
    ["section_i", { flange_width: 100, flange: 8.5, web: 5.6, height: 200 }, { "second_moment in mm^4": [1.943e7, 0.06] }, "the IPE 200 table (its rounded corners left out)"],
    ["section_box", { width: 100, height: 100, wall: 5 }, { "second_moment in mm^4": [2.83e6, 0.03], "area in mm^2": [1900] }, "the 100x100x5 table"],
    [["section_round", "beam_held_end"], { diameter: "20 mm", length: "500 mm", force: "100 N", stiff: "200 GPa" }, { "sag in mm": [2.65] }, "Gere, FL³/3EI"],
    [["section_round", "buckling"], { diameter: "20 mm", length: "1 m", stiff: "200 GPa", strength: "350 MPa" }, { "force in kN": [15.5] }, "Euler"],
    ["shell_buckling", { radius: "1 m", wall: "1 mm", stiff: "70 GPa" }, { short_of: [0.224], "gives_way in MPa": [9.48] }, "NASA SP-8007"],
    ["tube_collapse", { stiff: "200 GPa", wall: 2, diameter: 100 }, { "collapse in MPa": [3.52] }, "Roark"],
    ["plate_flat", { pressure: "1 bar", short: 100, long: 100, thickness: 2, stiff: "200 GPa" }, { "rests_sag in mm": [0.277], "rests_stress in MPa": [71.9], "held_stress in MPa": [77], "held_sag in mm": [0.0863] }, "Roark, 0.0443, 0.2874, 0.3078 and 0.0138"],
    ["plate_round_held", { pressure: "1 bar", radius: 100, thickness: 5, stiff: "200 GPa" }, { "stress in MPa": [30], "sag in mm": [0.0683] }, "Roark, pr⁴/64D"],
    ["thick_wall", { inside: 20, outside: 40, pressure: "100 MPa", strength: "500 MPa" }, { "hoop in MPa": [166.7], "bursts in MPa": [400.2] }, "Lamé"],
    ["thin_wall", { pressure: "20 bar", radius: "500 mm", wall: "10 mm", stiff: "200 GPa" }, { "hoop in MPa": [100], "along in MPa": [50], "grows in mm": [0.2125] }, "Gere"],
    ["press_ball", { radius: 5, force: "100 N", stiff: "210 GPa", other_stiff: "210 GPa" }, { "spot in mm": [0.148], "pressing in MPa": [2177] }, "Johnson, Contact Mechanics"],
    ["hole_in_strip", { hole: "0.01 mm", width: "100 mm", thickness: 5, force: "10 kN" }, { times: [3], "stress in MPa": [60] }, "Kirsch"],
    ["step_in_shaft", { big: 30, small: 20, fillet: 2 }, { bend_times: [1.7, 0.02] }, "Peterson's chart"],
    ["two_metal_strip", { expand_out: "19e-6 1/K", expand_in: "1.2e-6 1/K", rise: "100 K", out: 0.5, in_: 0.5, stiff_out: "140 GPa", stiff_in: "140 GPa", length: 50 }, { "sag in mm": [3.34] }, "Timoshenko, 3/2 of the growth over the thickness"],
    ["spin_disc", { density: "7850 kg/m^3", spin: "10000 rpm", radius: 150 }, { "middle in MPa": [79.9] }, "Timoshenko, 0.4125ρω²r²"],
    ["spin_ring", { density: "7850 kg/m^3", radius: 100, spin: "10000 rpm" }, { "ring in MPa": [86.1] }, "ρv²"],
    ["fibre_mix", { share: 0.6, fibre_stiff: "230 GPa", fibre_strength: "4 GPa", fibre_density: "1780 kg/m^3" }, { "stiff in GPa": [139.3], "density in kg/m^3": [1548] }, "the rule of mixtures"],
    ["concrete_beam", { steel_area: "1500 mm^2", width: 300, depth: 500 }, { "moment in kNm": [289] }, "ACI 318"],
    ["earth_push", { slope: "30 deg", height: "3 m", width: "1 m" }, { share: [0.3333], "push in kN": [26.5] }, "Rankine"],
    ["hanging_cable", { spread: "1 kN/m", span: "1280 m", sag: "143 m" }, { "cable in m": [1322.6], "level in kN": [1432] }, "the parabola"],
    ["pin_in_eye", { force: "10 kN", pin: 10, thickness: 10, eye: 25 }, { "pin_shear in MPa": [63.7], "crushed in MPa": [100] }, "Shigley"],
    ["chances", { strength: "500 MPa", strength_spread: "40 MPa", load: "400 MPa", load_spread: "30 MPa" }, { spare: [2], holds: [0.97725, 0.0005] }, "the normal table"],
    ["endless_load", { swing: "100 MPa", steady: "100 MPa", endures: "250 MPa", ultimate: "500 MPa" }, { safety: [1.667] }, "Goodman"],
  ]);
});

await test("machines: gears, screws, belts, springs, bearings, cranks, clocks and rotary engines", async () => {
  await agree([
    ["planet_gears", { sun: 30, ring: 72, spin_ring: 0, spin_sun: "340 rpm", torque_sun: 10, module: 1 }, { "spin_carrier in rpm": [100], "torque_carrier in N·m": [34], planet: [21] }, "Willis"],
    ["lift_screw", { across: 32, pitch: 4, lead: 8, grip: 0.08, flank: 0, force: "6.4 kN" }, { "torque in N·m": [15.94] }, "Shigley, example 8-1"],
    ["bolt_torque", { force: "16 kN", pitch: 1.25, middle: 7.19, washer: 11, area: 36.6 }, { "torque in N·m": [25.6, 0.08] }, "Shigley's 0.2Fd"],
    ["belt_grip", { grip: 0.3, wrap: "180 deg", slack: "100 N", speed: "10 m/s", radius: 100 }, { "tight in N": [256.6], "power in W": [1566] }, "Euler's belt"],
    ["coil_spring", { shear_stiff: "11.85e6 psi", wire: "0.037 in", coil: "0.4 in", turns: 10.5, travel: 10 }, { "rate in lbf/in": [4.13] }, "Shigley, example 10-1"],
    ["disc_spring", { outside: 50, inside: 25.4, thickness: 3, dish: 1.1, travel: 0.825, stiff: "206 GPa" }, { "force in N": [12000, 0.02] }, "DIN 2093, spring A 50"],
    ["oiled_bearing", { viscosity: "0.02758 Pa·s", spin: "1800 rpm", force: "500 lbf", across: "1.5 in", length: "1.5 in", gap: "0.0015 in" }, { film_number: [0.135] }, "Shigley, example 12-1"],
    ["bearing_life", { rating: "30 kN", side: "3 kN", spin: "1000 rpm" }, { "life in h": [16667] }, "ISO 281"],
    ["slider_crank", { throw: 50, rod: 200, angle: "76.7 deg", spin: "1000 rpm" }, { "speed in m/s": [5.397, 0.002] }, "Heywood: 1.031 of the crankpin's"],
    ["geneva", { apart: 100, slots: 4 }, { "throw in mm": [70.71], still: [0.75] }, "Shigley"],
    ["pendulum", { length: "994 mm" }, { "period in s": [2, 0.001] }, "the seconds pendulum"],
    ["balance_wheel", { period: "0.25 s", rate: "1e-6 N·m" }, { beats: [28800] }, "an ordinary wristwatch"],
    ["flat_spiral_spring", { width: 0.1, thickness: 0.03, length: 100, stiff: "200 GPa", angle: "270 deg" }, { "rate in N·m": [4.5e-7], "torque in N·m": [2.12e-6] }, "Reid, EI/L"],
    ["rotary_chamber", { throw: 15, radius: 105, width: 80, compression: 9.7, angle: "270 deg" }, { "swept in cc": [654], "volume in cc": [729.7], "lean in deg": [25.4] }, "Mazda's 13B"],
    ["rolling_inside", { still_teeth: 34, rotor_teeth: 51, module: 1.7647 }, { "throw in mm": [15], turns: [0.33333] }, "Yamamoto, Rotary Engine"],
    ["displacement", { each_turn: 50, spin: "1500 rpm", pressure: "200 bar" }, { "flow in l/min": [71.25], "torque in N·m": [176.8] }, "the pump maker's sum"],
    ["engine_power", { mean_pressure: "10 bar", swept: 2000, spin: "6000 rpm" }, { "power in kW": [100], "torque in N·m": [159.2] }, "Heywood"],
    ["flywheel_energy", { inertia: 10, spin: "1000 rpm", wobble: 0.02, torque: 100 }, { "energy in kJ": [54.83], "swing in J": [2193] }, "Shigley"],
    ["press_ball", { radius: 10, other_radius: -10.5, force: "1 kN", stiff: "205 GPa", other_stiff: "205 GPa" }, { "round in mm": [210] }, "a ball in its groove"],
  ]);
});

await test("motion: falling, orbits, rockets, shaking, driving and sound", async () => {
  await agree([
    ["orbit", { body: "earth", distance: "6778 km", half_long: "6778 km" }, { "speed in km/s": [7.669], "period in min": [92.56] }, "a station 400 km up"],
    ["orbit", { body: "earth", distance: "6371 km", half_long: "6371 km" }, { "escape in km/s": [11.19] }, "every table"],
    ["orbit_change", { body: "earth", low: "6678 km", high: "42164 km" }, { "all in km/s": [3.893, 0.002] }, "Curtis"],
    ["orbit", { body: "earth", period: "86164 s", distance: "42164 km" }, { "half_long in km": [42164, 0.001] }, "a satellite that stands still"],
    ["rocket", { full: 100, empty: 10, exhaust: "3000 m/s", flow: "1 kg/s" }, { "gains in m/s": [6908], "burns in s": [90] }, "Tsiolkovsky"],
    ["spring_and_weight", { stiffness: "10 N/mm", mass: 10, damping: "63.2 N·s/m" }, { "shakes in Hz": [5.033], damped: [0.1], "sinks in mm": [9.81] }, "den Hartog"],
    ["shaken", { shaken_at: "20 Hz", shakes: "5 Hz", damped: 0.05, push: "1 N", stiffness: 1 }, { gets_through: [0.0717, 0.02] }, "den Hartog's chart"],
    [["section_rectangle", "bar_rings"], { width: 20, height: 2, length: 200, stiff: "200 GPa", density: "7850 kg/m^3" }, { "shakes in Hz": [40.8] }, "Blevins, 3.516"],
    ["loudness", { shake: "1 Pa", near: "1 m", far: "10 m" }, { level: [94], far_level: [74] }, "every table"],
    ["hollow_note", { length: "390 mm" }, { "open_pipe in Hz": [439.7], "shut_pipe in Hz": [219.9] }, "Rayleigh"],
    ["round_a_bend", { mass: 1500, speed: "20 m/s", radius: "50 m", track: 1.5, height: 0.5 }, { "force in kN": [12], "slides_at in m/s": [19.8], "lean in deg": [39.2] }, "Gillespie"],
    ["knock", { mass: 1, speed: 1, other: 1, bounce: 1 }, { "other_after in m/s": [1] }, "two equal balls"],
    ["driving", { speed: "100 kph", drag_area: 0.6, mass: 1400 }, { "power in kW": [12.8, 0.02] }, "Gillespie"],
  ]);
});

await test("flow: pipes, drag, wings, nozzles, shocks, waves and floating", async () => {
  await agree([
    ["pipe_loss", { density: "950 kg/m^3", viscosity: "0.019 Pa·s", bore: 300, length: 100, rough: 0.06, lost: "74.53 kPa" }, { "speed in m/s": [4.84], "flow in m^3/s": [0.342] }, "White, example 6.9 (asked backwards)"],
    ["gas_speed", { mach: 2, temperature: "15 °C", pressure: "1 bar" }, { "still_pressure in bar": [7.824], "still_temperature in °C": [245.5] }, "NACA 1135"],
    ["nozzle_area", { mach: 2, pressure: "1 bar" }, { wider: [1.6875] }, "NACA 1135"],
    ["shock", { mach: 2, pressure: "1 bar", temperature: "15 °C" }, { after_mach: [0.5774], "after_pressure in bar": [4.5], keeps: [0.7209] }, "NACA 1135"],
    ["wedge_shock", { mach: 2, wedge: "10 deg", pressure: "1 bar" }, { "shock in deg": [39.3], "after_pressure in bar": [1.707] }, "NACA 1135"],
    ["jet_nozzle", { gamma: 1.3, R: 345.7, still_temperature: "2222 K", still_pressure: "2.068 MPa", exit_pressure: "0.1013 MPa", mass_flow: 1, good: 1 }, { "speed in m/s": [1827, 0.001], "thrust in N": [1827, 0.002], "impulse in s": [186.3, 0.002] }, "Sutton, example 3-2"],
    ["choked", { area: 100, still_pressure: "7 bar", still_temperature: "300 K", holds: 1 }, { "mass_flow in kg/s": [0.1633], "chokes_under in bar": [3.698] }, "0.0404 pA/√T"],
    [["falls_through"], { across: "2 mm" }, { "speed in m/s": [6.49, 0.04] }, "Gunn and Kinzer: a 2 mm raindrop", ["area = pi / 4 * across^2", "weight = 998 kg/m^3 * g * pi / 6 * across^3", "drag = drag_ball(1.204 kg/m^3 * speed * across / 1.82e-5 Pa·s)", "density = 1.204 kg/m^3"]],
    ["settles", { grain_density: 2650, density: 998, viscosity: "0.001 Pa·s", across: 0.05 }, { "speed in mm/s": [2.25] }, "Stokes"],
    ["liquid_edge", { bore: 1 }, { "climbs in mm": [29.8] }, "Jurin"],
    ["water_hammer", { density: 998, bore: 200, stiff: "200 GPa", wall: 5, speed: "2 m/s", length: "500 m" }, { "sound in m/s": [1237, 0.01], "jump in bar": [24.7, 0.01] }, "Joukowsky"],
    ["open_channel", { wet_area: 2, wet_edge: 4, fall: 0.001, rough: 0.013 }, { "speed in m/s": [1.532] }, "Manning"],
    ["wind_wheel", { across: "80 m", speed: "10 m/s", takes: 0.415 }, { "power in kW": [1279, 0.02] }, "the V80's own curve"],
    ["hover", { across: 7.67, thrust: "6100 N", good: 1, spin: "510 rpm" }, { "pushed in m/s": [7.34], "power in kW": [44.8] }, "momentum theory"],
    ["hull", { waterline: "7 m", speed: "1.5432 m/s", wet: 1, density: 1000, viscosity: "0.00108024 Pa·s" }, { reynolds: [1e7, 0.001], "force in N": [4.287, 0.001] }, "ITTC 1957, 0.0030 at ten million"],
    ["floating", { density: 1025, weight: "10.05 kN", middle_under: 100, water_inertia: "2e11 mm^4", weight_height: 200 }, { "under in l": [999.8, 0.002], "stands in mm": [100, 0.01] }, "Archimedes and Bouguer"],
  ]);
});

await test("heat: walls, films, fins, fire, cycles, and something warming in time", async () => {
  await agree([
    ["still_air_film", { tall: 710, skin: "232 °C", around: "23 °C", swells: 0.0025, density: 0.8711, viscosity: "2.3e-5 Pa·s", prandtl: 0.69, conducts: 0.0338 }, { "upright in W/m^2·K": [7, 0.02] }, "Incropera, example 9.2"],
    ["stream_film", { size: 12.7, speed: "10 m/s", density: 0.995, viscosity: "2.082e-5 Pa·s", prandtl: 0.7, conducts: 0.03 }, { reynolds: [6071, 0.002], "bar in W/m^2·K": [96, 0.01] }, "Incropera, example 7.4"],
    ["soaks_in", { start: "20 °C", skin: "-15 °C", now: "0 °C", spreads: "0.138e-6 m^2/s", time: "60 days", conducts: 0.52, density: 2050 }, { "depth in m": [0.68, 0.01] }, "Incropera, example 5.6 (a buried water main)"],
    ["cools_in_time", { around: "200 °C", start: "25 °C", now: "199 °C", mass: "1.566e-6 kg", heats: 400, film: 400, area: "1.566e-6 m^2" }, { "time in s": [5.2, 0.01] }, "Incropera, example 5.1"],
    ["heat_exchanger", { hot_flow: 0.1, hot_heats: 2131, hot_in: 100, hot_out: 60, cold_flow: 0.2, cold_heats: 4178, cold_in: 30, passes: 38.1 }, { "heat in W": [8524], "cold_out in °C": [40.2], "area in m^2": [5.17, 0.01] }, "Incropera, example 11.1"],
    ["glow", { shine: 1, skin: "100 °C", around: "0 K", area: 1 }, { "heat in W": [1099] }, "Stefan and Boltzmann"],
    ["glow", { skin: "5772 K", area: 1 }, { "colour in nm": [502] }, "the sun"],
    ["engine_cycles", { squeeze: 8, burn: 2, pressure_ratio: 8, cold: "300 K", hot: "900 K" }, { spark: [0.565], jet: [0.448], any: [0.6667] }, "Cengel, chapter 9"],
    ["engine_cycles", { squeeze: 18, burn: 2 }, { diesel: [0.632] }, "Cengel, example 9-2"],
    ["compressor", { temperature: "300 K", ratio: 8, good: 1, mass_flow: 1 }, { "end_temperature in K": [543.4], "power in kW": [244.5, 0.005] }, "Cengel"],
    ["gas", { pressure: "1.01325 bar", temperature: "20 °C", gas: "air" }, { "density in kg/m^3": [1.204] }, "every table"],
    ["squeezed", { pressure: "1 bar", volume: 1, end_volume: 0.1, temperature: "20 °C" }, { "end_pressure in bar": [25.12], "end_temperature in °C": [463.2] }, "a quick squeeze"],
    ["heat_pump", { good: 1, cold: "0 °C", hot: "50 °C", power: 100 }, { times: [6.463] }, "Carnot"],
    ["wall_heat", { hot_film: 8, cold_film: 25, thickness: 100, conducts: 0.04, area: 10, hot: 20, cold: -10 }, { "passes in W/m^2·K": [0.375], "heat in W": [112.6] }, "ISO 6946"],
    ["pipe_heat", { conducts: 0.04, length: 1, hot: 100, cold: 20, outside: 50, inside: 25 }, { "heat in W": [29.0] }, "Fourier"],
    ["fin", { film: 50, conducts: 200, thickness: 2, height: 49, width: 100, root: 100 }, { works: [0.833, 0.01] }, "Incropera, tanh mL / mL"],
    ["warming", { mass: 1, heats: 4186, rise: 80, power: 2000 }, { "time in s": [167.4] }, "a kettle"],
  ]);
});

await test("electric, making, and nature's own figures", async () => {
  await agree([
    ["dc_motor", { volts: "24 V", constant: 0.0302, ohms: 0.299, idle: "0.137 A", current: "6 A" }, { "spin in rpm": [6940, 0.02], "torque in N·m": [0.177, 0.01], "stall_torque in N·m": [2.42, 0.01], "free_spin in rpm": [7580, 0.005] }, "maxon's RE 40 sheet"],
    ["wire_ohms", { length: "100 m", area: 1.5, current: "10 A" }, { "ohms in ohm": [1.147], "lost in V": [11.47] }, "copper's table"],
    ["electromagnet", { field: "1 T", area: 100 }, { "force in N": [39.8] }, "Maxwell"],
    ["rings_electric", { inductance: 1, capacitance: 1 }, { "rings in Hz": [5033] }, "Thomson"],
    ["coil", { turns: 1000, path: "1 m", current: "1 A", area: 100 }, { "field in mT": [1.2566], "inductance in mH": [0.12566] }, "Ampère"],
    ["transformer", { volts_in: 230, turns_in: 1000, turns_out: 52.17, mains: "50 Hz", area: 1000 }, { "volts_out in V": [12], "field in T": [1.036] }, "4.44fNΦ"],
    ["cutting", { surface: "100 m/min", across: 50, feed: 0.2, length: 100, deep: 2, wide: 0.2 }, { "spin in rpm": [636.6], "time in min": [0.785] }, "Sandvik's turning sums"],
    ["sizes_add_up", { one: 0.1, two: 0.1, three: 0.1 }, { "worst in mm": [0.3], "likely in mm": [0.1732] }, "root sum square"],
    [[], {}, { "air_density(11 km) in kg/m^3": [0.3648, 0.002], "air_temperature(11 km) in °C": [-56.4, 0.003], "boiling_point(air_pressure(8848 m)) in °C": [70, 0.02], "friction(100000, 0)": [0.018, 0.02], "friction(100000, 0.001)": [0.0222, 0.02], "chance(1.645)": [0.95, 0.0005] }, "the standard atmosphere, Moody, the normal table", ["unused = 1"]],
    [[], { water: { liquid: "water", at: "60 °C" }, steel: { material: "4140" }, h: { gas: "hydrogen", at: "20 °C" }, screw: { thread: "M8" }, mars: { body: "mars" } }, { "water.density in kg/m^3": [983.2, 0.002], "water.viscosity in Pa·s": [4.66e-4, 0.02], "water.vapour in kPa": [19.95, 0.005], "h.density in kg/m^3": [0.0838, 0.01], "screw.area in mm^2": [36.6, 0.005], "mars.gravity in m/s^2": [3.71] }, "the water tables, ISO 898, NASA", ["a = water.density", "b = water.viscosity", "c = water.vapour", "d = h.density", "e = screw.area", "f = mars.gravity"]],
  ]);
});

await test("any name in a law can be the one that is asked for, several laws at once, with names of their own", async () => {
  // The wall a tank needs, from the strength it is made of: never said as such in any law.
  const wall = await sum({ given: { steel: { material: "4140", at: "200 °C" }, pressure: "60 bar", radius: "300 mm" }, laws: ["thin_wall", "safety"], equations: ["stress = hoop", "strength = steel.strength", "safety = 2.5"], find: ["wall in mm"], check: ["wall < 20 mm"] });
  assert.ok(parseFloat(wall.found.wall) > 5 && wall.checks[0].pass, JSON.stringify(wall));
  // Two beams in one sum, each with its own names, one hanging from the other.
  const two = await sum({ given: { push: "1 kN" }, laws: [{ law: "beam_held_end", as: "arm", with: { force: "push", length: "300 mm", stiff: "200 GPa", second_moment: "1e5 mm^4" } }, { law: "beam_rests", as: "bar", with: { force: "push * 2", near: "200 mm", far: "300 mm", stiff: "70 GPa", second_moment: "2e5 mm^4" } }], find: ["arm.sag in mm", "bar.moment in N·m", "bar.push_near in N"] });
  assert.deepEqual([two.found["arm.sag"], two.found["bar.moment"], two.found["bar.push_near"]], ["0.45 mm", "240 N·m", "1200 N"]);
  // Solved together: a spring that settles where its push and a gas's agree.
  const settled = await sum({ given: { k: "20 N/mm", area: "1000 mm^2" }, equations: ["force = k * travel", "force = area * (pressure - 1 bar)", "pressure * (200 cc + area * travel) = 5 bar * 200 cc"], find: ["travel in mm"] });
  const x = parseFloat(settled.found.travel) / 1000;
  assert.ok(Math.abs(20000 * x - 0.001 * ((5e5 * 2e-4) / (2e-4 + 0.001 * x) - 1e5)) < 0.05, settled.found.travel);
  // Two answers are both told.
  const four = await sum({ laws: "four_bar", given: { ground: 100, input: 40, coupler: 80, output: 60, in_: "60 deg" }, guess: { out: "0 deg..180 deg" }, find: "out" });
  assert.ok(parseFloat(four.found.out) > 0, JSON.stringify(four));
});

await test("a sum says what is missing, what is a slip, what does not balance, what lies outside its law, and what it took for granted", async () => {
  await refused({ laws: "bending", given: { force: "10 N" }, find: "stress" }, /stress cannot be found yet.*moment.*N·m/);
  await refused({ laws: "nozle" }, /no law called "nozle"/);
  await refused({ laws: "jet_nozle" }, /is it jet_nozzle\?/);
  await refused({ given: { a: "2 mm", b: "3 N" }, equations: ["c = a + b"] }, /does not balance.*(length|force)/);
  await refused({ laws: "thin_wall", given: { pressure: "3 mm" } }, /pressure must be pressure \(bar\), not length/);
  await refused({ laws: ["hot_nozzle", "wall_heat"] }, /heat is .* in hot_nozzle and power in wall_heat/);
  await refused({ given: { steel: { material: "cheese" } }, equations: ["a = steel.strength"] }, /cheese/);
  await refused({ given: { steel: { material: "4140", at: "1500 °C" } }, equations: ["a = steel.strength"] }, /nothing left at 1500/);
  const out = await sum({ laws: "jet_nozzle", given: { still_pressure: "20 bar", still_temperature: "2000 K", exit_pressure: "0.1 bar", throat: 100 }, find: "thrust" });
  assert.match(out.OUTSIDE.join(), /tears off the wall/);
  assert.match(out.took.join(), /gamma = 1.4/);
  assert.match(out.assumes.join(), /One perfect gas/);
  const clash = await sum({ laws: "current", given: { volts: 12, current: 2, ohms: 5 } });
  assert.match(clash.DISAGREES.join(), /volts = current \* ohms/);
});

await test("how far off, what it hangs on, a table of sizes or materials", async () => {
  const off = await sum({ given: { a: "10 mm ± 0.1", b: "20 mm ± 1 %" }, equations: ["gap = b - a"], find: ["gap in mm"], matters: true });
  assert.match(off.found.gap, /^10 mm \(± 0\.224 mm likely, ± 0\.3 mm at worst\)$/);
  assert.match(off.matters.gap, /b \+2%, a -1%/);
  const steels = await sum({ given: { bar: { material: "4140" }, load: "10 kN" }, equations: ["area = load / (bar.strength / 2)", "weight = area * 1 m * bar.density"], find: ["weight in g"], table: { bar: ["4140", "6061-T6", "titanium"] } });
  assert.equal(steels.table.length, 3);
  assert.ok(parseFloat(steels.table[2].weight) < parseFloat(steels.table[0].weight));
  const bore = await sum({ laws: "pipe_speed", given: { flow: "60 l/min", liquid: "water", bore: "20 mm" }, find: ["speed in m/s"], table: { bore: "10 mm..50 mm", steps: 5 } });
  assert.deepEqual(bore.table.map((r: { speed: string }) => parseFloat(r.speed)), [12.732, 3.1831, 1.4147, 0.79577, 0.5093]);
});

await test("over time: a swing keeps its time, a fall its distance, a rocket its gain, and what settles in a wink does not stall it", async () => {
  const swing = await sum({ given: { stiffness: "100 N/m", mass: "1 kg" }, over_time: { start: { x: "10 mm", v: "0 m/s" }, rates: { x: "v", v: "-stiffness * x / mass" }, for: "10 s", show: ["x in mm"] } });
  assert.match(swing.most_and_least.x, /every 0\.628 s \(1\.59/);
  assert.ok(Math.abs(parseFloat(swing.at_the_end.x) - 10 * Math.cos(100)) < 0.01, swing.at_the_end.x);
  const fall = await sum({ over_time: { start: { h: "100 m", v: "0 m/s" }, rates: { h: "v", v: "-g" }, for: "60 s", stop: "h < 0 m", when: ["v < -20 m/s"] } });
  assert.match(fall.ended, /^4\.52 s: h < 0 m/);
  assert.match(fall.when["v < -20 m/s"], /2\.04 s/);
  const rocket = await sum({ given: { thrust: "3000 N", exhaust: "3000 m/s" }, over_time: { start: { m: "100 kg", v: "0 m/s" }, rates: { m: "if(m > 10 kg, -thrust / exhaust, 0 kg/s)", v: "if(m > 10 kg, thrust / m, 0 m/s^2)" }, for: "120 s", show: ["v in m/s"] } });
  assert.ok(Math.abs(parseFloat(rocket.at_the_end.v) - 3000 * Math.log(10)) < 10, rocket.at_the_end.v);
  const stiff = await sum({ over_time: { start: { y: 0 }, rates: { y: "1e6 Hz * (cos(time * 1 Hz) - y)" }, for: "3 s", show: ["y"] } });
  assert.ok(Math.abs(parseFloat(stiff.at_the_end.y) - Math.cos(3)) < 0.002, stiff.at_the_end.y);
  await refused({ over_time: { start: { x: "1 mm" }, rates: { x: "3 N" }, for: "1 s" } }, /rate of x.*does not balance/);
});

await test("the best: a can of least tin, a strut of least weight, a material out of several, and none when none will do", async () => {
  const can = await sum({ equations: ["1 l = pi * r^2 * h", "tin = 2 * pi * r^2 + 2 * pi * r * h"], best: { least: "tin in cm^2", by: { r: "10 mm..200 mm" } }, find: ["h in mm"] });
  assert.ok(Math.abs(parseFloat(can.with.r) - 54.19) < 0.1 && Math.abs(parseFloat(can.found.h) - 108.4) < 0.2, JSON.stringify(can));
  const strut = await sum({ given: { bar: { material: "4140" }, length: "1 m", load: "20 kN" }, laws: ["section_round", { law: "buckling", with: { stiff: "bar.stiff", strength: "bar.strength" } }], equations: ["weight = area * length * bar.density"], best: { least: "weight in kg", by: { diameter: "10 mm..80 mm", bore: "0 mm..75 mm", bar: ["4140", "6061-T6", "titanium"] }, keep: ["force > 2 * load", "(diameter - bore) / 2 > 1 mm"] }, find: ["force in kN"] });
  assert.ok(strut.ranked.length === 3 && !strut.NONE_WILL_DO && parseFloat(strut.found.force) >= 39.99, JSON.stringify(strut));
  const none = await sum({ given: { p: "100 bar" }, equations: ["s = p * 100 mm / w"], best: { least: "w", by: { w: "1 mm..5 mm" }, keep: ["s < 100 MPa"] } });
  assert.match(none.NONE_WILL_DO, /s < 100 MPa/);
});

await test("the guides go by what a machine has to do, name only laws that are there, and one is found for machines nobody listed", async () => {
  const all = (await ask("guide")).result as { any_machine: string[]; kinds: Record<string, string> };
  const list = (await ask()).result as { sums: Record<string, string> };
  for (const kind of Object.keys(all.kinds)) {
    const g = ((await ask("guide", { for: kind })).result as Record<string, { do: string[]; laws: Record<string, string>; watch: string[] }>)[kind];
    assert.ok(g.do.length && g.watch.length, kind);
    for (const [law, about] of Object.entries(g.laws)) assert.ok(about !== "a ready sum" || law in list.sums, `${kind} names ${law}, which is nowhere`);
  }
  for (const [machine, kind] of [["rotary engine", "push_with_gas"], ["pocket watch", "keep_time_or_measure"], ["rocket", "push_by_jet"], ["wind turbine", "fly"], ["hydraulic excavator arm", "push_with_liquid"], ["submarine", "float_or_dive"], ["bicycle", "roll_along"], ["footbridge", "hold_up_a_load"], ["heat sink for a computer", "shed_heat"], ["electric drill", "run_on_electricity"], ["pressure cooker", "hold_pressure"]]) {
    const r = (await ask("guide", { for: machine })).result as Record<string, unknown>;
    assert.ok(kind in r, `${machine}: ${Object.keys(r).join(", ")}`);
  }
});

await test("a law is found by what it is about, and asked for by its own name", async () => {
  const has = async (words: string, id: string) => { const r = (await ask("find", { words })).result as { laws: { law: string }[] }; assert.ok(r.laws.some((l) => l.law === id), `${words}: ${r.laws.map((l) => l.law).join(", ")}`); };
  for (const [words, id] of [["wankel rotary engine", "rotary_chamber"], ["hairspring of a watch", "flat_spiral_spring"], ["rocket thrust", "jet_nozzle"], ["terminal velocity parachute", "falls_through"], ["bending of a beam held at one end", "beam_held_end"], ["reynolds number in a pipe", "pipe_loss"], ["wing lift", "wing"], ["heatsink", "fin"], ["torsion of a tube", "twist_thin_tube"], ["pump cavitation", "pump_power"], ["boat stability", "floating"], ["brushless motor", "dc_motor"], ["buckling", "buckling"], ["orbit transfer", "orbit_change"], ["press brake bend", "sheet_bend"]] as const) await has(words, id);
  const one = (await ask("lever", { long: 300, short: 50, force: "10 N" })).result as { found: Record<string, string> };
  assert.equal(one.found.lifts, "60 N");
  const none = await ask("find", { words: "quidditch" });
  assert.ok(!none.ok && /equations yourself/.test(none.hint));
});
