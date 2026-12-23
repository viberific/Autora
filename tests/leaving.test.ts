/**
 * Leaving a chat (src/lib/leaving.ts): what its windows still hold is written first, and a window that fails or never answers does not
 * keep the person there.
 *
 *   npx tsx tests/leaving.test.ts
 */
import assert from "node:assert/strict";
import { beforeLeaving, leave } from "../src/lib/leaving";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await test("the chat is left once every window has written what it holds", async () => {
  const done: string[] = [];
  const off = [beforeLeaving(async () => { await sleep(40); done.push("letter"); }), beforeLeaving(async () => { done.push("sheet"); })];
  await leave();
  assert.deepEqual(done.sort(), ["letter", "sheet"]);
  off.forEach((f) => f());
});

await test("a window that is gone is not asked", async () => {
  let asked = 0;
  beforeLeaving(async () => { asked += 1; })();
  await leave();
  assert.equal(asked, 0);
});

await test("one that fails, or never answers, does not hold the person", async () => {
  const off = [beforeLeaving(() => Promise.reject(new Error("stopped"))), beforeLeaving(() => new Promise(() => undefined))];
  const from = Date.now();
  await leave(120);
  assert.ok(Date.now() - from < 1000);
  off.forEach((f) => f());
});

console.log(`\n${passed} passed`);
