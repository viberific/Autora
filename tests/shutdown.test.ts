/**
 * Closing down (server/shutdown.ts `closeAll`, used by `shutdown` in server.ts).
 *
 * The server closed each live browser, then each preview, one after another, and only then wrote the last events to disk.
 * Docker kills a container 10 s after asking it to stop, so a few slow Chromium closes could cost the end of the event log
 * (docs/REVIEW-2026-12.md R1). Now the log is written first, everything closes at once, and the wait has a deadline.
 *
 *   npx tsx tests/shutdown.test.ts
 */
import assert from "node:assert/strict";
import { closeAll } from "../server/shutdown";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("closing down");

await test("everything closes at once, not one after another", async () => {
  const started = Date.now();
  const slow = () => new Promise<void>((done) => setTimeout(done, 200));
  await closeAll([slow, slow, slow], 5_000);
  assert.ok(Date.now() - started < 450, `three 200 ms closes took ${Date.now() - started} ms`);
});

await test("a close that never finishes is not waited for past the deadline", async () => {
  const started = Date.now();
  const result = await closeAll([() => new Promise<void>(() => undefined), async () => undefined], 150);
  assert.ok(Date.now() - started < 400, `waited ${Date.now() - started} ms`);
  assert.equal(result.pending, 1);
});

await test("a close that throws, at once or later, does not stop the others", async () => {
  let ran = 0;
  const result = await closeAll([
    () => { throw new Error("already gone"); },
    async () => { throw new Error("refused"); },
    async () => { ran += 1; },
  ], 1_000);
  assert.equal(ran, 1);
  assert.equal(result.failed, 2);
  assert.equal(result.pending, 0);
});

console.log(`shutdown: ${passed} passed`);
