/**
 * Autora 3D when things go wrong: odd arguments, damaged files, long work, a chat deleted in the middle.
 *
 * Needs the modeller built (`npm --prefix autora-3d run build`).
 *
 *   npx tsx tests/robust-3d.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-3d-robust-"));
process.env.AUTORA_STATE_DIR = dir;

const cad = await import("../server/caddesk");
const { listArtifacts, readArtifact } = await import("../server/artifacts");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const bundle = path.join(process.cwd(), "dist/autora-3d-engine/engine.mjs");
if (!cad.cadAvailable() || !fs.existsSync(bundle)) {
  console.log("  skip  the modeller is not built (npm --prefix autora-3d run build)");
  process.exit(0);
}
const core: any = await import(pathToFileURL(bundle).href);
await core.initManifold();

const run = async (e: any, name: string, args: unknown = {}) => {
  const r = await e.execute(name, args);
  assert.ok(r.ok, `${name}: ${r.error}`);
  return r;
};
const refused = async (e: any, name: string, args: unknown, why: RegExp) => {
  const before = e.getDoc();
  const r = await e.execute(name, args);
  assert.equal(r.ok, false, `${name} took ${JSON.stringify(args)}`);
  assert.match(r.error, why);
  assert.equal(e.getDoc(), before, "nothing changed");
};
/** The longest this thread was held up while `work` ran, ms. */
async function heldUp(work: () => Promise<unknown>): Promise<number> {
  let last = performance.now(), worst = 0;
  const t = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
  await work();
  await new Promise((r) => setTimeout(r, 15));
  clearInterval(t);
  return worst;
}

// -------------------------------------------------------------- what comes in --

await test("a wrong argument is refused in words, and nothing of it is kept", async () => {
  const e = new core.Engine();
  await run(e, "shape_add", { kind: "box" });
  await refused(e, "shape_set", { id: "body_1", outline: { points: true } }, /outline\.points must be a list, got true/);
  await refused(e, "shape_add", { kind: "box", name: { a: 1 } }, /name must be a text/);
  await refused(e, "edge_bevel", { id: "body_1", edges: [null], size: 2 }, /edges\[0\] must be an object, got null/);
  await refused(e, "shape_add", { kind: "box", width: 1e300 }, /nothing was changed/);
  await refused(e, "shape_turn", { ids: ["body_1"], degrees: Infinity }, /degrees must be a number/);
  await refused(e, "batch", { commands: [null] }, /commands\[0\]/);
});

await test("the same thing said another way is taken: a number as text, a list as text, one for a list, null for left out", async () => {
  const e = new core.Engine();
  await run(e, "shape_add", { kind: "box", width: "40", name: 7, color: null });
  assert.equal(e.getDoc().bodies[0].name, "7");
  await run(e, "shape_move", { ids: '["body_1"]', by: { x: 5 } });
  await run(e, "shape_move", { ids: "body_1", by: { x: 5 } });
  await run(e, "export", { format: "glb" });
});

await test("an outline whose sides cross is refused, not made into a solid with no inside", async () => {
  const bow = [{ x: 0, y: 0 }, { x: 40, y: 40 }, { x: 40, y: 0 }, { x: 0, y: 40 }];
  await refused(new core.Engine(), "shape_draw", { form: "polygon", points: bow }, /cross each other/);
});

await test("a ball is closed and the right size however big it is", async () => {
  for (const width of [2, 30, 60, 250, 1200]) {
    const e = new core.Engine();
    const id = (await run(e, "shape_add", { kind: "sphere", width })).shapes[0].id;
    const got = (await run(e, "shape_measure", { id })).result;
    assert.equal(got.watertight, true, `${width} mm`);
    assert.ok(Math.abs(got.volume / ((Math.PI / 6) * width ** 3) - 1) < 0.02, `${width} mm: ${got.volume}`);
  }
});

// -------------------------------------------------------------------- files --

const shape = { id: "a", name: "Good", points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], extrusionHeight: 5, color: "#ff0000", materialType: "matte", visible: true, createdAt: "" };

await test("a damaged file gives what can be drawn of it, and every tool works on that", async () => {
  const doc = core.parseDoc({
    bodies: [null, { id: "b", extrusionHeight: 4 }, { ...shape, name: ["x"], materialType: "cheese" }, shape, { ...shape, id: "m", mesh: { positions: "x" } }],
    groups: [null, { id: "g" }], repeats: [null, { linkId: "r" }], library: [null, { id: "l" }], rig: { bones: [null] }, joints: [null],
  });
  assert.equal(doc.bodies.length, 2);
  assert.equal(new Set(doc.bodies.map((b: any) => b.id)).size, 2, "each has an id of its own");
  const e = new core.Engine(doc);
  for (const [name, args] of [["scene_get", {}], ["scene_view", {}], ["export", { format: "glb" }], ["export", { format: "obj" }], ["render", { width: 64, height: 64 }]] as const) await run(e, name, args);
  assert.equal(core.parseDoc({ bodies: [{ id: "b" }], groups: [] }), null, "a file with nothing to draw is no model");
});

await test("a round shape and the skeleton bound to it are the same after the model is opened again", async () => {
  const e = new core.Engine();
  await run(e, "shape_add", { kind: "cylinder", width: 20, height: 60 });
  await run(e, "shape_turn", { ids: ["body_1"], degrees: 13 });
  await run(e, "rig_add", { template: "custom" });
  await run(e, "rig_bind");
  const kept = JSON.parse(JSON.stringify(e.toJSON()));
  const again = new core.Engine(core.parseDoc(kept));
  assert.deepEqual(JSON.parse(JSON.stringify(again.toJSON())), kept);
  await run(again, "export", { format: "glb", rig: true });
});

await test("a kept model that cannot be read whole is set aside in Artifacts before anything is saved over it", async () => {
  const session = "robust-damaged";
  const doc = { bodies: [shape, { id: "gone", name: "Lid" }], groups: [] };
  fs.writeFileSync(path.join(dir, `cad-${session}.json`), JSON.stringify({ doc, open: true, since: 1 }));
  const r = await cad.runCadTool(session, "cad_scene_get", {});
  assert.ok(r.ok, r.summary);
  const art = listArtifacts().find((a) => a.session === session);
  assert.ok(art, "the file as it was is in Artifacts");
  assert.deepEqual(JSON.parse(readArtifact(art.id)!.toString("utf8")), doc);
});

// ---------------------------------------------------------------- long work --

const wheel = { commands: Array.from({ length: 12 }, (_, i) => ({ tool: "cad_shape_add", args: { kind: "sphere", width: 50, x: i * 60 } })) };

await test("while the modeller works, the server goes on answering", async () => {
  const session = "robust-busy";
  await cad.runCadTool(session, "cad_scene_get", {});
  const from = performance.now();
  const held = await heldUp(async () => {
    const made = await cad.runCadTool(session, "cad_batch", wheel);
    assert.ok(made.ok, made.summary);
    const drawn = await cad.runCadTool(session, "cad_render", { views: ["front", "top"] });
    assert.ok(drawn.ok, drawn.summary);
  });
  const took = performance.now() - from;
  assert.ok(held < Math.max(250, took / 4), `held up for ${Math.round(held)} of ${Math.round(took)} ms`);
});

await test("calls made together are all kept, in order, and can be taken back", async () => {
  const session = "robust-together";
  const out = await Promise.all([10, 20, 30, 40].map((width, i) => cad.runCadTool(session, "cad_shape_add", { kind: "box", width, name: `Part ${i}` })));
  assert.ok(out.every((r) => r.ok), out.map((r) => r.summary).join("\n"));
  assert.deepEqual(cad.cadModel(session)!.bodies.map((b) => b.name), ["Part 0", "Part 1", "Part 2", "Part 3"]);
  await cad.runCadTool(session, "cad_history_undo", {});
  assert.equal(cad.cadModel(session)!.bodies.length, 3);
});

await test("the person's change while the agent's is being worked out is kept, and so is the agent's", async () => {
  const session = "robust-both";
  await cad.runCadTool(session, "cad_shape_add", { kind: "box", name: "Base" });
  const busy = cad.runCadTool(session, "cad_shape_add", { kind: "sphere", name: "Ball" });
  const id = cad.cadModel(session)!.bodies[0]!.id;
  const mine = await cad.cadPanel(session, "model.height", 77, id, "person");
  const theirs = await busy;
  assert.ok(mine.ok && theirs.ok, JSON.stringify([mine, theirs]));
  const now = cad.cadModel(session)!.bodies as unknown as Array<{ name: string; extrusionHeight: number }>;
  assert.deepEqual(now.map((b) => b.name), ["Base", "Ball"]);
  assert.equal(now[0]!.extrusionHeight, 77);
});

await test("Stop ends a call that is being worked out, the model is as it was, and the next one works", async () => {
  const session = "robust-stop";
  await cad.runCadTool(session, "cad_shape_add", { kind: "box" });
  const stop = new AbortController();
  const from = performance.now();
  setTimeout(() => stop.abort(), 150);
  const r = await cad.runCadTool(session, "cad_batch", { commands: Array.from({ length: 8 }, () => wheel.commands).flat() }, { signal: stop.signal });
  assert.equal(r.ok, false);
  assert.match(r.summary, /Stopped\. Nothing was changed/);
  assert.ok(performance.now() - from < 2000);
  assert.equal(cad.cadModel(session)!.bodies.length, 1);
  assert.ok((await cad.runCadTool(session, "cad_shape_add", { kind: "box" })).ok);
});

await test("a design that did not compile waits for the next try, on whichever thread that runs", async () => {
  const session = "robust-design";
  const bad = await cad.runCadTool(session, "cad_design_set", { files: { "design.json": "{ not json" } });
  assert.equal(bad.ok, false);
  const got = await cad.runCadTool(session, "cad_design_get", {});
  assert.match(got.summary, /"waiting":\["design\.json"\]/);
});

await test("a chat deleted while its model is being worked on leaves nothing behind", async () => {
  const session = "robust-gone";
  await cad.runCadTool(session, "cad_shape_add", { kind: "box" });
  const late = cad.runCadTool(session, "cad_shape_add", { kind: "sphere" });
  cad.dropCad(session);
  await late;
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(fs.existsSync(path.join(dir, `cad-${session}.json`)), false);
});

console.log(`\n${passed} passed`);
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
