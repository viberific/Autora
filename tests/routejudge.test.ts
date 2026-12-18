/**
 * Automatic's router model: it picks the gear when it answers in time and sure, and the keyword rules answer whenever it
 * is slow, failing, unreadable or unsure, or when the rules are not guessing at all. It can never hold a turn up.
 *
 *   npx tsx tests/routejudge.test.ts
 */
import assert from "node:assert/strict";
import { routeTurn } from "../server/router";
import { judgeRoute, judgePrompt, parseJudge } from "../server/routejudge";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

const say = (json: object) => async () => JSON.stringify(json);
const input = (text: string, more: Record<string, unknown> = {}) => ({ text, ...more });

await test("a message with no keyword for it still gets the gear the work needs", async () => {
  const msg = "can you look at why the totals are off on the March sheet";
  const rules = routeTurn(input(msg));
  const judged = await judgeRoute({ input: input(msg), rules, ask: say({ gear: "deep", confidence: 0.85, why: "tracing a wrong total" }) });
  assert.equal(judged.by, "model");
  assert.equal(judged.route.gear, "deep");
  assert.match(judged.route.reason, /router model: tracing a wrong total/);
});

await test("an unsure answer leaves the rules' gear", async () => {
  const rules = routeTurn(input("tidy the intro a bit"));
  const judged = await judgeRoute({ input: input("tidy the intro a bit"), rules, ask: say({ gear: "deep", confidence: 0.4, why: "maybe" }) });
  assert.equal(judged.by, "rules");
  assert.equal(judged.route, rules);
});

await test("a slow router model is cut off and the rules answer in time", async () => {
  const rules = routeTurn(input("plan the migration"));
  const began = Date.now();
  let aborted = false;
  const judged = await judgeRoute({
    input: input("plan the migration"), rules, timeoutMs: 120,
    ask: (_s, _p, signal) => new Promise((resolve) => {
      signal.addEventListener("abort", () => { aborted = true; });
      setTimeout(() => resolve('{"gear":"fast","confidence":1,"why":"x"}'), 2_000);
    }),
  });
  assert.equal(judged.by, "rules");
  assert.ok(Date.now() - began < 600, "never held the turn up past its time");
  assert.equal(aborted, true, "the late call was told to stop");
});

await test("a failing or unreadable router model leaves the rules' gear", async () => {
  const rules = routeTurn(input("refactor the store"));
  assert.equal((await judgeRoute({ input: input("refactor the store"), rules, ask: async () => { throw new Error("503"); } })).by, "rules");
  assert.equal((await judgeRoute({ input: input("refactor the store"), rules, ask: async () => "I think deep" })).by, "rules");
  assert.equal((await judgeRoute({ input: input("refactor the store"), rules, ask: say({ gear: "turbo", confidence: 1 }) })).by, "rules");
  assert.equal((await judgeRoute({ input: input("refactor the store"), rules, ask: null })).by, "rules");
});

await test("when the person said how, or chose a level, the router model is not asked", async () => {
  let asked = 0;
  const ask = async () => { asked += 1; return '{"gear":"fast","confidence":1,"why":"x"}'; };
  for (const i of [input("think hard about this design"), input("quickly, what's 2+2"), input("go ahead"), input("fix it", { setting: "high" }), input("hi", { quick: true }), input("nightly report", { automated: true })]) {
    const judged = await judgeRoute({ input: i, rules: routeTurn(i), ask });
    assert.equal(judged.by, "rules");
  }
  assert.equal(asked, 0);
});

await test("a long chat keeps its gear for a one-step move, as the rules do", async () => {
  const i = input("why does the export skip rows", { previous: "standard", chatTokens: 60_000 });
  const judged = await judgeRoute({ input: i, rules: routeTurn(i), ask: say({ gear: "deep", confidence: 0.9, why: "debugging" }) });
  assert.equal(judged.route.gear, "standard");
});

await test("the prompt carries the rules' guess and how each gear's model has been doing", () => {
  const i = input("summarise this thread");
  const text = judgePrompt(i, routeTurn(i), [
    { gears: ["fast", "light"], label: "Flash (Google)", score: 0.42, evidence: 12, confident: true },
    { gears: ["standard", "deep"], label: "Opus (Anthropic)" },
  ]);
  assert.match(text, /Keyword rules guessed: /);
  assert.match(text, /fast\/light: Flash \(Google\), 0\.42/);
  assert.match(text, /standard\/deep: Opus \(Anthropic\), no data yet/);
});

await test("the answer is read from a line of JSON, even with words around it", () => {
  assert.deepEqual(parseJudge('Sure: {"gear":"light","confidence":0.7,"why":"a short rewrite"}'), { gear: "light", confidence: 0.7, why: "a short rewrite" });
  assert.equal(parseJudge("deep"), null);
});

console.log(`routejudge: ${passed} passed`);
