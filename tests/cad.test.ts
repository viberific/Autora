/**
 * Autora 3D: the agent's cad_* tools, the window's model on the server, and the routes between them.
 *
 * Needs the modeller built (`npm --prefix autora-3d run build`, which `npm run build` does): the engine is
 * loaded from dist/autora-3d-engine/ the way the server loads it.
 *
 *   npx tsx tests/cad.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-cad-"));
process.env.AUTORA_STATE_DIR = dir;

const express = (await import("express")).default;
const cad = await import("../server/caddesk");
const { cadSPECS } = await import("../server/specs/cad");
const { windowOff, toolSettings } = await import("../server/tools");
const { loadedFamilies, withoutUnloaded } = await import("../server/toolload");
const { getArtifact } = await import("../server/artifacts");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

if (!cad.cadAvailable()) {
  console.log("  skip  the modeller is not built (npm --prefix autora-3d run build)");
  process.exit(0);
}

// ------------------------------------------------------------------ specs --

await test("every spec is a cad_ tool with a description and an object schema", () => {
  assert.ok(cadSPECS.length >= 40);
  for (const s of cadSPECS) {
    assert.match(s.name, /^cad_[a-z_]+$/);
    assert.ok(s.description.length > 8, s.name);
    assert.equal(s.parameters.type, "object", s.name);
  }
  assert.equal(new Set(cadSPECS.map((s) => s.name)).size, cadSPECS.length);
});

await test("the tools describe each other by the names the agent knows", () => {
  const all = JSON.stringify(cadSPECS);
  assert.ok(!/(?<![\w])scene_get/.test(all), "a bare scene_get is left in a description");
  assert.ok(all.includes("cad_scene_get"));
});

await test("the tools are in a family of their own, brought in by the person's words or by use", () => {
  // cad_sculpt_figure is in the generate3d set, which only an outright ask brings in (tests/sight-3d.test.ts).
  const specs = cadSPECS.filter((s) => s.name !== "cad_sculpt_figure").map((s) => ({ name: s.name }));
  const none = loadedFamilies({ events: [], said: "what's the weather", lazy: true });
  assert.equal(withoutUnloaded(specs, none).length, 0);
  for (const said of ["model a phone stand for 3D printing", "open Autora 3D", "bevel the top edges", "export an STL"]) {
    assert.equal(withoutUnloaded(specs, loadedFamilies({ events: [], said, lazy: true })).length, specs.length, said);
  }
  const used = loadedFamilies({ events: [{ kind: "tool.call", payload: { name: "cad_shape_add" } }], lazy: true });
  assert.equal(withoutUnloaded(specs, used).length, specs.length);
});

await test("the Tools page switch turns them off", () => {
  assert.equal(windowOff("cad_scene_get"), false);
  assert.equal(windowOff("cad_scene_get", { ...toolSettings(), cad: { enabled: false } }), true);
  assert.equal(windowOff("pdf_read", { ...toolSettings(), cad: { enabled: false } }), false);
});

// ------------------------------------------------------------------ tools --

const S = "cadtest1";
const shown: Array<{ id: string; name: string; mime: string; size: number }> = [];
const run = (name: string, args: Record<string, any> = {}) => cad.runCadTool(S, name, args, { showFile: (f) => shown.push(f) });
const states: unknown[] = [];
cad.onCadChange((id) => { if (id === S) states.push(cad.cadState(S)); });

await test("a tool call opens the window and changes the model", async () => {
  assert.equal(cad.cadState(S).open, false);
  const out = await run("cad_shape_add", { kind: "box", width: 80, depth: 40, height: 30, name: "Base" });
  assert.ok(out.ok, out.summary);
  const state = cad.cadState(S);
  assert.equal(state.open, true);
  assert.equal(state.shapes, 1);
  assert.equal(state.by, "agent");
  assert.ok((state.rev ?? 0) > 0);
  assert.ok(states.length > 0, "the page is told");
});

await test("what comes back is the engine's answer, named as the agent knows it", async () => {
  const scene = JSON.parse((await run("cad_scene_get")).summary);
  assert.equal(scene.result.shapes.length, 1);
  assert.equal(scene.result.shapes[0].size.width, 80);
  const missing = await run("cad_shape_get", { id: "nope" });
  assert.equal(missing.ok, false);
  assert.match(missing.summary, /cad_scene_get|Shapes:/);
  assert.ok(!/(?<![\w])scene_get/.test(missing.summary), missing.summary);
});

await test("a batch takes tool names with or without the prefix, all or nothing", async () => {
  const out = await run("cad_batch", { commands: [
    { tool: "cad_shape_add", args: { kind: "cylinder", width: 20, height: 10, name: "Knob" } },
    { tool: "shape_add", args: { kind: "box", width: 10, depth: 10, height: 10, name: "Chip" } },
  ] });
  assert.ok(out.ok, out.summary);
  assert.equal(cad.cadState(S).shapes, 3);
  const bad = await run("cad_batch", { commands: [{ tool: "shape_add", args: { kind: "box" } }, { tool: "no_such_tool" }] });
  assert.equal(bad.ok, false);
  assert.equal(cad.cadState(S).shapes, 3, "nothing changed");
});

await test("the screen-only commands are not offered, and an unknown tool is refused", async () => {
  assert.ok(!cadSPECS.some((s) => s.name.startsWith("cad_ui_")));
  assert.equal((await run("cad_ui_screenshot")).ok, false);
  assert.equal((await run("cad_nonsense")).ok, false);
});

await test("an export is saved as an artifact, not returned in the conversation", async () => {
  const out = await run("cad_export", { format: "stl", name: "stand" });
  assert.ok(out.ok, out.summary);
  assert.match(out.summary, /stand\.stl/);
  assert.ok(out.summary.length < 400, "no file contents in the answer");
  assert.equal(shown.length, 1);
  const art = getArtifact(shown[0].id)!;
  assert.equal(art.name, "stand.stl");
  assert.equal(art.mime, "model/stl");
  assert.ok(art.size > 84 + 50 * 3, "a binary STL with triangles in it");
});

await test("the model can be measured: it is a real, watertight solid", async () => {
  const scene = JSON.parse((await run("cad_scene_get")).summary);
  const id = scene.result.shapes[0].id;
  const m = JSON.parse((await run("cad_shape_measure", { id })).summary);
  assert.equal(m.result.watertight, true);
  assert.ok(Math.abs(m.result.volume - 80 * 40 * 30) < 1, `volume ${m.result.volume}`);
});

// ----------------------------------------------------------------- routes --

const app = express();
cad.cadRoutes(app, {
  exists: (id) => id === S || id === "cadtest2" || id === "cadtest3" || id === "cadtest4",
  incognito: (id) => id === "cadtest2",
  off: () => false,
});
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const call = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

await test("the window reads the model the agent made", async () => {
  const r = await call("GET", `/api/cad/${S}/doc`);
  assert.equal(r.status, 200);
  assert.equal(r.body.doc.bodies.length, 3);
  assert.equal(r.body.rev, cad.cadState(S).rev);
});

await test("a change made in the window is the agent's to see, and is marked as the person's", async () => {
  const { body } = await call("GET", `/api/cad/${S}/doc`);
  const doc = body.doc;
  doc.bodies = doc.bodies.filter((b: any) => b.name !== "Chip");
  const put = await call("PUT", `/api/cad/${S}/doc`, { doc });
  assert.equal(put.status, 200);
  assert.equal(cad.cadState(S).by, "person");
  assert.equal(cad.cadState(S).shapes, 2);
  const scene = JSON.parse((await run("cad_scene_get")).summary);
  assert.deepEqual(scene.result.shapes.map((s: any) => s.name).sort(), ["Base", "Knob"]);
  assert.equal(cad.cadState(S).by, "agent", "and the agent's next change is the agent's again");
});

await test("Save keeps the model in Artifacts as a GLB, and the next Save replaces that copy", async () => {
  const { getArtifact, listArtifacts } = await import("../server/artifacts");
  const before = cad.cadState(S).rev;
  const first = await call("POST", `/api/cad/${S}/keep`);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.match(first.body.name, /\.glb$/);
  const art = getArtifact(first.body.artifact)!;
  assert.equal(art.origin, "user");
  assert.equal(art.session, S);
  assert.equal(art.mime, "model/gltf-binary");
  const again = await call("POST", `/api/cad/${S}/keep`);
  assert.equal(again.body.artifact, first.body.artifact);
  assert.equal(listArtifacts().filter((a) => a.name === first.body.name).length, 1);
  assert.equal(cad.cadState(S).rev, before, "saving changed nothing in the model");
});

await test("a model that is not one is refused and nothing changes", async () => {
  const before = cad.cadState(S).rev;
  assert.equal((await call("PUT", `/api/cad/${S}/doc`, { doc: { nope: 1 } })).status, 400);
  assert.equal((await call("PUT", `/api/cad/${S}/doc`, {})).status, 400);
  assert.equal(cad.cadState(S).rev, before);
});

await test("what the person picks in the window is told to the agent on its next turn, and nothing in the model changes (AG-2)", async () => {
  assert.equal((await call("POST", `/api/cad/${S}/open`)).status, 200);
  const before = cad.cadState(S).rev;
  assert.equal((await call("POST", `/api/cad/${S}/pick`, { text: "the shape Knob (b2)" })).status, 200);
  assert.match(cad.cadPickNote(S) ?? "", /picked in the 3D window: the shape Knob \(b2\)/);
  assert.equal(cad.cadState(S).rev, before, "a pick is not a change");
  await call("POST", `/api/cad/${S}/pick`, { text: "" });
  assert.equal(cad.cadPickNote(S), null, "nothing picked, nothing said");
});

await test("an unknown chat is refused", async () => {
  assert.equal((await call("GET", "/api/cad/nobody")).status, 404);
  assert.equal((await call("GET", "/api/cad/..%2Fx/doc")).status, 404);
});

await test("opening it from the toolbox gives a block to hold; an incognito chat gets none", async () => {
  const id = "cadtest2";
  const r = await call("POST", `/api/cad/${id}/open`);
  assert.equal(r.status, 409);
  assert.equal(cad.cadState(id).open, false);
});

await test("opened from the toolbox it starts with a block to hold, and an empty model is not overwritten again", async () => {
  const r = await call("POST", "/api/cad/cadtest3/open");
  assert.equal(r.status, 200);
  assert.equal(r.body.open, true);
  assert.equal(r.body.shapes, 1);
  const again = await call("POST", "/api/cad/cadtest3/open");
  assert.equal(again.body.shapes, 1);
  cad.dropCad("cadtest3");
});

await test("putting it away closes the window and keeps the model", async () => {
  const r = await call("POST", `/api/cad/${S}/close`);
  assert.equal(r.body.open, false);
  assert.equal(cad.cadState(S).open, false);
  assert.equal(JSON.parse((await run("cad_scene_get")).summary).result.shapes.length, 2);
  assert.equal(cad.cadState(S).open, true, "and the next tool call opens it again");
});

await test("a move or a turn that goes nowhere is not a change, and a repeat travels with its shape whole", async () => {
  const T = "cadtest2";
  const go = (name: string, args: Record<string, any> = {}) => cad.runCadTool(T, name, args, { showFile: () => undefined });
  const added = JSON.parse((await go("cad_shape_add", { kind: "cylinder", width: 8, height: 4, name: "Pin", x: 29.5, y: 0 })).summary);
  const id = added.result.id;
  assert.ok((await go("cad_repeat_set", { id, kind: "around", count: 8, center: { x: 0, y: 0 } })).ok);
  const rev = cad.cadState(T).rev;
  assert.ok((await go("cad_shape_move", { ids: [id], by: { x: 0, y: 0, z: 0 } })).ok);
  assert.ok((await go("cad_shape_turn", { ids: [id], degrees: 0 })).ok);
  assert.equal(cad.cadState(T).rev, rev, "nothing moved, so the revision did not either");
  assert.ok((await go("cad_shape_move", { ids: [id], by: { x: 10, y: 0, z: 0 } })).ok);
  const links = JSON.parse((await go("cad_doc_get")).summary).result.repeats;
  const link = links[0];
  assert.equal(Math.round(Math.hypot(link.start.x - link.end.x, link.start.y - link.end.y) * 10) / 10, 29.5, "the ring keeps its radius");
  cad.dropCad(T);
});

await test("a hinge the agent makes is in the window's model and comes back from it, and a try changes nothing", async () => {
  const T = "cadtest3";
  const go = async (name: string, args: Record<string, any> = {}) => {
    const r = await cad.runCadTool(T, name, args, { showFile: () => undefined });
    assert.ok(r.ok, r.summary);
    return JSON.parse(r.summary).result;
  };
  const box = (await go("cad_shape_add", { kind: "box", x: 0, y: 0, width: 100, depth: 80, height: 40, name: "Box" })).id;
  const lid = (await go("cad_shape_add", { kind: "box", x: 0, y: 0, width: 100, depth: 80, height: 4, elevation: 40, name: "Lid" })).id;
  await go("cad_joint_set", { kind: "hinge", a: lid, b: box, min: 0, max: 95 });
  await go("cad_physics_set", { ids: [box], madeOf: "oak", fixed: true });
  const { body } = await call("GET", `/api/cad/${T}/doc`);
  assert.equal(body.doc.joints.length, 1);
  assert.equal((await call("PUT", `/api/cad/${T}/doc`, { doc: body.doc })).status, 200);
  const rev = cad.cadState(T).rev;
  const tried = await go("cad_physics_try", { seconds: 1, expect: [{ what: "stands", shape: box }, { what: "stays", shape: lid }] });
  assert.equal(tried.passed, "2 of 2", JSON.stringify(tried));
  const held = await go("cad_physics_load", { ids: [box], kg: 5 });
  assert.equal(held.holds, true, JSON.stringify(held));
  assert.equal(cad.cadState(T).rev, rev, "neither a try nor a strength test is a change");
  const now = await go("cad_physics_get");
  assert.equal(now.joints.length, 1, "and the hinge came back with the window's model");
  cad.dropCad(T);
});

await test("a model's files, notes, drawings and 3MF go through the same way in", async () => {
  const T = "cadtest4";
  const shownHere: any[] = [];
  const go = async (name: string, args: Record<string, any> = {}, ok = true) => {
    const r = await cad.runCadTool(T, name, args, { showFile: (f) => shownHere.push(f), cwd: dir });
    assert.equal(r.ok, ok, r.summary);
    return ok && r.summary.startsWith("{") ? JSON.parse(r.summary).result : r.summary;
  };
  fs.writeFileSync(path.join(dir, "plate.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>');
  await go("cad_shape_add", { kind: "box", x: 0, y: 0, width: 50, depth: 50, height: 10, name: "Base" });
  assert.equal((await go("cad_design_drawing", { file: "plate.svg", height: 3 })).part, "plate");
  await go("cad_design_comments", { do: "add", text: "Thicker here", at: [0, 0, 10] });
  const { body } = await call("GET", `/api/cad/${T}/doc`);
  assert.equal((await call("PUT", `/api/cad/${T}/doc`, { doc: body.doc })).status, 200);
  assert.equal((await go("cad_design_comments", { do: "list" })).comments[0].text, "Thicker here", "a note survives the window sending the model back");
  const rev = cad.cadState(T).rev;
  assert.equal((await go("cad_design_run", { what: ["build"] })).ran[0].what, "build");
  assert.equal(cad.cadState(T).rev, rev, "running something is not a change");
  await go("cad_export", { format: "3mf" });
  assert.ok(shownHere.some((f) => /\.3mf$/.test(f.name) && f.mime === "model/3mf"), JSON.stringify(shownHere));
  assert.match(await go("cad_design_drawing", { file: "none.svg" }, false), /none\.svg/);
  cad.dropCad(T);
});

await test("the model is kept on disk, and goes with the chat", async () => {
  await new Promise((r) => setTimeout(r, 900));
  const file = path.join(dir, `cad-${S}.json`);
  assert.ok(fs.existsSync(file), "saved");
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(saved.doc.bodies.length, 2);
  cad.dropCad(S);
  assert.ok(!fs.existsSync(file), "removed with the chat");
});

server.close();
console.log(`\n${passed} passed`);
process.exit(0);
