/**
 * Model scores and the harness log: a model is scored on its own mistakes and successes, never on what broke on Autora's
 * side; a few signals do not swing it; old ones fade; and a harness failure is written down, once per kind, to be fixed.
 *
 *   npx tsx tests/modelscore.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-modelscore-"));
const score = await import("../server/modelscore");
const harness = await import("../server/harnesslog");
const { rankProviders } = await import("../server/router");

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

const DAY = 86400;
const T = 1_800_000_000;

test("a model with no history starts at the prior and is not confident", () => {
  score.resetModelScores();
  const s = score.modelScore("deepseek", "v4", { at: T });
  assert.equal(s.confident, false);
  assert.ok(s.score > 0.7 && s.score < 0.8);
});

test("one bad turn does not sink a model", () => {
  score.resetModelScores();
  score.recordModelSignal("deepseek", "v4", "loop", { at: T });
  const s = score.modelScore("deepseek", "v4", { at: T });
  assert.equal(s.confident, false, "one signal is not enough to act on");
  assert.ok(s.score > 0.5, `still above poor: ${s.score}`);
});

test("steady mistakes bring a model down, with enough evidence to act on", () => {
  score.resetModelScores();
  for (let i = 0; i < 6; i += 1) {
    score.recordModelSignal("deepseek", "v4", "wrong_tool", { at: T });
    score.recordModelSignal("deepseek", "v4", "loop", { at: T });
  }
  const s = score.modelScore("deepseek", "v4", { at: T });
  assert.equal(s.confident, true);
  assert.ok(s.score < 0.5, `poor: ${s.score}`);
});

test("old outcomes fade: a bad month ago counts for little today", () => {
  score.resetModelScores();
  for (let i = 0; i < 10; i += 1) score.recordModelSignal("x", "m", "thumbs_down", { at: T - 60 * DAY });
  for (let i = 0; i < 10; i += 1) score.recordModelSignal("x", "m", "turn_ok", { at: T });
  const s = score.modelScore("x", "m", { at: T });
  assert.ok(s.score > 0.75, `recent good outweighs old bad: ${s.score}`);
});

test("a thumb changed or taken back replaces the earlier one", () => {
  score.resetModelScores();
  score.recordModelSignal("x", "m", "thumbs_down", { at: T, ref: "s1:thumb:4" });
  score.recordModelSignal("x", "m", "thumbs_up", { at: T, ref: "s1:thumb:4" });
  assert.deepEqual(score.modelScore("x", "m", { at: T }).counts, { thumbs_up: 1 });
  score.forgetModelSignal("s1:thumb:4");
  assert.deepEqual(score.modelScore("x", "m", { at: T }).counts, {});
});

test("tool calls that worked count, but weakly", () => {
  score.resetModelScores();
  for (let i = 0; i < 20; i += 1) score.recordModelSignal("x", "m", "tool_ok", { at: T });
  const s = score.modelScore("x", "m", { at: T });
  assert.ok(s.evidence < 4, `twenty routine successes are light evidence: ${s.evidence}`);
});

test("sorting a failure: the model's own mistakes", () => {
  assert.equal(harness.classifyFailure("mcp__github__create_issue", "MCP error -32602: Invalid arguments for tool create_issue").fault, "model");
  assert.equal(harness.classifyFailure("read_file", "Not run: read_file was called without its path").fault, "model");
});

test("sorting a failure: the harness's", () => {
  assert.equal(harness.classifyFailure("mcp__files__read", "The connection to files dropped while mcp__files__read was running").fault, "harness");
  assert.equal(harness.classifyFailure("browser_open", "browser_open gave up after 60s: it was still running").fault, "harness");
  assert.equal(harness.classifyFailure("memory", "memory failed: Cannot read properties of undefined (reading 'id')").fault, "harness");
  assert.equal(harness.classifyFailure("http_request", "HTTP request failed: socket hang up").fault, "harness");
  assert.equal(harness.classifyFailure("mcp__x__y", "HTTP 503 Service Unavailable").fault, "harness");
});

test("sorting a failure: unclear stays unclear", () => {
  assert.equal(harness.classifyFailure("read_file", "No such file: notes/plan.md").fault, "unclear");
  assert.equal(harness.classifyFailure("http_request", "HTTP 503 Service Unavailable").fault, "unclear", "an outside site's own error is the site's");
  assert.equal(harness.classifyFailure("terminal", "terminal gave up after 600s").fault, "unclear", "a command that runs on is the command's");
});

test("the harness log keeps one line per kind of fault, with a count and when it was seen", () => {
  harness.resetHarnessIssues();
  const a = harness.recordHarnessIssue("mcp__files__read", "connection dropped", "The connection dropped after 1203ms (pid 4412)", T);
  const b = harness.recordHarnessIssue("mcp__files__read", "connection dropped", "The connection dropped after 88ms (pid 51)", T + 60);
  assert.equal(a.id, b.id, "numbers that change every time are not a new fault");
  const [only] = harness.harnessIssues();
  assert.equal(only.count, 2);
  assert.equal(only.lastSeen, T + 60);
  assert.equal(only.firstSeen, T);
  assert.match(harness.harnessMarkdown(), /mcp__files__read: connection dropped/);
});

test("an issue marked fixed opens again when it happens again", () => {
  harness.resetHarnessIssues();
  const a = harness.recordHarnessIssue("t", "timed out", "t gave up after 60s", T);
  harness.markHarnessFixed(a.id, T + 1);
  assert.ok(harness.harnessIssues()[0].fixedAt);
  harness.recordHarnessIssue("t", "timed out", "t gave up after 90s", T + 2);
  assert.equal(harness.harnessIssues()[0].fixedAt, undefined);
});

test("Automatic puts a provider whose model is confidently doing badly behind the others in its tier", () => {
  const ranked = rankProviders([
    { id: "cheap", subscription: false, local: false, avg: 0.001, calls: 50, score: 0.3, confident: true },
    { id: "dearer", subscription: false, local: false, avg: 0.01, calls: 5, score: 0.8, confident: true },
    { id: "plan", subscription: true, local: false, avg: Infinity, calls: 0, score: 0.3, confident: false },
  ], T * 1000);
  assert.deepEqual(ranked.map((c) => c.id), ["plan", "dearer", "cheap"]);
});

test("a redo is read only from a message that opens by turning the reply down", () => {
  assert.equal(score.asksForRedo("No, that's wrong. The total should be 40."), true);
  assert.equal(score.asksForRedo("try again"), true);
  assert.equal(score.asksForRedo("not what I asked for"), true);
  assert.equal(score.asksForRedo("no rush, whenever you can"), false);
  assert.equal(score.asksForRedo("Can you try the other approach?"), false);
});

test("the model that answered a turn is read from its log", () => {
  const events = [
    { seq: 1, kind: "turn.user", payload: {} },
    { seq: 2, kind: "turn.route", payload: { gear: "deep" } },
    { seq: 3, kind: "usage.turn", payload: { provider: "anthropic", model: "m1" } },
    { seq: 4, kind: "turn.user", payload: {} },
    { seq: 5, kind: "usage.turn", payload: { provider: "deepseek", model: "m2" } },
  ];
  assert.deepEqual(score.turnModel(events, 1), { provider: "anthropic", model: "m1", gear: "deep" });
  assert.deepEqual(score.turnModel(events, 4), { provider: "deepseek", model: "m2" });
});

console.log(`modelscore: ${passed} passed`);
process.exit(0);
