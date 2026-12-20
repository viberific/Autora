/**
 * A chat's events reach the thread in batches, a reconnect's backlog lands whole, and a hidden page gets them at once
 * (src/lib/eventBatch.ts).
 *
 *   npx tsx tests/eventbatch.test.ts
 */
import assert from "node:assert/strict";
import { eventBatcher, type BatchClock } from "../src/lib/eventBatch";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

/** A clock the test moves by hand: frames run on `paint()`, timers on `advance()`. */
function fakeClock() {
  let now = 1000;
  let id = 0;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: BatchClock = {
    now: () => now,
    frame: (run) => { frames.set(++id, run); return id; },
    cancelFrame: (k) => { frames.delete(k); },
    after: (ms, run) => { timers.set(++id, { at: now + ms, run }); return id; },
    cancelAfter: (k) => { timers.delete(k); },
  };
  const paint = () => { const due = [...frames.values()]; frames.clear(); for (const f of due) f(); };
  const advance = (ms: number) => {
    now += ms;
    for (const [k, t] of [...timers]) if (t.at <= now) { timers.delete(k); t.run(); }
  };
  return { clock, paint, advance, pending: () => frames.size + timers.size };
}

console.log("batches");

test("the backlog is held until the stream is live, then lands as one batch", () => {
  const { clock, pending } = fakeClock();
  const batches: number[][] = [];
  const b = eventBatcher<number>((batch) => batches.push(batch), clock);
  assert.equal(b.catchingUp, true);
  b.add([1, 2], false);
  b.add([3], false);
  assert.equal(batches.length, 0);
  assert.equal(pending(), 0, "nothing scheduled while catching up");
  b.live();
  assert.deepEqual(batches, [[1, 2, 3]]);
  assert.equal(b.catchingUp, false);
});

test("live events wait for a frame, and a burst inside the window is one batch", () => {
  const { clock, paint, advance } = fakeClock();
  const batches: number[][] = [];
  const b = eventBatcher<number>((batch) => batches.push(batch), clock, 66);
  b.live();
  advance(100);
  b.add([1], false);
  assert.equal(batches.length, 0, "not before the frame");
  paint();
  assert.deepEqual(batches, [[1]], "the first after a quiet spell shows on the next frame");
  b.add([2], false);
  b.add([3], false);
  paint();
  assert.equal(batches.length, 1, "inside the window: waits for the timer, not the next frame");
  advance(66);
  paint();
  assert.deepEqual(batches, [[1], [2, 3]]);
});

test("a hidden page gets events at once, and dispose drops a waiting batch", () => {
  const { clock, paint, pending } = fakeClock();
  const batches: number[][] = [];
  const b = eventBatcher<number>((batch) => batches.push(batch), clock);
  b.live();
  b.add([1], true);
  assert.deepEqual(batches, [[1]]);
  b.add([2], false);
  b.dispose();
  assert.equal(pending(), 0);
  paint();
  assert.equal(batches.length, 1);
});

test("a reconnect holds again until live", () => {
  const { clock } = fakeClock();
  const batches: number[][] = [];
  const b = eventBatcher<number>((batch) => batches.push(batch), clock);
  b.live();
  b.catchUp();
  b.add([7], false);
  assert.equal(batches.length, 0);
  b.live();
  b.live();
  assert.deepEqual(batches, [[7]]);
});

console.log(`\neventbatch: ${passed} passed`);
