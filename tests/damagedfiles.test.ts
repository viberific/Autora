/**
 * What is kept on disk survives a damaged file and a full disk (docs/REVIEW-2027-01.md, J-B1 to J-B3): a file that cannot be
 * read is set aside before the next save replaces it, a write that failed is tried again, and the person is told.
 *
 *   npx tsx tests/damagedfiles.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-damaged-"));
process.env.AUTORA_STATE_DIR = home;
process.env.AUTORA_HOME = home;
const { stateDir } = await import("../server/state");
const { onFileTrouble, readJsonFile } = await import("../server/fsx");
const store = await import("../server/store");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const dir = stateDir();
assert.ok(dir.startsWith(home), `the test writes only in its own folder: ${dir}`);
const told: { kind: string; said: string }[] = [];
onFileTrouble((t) => told.push(t));
const aside = (name: string) => fs.readdirSync(dir).filter((f) => f.startsWith(`${name}.damaged-`));

await test("a damaged file is set aside before a save replaces it, once, and the person is told", () => {
  const whole = JSON.stringify({ books: ["Shed", "Garden"] });
  const cut = whole.slice(0, -6);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "notebooks.json"), cut);
  assert.equal(store.readDoc("notebooks"), null);
  assert.equal(store.readDoc("notebooks"), null);
  store.saveDoc("notebooks", () => ({ books: ["New"] }));
  store.flushStore();
  assert.deepEqual(store.readDoc("notebooks"), { books: ["New"] });
  const kept = aside("notebooks.json");
  assert.equal(kept.length, 1, "kept once, however often it is read");
  assert.equal(fs.readFileSync(path.join(dir, kept[0]!), "utf8"), cut);
  assert.equal(told.length, 1);
  assert.match(told[0]!.said, /notebooks\.json could not be read/);
});

await test("a file that is not there is not damaged", () => {
  assert.equal(readJsonFile(path.join(dir, "nothing.json")), undefined);
  assert.equal(told.length, 1);
});

await test("a chat whose meta.json is damaged is still listed, under its own name, with what was said in it", () => {
  store.saveMeta({ id: "s1", title: "Plans", createdAt: 5 });
  store.appendEvent("s1", { seq: 1, ts: 7, kind: "session.started", payload: { title: "Plans" } });
  store.appendEvent("s1", { seq: 2, ts: 8, kind: "turn.user", payload: { text: "a shed" } });
  store.flushStore();
  fs.writeFileSync(path.join(dir, "sessions/s1/meta.json"), "{\"id\":");
  const found = store.loadSessionIndex().find((m) => m.id === "s1");
  assert.equal(found?.title, "Plans");
  assert.equal(store.loadSessionEvents("s1").length, 2);
});

await test("an event or a document that could not be written is written when there is room again, and not twice", () => {
  const before = told.length;
  const log = path.join(dir, "sessions/s2/events.jsonl");
  const real = fs.writeFileSync;
  const full = Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  store.appendEvent("s2", { seq: 1, ts: 1, kind: "turn.user" });
  store.flushStore();
  // The disk takes the first bytes of what comes next, and then is full.
  (fs as { writeFileSync: unknown }).writeFileSync = (fd: number, data: string) => { fs.writeSync(fd, String(data).slice(0, 9)); throw full; };
  try {
    store.appendEvent("s2", { seq: 2, ts: 2, kind: "turn.agent.text" });
    store.saveDoc("tasks", () => ({ n: 1 }));
    store.saveMeta({ id: "s2", title: "Kept", createdAt: 1 });
    store.flushStore();
    store.flushStore();
  } finally {
    (fs as { writeFileSync: unknown }).writeFileSync = real;
  }
  assert.equal(fs.readFileSync(log, "utf8").split("\n").length, 2, "half a line is not left behind");
  assert.equal(told.length, before + 1, "said once");
  assert.match(told.at(-1)!.said, /disk is full/);
  store.flushStore();
  assert.deepEqual(store.loadSessionEvents<{ seq: number }>("s2").map((e) => e.seq), [1, 2]);
  assert.deepEqual(store.readDoc("tasks"), { n: 1 });
  assert.equal(store.loadSessionIndex().find((m) => m.id === "s2")?.title, "Kept");
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith(".tmp")), "no half-written file is left");
});

fs.rmSync(home, { recursive: true, force: true });
console.log(`${passed} passed`);
process.exit(0);
