/**
 * A file the agent or a window writes again keeps its id (server/artifacts.ts), so its address must not be kept as if it never changed:
 * a second Download used to hand back the browser's copy of the first one, and the Artifacts page kept the first picture of it.
 *
 *   npx tsx tests/artifact-fresh.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-fresh-"));
process.env.AUTORA_STATE_DIR = dir;

const { default: express } = await import("express");
const { saveArtifact } = await import("../server/artifacts");
const { artifactRoutes } = await import("../server/routes/artifacts");

const app = express();
artifactRoutes(app, { rawBody: express.raw({ type: () => true }), log: () => undefined });
const server = app.listen(0, "127.0.0.1");
await new Promise((ok) => server.once("listening", ok));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const write = (name: string, data: Buffer | string, mime?: string) => saveArtifact({ origin: "agent", name, data: Buffer.from(data as string), mime, session: "s" });
/** What a browser does with an answer it may keep: it asks again with the tag it was given, or not at all. */
async function twice(url: string, change: () => void) {
  const first = await fetch(url), tag = first.headers.get("etag"), keep = first.headers.get("cache-control") ?? "";
  const was = Buffer.from(await first.arrayBuffer());
  assert.ok(tag, "the answer has a tag to ask again with");
  assert.match(keep, /no-cache/, "a browser asks before it uses its copy");
  assert.doesNotMatch(keep, /immutable/);
  assert.equal((await fetch(url, { headers: { "If-None-Match": tag } })).status, 304, "unchanged: the copy is used, nothing is sent");
  change();
  const again = await fetch(url, { headers: { "If-None-Match": tag } });
  return { was, status: again.status, now: Buffer.from(await again.arrayBuffer()) };
}

await test("a file written again is the one that is handed out", async () => {
  const a = write("notes.txt", "The first words.");
  const got = await twice(`${base}/api/artifacts/${a.id}?download`, () => assert.equal(write("notes.txt", "The second one.!").id, a.id));
  assert.equal(String(got.was), "The first words.");
  assert.equal(got.status, 200);
  assert.equal(String(got.now), "The second one.!");
});

await test("so are the first lines its card shows", async () => {
  const a = write("plan.txt", "Before the change");
  const got = await twice(`${base}/api/artifacts/${a.id}/preview`, () => { write("plan.txt", "After the change."); });
  assert.match(String(got.was), /Before/);
  assert.match(String(got.now), /After/);
});

await test("a picture drawn of the file as it was is not shown for the file as it is", async () => {
  // The drawn picture is put on disk by hand: the test needs no browser to draw one.
  const a = write("lake.bin", "x", "application/octet-stream");
  const file = path.join(dir, "thumbs", `${a.id}.jpg`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "the first picture");
  const later = new Date(a.ts + 1000); fs.utimesSync(file, later, later);
  const url = `${base}/api/artifacts/${a.id}/thumb`;
  const first = await fetch(url);
  assert.equal(first.status, 200);
  assert.equal(await first.text(), "the first picture");
  await new Promise((r) => setTimeout(r, 1100));
  write("lake.bin", "y", "application/octet-stream");
  assert.equal((await fetch(url)).status, 404, "the old picture is gone, and this kind has no new one to draw");
});

await test("a part of a sound or a film can still be asked for", async () => {
  const a = write("tone.txt", "0123456789");
  const part = await fetch(`${base}/api/artifacts/${a.id}`, { headers: { Range: "bytes=2-4" } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "234");
});

await test("a file with no words in it has an empty preview, not an error (a new document filled the log with warnings)", async () => {
  const empty = write("blank.txt", "\n\n"), picture = write("dot.bin", Buffer.from([0, 1, 2]), "application/octet-stream");
  for (const a of [empty, picture]) {
    const res = await fetch(`${base}/api/artifacts/${a.id}/preview`);
    assert.equal(res.status, 200, a.name);
    assert.deepEqual(((await res.json()) as { lines: string[] }).lines, []);
    assert.equal(res.headers.get("cache-control"), "no-store", "asked again once there are words");
  }
  assert.equal((await fetch(`${base}/api/artifacts/file_nope/preview`)).status, 404, "a file that is not there is still an error");
});

server.close();
console.log(`\n${passed} passed`);
