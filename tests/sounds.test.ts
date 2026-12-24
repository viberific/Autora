/**
 * Sound effects for Video (server/sounds.ts): only the words leave this server, only sounds a video may use are offered, each with the
 * credit it asks for, and only the library's own files are fetched.
 *
 *   npx tsx tests/sounds.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-sounds-"));
process.env.AUTORA_STATE_DIR = home;
const { findSounds, soundFile } = await import("../server/sounds");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) { await fn(); passed += 1; console.log(`  ok  ${name}`); }

const id = (n: number) => `0f7c1b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(4000, 7)]);
const record = (n: number, more: Record<string, unknown> = {}) => ({ id: id(n), title: `Door bell ${n}.wav`, creator: "Jo", license: "cc0", license_version: "1.0", duration: 1500, url: `https://cdn.freesound.org/previews/${n}-hq.mp3`, ...more });
/** Openverse and Freesound, as far as this asks them. */
function library(results: unknown[], opts: { pages?: number; file?: Response } = {}) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = (async (url: string, init: { headers: Record<string, string> }) => {
    asked.push({ url, headers: init.headers });
    if (url.startsWith("https://api.openverse.org/v1/audio/?")) return Response.json({ page_count: opts.pages ?? 1, results });
    if (url.startsWith("https://api.openverse.org/")) return Response.json(results[0]);
    return opts.file ?? new Response(new Uint8Array(MP3));
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}

await test("a search sends the words alone, asks for what a video may use, and is not asked twice in a day", async () => {
  const lib = library([record(1), record(2, { license: "by", license_version: "4.0" }), record(3, { license: "by-nc" }), { ...record(4), id: "../../x" }], { pages: 2 });
  const found = await findSounds("  Door   BELL ", 1, lib.fetcher);
  assert.deepEqual(found, { more: true, sounds: [
    { id: id(1), name: "Door bell 1", by: "Jo", seconds: 1.5, credit: null },
    { id: id(2), name: "Door bell 2", by: "Jo", seconds: 1.5, credit: "“Door bell 2” by Jo (CC BY 4.0)" },
  ] });
  const url = new URL(lib.asked[0]!.url);
  assert.deepEqual(Object.fromEntries(url.searchParams), { q: "door bell", page: "1", page_size: "20", source: "freesound", license: "cc0,pdm,by" });
  assert.deepEqual(Object.keys(lib.asked[0]!.headers), ["User-Agent"]);
  await findSounds("door bell", 1, lib.fetcher);
  assert.equal(lib.asked.length, 1);
});

await test("a sound is fetched once and kept", async () => {
  const lib = library([record(1)]);
  assert.ok((await soundFile(id(1), lib.fetcher)).equals(MP3));
  assert.deepEqual(lib.asked.map((a) => a.url), ["https://cdn.freesound.org/previews/1-hq.mp3"]);
  const offline = (async () => { throw new Error("fetch failed"); }) as unknown as typeof fetch;
  assert.ok((await soundFile(id(1), offline)).equals(MP3));
});

await test("an address anywhere else, a file that is no sound, and an odd name are refused", async () => {
  for (const [n, url] of ["https://cdn.freesound.org.example.org/a.mp3", "http://cdn.freesound.org/a.mp3", "http://127.0.0.1:8787/api/settings", ""].entries()) {
    const lib = library([record(50 + n, { url })]);
    await assert.rejects(soundFile(id(50 + n), lib.fetcher), /cannot be fetched/);
    assert.equal(lib.asked.length, 1, "only the library was asked what it is");
  }
  await assert.rejects(soundFile(id(60), library([record(60)], { file: new Response("<!doctype html>".padEnd(3000)) }).fetcher), /cannot be fetched/);
  for (const odd of ["../settings", "", id(1).toUpperCase() + "x"]) await assert.rejects(soundFile(odd, library([]).fetcher), /no such sound/);
  assert.deepEqual(fs.readdirSync(path.join(home, "sounds")), [`${id(1)}.mp3`]);
});

await test("when the library takes no more searches, it says when it does again", async () => {
  const full = (async () => Response.json({ detail: "Request was throttled. Expected available in 35044 seconds." }, { status: 429 })) as unknown as typeof fetch;
  await assert.rejects(findSounds("rain", 1, full), /takes no more searches from here for now\. Try again in about 10 hours\./);
});

fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${passed} passed`);
