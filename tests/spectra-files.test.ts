/**
 * Files into and out of the PDF editor (server/spectra/handover.ts): a save dialog is answered with a place to write, what is written
 * there is kept in Artifacts, and what the person picks is put where the editor can read it.
 *
 *   npx tsx tests/spectra-files.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { unzipSync } from "fflate";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-spectra-files-"));
process.env.AUTORA_STATE_DIR = path.join(home, "state");
const { runCommand } = await import("../server/spectra/commands");
const { dropSpectra, spectraRoutes } = await import("../server/spectra");
const { saveArtifact } = await import("../server/artifacts");
type Ctx = Parameters<typeof runCommand>[0];

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (ok()) return;
  throw new Error(`timed out waiting for ${what}`);
}

/** A window onto a document of its own, in a folder of its own: what it hands back to the desk, and what it is told. */
function shown(first: string) {
  const root = path.join(home, "work", `d${(n += 1)}`), doc = path.join(root, "guide.pdf"), saved: string[] = [];
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(doc, first);
  let stale = false;
  const ctx = {
    session: `d${n}`, root, interactive: engine, health: engine, documentPath: () => doc, appVersion: () => "1", refreshDocument: async () => undefined, emit: () => undefined, keep: () => undefined,
    documentSaved: (file: string) => { saved.push(fs.readFileSync(file, "utf8")); }, superseded: () => stale, opened: () => { stale = false; },
  } as unknown as Ctx;
  return { root, doc, saved, moveOn: (to: string) => { fs.writeFileSync(doc, to); stale = true; }, run: (command: string, args: Record<string, unknown> = {}) => runCommand(ctx, command, args) as Promise<any> };
}

/** An engine that does what the test says with each request, a moment later. */
let act: (params: any) => void = () => undefined;
const engine = { requestWithId: (_m: string, params: any) => ({ id: 1, promise: sleep(20).then(() => { act(params); return { ok: true }; }) }), cancel: () => true };

let n = 0;
function context() {
  const root = path.join(home, "work", `s${(n += 1)}`);
  fs.mkdirSync(root, { recursive: true });
  const kept: { name: string; data: Buffer }[] = [], events: { event: string; payload: any }[] = [];
  const ctx = {
    session: `s${n}`, root, interactive: engine, health: engine, documentPath: () => null, appVersion: () => "1", refreshDocument: async () => undefined, documentSaved: () => undefined,
    emit: (event: string, payload: unknown) => { events.push({ event, payload }); }, keep: (name: string, data: Buffer) => { kept.push({ name, data }); },
  } as unknown as Ctx;
  return { root, ctx, kept, events, run: (command: string, args: Record<string, unknown> = {}) => runCommand(ctx, command, args) as Promise<any> };
}

await test("a change applied in the editor is in the document itself, so that opening the window again shows it", async () => {
  const { root, doc, saved, run } = shown("one");
  const working = await run("create_working_copy", { filePath: doc }), staged = path.join(root, ".spectra", "staged.pdf");
  fs.writeFileSync(staged, "one, stamped");
  assert.equal((await run("publish_page_commit", { id: "c1", entries: [{ workingPath: working, stagedPath: staged }] })).status, "committed");
  assert.deepEqual([fs.readFileSync(doc, "utf8"), saved], ["one, stamped", ["one, stamped"]]);
});

await test("the editor's working files: Spelling and a repair get a file, and only such a file can be deleted", async () => {
  const { root, doc, run } = shown("one");
  const a = await run("create_batch_scratch", { tag: "spelling" }), b = await run("create_batch_scratch", { tag: "../../x" });
  assert.ok(a.startsWith(path.join(root, ".spectra")) && b.startsWith(path.join(root, ".spectra")) && a !== b);
  fs.writeFileSync(a, "x");
  await run("delete_batch_scratch", { path: a });
  await run("delete_batch_scratch", { path: a });
  assert.equal(fs.existsSync(a), false);
  await assert.rejects(run("create_batch_scratch", { tag: "health-1" }), /background/);
  await assert.rejects(run("delete_batch_scratch", { path: doc }));
  assert.equal(fs.readFileSync(doc, "utf8"), "one");
  const dir = await run("portfolio_member_dir", { portfolioPath: doc });
  assert.ok(fs.statSync(dir).isDirectory() && dir.startsWith(root));
  assert.equal(await run("portfolio_member_dir", { portfolioPath: doc }), dir);
  const copy = await run("stage_send_copy", { path: doc, displayName: "To send.pdf" });
  assert.deepEqual([path.basename(copy), fs.readFileSync(copy, "utf8")], ["To send.pdf", "one"]);
  const listed = await run("list_pdfs_recursive", { root });
  assert.deepEqual(listed.skippedDirs, []);
  assert.ok(listed.files.some((f: { abs: string; rel: string }) => f.abs === doc && f.rel === "guide.pdf"));
  assert.deepEqual([await run("web_origins_for", { paths: [doc] }), await run("prune_batch_logs", {}), await run("request_quit")], [{}, 0, { proceed: false, sessionId: null }]);
});

await test("a window that has not yet opened the newer document cannot write its older one over it", async () => {
  const { doc, saved, run, moveOn } = shown("one");
  const working = await run("create_working_copy", { filePath: doc });
  moveOn("two, by the agent");
  await assert.rejects(run("save_as", { workingPath: working, destPath: doc }), /changed since/);
  await assert.rejects(run("write_file_binary", { filePath: doc, base64: Buffer.from("one, marked").toString("base64") }), /changed since/);
  assert.deepEqual([fs.readFileSync(doc, "utf8"), saved], ["two, by the agent", []]);
  await run("create_working_copy", { filePath: doc });
  await run("write_file_binary", { filePath: doc, base64: Buffer.from("two, marked").toString("base64") });
  assert.deepEqual([fs.readFileSync(doc, "utf8"), saved], ["two, marked", ["two, marked"]]);
});

await test("a save dialog gives a new place each time, under the name the editor suggests, that nothing else holds", async () => {
  const { root, run } = context();
  const one = await run("save_file_dialog", { defaultPath: "/anywhere/evening-compressed.pdf" }), two = await run("save_file_dialog", { defaultPath: "/anywhere/evening-compressed.pdf" });
  assert.equal(path.basename(one), "evening-compressed.pdf");
  assert.ok(one.startsWith(root + path.sep) && one !== two);
  assert.equal(await run("output_holder", { path: one }), null, "no other window has it open");
  assert.equal(path.basename(await run("save_image_file_dialog", { defaultName: "figure 1" })), "figure 1");
  assert.equal(path.basename(await run("save_form_data_file", { defaultName: "answers.fdf" })), "answers.fdf");
  assert.equal(path.basename(await run("save_report_file", { defaultName: "report.html" })), "report.html");
});

await test("what the editor writes there is kept in Artifacts, once", async () => {
  const { run, kept } = context();
  const to = await run("save_report_file", { defaultName: "report.html" });
  await run("write_report_file", { path: to, contents: "<h1>One</h1>" });
  await run("write_report_file", { path: to, contents: "<h1>Two</h1>" });
  await until("the report to be kept", () => kept.length > 0);
  await sleep(900);
  assert.deepEqual(kept.map((k) => [k.name, String(k.data)]), [["report.html", "<h1>Two</h1>"]]);
});

await test("what the engine makes there is kept when it has finished: one file as it is, several as a zip; nothing when it failed", async () => {
  const { run, ctx, kept, events } = context();
  const one = await run("save_file_dialog", { defaultPath: "smaller.pdf" });
  act = (p) => fs.writeFileSync(p.output, "%PDF-1.7 small");
  await runCommand(ctx, "send_to_engine", { request: { id: 7, method: "compress", params: { output: one } } });
  await until("the PDF to be kept", () => kept.length === 1);
  assert.deepEqual([kept[0]!.name, String(kept[0]!.data)], ["smaller.pdf", "%PDF-1.7 small"]);

  const folder = await run("pick_folder_dialog", { title: "Where to put the pages" });
  act = (p) => { for (const i of [1, 2]) fs.writeFileSync(path.join(p.outputDir, `page ${i}.png`), `picture ${i}`); };
  await runCommand(ctx, "send_to_engine", { request: { id: 8, method: "export_images", params: { outputDir: folder } } });
  await until("the pages to be kept", () => kept.length === 2);
  assert.match(kept[1]!.name, /\.zip$/);
  const inside = unzipSync(new Uint8Array(kept[1]!.data));
  assert.deepEqual(Object.keys(inside).sort(), ["page 1.png", "page 2.png"]);

  const bad = await run("save_file_dialog", { defaultPath: "never.pdf" });
  act = (p) => { fs.writeFileSync(p.output, "half"); throw Object.assign(new Error("Ghostscript is not here"), { code: -32001 }); };
  await runCommand(ctx, "send_to_engine", { request: { id: 9, method: "compress", params: { output: bad } } });
  await until("the refusal", () => events.some((e) => e.payload?.error));
  await sleep(900);
  assert.equal(kept.length, 2, "what a failed step left is not kept");
});

await test("the files a page asks for by path: looked for, renamed, removed, and never outside the window's own folder", async () => {
  const { root, run } = context();
  const at = path.join(root, "stamps", "a.txt");
  assert.equal(await run("path_exists", { path: at }), false);
  await run("make_dir", { path: path.dirname(at), recursive: true });
  await run("write_file_text", { path: at, text: "hello" });
  assert.equal(await run("path_exists", { path: at }), true);
  await run("rename_path", { from: at, to: path.join(root, "stamps", "b.txt") });
  assert.deepEqual(await run("read_dir", { path: path.dirname(at) }), [{ name: "b.txt", isDirectory: false }]);
  await run("remove_path", { path: path.dirname(at), recursive: true });
  assert.equal(await run("path_exists", { path: path.dirname(at) }), false);
  await assert.rejects(run("remove_path", { path: "/etc/hostname" }), /outside/);
  assert.equal(await run("path_exists", { path: "/etc/hostname" }), false, "what is outside is not told");
});

const app = express();
spectraRoutes(app, { exists: (id) => id === "chat", cwd: () => home, version: () => "1", document: async () => null, saved: () => undefined, push: () => undefined, keep: () => null });
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/spectra`;
const invoke = async (command: string, args: object = {}) => (await fetch(`${base}/invoke?session=chat`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ command, args }) })).json() as Promise<any>;

try {
  await test("the handwriting for a typed signature is read from the engine's own fonts, and nothing else beside them is", async () => {
  const { run } = context(), was = process.env.AUTORA_SPECTRA_HOME, bundle = path.join(home, "engine");
  fs.mkdirSync(path.join(bundle, "src", "engine"), { recursive: true });
  fs.writeFileSync(path.join(bundle, "src", "engine", "__main__.py"), "");
  fs.mkdirSync(path.join(bundle, "resources", "fonts"), { recursive: true });
  fs.writeFileSync(path.join(bundle, "resources", "fonts", "GreatVibes-Regular.ttf"), "a hand");
  process.env.AUTORA_SPECTRA_HOME = bundle;
  try {
    // As the editor asks: the folder it was given, and the face's name (renderer/lib/signature-fonts.ts).
    const dir = await run("get_edit_font_path"), read = (name: string) => run("read_file_binary", { filePath: `${dir}/${name}` });
    assert.equal(Buffer.from((await read("GreatVibes-Regular.ttf")).base64, "base64").toString(), "a hand");
    await assert.rejects(read("Sacramento-Regular.ttf"));
    await assert.rejects(read("../../../../etc/hostname"));
  } finally { if (was === undefined) delete process.env.AUTORA_SPECTRA_HOME; else process.env.AUTORA_SPECTRA_HOME = was; }
});

  await test("a folder the engine asks for and this machine has not is no words, never null, which it took for a folder called None", async () => {
  const { run } = context();
  assert.equal(await run("get_icc_path"), "");
  assert.equal(typeof await run("get_edit_font_path"), "string");
  assert.deepEqual(await run("icc_assent_state"), { portable: false, assent: "unrecorded", licensePath: "" }, "nobody has accepted the press profiles' licence");
});

await test("reading a scan's words, which the editor does on its own, waits in the other engine and never holds up a tool the person uses", async () => {
  const { ctx, events } = context(), asked: string[] = [];
  const named = (name: string, ms: number) => ({ requestWithId: (method: string) => { asked.push(`${name}: ${method}`); return { id: 1, promise: sleep(ms).then(() => ({ ok: true })) }; }, cancel: () => true });
  Object.assign(ctx, { interactive: named("tools", 10), health: named("background", 400) });
  await runCommand(ctx, "send_to_engine", { request: { id: 1, method: "recognize", params: {} } });
  await runCommand(ctx, "send_to_engine", { request: { id: 2, method: "compress", params: {} } });
  await until("both answers", () => events.length === 2);
  assert.deepEqual(asked, ["background: recognize", "tools: compress"]);
  assert.deepEqual(events.map((e) => [e.event, e.payload.id]), [["engine:response", 2], ["engine:response", 1]]);
});

await test("a picked file, from Artifacts or from the device, is put where the editor can read it, and goes nowhere else", async () => {
    const mine = await fetch(`${base}/pick?session=chat`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent("../clé.p12") }, body: "secret" });
    const { path: at } = await mine.json() as { path: string };
    assert.equal(mine.status, 200);
    assert.ok(at.startsWith(path.join(home, ".spectra", "chat") + path.sep) && path.basename(at) === "clé.p12", at);
    assert.equal(Buffer.from((await invoke("read_file_binary", { filePath: at })).result.base64, "base64").toString(), "secret");
    const art = saveArtifact({ origin: "user", name: "stamp.png", data: Buffer.from("png") });
    const from = await (await fetch(`${base}/pick?session=chat&artifact=${art.id}`, { method: "POST" })).json() as { path: string };
    assert.equal(fs.readFileSync(from.path, "utf8"), "png");
    assert.equal((await fetch(`${base}/pick?session=chat&artifact=file_0000000000000000`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${base}/pick?session=other`, { method: "POST", body: "x" })).status, 404);
  });

  await test("putting the window away takes what was picked with it, and forgetting the chat takes its whole folder", async () => {
    const own = path.join(home, ".spectra", "chat");
    dropSpectra("chat");
    assert.equal(fs.existsSync(path.join(own, "picked")), false);
    assert.equal(fs.existsSync(own), true);
    dropSpectra("chat", true);
    assert.equal(fs.existsSync(own), false);
  });
} finally {
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
