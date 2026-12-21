/**
 * The parse check after an edit does not stop the server while it runs (server/syntaxcheck.ts).
 *
 * The container's image has no TypeScript (it is a dev dependency, pruned), so there a .js file is checked by `node
 * --check` and a .py file by python3, each in a child process. Both ran with spawnSync and a 4 s limit, so every chat,
 * socket and request waited while the agent's edit was parsed, twice when the file had a "before"
 * (docs/REVIEW-2026-12.md R10). TypeScript is set aside here (`withoutOwnTypescript`), so the child-process paths are
 * the ones used, as in the container.
 *
 *   npx tsx tests/syntaxcheck-async.test.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { syntaxNote, syntaxProblems, withoutOwnTypescript } from "../server/syntaxcheck";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "autora-syntax-async-"));
withoutOwnTypescript();

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** How many times a 2 ms timer fired while `work` ran: none means the event loop was held the whole time. */
async function ticksDuring(work: () => Promise<unknown> | unknown): Promise<number> {
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 2);
  await new Promise((resolve) => setTimeout(resolve, 5));
  ticks = 0;
  await work();
  clearInterval(timer);
  return ticks;
}

console.log("the parse check does not hold the server");

await test("a .js file is checked by a child process the server does not wait on", async () => {
  const file = path.join(root, "a.js");
  let found: unknown;
  const ticks = await ticksDuring(async () => { found = await syntaxProblems(file, "const a = (1;\n"); });
  assert.ok(Array.isArray(found) && found.length === 1, `node --check found the slip: ${JSON.stringify(found)}`);
  assert.ok(ticks > 0, "the server went on while node --check ran");
});

const hasPython = spawnSync("python3", ["-c", "print(1)"]).status === 0;
await test("a .py file likewise, when python3 is here", async () => {
  if (!hasPython) { console.log("       (no python3: skipped)"); return; }
  const file = path.join(root, "b.py");
  let found: unknown;
  const ticks = await ticksDuring(async () => { found = await syntaxProblems(file, "def f(:\n  pass\n"); });
  assert.ok(Array.isArray(found) && found.length === 1, `python found the slip: ${JSON.stringify(found)}`);
  assert.ok(ticks > 0, "the server went on while python ran");
});

await test("the note still blames only a break the edit made", async () => {
  const file = path.join(root, "c.js");
  assert.match(await syntaxNote(file, "const a = 1;\n", "const a = (1;\n"), /no longer parses/);
  assert.equal(await syntaxNote(file, "const a = (1;\n", "const a = (2;\n"), "");
});

console.log(`syntaxcheck-async: ${passed} passed`);
