/**
 * Reactions on messages: the person's on a reply, the agent's on what the person said.
 *
 * A reaction is kept in the chat's own log beside the turn it is about (msg.reaction / msg.reaction.cleared), one per
 * side per message, last word winning. A thumb either way counts for the model that answered, filed under the area of
 * work the turn was about, so the Settings page can say which model is good at what. A mood (happy, sad, angry) is
 * the person's feeling about the reply and is not scored -- only the thumbs are.
 *
 *   npx tsx tests/reactions.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-reactions-"));
const { foldReaction, reactionsFrom, reactionCall, reactionBriefing } = await import("../server/reactions");
const score = await import("../server/modelscore");

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

const T = 1_800_000_000;

test("the person reacts to a reply; the agent reacts to the person's message", () => {
  const turns = new Set([5]);
  const onReply = reactionCall({ turn: 5, reply: 7, by: "user", face: "happy" }, turns);
  assert.deepEqual(onReply, { ok: true, clear: false, turn: 5, reply: 7, by: "user", face: "happy" });
  const onMessage = reactionCall({ turn: 5, by: "agent", face: "thumbs_up" }, turns);
  assert.deepEqual(onMessage, { ok: true, clear: false, turn: 5, by: "agent", face: "thumbs_up" });
});

test("the person cannot react to their own message, nor the agent to its own reply", () => {
  const turns = new Set([5]);
  assert.equal(reactionCall({ turn: 5, by: "user", face: "happy" }, turns).ok, false, "the person needs a reply");
  assert.equal(reactionCall({ turn: 5, reply: 7, by: "agent", face: "happy" }, turns).ok, false, "the agent leaves the reply out");
});

test("a face must be one of the five, and the turn must be in this chat", () => {
  const turns = new Set([5]);
  assert.match(String((reactionCall({ turn: 5, reply: 7, face: "smug" }, turns) as any).error), /thumbs_up, thumbs_down, happy, sad, angry/);
  assert.equal((reactionCall({ turn: 99, reply: 100, face: "happy" }, turns) as any).status, 404);
  assert.equal((reactionCall({ turn: 5, reply: 3, face: "happy" }, turns) as any).status, 400, "a reply is after its turn");
});

test("one reaction per side per message: a new face replaces the old, and a clear takes it back", () => {
  const standing = new Map<string, Map<"user" | "agent", { by: "user" | "agent"; face: any }>>();
  foldReaction(standing, "msg.reaction", { turn: 5, reply: 7, by: "user", face: "happy" });
  foldReaction(standing, "msg.reaction", { turn: 5, reply: 7, by: "user", face: "sad" });
  foldReaction(standing, "msg.reaction", { turn: 5, by: "agent", face: "thumbs_up" });
  let all = reactionsFrom([{ kind: "msg.reaction", payload: { turn: 5, reply: 7, by: "user", face: "sad" } }, { kind: "msg.reaction", payload: { turn: 5, by: "agent", face: "thumbs_up" } }]);
  assert.deepEqual(all.get("5:7"), [{ by: "user", face: "sad" }], "the newer face won");
  assert.deepEqual(all.get("5:0"), [{ by: "agent", face: "thumbs_up" }], "the agent's is on the person's message");
  /* A clear on one side leaves the other side's alone. */
  all = reactionsFrom([
    { kind: "msg.reaction", payload: { turn: 5, reply: 7, by: "user", face: "sad" } },
    { kind: "msg.reaction.cleared", payload: { turn: 5, reply: 7, by: "user" } },
  ]);
  assert.equal(all.get("5:7"), undefined, "taken back");
  /* The clear call itself. */
  assert.deepEqual(reactionCall({ turn: 5, reply: 7, by: "user", face: null }, new Set([5])), { ok: true, clear: true, turn: 5, reply: 7, by: "user" });
});

test("a thumb either way is filed under the area of work the turn was about", () => {
  score.resetModelScores();
  score.recordModelSignal("deepseek", "v4", "thumbs_up", { area: "3D", at: T });
  score.recordModelSignal("deepseek", "v4", "thumbs_down", { area: "code", at: T });
  const s = score.modelScore("deepseek", "v4", { at: T });
  const areas = Object.fromEntries(s.areas.map((a) => [a.area, a]));
  assert.equal(areas["3D"].thumbsUp, 1);
  assert.equal(areas["code"].thumbsDown, 1);
  assert.ok(areas["3D"].score > areas["code"].score, "the thumb up area scores higher");
});

test("the area of work is read from the tools the turn used", () => {
  const events = [
    { seq: 1, kind: "turn.user", payload: {} },
    { seq: 2, kind: "tool.call", payload: { name: "cad_shape_add" } },
    { seq: 3, kind: "usage.turn", payload: { provider: "deepseek", model: "v4" } },
    { seq: 4, kind: "turn.user", payload: {} },
    { seq: 5, kind: "tool.call", payload: { name: "terminal" } },
    { seq: 6, kind: "usage.turn", payload: { provider: "deepseek", model: "v4" } },
  ];
  assert.equal(score.turnModel(events, 1)?.area, "3D");
  assert.equal(score.turnModel(events, 4)?.area, "code");
  assert.equal(score.areaOf([{ seq: 1, kind: "turn.user", payload: {} }], 1), null, "nothing said: no area");
});

test("what was reacted with is put in front of the model on the next turn", () => {
  const brief = reactionBriefing([
    { kind: "msg.reaction", seq: 1, payload: { turn: 5, reply: 7, by: "user", face: "happy" } },
    { kind: "msg.reaction", seq: 2, payload: { turn: 5, by: "agent", face: "thumbs_up" } },
  ]);
  assert.match(brief, /The person reacted happy \(pleased\) to your reply on turn 5/);
  assert.match(brief, /You reacted a thumbs up \(it worked\) to the person's message on turn 5/);
  assert.equal(reactionBriefing([]), "", "nothing reacted with: nothing said");
});

console.log(`\n${passed} passed, 0 failed`);
process.exit(0);
