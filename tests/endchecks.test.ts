/**
 * The checks a turn passes before it may end (server/endchecks.ts): their order, how often each may send the agent
 * back, and that none runs for a stopped turn, a planning turn or one that only talked.
 *
 *   npx tsx tests/endchecks.test.ts
 */
import assert from "node:assert/strict";
import { endCheckState, sendBackFor, type EndCheckDeps } from "../server/endchecks";
import type { CheckResult, ProjectCheck } from "../server/verify";
import type { AutoraEvent } from "../server/session-types";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

let seq = 0;
const event = (kind: string, payload: Record<string, unknown>): AutoraEvent =>
  ({ seq: ++seq, ts: Date.now(), kind, actor: "agent", span: null, payload, blob: null });
const openTodo = event("todo.update", { items: [{ id: 1, title: "Write the page", status: "in_progress" }] });
const doneTodo = event("todo.update", { items: [{ id: 1, title: "Write the page", status: "completed" }] });
const openAsk = event("requirements.update", { items: [{ id: "a1", text: "Add a footer", status: "open" }] });

const CHECK: ProjectCheck = { command: "npm test", tries: 2, auto: false, cwd: "/tmp" };
const failing: CheckResult = { command: "npm test", exitCode: 1, ok: false, output: "1 failing" };
const passing: CheckResult = { command: "npm test", exitCode: 0, ok: true, output: "ok" };

function deps(over: Partial<EndCheckDeps> = {}) {
  const logged: string[] = [];
  let runs = 0;
  const d: EndCheckDeps = {
    events: [],
    building: true,
    ranSomething: true,
    spoken: false,
    hasTerminal: true,
    stopped: () => false,
    checkNow: () => null,
    execCheck: () => { runs += 1; return Promise.resolve(failing); },
    preview: () => null,
    log: (line) => logged.push(line.message),
    wait: () => Promise.resolve(),
    ...over,
  };
  return { d, logged, runs: () => runs };
}

console.log("order and limits");

await test("open to-do items send it back once, then the asks, then nothing", async () => {
  const state = endCheckState();
  const { d, logged } = deps({ events: [openTodo, openAsk] });
  assert.match((await sendBackFor(state, d)) ?? "", /to-do list still shows 1 of 1/);
  assert.match((await sendBackFor(state, d)) ?? "", /These asks are not marked done/);
  assert.equal(await sendBackFor(state, d), null);
  assert.equal(logged.length, 2);
});

await test("the project check runs only after a change, up to the runs allowed", async () => {
  const state = endCheckState();
  const { d, runs } = deps({ events: [doneTodo], checkNow: () => CHECK });
  assert.equal(await sendBackFor(state, d), null, "nothing changed: no check");
  state.changedSinceCheck = true;
  assert.match((await sendBackFor(state, d)) ?? "", /1 failing/);
  assert.equal(state.changedSinceCheck, false);
  state.changedSinceCheck = true;
  assert.ok(await sendBackFor(state, d), "second run allowed");
  state.changedSinceCheck = true;
  assert.equal(await sendBackFor(state, d), null, "tries used up");
  assert.equal(runs(), 2);
});

await test("a passing check lets the turn end and says so on the Logs page", async () => {
  const state = endCheckState();
  state.changedSinceCheck = true;
  const { d, logged } = deps({ checkNow: () => CHECK, execCheck: () => Promise.resolve(passing) });
  assert.equal(await sendBackFor(state, d), null);
  assert.equal(logged.length, 1);
});

await test("the app window's console errors since the change send it back, twice a turn at most", async () => {
  const state = endCheckState();
  const since = Date.now() - 10;
  const console = [{ kind: "error" as const, text: "TypeError: x is undefined", ts: since + 5 }];
  const { d } = deps({ preview: () => ({ console, serverDown: null }) });
  for (let look = 1; look <= 2; look += 1) {
    state.previewSince = since;
    assert.match((await sendBackFor(state, d)) ?? "", /TypeError/);
  }
  state.previewSince = since;
  assert.equal(await sendBackFor(state, d), null);
});

await test("a clean console, or a window closed while the page settled, lets the turn end", async () => {
  const state = endCheckState();
  state.previewSince = Date.now();
  const clean = deps({ preview: () => ({ console: [], serverDown: null }) });
  assert.equal(await sendBackFor(state, clean.d), null);
  assert.match(clean.logged[0], /console is clean/);
  let calls = 0;
  state.previewSince = Date.now();
  const closing = deps({ preview: () => (++calls === 1 ? { console: [], serverDown: null } : null) });
  assert.equal(await sendBackFor(state, closing.d), null);
  assert.equal(closing.logged.length, 0);
});

console.log("when none of them runs");

await test("a stopped turn, a planning turn and one that only talked are let go", async () => {
  for (const over of [{ stopped: () => true }, { building: false }, { ranSomething: false }] as Partial<EndCheckDeps>[]) {
    const state = endCheckState();
    const { d } = deps({ events: [openTodo, openAsk], ...over });
    if (over.ranSomething === false) {
      assert.equal(await sendBackFor(state, d), null);
      continue;
    }
    state.changedSinceCheck = true;
    state.previewSince = Date.now();
    assert.equal(await sendBackFor(state, { ...d, checkNow: () => CHECK }), null);
  }
});

await test("live voice skips the project check and the console look", async () => {
  const state = endCheckState();
  state.changedSinceCheck = true;
  state.previewSince = Date.now();
  const { d, runs } = deps({ spoken: true, checkNow: () => CHECK, preview: () => ({ console: [], serverDown: { exit: 1 } }) });
  assert.equal(await sendBackFor(state, d), null);
  assert.equal(runs(), 0);
});

console.log(`\n${passed} passed`);
