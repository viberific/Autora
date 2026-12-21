/**
 * How long a turn waits before asking a busy model again (server/llm.ts `retryDelay`, `retryAfterOf`).
 *
 * It waited a fixed 1, 3, 8, 15, 25 s whatever the vendor said, so a 429 with `Retry-After: 40` was asked again twice in
 * the next four seconds, both refused and both counted against the limit, and several chats on one key retried in step
 * (docs/REVIEW-2026-12.md R7).
 *
 *   npx tsx tests/retrydelay.test.ts
 */
import assert from "node:assert/strict";
import { RETRY_AFTER_CAP_MS, retryAfterOf, retryDelay } from "../server/llm";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const middle = () => 0.5;

console.log("retry delay");

test("with nothing said, the table, unchanged at the middle of the spread", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((a) => retryDelay(a, null, middle)), [1000, 3000, 8000, 15000, 25000, 25000]);
});

test("spread by a fifth either way, so chats on one key do not retry in step", () => {
  assert.equal(retryDelay(1, null, () => 0), 2400);
  assert.equal(retryDelay(1, null, () => 0.999999), 3600);
});

test("a vendor's Retry-After is waited for when it is longer than the table", () => {
  assert.equal(retryDelay(0, 40_000, middle), 40_000);
  assert.equal(retryDelay(4, 2_000, middle), 25_000);
});

test("Retry-After in seconds or as a date, capped, and nothing for nonsense", () => {
  const headers = (v: string) => new Headers({ "retry-after": v });
  assert.equal(retryAfterOf(headers("7")), 7_000);
  assert.equal(retryAfterOf(headers("0.5")), 500);
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(retryAfterOf(headers("Sun, 20 Dec 2026 12:00:30 GMT"), now), 30_000);
  assert.equal(retryAfterOf(headers("3600")), RETRY_AFTER_CAP_MS);
  assert.equal(retryAfterOf(headers("soon")), null);
  assert.equal(retryAfterOf(headers("-5")), null);
  assert.equal(retryAfterOf(new Headers()), null);
});

console.log(`retrydelay: ${passed} passed`);
