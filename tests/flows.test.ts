/**
 * Automations (flows): the block language and the engine that runs it, with a pretend world behind it.
 *
 *   npx tsx tests/flows.test.ts
 */
import assert from "node:assert/strict";
import {
  BLOCKS, TEMPLATES, catalogueForModel, cleanSteps, cleanWhen, cronOfSchedule, cronWords, flowText, newStep,
  problems, scheduleOf, sentence, usesAi, valuesBefore, type FlowStep,
} from "../src/lib/flows/blocks";
import { fill, numberIn, pickPath, piecesOf, runFlow, workOut, type FlowIO, type Runnable } from "../server/flows";
import { FlowService, agentMayAdd, flowFromJob, flowFromTrigger, loadFlows, type StoredFlow } from "../server/flowservice";
import type { Job } from "../server/scheduler";
import { ROOT, copyStep, findStep, insertStep, moveStep, placeOf, removeStep } from "../src/lib/flows/edit";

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

const step = (kind: FlowStep["kind"], args: Record<string, string>, lanes: Partial<Pick<FlowStep, "then" | "else">> = {}): FlowStep => {
  const s = newStep(kind);
  Object.assign(s.args, args);
  return { ...s, ...lanes };
};

function world(over: Partial<FlowIO> = {}) {
  const told: string[] = [];
  const written: { path: string; text: string; append: boolean }[] = [];
  let page = "Widget\nPrice: $1,299.00 USD\nIn stock";
  const io: FlowIO = {
    getPage: async () => page,
    getData: async () => JSON.stringify({ items: [{ price: 12.5 }, { price: 7 }], total: 2 }),
    request: async (method) => ({ status: method === "GET" ? 503 : 200, text: "ok" }),
    readFile: async () => "a\nb\nc",
    writeFile: async (path, text, append) => { written.push({ path, text, append }); },
    shell: async (cmd) => ({ ok: !cmd.includes("fail"), output: `ran ${cmd}` }),
    notify: (m) => { told.push(m); },
    ai: async (q) => ({ text: `answer to ${q}`, usd: 0.002 }),
    agent: async () => ({ ok: true, text: "done", usd: 0.05, session: "ses-1" }),
    runFlow: async () => null,
    budgetRefusal: () => null,
    sleep: async () => undefined,
    now: () => new Date(2026, 11, 17, 8, 5).getTime(),
    ...over,
  };
  return { io, told, written, setPage: (p: string) => { page = p; } };
}

const flowOf = (steps: FlowStep[], extra: Partial<Runnable> = {}): Runnable =>
  ({ id: "flow-1", name: "Test flow", when: { kind: "manual" }, steps, memory: {}, runCount: 0, ...extra });

await test("every block reads as a sentence and has a starting value for every blank", () => {
  for (const def of BLOCKS) {
    const s = newStep(def.kind);
    const text = sentence(s);
    assert.ok(text.length > 4 && !text.includes("undefined"), `${def.kind}: ${text}`);
    for (const p of def.parts) if (typeof p !== "string") assert.ok(p.key in s.args, `${def.kind}.${p.key}`);
  }
  assert.equal(sentence(step("get_page", { url: "https://x.test", save: "page text" })), 'Get the text of "https://x.test" and call it {page text}');
});

await test("numbers, sums and paths are read as people write them", () => {
  assert.equal(numberIn("Price: $1,299.00 USD"), 1299);
  assert.equal(numberIn("down -3.5 today"), -3.5);
  assert.equal(numberIn("none"), null);
  assert.equal(workOut("(2 + 3) * 4"), 20);
  assert.equal(workOut("round(10 / 3, 2)"), 3.33);
  assert.equal(workOut("1,299 * 2"), 2598);
  assert.equal(workOut("max(1, 7, 3) - min(4, 2)"), 5);
  assert.throws(() => workOut("process.exit()"));
  assert.throws(() => workOut("2 +"));
  assert.throws(() => workOut("1 / 0"));
  assert.equal(pickPath('{"items":[{"price":12.5}]}', "items.0.price"), "12.5");
  assert.equal(pickPath('{"items":[{"price":12.5}]}', "items[0].price"), "12.5");
  assert.throws(() => pickPath('{"a":1}', "b"), /no "b"/);
  assert.deepEqual(piecesOf('["a", {"b":1}]', "item"), ["a", '{"b":1}']);
  assert.deepEqual(piecesOf("one two  three", "word"), ["one", "two", "three"]);
  assert.equal(fill("{Page Text} and {missing}", { get: (n) => (n === "Page Text" ? "x" : undefined) }), "x and {missing}");
});

await test("a price watch pulls the number out and decides", async () => {
  const { io, told } = world();
  const steps = [
    step("get_page", { url: "https://shop.test/p", save: "page text" }),
    step("between", { start: "Price:", end: "USD", source: "{page text}", save: "price text" }),
    step("find", { what: "number", source: "{price text}", save: "price" }),
    step("if", { left: "{price}", op: "less", right: "1500" }, {
      then: [step("notify", { message: "Down to {price} on {today} at {time}" })],
      else: [step("notify", { message: "still {price}" })],
    }),
  ];
  const run = await runFlow(flowOf(steps), io, { reason: "test", runId: "r1" });
  assert.equal(run.ok, true, run.error ?? "");
  assert.deepEqual(told, ["Down to 1299 on 2026-12-17 at 08:05"]);
  assert.ok(run.trace.some((t) => t.text === "Yes"));
});

await test("'has changed' remembers the first look, then tells what changed", async () => {
  const w = world();
  const flow = flowOf([
    step("get_page", { url: "https://x.test", save: "page text" }),
    step("if", { left: "{page text}", op: "changed" }, { then: [step("notify", { message: "changed: {what changed}" })] }),
  ]);
  const first = await runFlow(flow, w.io, { reason: "schedule", runId: "a" });
  assert.equal(first.ok, true);
  assert.equal(w.told.length, 0, "the first look is a baseline");
  await runFlow(flow, w.io, { reason: "schedule", runId: "b" });
  assert.equal(w.told.length, 0, "nothing changed");
  w.setPage("Widget\nPrice: $999 USD\nIn stock");
  await runFlow(flow, w.io, { reason: "schedule", runId: "c" });
  assert.equal(w.told.length, 1);
  assert.match(w.told[0], /999/);
});

await test("loops, lists, remember and sums work together", async () => {
  const w = world({ readFile: async () => "apple 3\npear 5\nplum 2" });
  const flow = flowOf([
    step("read_file", { path: "/x", save: "rows" }),
    step("set", { save: "total", text: "0" }),
    step("for_each", { unit: "line", source: "{rows}", save: "row" }, {
      then: [
        step("find", { what: "number", source: "{row}", save: "n" }),
        step("math", { sum: "{total} + {n}", save: "total" }),
        step("append", { text: "{position}. {row}", name: "list" }),
      ],
    }),
    step("remember", { text: "{total}", name: "last total" }),
    step("write_file", { how: "append", path: "/out.csv", text: "{today},{total}" }),
  ]);
  const run = await runFlow(flow, w.io, { reason: "test", runId: "r" });
  assert.equal(run.ok, true, run.error ?? "");
  assert.equal(flow.memory["last total"], "10");
  assert.deepEqual(w.written, [{ path: "/out.csv", text: "2026-12-17,10\n", append: true }]);
  // Next run starts knowing it.
  const next = flowOf([step("notify", { message: "was {last total}" })], { memory: flow.memory });
  await runFlow(next, w.io, { reason: "test", runId: "r2" });
  assert.deepEqual(w.told, ["was 10"]);
});

await test("a failing block stops the run and says which block and why", async () => {
  const w = world();
  const run = await runFlow(flowOf([
    step("run_command", { command: "fail now", save: "out" }),
    step("notify", { message: "never" }),
  ]), w.io, { reason: "test", runId: "r" });
  assert.equal(run.ok, false);
  assert.match(run.error ?? "", /^"Run a command" failed: the command failed/);
  assert.equal(w.told.length, 0);
  const stopped = await runFlow(flowOf([step("stop", { how: "done", message: "nothing to do" }), step("notify", { message: "never" })]), w.io, { reason: "test", runId: "s" });
  assert.equal(stopped.ok, true);
  assert.equal(w.told.length, 0);
});

await test("a request's status is a value the flow can decide on", async () => {
  const w = world();
  const run = await runFlow(flowOf([
    step("send_request", { method: "GET", url: "https://site.test", save: "site" }),
    step("if", { left: "{site status}", op: "is_not", right: "200" }, { then: [step("notify", { message: "down: {site status}" })] }),
  ]), w.io, { reason: "test", runId: "r" });
  assert.equal(run.ok, true, run.error ?? "");
  assert.deepEqual(w.told, ["down: 503"]);
});

await test("AI blocks are held to the budget and their cost is counted", async () => {
  const w = world();
  const ok = await runFlow(flowOf([step("ask_ai", { question: "sum up", source: "x", save: "a" }), step("notify", { message: "{a}" })]), w.io, { reason: "test", runId: "r" });
  assert.equal(ok.ok, true);
  assert.equal(ok.spent, 0.002);
  assert.deepEqual(w.told, ["answer to sum up"]);
  const held = world({ budgetRefusal: () => "Today's automation budget ($1.00) is spent" });
  const refused = await runFlow(flowOf([step("ask_agent", { task: "x", save: "r" })]), held.io, { reason: "test", runId: "r" });
  assert.equal(refused.ok, false);
  assert.match(refused.error ?? "", /budget/);
});

await test("a loop that would go round for ever is stopped", async () => {
  const w = world();
  const run = await runFlow(flowOf([step("repeat", { times: "1000" }, { then: [step("repeat", { times: "1000" }, { then: [step("log", { text: "x" })] })] })]), w.io, { reason: "test", runId: "r" });
  assert.equal(run.ok, false);
  assert.match(run.error ?? "", /more than 5000 blocks/);
});

await test("whatever comes in is cleaned: unknown blocks, bad choices, deep nesting", () => {
  const steps = cleanSteps([
    { kind: "nonsense" },
    { kind: "find", args: { what: "everything", source: "{x}" } },
    { kind: "if", left: "{a}", op: "contains", right: "b", then: [{ kind: "notify", message: 42 }] },
  ]);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].args.what, "number", "an unknown choice falls back to the first");
  assert.equal(steps[1].then?.[0].args.message, "42");
  assert.deepEqual(cleanWhen({ kind: "schedule" }), { kind: "schedule", cron: "0 8 * * *" });
  assert.deepEqual(cleanWhen("x"), { kind: "manual" });
  assert.deepEqual(problems([step("get_page", { url: "" })]).length, 1);
});

await test("schedules read in words both ways", () => {
  for (const cron of ["*/5 * * * *", "0 * * * *", "30 7 * * *", "0 8 * * 1-5", "0 9 * * 1", "0 8 1 * *"]) {
    assert.equal(cronOfSchedule(scheduleOf(cron)), cron);
  }
  assert.equal(cronWords("*/15 * * * *"), "every 15 minutes");
  assert.equal(cronWords("0 8 * * 1-5"), "every weekday at 08:00");
  assert.equal(scheduleOf("0 8 * 6 *").kind, "custom");
});

await test("the values a block can use are the ones made before it", () => {
  const a = step("get_page", { save: "page text" });
  const b = step("for_each", { source: "{page text}", save: "line" }, { then: [] });
  const inner = step("notify", { message: "" });
  b.then = [inner];
  const c = step("notify", {});
  const names = valuesBefore({ kind: "webhook" }, [a, b, c], inner.id, ["last value"]);
  assert.ok(names.indexOf("line") < names.indexOf("page text"), "nearest first");
  assert.ok(names.includes("webhook body") && names.includes("last value") && names.includes("today"));
  assert.ok(!valuesBefore({ kind: "manual" }, [a, b, c], c.id).includes("line"), "a loop's item is only inside it");
});

await test("templates make runnable flows, and the text the agent reads holds them", () => {
  for (const t of TEMPLATES) {
    const steps = t.steps();
    assert.ok(steps.length > 0);
    assert.ok(flowText(t.when, steps).split("\n").length > steps.length, t.id);
  }
  assert.ok(usesAi(TEMPLATES.find((t) => t.id === "digest")!.steps()));
  assert.ok(!usesAi(TEMPLATES.find((t) => t.id === "page-change")!.steps()));
  const cat = catalogueForModel();
  for (const b of BLOCKS) assert.ok(cat.includes(`- ${b.kind} (`), b.kind);
});

await test("the agent may not add a block that wakes a model, only keep the person's", () => {
  const person = [step("ask_ai", { question: "q", save: "a" })];
  assert.equal(agentMayAdd(null, [step("notify", { message: "x" })]), true);
  assert.equal(agentMayAdd(null, person), false);
  assert.equal(agentMayAdd(person, [...person, step("notify", { message: "x" })]), true);
  assert.equal(agentMayAdd(person, [step("ask_agent", { task: "t", save: "r" })]), false);
});

await test("an old schedule and an old trigger become the same work as blocks", () => {
  const job = {
    id: "job-1", name: "Watch", cron: "0 * * * *", prompt: "Say what is new.", enabled: true, created: 5,
    watch: { kind: "page", target: "https://x.test" }, last_seen: { hash: "h", text: "old page", at: 1 },
  } as unknown as Job;
  const { input, memory } = flowFromJob(job);
  const steps = cleanSteps(input.steps);
  assert.deepEqual(steps.map((s) => s.kind), ["get_page", "if"]);
  assert.equal(steps[1].then?.[0].kind, "ask_agent");
  assert.equal(memory[`seen:${steps[1].id}`], "old page", "the watcher's last look carries over");
  assert.deepEqual(cleanSteps(flowFromJob({ ...job, command: "echo hi", watch: null } as Job).input.steps).map((s) => s.kind), ["run_command"]);
  const t = flowFromTrigger({ id: "trig-1", name: "Deploy", prompt: "Check it.", token: "secret-token", enabled: true } as never);
  assert.equal(t.token, "secret-token");
  assert.deepEqual(t.input.when, { kind: "webhook" });
  assert.match(String((cleanSteps(t.input.steps)[0]).args.task), /\{webhook body\}/);
});

await test("the service runs what is due, keeps a secret per webhook flow, and tells a failure once", async () => {
  let now = new Date(2026, 11, 17, 7, 59).getTime();
  const failures: string[] = [];
  const w = world({ shell: async () => ({ ok: false, output: "boom" }) });
  const svc = new FlowService(loadFlows([]), {
    save: () => undefined, io: () => w.io, failed: (f) => failures.push(f.name), now: () => now,
  });
  const f = svc.create({ name: "Every minute", when: { kind: "schedule", cron: "* * * * *" }, steps: [{ kind: "run_command", args: { command: "x" } }] }, "person");
  assert.ok(f.next_run);
  now += 61_000;
  await svc.tick();
  now += 61_000;
  await svc.tick();
  assert.equal(f.runs.length, 2);
  assert.deepEqual(failures, ["Every minute"], "told once, not every run");
  const hook = svc.create({ name: "Hook", when: { kind: "webhook" }, steps: [] }, "person") as StoredFlow;
  assert.ok(hook.token && hook.token.length > 20);
  assert.equal(svc.hookRefusal(hook, "wrong")?.status, 401);
  assert.equal(svc.hookRefusal(hook, hook.token), null);
  svc.update(hook, { enabled: false });
  assert.equal(svc.hookRefusal(hook, hook.token)?.status, 409);
  assert.equal(svc.view(hook, "http://h").hook?.url, `http://h/api/flows/${hook.id}/hook`);
  assert.ok(!JSON.stringify(svc.view(hook)).includes(hook.token!), "the page never gets the secret back");
});

await test("a long flow does not hold up the others, and does not start twice", async () => {
  let now = new Date(2026, 11, 17, 7, 59).getTime();
  let end: () => void = () => undefined;
  const w = world({ shell: (cmd) => cmd === "long" ? new Promise((r) => { end = () => r({ ok: true, output: "" }); }) : Promise.resolve({ ok: true, output: "" }) });
  const svc = new FlowService(loadFlows([]), { save: () => undefined, io: () => w.io, failed: () => undefined, now: () => now });
  const make = (name: string) => svc.create({ name, when: { kind: "schedule", cron: "* * * * *" }, steps: [{ kind: "run_command", args: { command: name } }] }, "person");
  const long = make("long"), short = make("short");
  for (let i = 0; i < 6; i += 1) { now += 60_000; void svc.tick(); await new Promise((r) => setTimeout(r, 0)); }
  assert.equal(short.runs.length, 6);
  assert.equal(long.runs.length, 0);
  end();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(long.runs.length, 1);
});

await test("a change is told again when what followed it failed, and waits for the budget without being given up", async () => {
  let fail = true, refusal: string | null = null;
  const asked: string[] = [];
  const w = world({
    agent: async (task) => { asked.push(task); return { ok: !fail, text: "", usd: 0, session: null }; },
    budgetRefusal: () => refusal,
  });
  const flow = flowOf([step("get_page", { url: "https://x.test", save: "page" }),
    step("if", { left: "{page}", op: "changed" }, { then: [step("ask_agent", { task: "tell me: {what changed}" })] })]);
  const go = () => runFlow(flow, w.io, { reason: "schedule", runId: "r" });
  await go();
  w.setPage("new words");
  refusal = "spent";
  for (let i = 0; i < 5; i += 1) assert.equal((await go()).ok, false);
  refusal = null;
  assert.equal((await go()).ok, false);
  fail = false;
  assert.equal((await go()).ok, true);
  assert.equal(asked.length, 2);
  assert.match(asked[1]!, /new words/);
  await go();
  assert.equal(asked.length, 2, "told once it worked");
  w.setPage("newer words"); fail = true;
  for (let i = 0; i < 6; i += 1) await go();
  assert.equal(asked.length, 5, "three tries at one that never works");
});

await test("the editor moves, inserts, copies and removes blocks without touching the rest", () => {
  const inner = step("notify", { message: "x" });
  const branch = step("if", { left: "{a}", op: "empty" }, { then: [inner], else: [] });
  const a = step("log", { text: "a" });
  const b = step("log", { text: "b" });
  const steps = [a, branch, b];
  const moved = moveStep(steps, b.id, { parent: branch.id, lane: "else" }, 0);
  assert.deepEqual(moved.map((s) => s.id), [a.id, branch.id]);
  assert.equal(findStep(moved, branch.id)?.else?.[0].id, b.id);
  assert.deepEqual(steps.map((s) => s.id), [a.id, branch.id, b.id], "the list it was given is unchanged");
  assert.equal(moveStep(steps, branch.id, { parent: branch.id, lane: "then" }, 0), steps, "a block cannot go inside itself");
  const down = moveStep(steps, a.id, ROOT, 3);
  assert.deepEqual(down.map((s) => s.id), [branch.id, b.id, a.id], "moving down a lane lands where it was dropped");
  assert.deepEqual(placeOf(steps, inner.id), { lane: { parent: branch.id, lane: "then" }, index: 0 });
  const copy = copyStep(branch);
  assert.notEqual(copy.id, branch.id);
  assert.notEqual(copy.then?.[0].id, inner.id);
  assert.equal(removeStep(steps, inner.id)[1].then?.length, 0);
  assert.equal(insertStep(steps, ROOT, 99, copy).at(-1)?.id, copy.id);
});

console.log(`${passed} passed`);
