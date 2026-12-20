/**
 * A chat's tallies in meta.json (server/store.ts): written every few seconds and on the way out, not on every batch of
 * events, and never trusted when they no longer describe the log beside them.
 *
 * Every 250 ms batch used to re-read, re-parse and re-write meta.json for each active chat, on the event loop
 * (docs/REVIEW-2026-12.md R8). The tallies carry the highest seq, which numbers the next event when a chat is loaded, so
 * writing them less often is only safe if a summary that fell behind (the process killed between the log and the summary)
 * is noticed: they record the log's size, and a log of another size is counted again.
 *
 *   npx tsx tests/sessioncounts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-counts-"));
process.env.AUTORA_STATE_DIR = dir;
const store = await import("../server/store");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}
const event = (seq: number, kind: string) => ({ seq, ts: 1_700_000_000 + seq, kind, actor: "agent", span: null, payload: {}, blob: null });
const metaOf = (id: string) => JSON.parse(fs.readFileSync(path.join(dir, "sessions", id, "meta.json"), "utf8"));
const logOf = (id: string) => path.join(dir, "sessions", id, "events.jsonl");

console.log("a chat's tallies");

store.saveSession({ id: "chat", title: "Chat", createdAt: 1_700_000_000, events: [event(1, "session.started")] });

await test("a batch of events written to the log does not rewrite meta.json", async () => {
  const before = fs.statSync(path.join(dir, "sessions", "chat", "meta.json")).mtimeMs;
  store.appendEvent("chat", event(2, "turn.user"));
  await new Promise((resolve) => setTimeout(resolve, 400)); // past the 250 ms batch
  assert.equal(fs.readFileSync(logOf("chat"), "utf8").trim().split("\n").length, 2, "the log was written");
  assert.equal(fs.statSync(path.join(dir, "sessions", "chat", "meta.json")).mtimeMs, before, "meta.json was not touched");
});

await test("the tallies are written on the way out, with the size of the log they describe", () => {
  store.flushStore();
  const { counts } = metaOf("chat");
  assert.equal(counts.seq, 2);
  assert.equal(counts.turns, 1);
  assert.equal(counts.bytes, fs.statSync(logOf("chat")).size);
});

await test("tallies that fell behind their log are counted again, so the next seq is not one already used", () => {
  // The process was killed after the log took two more events and before the tallies were written.
  fs.appendFileSync(logOf("chat"), `${JSON.stringify(event(3, "tool.call"))}\n${JSON.stringify(event(4, "tool.error"))}\n`);
  store.forgetCounts("chat"); // a new process: nothing in memory
  const counts = store.countsFor("chat");
  assert.equal(counts.seq, 4);
  assert.equal(counts.tools, 1);
  assert.equal(counts.errors, 1);
});

await test("tallies that match their log are taken as they are, without reading it", () => {
  store.flushStore();
  store.forgetCounts("chat");
  // Make the log unreadable as events without changing its size: a recount would now find nothing.
  const size = fs.statSync(logOf("chat")).size;
  fs.writeFileSync(logOf("chat"), "x".repeat(size));
  assert.equal(store.countsFor("chat").seq, 4);
});

console.log(`sessioncounts: ${passed} passed`);
