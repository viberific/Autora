/**
 * Per-model knobs (server/modelprofile.ts): each model is sent the fields it takes and not the ones it refuses, and a
 * model the table does not know learns from its own refusal. Bodies are read off a real HTTP server, as in
 * thinking-off.test.ts. Also: the worker's model (server/roles.ts workerTarget) and the Anthropic price table.
 *
 *   npx tsx tests/modelprofile.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-profile-"));
const { streamChat } = await import("../server/llm");
const { claudeVersion, modelProfile, forgetRefusals } = await import("../server/modelprofile");
const { workerTarget } = await import("../server/roles");
const { cheaperSibling, costOf } = await import("../server/providers");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

console.log("model profiles");

await test("Claude versions are read from every spelling", () => {
  assert.deepEqual(claudeVersion("claude-opus-4-7"), { family: "opus", version: 4.7 });
  assert.deepEqual(claudeVersion("claude-sonnet-5-5"), { family: "sonnet", version: 5.5 });
  assert.deepEqual(claudeVersion("claude-sonnet-5"), { family: "sonnet", version: 5 });
  assert.deepEqual(claudeVersion("claude-haiku-4-5-20251001"), { family: "haiku", version: 4.5 });
  assert.deepEqual(claudeVersion("anthropic/claude-sonnet-4.5"), { family: "sonnet", version: 4.5 });
  assert.equal(claudeVersion("gpt-5"), null);
});

await test("newest Claude: no temperature, takes effort; older Claude: the other way round", () => {
  for (const m of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-4-7", "claude-fable-5-1"]) {
    assert.deepEqual(modelProfile("anthropic", m), { effort: "anthropic", temperature: false }, m);
  }
  assert.deepEqual(modelProfile("anthropic", "claude-sonnet-4-6"), { effort: "anthropic", temperature: true });
  for (const m of ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-opus-4-1"]) {
    assert.deepEqual(modelProfile("anthropic", m), { effort: null, temperature: true }, m);
  }
});

await test("OpenAI's reasoning models take reasoning effort; everything else gets the common fields only", () => {
  assert.deepEqual(modelProfile("openai", "gpt-5-mini"), { effort: "openai", temperature: false });
  assert.deepEqual(modelProfile("openai", "o4-mini"), { effort: "openai", temperature: false });
  assert.deepEqual(modelProfile("openai", "gpt-4o-mini"), { effort: null, temperature: true });
  assert.deepEqual(modelProfile("openai", "gpt-7"), { effort: "openai", temperature: false }, "later generations too");
  assert.deepEqual(modelProfile("openai", "gpt-6-luna"), { effort: "openai", temperature: false });
  assert.deepEqual(modelProfile("deepseek", "deepseek-flash"), { effort: null, temperature: true });
});

await test("which models take an effort: the router and the header go by takesEffort", async () => {
  const { takesEffort, geminiVersion } = await import("../server/modelprofile");
  forgetRefusals();
  assert.equal(geminiVersion("gemini-2.5-flash"), 2.5);
  assert.equal(geminiVersion("google/gemini-3-pro"), 3);
  assert.equal(geminiVersion("claude-opus-5-5"), null);
  /* Google's own API: 2.5 and later think, at a budget the effort sets; 2.0 has no thinking to set. */
  assert.deepEqual(modelProfile("gemini", "gemini-2.5-pro"), { effort: "gemini", temperature: true });
  assert.deepEqual(modelProfile("gemini", "gemini-flash-latest"), { effort: "gemini", temperature: true });
  assert.deepEqual(modelProfile("gemini", "gemini-2.0-flash"), { effort: null, temperature: true });
  /* OpenRouter passes `reasoning.effort` on, for the models behind it that reason, and only those. */
  assert.deepEqual(modelProfile("openrouter", "openai/gpt-5"), { effort: "openrouter", temperature: true });
  assert.equal(modelProfile("openrouter", "anthropic/claude-sonnet-4.6").effort, "openrouter");
  assert.equal(modelProfile("openrouter", "anthropic/claude-sonnet-4.5").effort, null);
  assert.equal(modelProfile("openrouter", "google/gemini-2.5-pro").effort, "openrouter");
  assert.equal(modelProfile("openrouter", "x-ai/grok-4").effort, "openrouter");
  assert.equal(modelProfile("openrouter", "meta-llama/llama-4-maverick").effort, null);
  assert.equal(modelProfile("orcarouter", "openai/gpt-5").effort, null, "another gateway is not assumed to pass it on");
  for (const [p, m, yes] of [
    ["anthropic", "claude-opus-5-5", true], ["anthropic", "claude-haiku-4-5", false], ["openai", "gpt-5-mini", true],
    ["openai", "gpt-4o-mini", false], ["deepseek", "deepseek-flash", false], ["gemini", "gemini-2.5-flash", true],
    ["claude-cli", "haiku", true], ["gemini-cli", "gemini-4-hydrogen-high", true], ["local", "qwen3", false],
  ] as const) assert.equal(takesEffort(p, m), yes, `${p}/${m}`);
});

await test("what was learned is kept across a restart, and the next lesson is said so it can be saved", async () => {
  const { learnRefusal, learnedProfiles, restoreLearned, takesEffort } = await import("../server/modelprofile");
  forgetRefusals();
  let told = 0;
  restoreLearned({ refused: { "openai||o1-preview": ["effort", "nonsense" as never] }, responses: ["openai||gpt-5-pro"] }, () => { told += 1; });
  assert.equal(takesEffort("openai", "o1-preview"), false, "an earlier run's refusal holds");
  assert.deepEqual(learnedProfiles().refused["openai||o1-preview"], ["effort"], "anything malformed is skipped");
  assert.ok(learnedProfiles().responses.includes("openai||gpt-5-pro"));
  assert.equal(learnRefusal("anthropic", "claude-opus-5-5", "", 400, "output_config.effort: not supported", { effort: true, temperature: false }), true);
  assert.equal(told, 1, "a new lesson is said");
  assert.equal(takesEffort("anthropic", "claude-opus-5-5"), false);
  forgetRefusals();
});

// ---- the wire
const bodies: any[] = [];
let refuse: RegExp | null = null;
let refusal = "";
const vendor = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const body = JSON.parse(raw);
    bodies.push(body);
    if (refuse && refuse.test(raw)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: refusal } }));
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (req.url?.includes("/v1/messages")) {
      const ev = (o: unknown) => res.write(`event: x\ndata: ${JSON.stringify(o)}\n\n`);
      ev({ type: "message_start", message: { usage: { input_tokens: 1, output_tokens: 0 } } });
      ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hi" } });
      ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } });
      ev({ type: "message_stop" });
    } else {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hi" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`);
      res.write("data: [DONE]\n\n");
    }
    res.end();
  });
});
vendor.listen(0);
await new Promise((r) => vendor.once("listening", r));
const root = `http://127.0.0.1:${(vendor.address() as { port: number }).port}`;

const claude = (model: string, effort?: "low") => streamChat({
  provider: "anthropic", model, key: "k", baseUrl: root, system: "s", messages: [{ role: "user", text: "hi" }],
  temperature: 0.2, ...(effort ? { effort } : {}),
}, () => undefined);
const openai = (model: string, effort?: "low") => streamChat({
  provider: "openai", model, key: "k", baseUrl: `${root}/v1`, system: "s", messages: [{ role: "user", text: "hi" }],
  temperature: 0.2, ...(effort ? { effort } : {}),
}, () => undefined);

await test("effort is picked per model when nobody set it: low for small talk, medium for Sonnet's work, else the model's own", async () => {
  const { autoEffort } = await import("../server/modelprofile");
  assert.equal(autoEffort("anthropic", "claude-sonnet-5-5", "work"), "medium");
  assert.equal(autoEffort("anthropic", "claude-sonnet-5-5", "chat"), "low");
  assert.equal(autoEffort("anthropic", "claude-opus-5-5", "work"), undefined, "its default is already medium");
  assert.equal(autoEffort("openai", "gpt-6-luna", "chat"), "low");
  assert.equal(autoEffort("claude-cli", "sonnet", "work"), "medium", "a subscription CLI is slow at its own default");
  assert.equal(autoEffort("gemini-cli", "gemini-4-hydrogen-high", "work"), "medium");
  assert.equal(autoEffort("openai", "gpt-6-luna", "work"), undefined);
  assert.equal(autoEffort("deepseek", "deepseek-flash", "chat"), undefined, "a model with no such knob is sent nothing");
  assert.equal(autoEffort("anthropic", "claude-haiku-4-5", "chat"), undefined);
});

console.log("on the wire");

await test("Opus 5.5 is sent effort and no temperature", async () => {
  bodies.length = 0;
  assert.equal((await claude("claude-opus-5-5", "low")).text, "hi");
  assert.equal(bodies[0].temperature, undefined);
  assert.deepEqual(bodies[0].output_config, { effort: "low" });
});

await test("Haiku 4.5 keeps its temperature and is sent no effort", async () => {
  bodies.length = 0;
  await claude("claude-haiku-4-5", "low");
  assert.equal(bodies[0].temperature, 0.2);
  assert.equal(bodies[0].output_config, undefined);
});

await test("no effort asked, none sent: the model's own default stands", async () => {
  bodies.length = 0;
  await claude("claude-opus-5-5");
  assert.equal(bodies[0].output_config, undefined);
});

await test("a Claude model the table gets wrong refuses temperature once, is asked again without it, and is not sent it again", async () => {
  forgetRefusals();
  refuse = /"temperature"/;
  refusal = "temperature: this model does not support sampling parameters";
  bodies.length = 0;
  assert.equal((await claude("claude-sonnet-4-6")).text, "hi");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].temperature, 0.2);
  assert.equal(bodies[1].temperature, undefined);
  bodies.length = 0;
  await claude("claude-sonnet-4-6");
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].temperature, undefined);
  refuse = null;
});

await test("GPT-5 is sent reasoning effort; GPT-4o-mini is not", async () => {
  bodies.length = 0;
  await openai("gpt-5-mini", "low");
  await openai("gpt-4o-mini", "low");
  assert.equal(bodies[0].reasoning_effort, "low");
  assert.equal(bodies[0].temperature, undefined);
  assert.equal(bodies[1].reasoning_effort, undefined);
  assert.equal(bodies[1].temperature, 0.2);
});

await test("an OpenAI model that refuses reasoning effort learns it", async () => {
  forgetRefusals();
  refuse = /reasoning_effort/;
  refusal = "Unsupported parameter: 'reasoning_effort' is not supported with this model.";
  bodies.length = 0;
  assert.equal((await openai("o1-preview", "low")).text, "hi");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].reasoning_effort, undefined);
  refuse = null;
});

await test("OpenRouter is sent reasoning.effort for a model that reasons, and nothing for one that does not", async () => {
  forgetRefusals();
  bodies.length = 0;
  const router = (model: string, extra: Record<string, unknown> = {}) => streamChat({
    provider: "openrouter", model, key: "k", baseUrl: `${root}/v1`, system: "s", messages: [{ role: "user", text: "hi" }],
    effort: "high", ...extra,
  }, () => undefined);
  await router("openai/gpt-5");
  await router("meta-llama/llama-4-maverick");
  await router("openai/gpt-5", { thinking: "off" });
  assert.deepEqual(bodies[0].reasoning, { effort: "high" });
  assert.equal(bodies[0].reasoning_effort, undefined, "OpenRouter's own field, not OpenAI's");
  assert.equal(bodies[1].reasoning, undefined);
  assert.deepEqual(bodies[2].reasoning, { enabled: false }, "a turn that wants no thinking is told that, not an effort");
});

await test("a gateway model that refuses the effort learns it", async () => {
  forgetRefusals();
  refuse = /"reasoning":\{"effort"/;
  refusal = "reasoning is not supported for this model";
  bodies.length = 0;
  const { takesEffort } = await import("../server/modelprofile");
  assert.equal((await streamChat({
    provider: "openrouter", model: "x-ai/grok-4", key: "k", baseUrl: `${root}/v1`, system: "s", messages: [{ role: "user", text: "hi" }], effort: "high",
  }, () => undefined)).text, "hi");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].reasoning, undefined);
  assert.equal(takesEffort("openrouter", "x-ai/grok-4", `${root}/v1`), false, "and the header stops claiming one");
  refuse = null;
});

await test("any other 400 is still an error, asked once", async () => {
  forgetRefusals();
  refuse = /./;
  refusal = "messages: roles must alternate";
  bodies.length = 0;
  await assert.rejects(claude("claude-opus-5-5", "low"), /alternate/);
  assert.equal(bodies.length, 1);
  refuse = null;
});

const quick = (provider: "anthropic" | "openai", model: string) => streamChat({
  provider, model, key: "k", baseUrl: provider === "openai" ? `${root}/v1` : root, system: "s", messages: [{ role: "user", text: "hi" }],
  effort: "low", thinking: "off",
}, () => undefined);

await test("a turn that wants no thinking (an edit asked from a document) gets each Claude model's own way of not thinking", async () => {
  forgetRefusals();
  bodies.length = 0;
  for (const m of ["claude-sonnet-5-5", "claude-sonnet-5", "claude-haiku-5-5", "claude-opus-5-5", "claude-fable-5-2", "claude-opus-5", "claude-opus-4-8"]) await quick("anthropic", m);
  assert.deepEqual(bodies.map((b) => b.thinking ?? null), [
    { type: "between_tools" }, { type: "disabled" }, { type: "disabled" },
    null, null, null, null, // Opus 5.5 and Fable refuse it, Opus 5 answers worse without thinking, Opus 4.8 thinks only when asked
  ]);
  assert.ok(bodies.every((b) => b.output_config?.effort === "low"), "and every one is asked for the least effort");
  bodies.length = 0;
  await claude("claude-sonnet-5-5", "low");
  assert.equal(bodies[0].thinking, undefined, "a turn that may think is sent nothing about it");
});

await test("a Claude model that refuses being told not to think is asked again with the least effort alone, and not told again", async () => {
  forgetRefusals();
  refuse = /between_tools/;
  refusal = "thinking.type.between_tools is not supported for this model.";
  bodies.length = 0;
  assert.equal((await quick("anthropic", "claude-sonnet-5-5")).text, "hi");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].thinking, undefined);
  assert.deepEqual(bodies[1].output_config, { effort: "low" }, "the effort stays");
  bodies.length = 0;
  await quick("anthropic", "claude-sonnet-5-5");
  assert.equal(bodies.length, 1);
  refuse = null;
});

await test("OpenAI's reasoning models are asked for no reasoning on such a turn: none from GPT-5.1, minimal on GPT-5, low on the o-series", async () => {
  forgetRefusals();
  bodies.length = 0;
  await quick("openai", "gpt-5.2");
  await quick("openai", "gpt-5-mini");
  await quick("openai", "o4-mini");
  assert.deepEqual(bodies.map((b) => b.reasoning_effort), ["none", "minimal", "low"]);
});

await test("an OpenAI model that refuses no reasoning falls back to low, not to its own default", async () => {
  forgetRefusals();
  refuse = /"reasoning_effort":"none"/;
  refusal = "Unsupported value: 'reasoning_effort' does not support 'none' with this model.";
  bodies.length = 0;
  assert.equal((await quick("openai", "gpt-5.1-codex")).text, "hi");
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].reasoning_effort, "low");
  refuse = null;
});

vendor.close();

console.log("models and prices");

await test("the research worker runs on a cheaper model of the same provider, unless told otherwise", () => {
  const main = { provider: "anthropic", model: "claude-opus-5-5", key: "k", baseUrl: "u" };
  const cheap = cheaperSibling("anthropic", "claude-opus-5-5");
  assert.equal(cheap, "claude-haiku-5-5");
  assert.equal(workerTarget(main, undefined, cheap).model, "claude-haiku-5-5");
  assert.equal(workerTarget(main, "main", cheap).model, "claude-opus-5-5");
  assert.equal(workerTarget(main, "claude-sonnet-5-5", cheap).model, "claude-sonnet-5-5");
  assert.equal(workerTarget({ ...main, provider: "deepseek", model: "deepseek-flash" }, undefined, cheaperSibling("deepseek", "deepseek-flash")).model, "deepseek-flash", "already the cheap one");
});

await test("Haiku 5.5 is billed at its dearer price past 100K tokens, and cache reads at their own price", () => {
  const short = costOf("anthropic", "claude-haiku-5-5", 100_000, 1_000);
  assert.ok(Math.abs(short - (0.1 * 0.1 + 0.5 * 0.001)) < 1e-9, String(short));
  const long = costOf("anthropic", "claude-haiku-5-5", 200_000, 1_000);
  assert.ok(Math.abs(long - (0.5 * 0.2 + 2.5 * 0.001)) < 1e-9, String(long));
  const read = costOf("anthropic", "claude-opus-5-5", 1_000_000, 0, new Date(), { read: 1_000_000 });
  assert.ok(Math.abs(read - 0.2) < 1e-9, String(read));
});

console.log(`${passed} passed`);
