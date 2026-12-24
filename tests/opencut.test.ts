/**
 * The video window's server half (server/opencut.ts): what the editor keeps
 * (projects as JSON, media as bytes) and that no name can reach outside it; a
 * command reaches the window once, is answered once, and is sent again until a
 * window takes it; and the tools say what they did. No browser: the window is
 * played by the test, over the same routes.
 *
 *   npx tsx tests/opencut.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-opencut-"));
process.env.AUTORA_STATE_DIR = dir;

const { default: express } = await import("express");
const oc = await import("../server/opencut");
const { loadedFamilies } = await import("../server/toolload");
const { looksOnly } = await import("../server/modes");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const pushes: Record<string, any>[] = [];
const app = express();
app.use(express.json());
oc.opencutRoutes(app, { exists: (id) => id === "s1" || id === "s2", push: (_id, message) => { pushes.push(message); } });
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const kv = async (body: Record<string, unknown>) => {
  const res = await fetch(`${base}/api/opencut/kv`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as { value?: any; error?: { message: string } } };
};
const post = (url: string, body?: unknown) => fetch(`${base}${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

try {
  console.log("the store");
  await test("what the editor keeps comes back as it was, and lists and clears", async () => {
    const project = { id: "p1", metadata: { name: "One", duration: 5, updatedAt: "2026-01-02T00:00:00Z" } };
    assert.equal((await kv({ op: "set", ns: "video-editor-projects/projects", key: "p1", value: project })).status, 200);
    await kv({ op: "set", ns: "video-editor-projects/projects", key: "p2", value: { id: "p2", metadata: { name: "Two", updatedAt: "2026-03-01T00:00:00Z" } } });
    assert.deepEqual((await kv({ op: "get", ns: "video-editor-projects/projects", key: "p1" })).body.value, project);
    assert.equal((await kv({ op: "get", ns: "video-editor-projects/projects", key: "nope" })).body.value, null);
    assert.deepEqual(((await kv({ op: "list", ns: "video-editor-projects/projects" })).body.value as string[]).sort(), ["p1", "p2"]);
    assert.equal(((await kv({ op: "all", ns: "video-editor-projects/projects" })).body.value as unknown[]).length, 2);
    assert.deepEqual(oc.listProjects().map((p) => p.name), ["Two", "One"], "most recently touched first");
    await kv({ op: "remove", ns: "video-editor-projects/projects", key: "p2" });
    assert.deepEqual((await kv({ op: "list", ns: "video-editor-projects/projects" })).body.value, ["p1"]);
    await kv({ op: "clear", ns: "video-editor-projects/*" });
    assert.deepEqual(oc.listProjects(), [], "a whole database dropped at once");
  });

  await test("no name reaches outside the store", async () => {
    for (const key of ["../x", "..", ".hidden", "a/b", "", "x".repeat(300)]) {
      assert.equal((await kv({ op: "set", ns: "ok/ns", key, value: 1 })).status, 400, `key ${JSON.stringify(key)}`);
    }
    for (const ns of ["../escape", "a/../b", "/abs", "a//b", ""]) {
      assert.equal((await kv({ op: "list", ns })).status, 400, `ns ${JSON.stringify(ns)}`);
    }
    assert.ok(!fs.existsSync(path.join(dir, "escape")));
  });

  await test("media files go in as bytes and come out with what the browser knew of them", async () => {
    const bytes = Buffer.from([1, 2, 3, 4, 5, 250]);
    const q = new URLSearchParams({ ns: "files/media-files-p1", key: "m1", name: "clip.mp4", type: "video/mp4", modified: "1700000000000" });
    const put = await fetch(`${base}/api/opencut/file?${q}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: bytes });
    assert.equal(put.status, 200);
    const got = await fetch(`${base}/api/opencut/file?ns=files%2Fmedia-files-p1&key=m1`);
    assert.equal(got.status, 200);
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), bytes);
    assert.deepEqual(JSON.parse(decodeURIComponent(got.headers.get("x-opencut-meta") ?? "")), { name: "clip.mp4", type: "video/mp4", lastModified: 1700000000000 });
    assert.match(got.headers.get("content-security-policy") ?? "", /sandbox/, "never served as a page");
    assert.deepEqual((await kv({ op: "list", ns: "files/media-files-p1" })).body.value, ["m1"]);
    assert.equal((await fetch(`${base}/api/opencut/file?ns=files%2Fmedia-files-p1&key=gone`)).status, 404);
    assert.equal((await fetch(`${base}/api/opencut/file?ns=video-editor-projects%2Fprojects&key=p1`)).status, 400, "only the file namespaces are files");
    await kv({ op: "remove", ns: "files/media-files-p1", key: "m1" });
    assert.deepEqual((await kv({ op: "list", ns: "files/media-files-p1" })).body.value, []);
  });

  await test("a file that cannot be read fails that request, not the server", async () => {
    const q = new URLSearchParams({ ns: "files/media-files-p9", key: "m9", name: "x.mp4", type: "video/mp4" });
    assert.equal((await fetch(`${base}/api/opencut/file?${q}`, { method: "PUT", body: Buffer.from([1]) })).status, 200);
    // Found by the check, unreadable by the stream: an unhandled stream error used to exit the process.
    const bin = (fs.readdirSync(dir, { recursive: true }) as string[]).find((f) => f.endsWith("m9.bin"))!;
    fs.rmSync(path.join(dir, bin));
    fs.mkdirSync(path.join(dir, bin));
    await fetch(`${base}/api/opencut/file?ns=files%2Fmedia-files-p9&key=m9`).then((r) => r.arrayBuffer()).catch(() => undefined);
    assert.equal((await kv({ op: "list", ns: "files/media-files-p9" })).status, 200, "the server is still up");
  });

  console.log("commands");
  await test("a command waits for the editor, is sent, claimed once and answered", async () => {
    pushes.length = 0;
    const asked = oc.command("s1", "state", {}, 8_000);
    await sleep(300);
    assert.equal(pushes.length, 0, "nothing is sent to a frame that has not said it is up");
    assert.equal((await post("/api/opencut/ready?session=s1", { ready: true })).status, 200);
    await sleep(250);
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].type, "opencut.command");
    const id = pushes[0].id as string;
    const [a, b] = await Promise.all([post(`/api/opencut/claim?session=s1&id=${id}`), post(`/api/opencut/claim?session=s1&id=${id}`)]);
    const wins = [(await a.json()).won, (await b.json()).won].filter(Boolean).length;
    assert.equal(wins, 1, "two tabs, one does it");
    await post("/api/opencut/reply?session=s1", { id, ok: true, value: { hello: "there" } });
    assert.deepEqual(await asked, { hello: "there" });
  });

  await test("an unclaimed command is sent again, and one the editor refuses fails the call", async () => {
    pushes.length = 0;
    const asked = oc.command("s1", "split", { time: 1 }, 8_000).then(() => null, (e: Error) => e);
    await sleep(3_400);
    assert.ok(pushes.length >= 2, `sent again while nobody took it (${pushes.length})`);
    const id = pushes[0].id as string;
    await post(`/api/opencut/claim?session=s1&id=${id}`);
    await post("/api/opencut/reply?session=s1", { id, ok: false, value: { message: "time is outside that clip" } });
    assert.match(String(await asked), /time is outside that clip/);
    const settled = pushes.length;
    await sleep(1_800);
    assert.equal(pushes.length, settled, "and it stops once answered");
  });

  await test("a reply for another chat's command is ignored", async () => {
    pushes.length = 0;
    const asked = oc.command("s1", "play", {}, 3_000).then(() => null, (e: Error) => e);
    await sleep(200);
    const id = pushes[0].id as string;
    await post("/api/opencut/reply?session=nope", { id, ok: true, value: 1 });
    assert.match(String(await asked), /did not answer play/);
  });

  console.log("the window's state");
  await test("open, named by the project in it, and put away", async () => {
    const seen: string[] = [];
    oc.onOpencutChange((s) => seen.push(s));
    assert.deepEqual(oc.opencutState("s1"), { open: true, projectId: null, name: null, since: oc.opencutState("s1").since });
    await post("/api/opencut/state?session=s1", { projectId: "p9", name: "Holiday" });
    assert.equal(oc.opencutState("s1").name, "Holiday");
    assert.match(oc.videoBriefing("s1") ?? "", /Holiday/);
    await post("/api/opencut/close?session=s1");
    assert.equal(oc.opencutState("s1").open, false);
    assert.equal(oc.videoBriefing("s1"), null);
    assert.ok(seen.length >= 2);
    assert.equal((await post("/api/opencut/close?session=unknown")).status, 404);
  });

  console.log("the tools");
  const ctx = { session: "s1", cwd: dir, cancelled: () => false };
  // The window, played here: a project whose media and clips change with the commands it is sent.
  const media: { id: string; name: string; type: string; duration: number | null; width: null; height: null }[] = [];
  const clips: Record<string, unknown>[] = [];
  const did: string[] = [];
  const snap = () => ({ project: { id: "p1", name: "New project" }, canvas: { width: 1920, height: 1080 }, fps: 30, duration: clips.length * 4, playhead: 0, playing: false,
    tracks: [{ id: "t1", type: "video", name: "Main", clips: [...clips] }], media: [...media] });
  const answer = (name: string, args: Record<string, any>) => {
    did.push(name);
    if (name === "import_media") { const m = { id: `m${media.length + 1}`, name: args.name, type: "video", duration: 4, width: null, height: null }; media.push(m); return m; }
    if (name === "add_clip") clips.push({ id: `c${clips.length + 1}`, type: "video", name: media.find((m) => m.id === args.mediaId)?.name, mediaId: args.mediaId, start: 0, duration: 4, trimStart: 0, trimEnd: 0 });
    return snap();
  };
  pushes.length = 0;
  let at = 0;
  const playing = setInterval(() => {
    for (; at < pushes.length; at++) {
      const p = pushes[at];
      if (p.type !== "opencut.command") continue;
      void post(`/api/opencut/claim?session=s1&id=${p.id}`).then((r) => r.json()).then((won) => {
        if ((won as { won?: boolean }).won) return post("/api/opencut/reply?session=s1", { id: p.id, ok: true, value: answer(p.name, p.args) });
      });
    }
  }, 20);
  // The window was closed above. It is opened before it says it is ready, as a real one does: opening it forgets an earlier "ready".
  await post("/api/opencut/open?session=s1");
  await post("/api/opencut/ready?session=s1", { ready: true });
  await test("the agent is told what is wrong in words it can act on", async () => {
    assert.match((await oc.runVideoTool("video_edit", { action: "juggle" }, ctx)).summary, /action is one of/);
    assert.match((await oc.runVideoTool("video_style", { action: "effect_add" }, ctx)).summary, /Done|did not|editor/, "style actions are known");
    assert.match((await oc.runVideoTool("video_style", { action: "add_clip" }, ctx)).summary, /action is one of: effect_add/, "an action of another tool is not accepted");
    assert.match((await oc.runVideoTool("video_project", { action: "split" }, ctx)).summary, /action is one of: track_add/);
    assert.match((await oc.runVideoTool("video_ui", { action: "teleport" }, ctx)).summary, /action is one of: read, click/);
    assert.match((await oc.runVideoTool("video_import", { file: "no-such-file.mp4" }, ctx)).summary, /There is no file/);
    fs.writeFileSync(path.join(dir, "notes.txt"), "hello");
    assert.match((await oc.runVideoTool("video_import", { file: path.join(dir, "notes.txt") }, ctx)).summary, /not a video, audio or image/);
    const missing = await oc.runVideoTool("video_open", { project: "no such project" }, ctx);
    assert.equal(missing.ok, false);
    assert.match(missing.summary, /There is no video project/);
  });

  await test("a project the person holds is left alone, but can still be looked at", async () => {
    const held = { ...ctx, held: () => "The person has taken control of the video project, so this was not done." };
    const edit = await oc.runVideoTool("video_edit", { action: "seek", time: 1 }, held);
    assert.equal(edit.ok, false);
    assert.equal(edit.held, true);
  });

  await test("the tools are brought in by the person's words, and looking is allowed while planning", async () => {
    assert.ok(loadedFamilies({ events: [], said: "can you cut this footage into a short video?" , lazy: true}).has("video"));
    assert.ok(!loadedFamilies({ events: [], said: "what is the capital of France?" , lazy: true}).has("video"));
    assert.equal(looksOnly("video_look"), true);
    assert.equal(looksOnly("video_open", {}), true);
    assert.equal(looksOnly("video_open", { new: "x" }), false);
    assert.equal(looksOnly("video_edit", { action: "delete" }), false);
    assert.equal(looksOnly("video_export"), false);
    assert.equal(looksOnly("video_catalog"), true);
    assert.equal(looksOnly("video_frame"), true);
    assert.equal(looksOnly("video_ui", { action: "read" }), true);
    assert.equal(looksOnly("video_ui", { action: "click" }), false);
    assert.equal(looksOnly("video_style", { action: "effect_add" }), false);
    assert.equal(looksOnly("video_project", { action: "settings" }), false);
  });

  await test("a clip the person loads is on the timeline when nothing else is; beside other clips it waits in the media", async () => {
    did.length = 0;
    const file = path.join(dir, "beach.mp4");
    fs.writeFileSync(file, "not read here: the window is played");
    assert.deepEqual(await oc.loadClip("s1", file), { ok: true, name: "beach.mp4", placed: true });
    assert.deepEqual(clips.map((c) => [c.mediaId, c.name]), [["m1", "beach.mp4"]], `it is on the timeline (${did.join(", ")})`);
    assert.deepEqual(await oc.loadClip("s1", file), { ok: true, name: "beach.mp4", placed: false });
    assert.equal(clips.length, 1, "where it goes among other clips is the person's to say");
    assert.equal(media.length, 2);
    assert.ok(oc.videoLogOf("s1").every((c) => c.who === "person"), `it is the person's doing in the log: ${JSON.stringify(oc.videoLogOf("s1"))}`);
    const no = await oc.loadClip("s1", path.join(dir, "notes.txt"));
    assert.ok(!no.ok && /not a video, audio or image/.test(no.error), JSON.stringify(no));
  });

  console.log("what the person has picked");
  await test("the clips picked on the timeline are told to the agent, and cleared", async () => {
    await post("/api/opencut/open?session=s1");
    assert.doesNotMatch(oc.videoBriefing("s1") ?? "", /picked on the timeline/);
    await post("/api/opencut/pick?session=s1", { text: 'the clip: video "Beach"' });
    assert.match(oc.videoBriefing("s1") ?? "", /picked on the timeline: the clip: video "Beach"\./);
    await post("/api/opencut/pick?session=s1", { text: "" });
    assert.doesNotMatch(oc.videoBriefing("s1") ?? "", /picked on the timeline/);
  });

  console.log("which project a chat is on");
  const mine = async (session: string, page: string) => (await (await fetch(`${base}/api/opencut/kv?session=${session}`, { method: "POST", headers: { "Content-Type": "text/plain", "x-autora-page": page }, body: JSON.stringify({ op: "mine", ns: "video-editor-projects/projects" }) })).json() as { value: { id: string | null; wait: boolean } }).value;
  const PHONE = "phonephone", DESK = "deskdeskdesk";
  await test("a chat with no video yet gets one of its own, and only one with two pages open", async () => {
    await post("/api/opencut/open?session=s2&new=1");
    assert.deepEqual(await mine("s2", DESK), { id: null, wait: false }, "the first page makes it");
    assert.deepEqual(await mine("s2", PHONE), { id: null, wait: true }, "the other waits for that one");
    await post("/api/opencut/state?session=s2", { projectId: "p-two", name: "Untitled Project" });
    assert.deepEqual(await mine("s2", PHONE), { id: "p-two", wait: false });
    await post("/api/opencut/state?session=s2", { projectId: null, name: null });
    assert.deepEqual(await mine("s2", DESK), { id: "p-two", wait: false }, "an editor between two projects is still on the one it was");
  });
  await test("a step is told to the person in words, not by its action's name", async () => {
    const { stepDone } = await import("../server/text");
    assert.deepEqual(["scene_create", "add_clip", "add_effect_layer", "keyframe_set", "split", "toggle_visibility", "scene_view", "shape_get", "settings", "undo"].map(stepDone),
      ["scene created", "clip added", "effect layer added", "keyframe set", "split", "visibility switched", "scene view", "shape read", "settings", "taken back"]);
  });

  await test("a window put away is remembered with its project, and New starts afresh", async () => {
    await post("/api/opencut/close?session=s2");
    assert.equal(oc.opencutState("s2").open, false);
    const kept = JSON.parse(fs.readFileSync(path.join(dir, "opencut", "windows.json"), "utf8")) as Record<string, { open: boolean; projectId: string }>;
    assert.deepEqual([kept.s2?.open, kept.s2?.projectId], [false, "p-two"], "on disk too, for a server that starts again");
    await post("/api/opencut/open?session=s2");
    assert.equal(oc.opencutState("s2").projectId, "p-two");
    await post("/api/opencut/close?session=s2");
    await post("/api/opencut/open?session=s2&new=1");
    assert.equal(oc.opencutState("s2").projectId, null);
    oc.dropOpencut("s2");
  });

  clearInterval(playing);
  console.log(`\n${passed} passed`);
} finally {
  server.close();
  oc.dropOpencut("s1");
}
setTimeout(() => process.exit(0), 50);
