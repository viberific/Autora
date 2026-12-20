/**
 * The Code page reads a project without holding the server (server/codepage.ts `tree`, `find`, `projects`).
 *
 * Listing a project walked up to 3,000 entries with a synchronous stat each, and "point at something" walked them again
 * and read up to 1,500 files whole, all on the event loop. On Umbrel the work folder is the host's own disk (/host), and
 * every chat waited while it ran (docs/REVIEW-2026-12.md R11).
 *
 *   npx tsx tests/codepage-async.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CodePage } from "../server/codepage";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "autora-codepage-async-"));
const site = path.join(root, "site");
for (let d = 0; d < 25; d += 1) {
  fs.mkdirSync(path.join(site, `part${d}`), { recursive: true });
  for (let f = 0; f < 50; f += 1) fs.writeFileSync(path.join(site, `part${d}`, `f${f}.js`), `export const v${f} = "${"x".repeat(2000)}";\n`);
}
fs.writeFileSync(path.join(site, "index.html"), `<main class="card"><button id="hello">Say hello</button></main>\n`);
const code = new CodePage(() => root, () => []);

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** How many times a 1 ms timer fired while `work` ran: none means the event loop was held the whole time. */
async function ticksDuring(work: () => Promise<unknown>): Promise<number> {
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  ticks = 0;
  await work();
  clearInterval(timer);
  return ticks;
}

console.log("the Code page does not hold the server");

await test("listing a project of 1,250 files lets the server go on", async () => {
  let files: { path: string }[] = [];
  const ticks = await ticksDuring(async () => { files = await code.tree("site"); });
  assert.equal(files.length, 1 + 25 + 25 * 50, "every folder and file is listed");
  assert.equal(files[0].path, "part0", "folders first, in name order, as before");
  assert.ok(ticks > 0, "the server went on while the folder was walked");
});

await test("finding a picked thing reads the files without holding the server", async () => {
  let found: { path: string }[] = [];
  const ticks = await ticksDuring(async () => { found = await code.find("site", { tag: "button", id: "hello", text: "Say hello" }); });
  assert.equal(found[0]?.path, "index.html");
  assert.ok(ticks > 0, "the server went on while 1,250 files were read");
});

await test("the projects are listed, newest first", async () => {
  const projects = await code.projects();
  assert.deepEqual(projects.map((p) => p.name), ["site"]);
  assert.equal(projects[0].kind, "web");
});

console.log(`codepage-async: ${passed} passed`);
