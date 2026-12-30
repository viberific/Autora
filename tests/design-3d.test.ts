/**
 * Autora 3D's designs (project/desk.ts and the design_* tools): what a part says must hold is really worked out, one that
 * cannot be worked out fails and says why, and a model's files, tests, versions, comments and drawings are the agent's to use.
 * Needs the engine built (`npm --prefix autora-3d run build:engine`).
 *
 *   npx tsx tests/design-3d.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

if (!fs.existsSync(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url))) {
  console.log("  skip  the 3D engine is not built (npm --prefix autora-3d run build:engine)");
  process.exit(0);
}
const core = await import(new URL("../dist/autora-3d-engine/engine.mjs", import.meta.url).href);
await core.initManifold();

type Json = Record<string, any>;
const start = (files?: Json) => {
  const e = new core.Engine(core.emptyDoc());
  const run = async (name: string, args: Json = {}) => {
    const r = await e.execute(name, args);
    assert.ok(r.ok, `${name}: ${r.error} ${r.hint ?? ""}`);
    return r.result as any;
  };
  const refuse = async (name: string, args: Json, words: RegExp) => {
    const r = await e.execute(name, args);
    assert.ok(!r.ok && words.test(`${r.error} ${r.hint ?? ""}`), JSON.stringify(r));
  };
  return { e, run, refuse, ready: files ? run("design_set", { files }) : Promise.resolve() };
};
const post = { kind: "box", name: "post", x: 60, y: 0, width: 20, depth: 20, height: 20, elevation: 0 };
/** An arm that turns about the origin, 40 mm out, beside a post standing at x = 60. */
const swinging = (checks: string[], limit: [number, number] = [-90, 90]) => ({
  "design.json": { format: "autora-3d/1", title: "Swing", assembly: "main.asm.json" },
  "main.asm.json": { use: [{ name: "arm", part: "parts/arm.json" }, { name: "post", part: "parts/post.json" }], joints: [{ name: "swing", kind: "revolute", a: "ground", b: "arm", point: [0, 0, 0], axis: [0, 0, 1], limit }] },
  "parts/arm.json": { material: "PLA", shapes: [{ kind: "box", name: "bar", x: 0, y: 40, width: 150, depth: 8, height: 8, elevation: 0 }], checks },
  "parts/post.json": { material: "PLA", fixed: true, shapes: [post] },
});
const checked = async (files: Json) => {
  const m = start(files);
  await m.ready;
  const r = await m.run("design_run", { what: ["checks"] });
  return r.ran[0] as { pass: boolean; lines: string[] };
};

await test("the thinnest wall is measured through the part, not taken from its outside size", async () => {
  // A pipe 30 mm across with a 0.3 mm wall: its box is 30 x 30 x 40.
  const pipe = (check: string) => ({
    "main.asm.json": { use: [{ name: "pipe", part: "parts/pipe.json" }] },
    "parts/pipe.json": { shapes: [{ kind: "cylinder", name: "pipe", x: 0, y: 0, width: 30, height: 40 }], features: [{ tool: "shape_cut", args: { target: "@pipe", form: "circle", center: { x: 0, y: 0 }, radius: 14.7 } }], checks: [check] },
  });
  const thin = await checked(pipe("min_wall(2 mm)"));
  assert.equal(thin.pass, false, thin.lines.join());
  const mm = Number(/thinnest ([\d.]+) mm/.exec(thin.lines[0])?.[1]);
  assert.ok(Math.abs(mm - 0.3) < 0.05, thin.lines[0]);
  assert.equal((await checked(pipe("min_wall(0.2 mm)"))).pass, true);
  // Two plates one on the other are one wall.
  const stack = await checked({
    "main.asm.json": { use: [{ name: "stack", part: "parts/stack.json" }] },
    "parts/stack.json": { shapes: [0, 2].map((elevation) => ({ kind: "box", name: `plate${elevation}`, x: 0, y: 0, width: 50, depth: 50, height: 2, elevation })), checks: ["min_wall(3 mm)"] },
  });
  assert.equal(stack.pass, true, stack.lines.join());
});

await test("a sweep moves the joint through its whole range and says where it hits", async () => {
  const hits = await checked(swinging(["no_collisions(sweep: [post])"]));
  assert.equal(hits.pass, false);
  assert.match(hits.lines[0], /post runs .* with swing at -\d/);
  const clear = await checked(swinging(["no_collisions(sweep: [post])"], [-5, 5]));
  assert.equal(clear.pass, true, clear.lines.join());
  assert.match(clear.lines[0], /swing from -5° to 5°/);
});

await test("a check that cannot be worked out fails and says why", async () => {
  const r = await checked(swinging(["no_collisions(sweep: [nobody])", "no_collisions(sweep: [])", "min_wall", "wobble(3)", "fits(2 in, 40 mm)"]));
  assert.equal(r.pass, false);
  assert.equal(r.lines.length, 5);
  for (const line of r.lines) assert.match(line, /^FAIL .*could not be checked/);
  assert.match(r.lines[0], /no part "nobody".*arm, post/);
});

await test("a linkage is swept with everything linked to it going along", async () => {
  const root = path.join(import.meta.dirname, "..", "autora-3d", "examples", "linkage");
  const files: Record<string, string> = {};
  for (const f of ["design.json", "main.asm.json", "lever.test.json", "try_it.tab.json", ...fs.readdirSync(path.join(root, "parts")).map((x) => `parts/${x}`)]) files[f] = fs.readFileSync(path.join(root, f), "utf8");
  const lever = JSON.parse(files["parts/lever.json"]);
  lever.checks = ["no_collisions(sweep: [crank])"];
  files["parts/lever.json"] = JSON.stringify(lever);
  const m = start(files);
  await m.ready;
  const checks = (await m.run("design_run", { what: ["checks"] })).ran[0];
  const line = checks.lines.find((l: string) => l.includes("no_collisions"));
  assert.match(line, /^PASS.*pedal from -\d+.* to 2\d\d/, line);
  const rest = await m.run("design_run", { what: ["tests", "scenes"] });
  assert.equal(rest.passed, "2 of 2", JSON.stringify(rest));
});

await test("a stress test on a material with no known strength never passes", async () => {
  const files = (material: string) => ({
    "main.asm.json": { use: [{ name: "bar", part: "parts/bar.json" }] },
    "parts/bar.json": { material, shapes: [{ kind: "box", name: "bar", x: 0, y: 0, width: 100, depth: 20, height: 10 }] },
    "bar.test.json": { title: "Hand", body: "bar", clamps: [{ faces: [[[-50, -10, 0], [-50, 10, 10]]] }], forces: [{ name: "Hand", faces: [[[50, 0, 10]]], force: [0, 0, -5] }] },
  });
  const ran = async (material: string) => { const m = start(files(material)); await m.ready; return (await m.run("design_run", { what: ["tests"] })).ran[0]; };
  assert.equal((await ran("PLA")).pass, true);
  const odd = await ran("Unobtainium");
  assert.equal(odd.pass, false);
  assert.match(odd.lines.join("\n"), /CANNOT SAY.*Unobtainium/);
});

await test("a model that was only modelled has files, versions and comments too, and keeps its shapes", async () => {
  const { e, run, refuse } = start();
  await refuse("design_get", {}, /nothing in the model/);
  const { id: base } = await run("shape_add", { kind: "box", name: "Base", x: 0, y: 0, width: 80, depth: 60, height: 10 });
  const { id: lid } = await run("shape_add", { kind: "box", name: "Lid", x: 0, y: 0, width: 80, depth: 60, height: 5, elevation: 10 });
  await run("joint_set", { a: lid, b: base, kind: "hinge", at: { x: 0, y: 30, z: 10 }, axis: { x: 1, y: 0, z: 0 }, min: 0, max: 90 });
  const before = JSON.stringify([e.getDoc().bodies, e.getDoc().joints]);
  await run("design_versions", { do: "save", name: "First", note: "the plain box" });
  assert.deepEqual((await run("design_versions", { do: "list" })).versions.map((v: Json) => [v.parts, v.shapes, v.joints]), [[2, 2, 1]]);
  const left = await run("design_comments", { do: "add", text: "Round this corner", at: [40, 30, 15], part: "Lid" });
  assert.equal(JSON.stringify([e.getDoc().bodies, e.getDoc().joints]), before, "the shapes are the ones it had");
  const got = await run("design_get");
  assert.deepEqual(got.parts.map((p: Json) => [p.name, p.shapes]), [["Base", [base]], ["Lid", [lid]]]);
  assert.equal(got.openComments, 1);

  // Changed by hand after the version was kept: the difference is told, and going back really goes back.
  await run("shape_set", { id: base, height: 25 });
  assert.match((await run("design_versions", { do: "compare", name: "First" })).differences.join("\n"), /extrusionHeight: 10 -> 25/);
  await run("design_versions", { do: "save", name: "Tall" });
  await run("design_versions", { do: "restore", name: "First" });
  assert.equal(e.getDoc().bodies.find((b: Json) => b.name === "Base").extrusionHeight, 10);
  await run("design_versions", { do: "restore", name: "Tall" });
  assert.equal(e.getDoc().bodies.find((b: Json) => b.name === "Base").extrusionHeight, 25, "what was changed by hand is in the version");
  await run("history_undo");
  assert.equal(e.getDoc().bodies.find((b: Json) => b.name === "Base").extrusionHeight, 10);

  await run("design_comments", { do: "resolve", id: left.comment.id, text: "3 mm radius" });
  assert.deepEqual((await run("design_comments", { do: "list" })).comments.map((c: Json) => [c.resolved, c.answer]), [[true, "3 mm radius"]]);
  await refuse("design_versions", { do: "restore", name: "Nope" }, /No version called "Nope".*Tall, First/);
});

await test("files that do not compile change nothing and say which one is wrong", async () => {
  const { e, run, refuse, ready } = start(swinging([]));
  await ready;
  const before = JSON.stringify(e.getDoc());
  await refuse("design_set", { files: { "parts/arm.json": { shapes: [{ kind: "blob" }] } } }, /parts\/arm\.json/);
  await refuse("design_set", { files: { "../evil.json": {} } }, /not a file name/);
  await refuse("design_get", { file: "parts/none.json" }, /No file.*parts\/arm\.json/);
  await refuse("batch", { commands: [{ tool: "design_run" }] }, /cannot be part of a batch/);
  assert.equal(JSON.stringify(e.getDoc()), before);
  assert.match((await run("design_get", { file: "parts/arm.json" })).text, /"width": 150/);
});

await test("a watch: thin parts keep their size, its gears clear each other all the way round, and it runs inside its case", async () => {
  const root = path.join(import.meta.dirname, "..", "autora-3d", "examples", "watch");
  const files: Record<string, string> = {};
  for (const f of ["design.json", "main.asm.json", "run.tab.json", ...fs.readdirSync(path.join(root, "parts")).map((x) => `parts/${x}`)]) files[f] = fs.readFileSync(path.join(root, f), "utf8");
  const m = start(files);
  await m.ready;
  const { ran } = await m.run("design_run", { what: ["checks", "scenes"] });
  assert.deepEqual(ran.map((r: Json) => r.pass), [true, true], ran.flatMap((r: Json) => r.lines).filter((l: string) => /FAIL/.test(l)).join("\n"));
  // The slowest wheel of the pair goes all the way round, not the quickest.
  assert.ok(ran[0].lines.some((l: string) => /third clears it, minute_turn from 0° to 360°/.test(l)), ran[0].lines[0]);

  // One gear half a tooth out is caught, though its teeth bite by less than a cubic millimetre.
  const third = JSON.parse(files["parts/third.json"]);
  const pinion = third.shapes.find((x: Json) => x.name === "third_pinion");
  const [c, n] = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)];
  pinion.draw.points = pinion.draw.points.map((p: Json) => ({ x: p.x * c - p.y * n, y: p.x * n + p.y * c }));
  const wrong = start({ ...files, "parts/third.json": JSON.stringify(third) });
  await wrong.ready;
  const lines = (await wrong.run("design_run", { what: ["checks"] })).ran[0].lines;
  assert.match(lines.join("\n"), /FAIL {2}centre: no_collisions\(sweep: \[third\]\)/);
});

await test("a size given as a number is kept to a hundredth of a millimetre, down to a tenth", async () => {
  const { e, run, refuse } = start();
  const { id } = await run("shape_add", { kind: "box", name: "Shim", x: 0, y: 0, width: 12.5, depth: 7.25, height: 0.2 });
  // Anything under a millimetre used to be drawn and weighed as a millimetre thick.
  const { volume } = await run("shape_measure", { id });
  assert.ok(Math.abs(volume - 12.5 * 7.25 * 0.2) < 0.1, `it weighs what it is: ${volume} mm³`);
  await run("shape_cut", { target: id, form: "circle", center: { x: 0, y: 0 }, radius: 0.4 });
  const box = () => { const b = e.getDoc().bodies[0]; const xs = b.points.map((p: Json) => p.x); return [Math.max(...xs) - Math.min(...xs), b.extrusionHeight]; };
  assert.deepEqual(box(), [12.5, 0.2]);
  await run("face_set", { id: e.getDoc().bodies[0].id, face: "top", value: 0.55 });
  assert.deepEqual(box(), [12.5, 0.55]);
  await refuse("shape_set", { id: e.getDoc().bodies[0].id, height: 0.05 }, /between 0\.1 and/);
});

await test("a picture shows what is behind glass", async () => {
  const seen = async (material?: string) => {
    const { run } = start();
    await run("shape_add", { kind: "box", name: "Red", x: 0, y: 0, width: 20, depth: 20, height: 5, color: "#ff0000" });
    await run("shape_add", { kind: "box", name: "Pane", x: 0, y: 0, width: 60, depth: 60, height: 2, elevation: 20, color: "#ffffff", ...(material ? { material } : {}) });
    const { data } = (await run("render", { width: 64, height: 64, views: ["top"] })).pictures[0];
    // Written with stored blocks: the pixels are in the file as they are. The middle one, after the headers and each row's filter byte.
    const at = 33 + 8 + 2 + 5 + 32 * (64 * 4 + 1) + 1 + 32 * 4;
    return [...Buffer.from(data, "base64").subarray(at, at + 3)];
  };
  const [r, g] = await seen("glass");
  assert.ok(r > g * 2, `red through the pane: ${r}, ${g}`);
  const [r2, g2] = await seen();
  assert.ok(Math.abs(r2 - g2) < 10, `and not through a plain one: ${r2}, ${g2}`);
});

await test("a drawing comes in as a part beside what is there", async () => {
  const { e, run, refuse } = start();
  await run("shape_add", { kind: "box", name: "Base", x: 0, y: 0, width: 80, depth: 60, height: 10 });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><rect x="0" y="0" width="40" height="20"/></svg>';
  const r = await run("design_drawing", { file: "plate.svg", text: svg, height: 4 });
  assert.equal(r.part, "plate");
  assert.equal(e.getDoc().bodies.length, 2);
  assert.ok(e.getDoc().bodies.some((b: Json) => b.extrusionHeight === 4));
  await refuse("design_drawing", { file: "a.dwg", text: "x" }, /only \.dxf and \.svg/);
  const ids = e.getDoc().bodies.map((b: Json) => b.id);
  assert.equal(new Set(ids).size, ids.length, "no two shapes share an id");
});

/** How much a drawing's part fills, and its box. */
const drawn = async (file: string, text: string) => {
  const { e, run } = start();
  const r = await run("design_drawing", { file, text, height: 5 });
  const box = e.getDoc().bodies.flatMap((b: Json) => b.points);
  const sizes = await Promise.all(e.getDoc().bodies.map((b: Json) => run("shape_measure", { id: b.id })));
  return { r, points: box as { x: number; y: number }[], volume: sizes.reduce((sum: number, s: Json) => sum + Object.entries(s).filter(([k]) => /^volume/i.test(k)).reduce((n, [, v]) => n + Number(v), 0), 0) as number };
};

await test("a drawing keeps its holes, its true size and its right way round", async () => {
  // 100 units across that are said to be 50 mm wide, with a hole, and an L so that a mirror picture would show.
  const plate = await drawn("p.svg", '<svg width="5cm" height="5cm" viewBox="0 0 100 100"><path d="M0 0 L100 0 L100 20 L20 20 L20 100 L0 100 Z"/><circle cx="10" cy="10" r="4"/></svg>');
  assert.ok(Math.abs(plate.volume - (50 * 10 + 10 * 40 - Math.PI * 4) * 5) < 5, `${plate.volume}`);
  const top = Math.max(...plate.points.map((p) => p.y));
  assert.ok(plate.points.some((p) => Math.abs(p.x - 50) < 0.01 && Math.abs(p.y - top) < 0.01), "the L's long foot is at the back, as it is at the top of the page");
  // A slot in inches: two lines and two half circles, drawn as separate things.
  const row = (...v: (string | number)[]) => v.join("\n");
  const dxf = row(0, "SECTION", 2, "HEADER", 9, "$INSUNITS", 70, 1, 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES",
    0, "LINE", 8, 0, 10, 0, 20, 0, 11, 2, 21, 0, 0, "ARC", 8, 0, 10, 2, 20, 0.5, 40, 0.5, 50, 270, 51, 90,
    0, "LINE", 8, 0, 10, 2, 20, 1, 11, 0, 21, 1, 0, "ARC", 8, 0, 10, 0, 20, 0.5, 40, 0.5, 50, 90, 51, 270, 0, "ENDSEC", 0, "EOF");
  const slot = await drawn("s.dxf", dxf);
  assert.ok(Math.abs(slot.volume - (2 + Math.PI / 4) * 25.4 ** 2 * 5) < 60, `${slot.volume}`);
  // The same slot in mm as one polyline: only its two round ends say a bulge.
  const line = await drawn("l.dxf", row(0, "SECTION", 2, "ENTITIES", 0, "LWPOLYLINE", 8, 0, 90, 4, 70, 1, 10, 0, 20, 0, 10, 20, 20, 0, 42, 1, 10, 20, 20, 10, 10, 0, 20, 10, 42, 1, 0, "ENDSEC", 0, "EOF"));
  assert.ok(Math.abs(line.volume - (200 + Math.PI * 25) * 5) < 15, `${line.volume}`);
});

await test("3MF: one named object for each part, its sides joined at shared corners", async () => {
  const { run, ready } = start(swinging([]));
  await ready;
  const r = await run("export", { format: "3mf" });
  assert.equal(r.filename, "craft3d.3mf");
  const text = Buffer.from(r.data, "base64").toString("latin1");
  assert.match(text, /^PK/);
  assert.match(text, /name="arm"/);
  assert.match(text, /name="post"/);
  assert.equal((text.match(/<vertex /g) ?? []).length, 16, "eight corners to a box");
});
console.log("design-3d ok");
