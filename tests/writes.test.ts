/**
 * Who makes the creative apps' choices (server/writes.ts; docs/PANACEA-SPEC.md, S-G1; answer 11): Music, Video, Images and
 * Games. While the person writes, the tools refuse the creative steps and leave the technical ones; the agent switches it with
 * `writes` on the app's edit tool, and the switch outlives the process.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-writes-test-"));
const { makersGate, writer, writersNote } = await import("../server/writes");

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); } catch (err) { failed++; console.log(`  FAIL  ${name}\n${err instanceof Error ? err.stack : err}`); }
}

await test("every app starts as Autora's to make, and nothing is refused", () => {
  assert.equal(writer("s1", "music"), "agent");
  assert.equal(writersNote("s1"), "");
  assert.equal(makersGate("s1", "studio_make", { kind: "melody" }), null);
  assert.equal(makersGate("s1", "office_edit", { writes: "person" }), null, "other tools pass through untouched");
});

await test("writes alone switches the app and answers; with a step it switches and the step goes on", () => {
  const out = makersGate("s1", "studio_song", { writes: "person" });
  assert.ok(out?.ok);
  assert.match(out!.summary, /song's creative choices/);
  assert.equal(writer("s1", "music"), "person");
  assert.match(writersNote("s1"), /creative choices in Music/);
  const args: Record<string, any> = { writes: "person", action: "seek", time: 2 };
  assert.equal(makersGate("s1", "video_edit", args), null);
  assert.deepEqual(args, { action: "seek", time: 2 }, "writes is taken out of what the tool gets");
  assert.equal(writer("s1", "video"), "person");
  assert.equal(makersGate("s1", "studio_notes", { writes: "agent" })?.ok, false, "only the app's edit tool switches it");
});

await test("while the person writes, creative steps are refused with the reason and technical ones run", () => {
  assert.match(makersGate("s1", "studio_make", { kind: "melody" })!.summary, /melody is the tune itself[\s\S]*You write/);
  assert.equal(makersGate("s1", "studio_make", { kind: "drums" }), null, "a beat is backing");
  assert.equal(makersGate("s1", "studio_notes", { action: "add", clip: "c1" })?.ok, false);
  assert.equal(makersGate("s1", "studio_notes", { action: "quantize", clip: "c1" }), null);
  assert.equal(makersGate("s1", "video_edit", { action: "trim", elementId: "e" })?.ok, false);
  assert.equal(makersGate("s1", "video_edit", { action: "set", elementId: "e", params: { content: "Hi" } })?.ok, false);
  assert.equal(makersGate("s1", "video_edit", { action: "add_effect_layer", effectType: "blur" }), null);
  makersGate("s1", "photo_edit", { writes: "person", commands: [] });
  assert.equal(makersGate("s1", "photo_edit", { commands: [{ id: "filter.blur.gaussianBlur" }] }), null);
  assert.equal(makersGate("s1", "photo_edit", { commands: [{ id: "filter.blur.gaussianBlur" }, { id: "tool.brush.paint" }] })?.ok, false);
  makersGate("s1", "game_edit", { writes: "person", ops: [] });
  assert.equal(makersGate("s1", "game_edit", { ops: [{ op: "insert", path: "layouts[Level1].instances", value: {} }] })?.ok, false);
  assert.equal(makersGate("s1", "game_edit", { ops: [{ op: "merge", path: "layouts[Level1].objects[Player].behaviors", value: {} }] }), null);
  assert.equal(makersGate("s2", "studio_make", { kind: "melody" }), null, "another chat is its own");
});

await test("writes agent hands it back", () => {
  makersGate("s1", "studio_song", { writes: "agent" });
  assert.equal(writer("s1", "music"), "agent");
  assert.equal(makersGate("s1", "studio_make", { kind: "melody" }), null);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
