/**
 * Roles: which model does which part of the work.
 *
 * Checked here: the main model does every round, planning and building alike
 * (there is no planner role); background work keeps its old rule (talk mode's
 * model, else the main one) unless a background model or the environment says
 * otherwise; the context window counts every model that may answer the
 * conversation; the settings round-trip, a planner saved by an older version is
 * ignored, and the task ledger still reads tasks that recorded one. A background
 * model may be another provider's, reached with that provider's own key, and
 * falls back to the main model (saying why) when that key is gone. An
 * Organization agent's own model replaces the main model for its chat, on its
 * own provider when that can be reached, says why when it cannot, and is never
 * set on the lead. Anthropic is sent tool ids it accepts, unique and paired,
 * whoever made the calls.
 *
 *   npx tsx tests/roles.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-roles-"));
process.env.AUTORA_STATE_DIR = dir;

const { agentModelFor, backgroundTarget, conversationTargets, mainTarget, modelForGear, taskModelChoice } = await import("../server/roles");
const { state, resolveProvider, stateFilePath } = await import("../server/state");
const { openTask, closeTask, taskSummary } = await import("../server/taskledger");
const { anthropicMessages } = await import("../server/llm");
const { createAgent, updateAgent, getAgent, agentLine, LEAD_ID } = await import("../server/agents");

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

const main = { provider: "deepseek", key: "k-ds", baseUrl: "https://ds" };
const at = (model: string, provider = "deepseek") =>
  ({ provider, model, key: `k-${provider}`, baseUrl: `https://${provider}` });
const roles = (over: Partial<{ model: string; fastModel: string; background: ReturnType<typeof at> | null }> = {}) => ({
  ...main, model: "cheap", fastModel: "", background: null, ...over,
});
const model = (t: { model: string }) => t.model;

await test("the main model is the target of the work", () => {
  assert.deepEqual(mainTarget(roles()), { ...main, model: "cheap" });
});

await test("background work keeps its old rule unless told otherwise", () => {
  assert.equal(model(backgroundTarget(roles())), "cheap");
  assert.equal(model(backgroundTarget(roles({ fastModel: "fast" }))), "fast");
  assert.deepEqual(backgroundTarget(roles({ fastModel: "fast", background: at("tiny", "openai") })), at("tiny", "openai"));
  /* The environment's override is a model of the main provider. */
  assert.deepEqual(backgroundTarget(roles({ background: at("tiny", "openai") }), " env-model "), { ...main, model: "env-model" });
  assert.equal(model(backgroundTarget(roles({ background: at("tiny") }), "  ")), "tiny");
  /* With nothing named, a cheaper model of the same provider when the price list has one; anything named still wins. */
  assert.equal(model(backgroundTarget(roles(), undefined, "flash")), "flash");
  assert.equal(model(backgroundTarget(roles({ fastModel: "fast" }), undefined, "flash")), "fast");
  assert.equal(model(backgroundTarget(roles(), undefined, null)), "cheap");
});

await test("the cheaper sibling is the provider's priced default, only when it costs at most half the main model", async () => {
  const { cheaperSibling } = await import("../server/providers");
  assert.equal(cheaperSibling("anthropic", "claude-opus-4-1"), "claude-haiku-5-5");
  assert.equal(cheaperSibling("anthropic", "claude-haiku-5-5"), null, "already the cheap one");
  assert.equal(cheaperSibling("openai", "gpt-4o-mini"), null);
  assert.equal(cheaperSibling("openai", "some-unlisted-model"), null, "never a guess against an unpriced model");
  assert.equal(cheaperSibling("local", "llama3"), null);
});

await test("the context window counts every model that may answer, on its own provider", () => {
  const names = (list: { provider: string; model: string }[]) => list.map((t) => `${t.provider}/${t.model}`);
  assert.deepEqual(names(conversationTargets(roles())), ["deepseek/cheap"]);
  assert.deepEqual(names(conversationTargets(roles(), "fast")), ["deepseek/cheap", "deepseek/fast"]);
  assert.deepEqual(names(conversationTargets(roles(), "cheap")), ["deepseek/cheap"]);
});

await test("the settings carry the roles to the resolved provider, on any provider with a key", () => {
  /* Hermetic: an env key on this machine must not choose the provider. */
  const envBefore = { ...process.env };
  for (const k of ["OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "OPENROUTER_API_KEY", "ORCA_ROUTER_API_KEY", "ORCA_API_KEY"]) delete process.env[k];
  state.provider = "auto";
  state.usage = [];
  state.keys.anthropic = "sk-ant-test";
  state.models.anthropic = "claude-haiku-4-5";
  state.keys.deepseek = "sk-test";
  state.models.deepseek = "deepseek-flash";
  /* The cheap vendor does the work; the background model, chosen under Automatic, sits on the dear one. */
  state.autoRoles = { background: { provider: "anthropic", model: "claude-haiku-4-5" } };
  let r = resolveProvider();
  assert.equal(r.provider, "deepseek", "the cheaper per-call vendor is chosen");
  assert.equal(r.model, "deepseek-flash");
  assert.equal(r.background?.provider, "anthropic");
  assert.equal(r.background?.model, "claude-haiku-4-5");
  assert.equal(r.background?.key, "sk-ant-test", "the background model is reached with Anthropic's own key");
  assert.deepEqual(r.roleProblems, []);

  /* Anthropic's key removed: the main model does that work, and Settings says why. */
  delete state.keys.anthropic;
  r = resolveProvider();
  assert.equal(r.background, null);
  assert.match(r.roleProblems.join(" "), /background model \(claude-haiku-4-5\) is on Anthropic[^,]*, which has no key/);

  state.autoRoles = {};
  assert.equal(resolveProvider().background, null, "deepseek-flash has no cheaper sibling for Automatic to fill in");
  Object.assign(process.env, envBefore);
});


await test("a named provider answers with itself: its own models by task, never another provider's", () => {
  const envBefore = { ...process.env };
  for (const k of ["OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "OPENROUTER_API_KEY", "ORCA_ROUTER_API_KEY", "ORCA_API_KEY"]) delete process.env[k];
  state.provider = "anthropic";
  state.keys.anthropic = "sk-ant-test";
  state.models.anthropic = "claude-haiku-4-5";
  state.autoRoles = { background: { provider: "deepseek", model: "deepseek-flash" }, hard: { provider: "deepseek", model: "deepseek-v4-pro" } };
  state.keys.deepseek = "sk-test";
  const r = resolveProvider();
  assert.equal(r.model, "claude-haiku-4-5");
  assert.equal(r.background, null, "no background model behind a named provider");
  /* What the message asks still picks the model, among the named provider's own: Haiku 5.5 for a quick ask; Opus costs
     four times Haiku 4.5, too dear to take on its own; never DeepSeek, though a hard-tasks model is saved there. */
  assert.equal(r.tasks?.quick?.provider, "anthropic");
  assert.equal(r.tasks?.quick?.model, "claude-haiku-5-5");
  assert.equal(r.tasks?.hard ?? null, null);
  state.models.anthropic = "claude-sonnet-5-5";
  const sonnet = resolveProvider();
  assert.equal(sonnet.tasks?.hard?.model, "claude-opus-5-5", "from Sonnet, Opus is its hard-tasks model");
  assert.equal(sonnet.tasks?.quick?.model, "claude-haiku-5-5");
  /* A chat's own model (/model) is that one model. */
  assert.equal(resolveProvider({ pin: { provider: "anthropic", model: "claude-sonnet-5-5" } }).tasks, undefined, "a /model choice is held");
  state.models.anthropic = "claude-haiku-4-5";
  assert.deepEqual(r.roleProblems, []);

  /* The same settings, on Automatic: the cheapest vendor is chosen and the roles chosen under it resolve. */
  state.usage = [];
  state.provider = "auto";
  const auto = resolveProvider();
  assert.equal(auto.provider, "deepseek");
  assert.equal(auto.background?.model, "deepseek-flash");
  assert.equal(auto.tasks?.hard?.model, "deepseek-v4-pro");

  state.autoRoles = {};
  state.provider = "deepseek";
  Object.assign(process.env, envBefore);
});

await test("Automatic never picks a router, and says so when only routers are connected", () => {
  const envBefore = { ...process.env };
  for (const k of ["OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "OPENROUTER_API_KEY", "ORCA_ROUTER_API_KEY", "ORCA_API_KEY"]) delete process.env[k];
  state.keys.deepseek = "";
  state.keys.anthropic = "";
  state.keys.openrouter = "sk-or-test";
  state.keys.orcarouter = "";
  state.models.openrouter = "z-ai/glm-5.3-flash";
  state.provider = "auto";
  const r = resolveProvider();
  assert.equal(r.provider, "");
  assert.ok(r.problem);
  assert.match(r.problem, /does not choose a router/);
  assert.match(r.problem, /OpenRouter/);

  /* A direct vendor with a key is chosen over nothing, routers never. */
  state.keys.deepseek = "sk-test";
  const direct = resolveProvider();
  assert.equal(direct.provider, "deepseek");

  /* Nothing at all: the old plain message. */
  state.keys.deepseek = "";
  state.keys.openrouter = "";
  const none = resolveProvider();
  assert.ok(none.problem);
  assert.match(none.problem, /No provider is connected yet/);

  state.provider = "openrouter";
  state.keys.deepseek = "sk-test";
  Object.assign(process.env, envBefore);
});

await test("the task ledger files a task under the model that ran it", () => {
  const id = openTask({ session: "s1", provider: "deepseek", model: "cheap", version: "1.0.0", automated: false });
  closeTask(id, "finished", 1);
  const summary = taskSummary();
  const row = summary.recent.find((r) => r.id === id)!;
  assert.deepEqual([row.model, row.planner], ["cheap", null]);
  assert.deepEqual(summary.cells.map((c) => `${c.planner ?? "-"}>${c.model}`), ["->cheap"]);
});

await test("an agent's own model builds its chat, on its own provider when it can be reached", () => {
  const active = roles({ model: "deepseek-flash", fastModel: "deepseek-flash", background: at("deepseek-v4-pro") });
  const reach = (id: string) => (id === "openrouter" ? { key: "k-or", baseUrl: "https://or" } : null);
  const none = agentModelFor(active, { name: "Ada" }, reach);
  assert.equal(none.active, active, "no model of its own: Settings' choice, untouched");
  assert.equal(none.note, null);
  const own = agentModelFor(active, { name: "Ada", model: { provider: "deepseek", model: "deepseek-v4-pro" } }, reach);
  assert.equal(own.active.model, "deepseek-v4-pro");
  assert.equal(own.active.key, "k-ds");
  assert.deepEqual(own.active.background, active.background, "the background model stays Settings' own");
  const there = agentModelFor(active, { name: "Ada", model: { provider: "openrouter", model: "z-ai/glm" } }, reach);
  assert.deepEqual(
    [there.active.provider, there.active.model, there.active.key, there.active.baseUrl, there.active.fastModel],
    ["openrouter", "z-ai/glm", "k-or", "https://or", ""],
    "another provider's model, reached with that provider's key",
  );
  assert.equal(there.note, null);
  const lost = agentModelFor(active, { name: "Ada", model: { provider: "anthropic", model: "claude" } }, reach, (id) => id.toUpperCase());
  assert.equal(lost.active.model, "deepseek-flash", "a provider with no key is never called");
  assert.match(lost.note ?? "", /Ada's model \(claude\) is on ANTHROPIC, which has no key now, so it runs on deepseek-flash/);
  assert.equal(agentModelFor({ ...roles(), provider: "" }, { name: "Ada", model: { provider: "x", model: "y" } }, reach).note, null);
});

await test("Anthropic is sent tool ids it accepts: safe, unique, and paired with their results", () => {
  /* A history another vendor wrote: Gemini's ids repeat every round, and a gateway's carry a colon. */
  const messages = [
    { role: "user" as const, text: "go" },
    { role: "assistant" as const, calls: [{ id: "read_file-0", name: "read_file", args: { path: "a" } }] },
    { role: "tool" as const, replies: [{ id: "read_file-0", name: "read_file", result: "A", ok: true }] },
    { role: "assistant" as const, calls: [
      { id: "read_file-0", name: "read_file", args: { path: "b" } },
      { id: "functions.terminal:1", name: "terminal", args: { command: "ls" } },
    ] },
    { role: "tool" as const, replies: [
      { id: "functions.terminal:1", name: "terminal", result: "ls out", ok: true },
      { id: "read_file-0", name: "read_file", result: "B", ok: true },
    ] },
    { role: "assistant" as const, calls: [{ id: "toolu_01AbC", name: "read_file", args: {} }] },
    { role: "tool" as const, replies: [{ id: "toolu_01AbC", name: "read_file", result: "C", ok: true }] },
  ];
  const out = anthropicMessages({ provider: "anthropic", model: "m", key: "", baseUrl: "", system: "", messages });
  const uses = out.flatMap((m: any) => m.content.filter((b: any) => b.type === "tool_use"));
  const results = out.flatMap((m: any) => m.content.filter((b: any) => b.type === "tool_result"));
  const ids = uses.map((b: any) => b.id);
  assert.equal(new Set(ids).size, ids.length, "every id once");
  for (const id of ids) assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(ids.includes("toolu_01AbC"), "an id Anthropic made itself is left as it was");
  /* Each result answers the call it was made for. */
  const byId = new Map(uses.map((b: any) => [b.id, b]));
  const path = (r: any) => (byId.get(r.tool_use_id) as any)?.input?.path ?? (byId.get(r.tool_use_id) as any)?.input?.command;
  assert.deepEqual(results.map((r: any) => [r.content, path(r)]), [["A", "a"], ["ls out", "ls"], ["B", "b"], ["C", undefined]]);
});

await test("an agent's model is saved, cleared, checked, and never the lead's", () => {
  const ada = createAgent({ name: "Ada", role: "Coder", model: { provider: "deepseek", model: "deepseek-v4-pro" } });
  assert.deepEqual(getAgent(ada.id)?.model, { provider: "deepseek", model: "deepseek-v4-pro" });
  assert.match(agentLine(getAgent(ada.id)!), /Builds on deepseek-v4-pro\./, "the lead is told, to route work");
  updateAgent(ada.id, { role: "Senior coder" });
  assert.equal(getAgent(ada.id)?.model?.model, "deepseek-v4-pro", "an edit that does not mention it keeps it");
  updateAgent(ada.id, { model: null });
  assert.equal(getAgent(ada.id)?.model, undefined);
  assert.doesNotMatch(agentLine(getAgent(ada.id)!), /Builds on/);
  updateAgent(ada.id, { model: { provider: "deepseek", model: "  " } });
  assert.equal(getAgent(ada.id)?.model, undefined, "a blank model is the main model");
  assert.throws(() => updateAgent(ada.id, { model: "deepseek-v4-pro" }), /provider, model/);
  assert.throws(() => updateAgent(ada.id, { model: { provider: "", model: "m" } }), /which provider/);
  updateAgent(LEAD_ID, { model: { provider: "deepseek", model: "deepseek-v4-pro" } });
  assert.equal(getAgent(LEAD_ID)?.model, undefined, "the lead's model is Settings'");
});

await test("by task: Fast and Low use the quick-tasks model, High the hard-tasks one, anything unset the main model", () => {
  const tasks = { quick: at("haiku", "anthropic"), hard: at("opus", "anthropic") };
  const sonnet = at("sonnet", "anthropic");
  assert.equal(modelForGear(sonnet, "fast", tasks).model, "haiku");
  assert.equal(modelForGear(sonnet, "light", tasks).model, "haiku");
  assert.equal(modelForGear(sonnet, "standard", tasks).model, "sonnet");
  assert.equal(modelForGear(sonnet, "deep", tasks).model, "opus");
  assert.equal(modelForGear(sonnet, "deep", { quick: tasks.quick, hard: null }).model, "sonnet", "unset: the main model");
  /* A task's model may be on another provider, with that provider's key. */
  assert.deepEqual(modelForGear(sonnet, "deep", { quick: null, hard: at("big", "openai") }), at("big", "openai"));
});

await test("by task, within the cost rules: a model is not switched when that only re-reads a long chat", () => {
  const now = 10_000_000;
  const T = (m: string) => at(m, "anthropic");
  const base = {
    main: T("sonnet"), tasks: { quick: T("haiku"), hard: T("opus") }, now, cacheMs: 5 * 60_000, gearChanged: false,
    windowOf: (m: { model: string }) => (m.model === "haiku" ? 200_000 : 1_000_000),
  };
  const warm = (model: string) => ({ provider: "anthropic", model, at: now - 60_000 });
  const pick = (over: Partial<Parameters<typeof taskModelChoice>[0]>) => {
    const c = taskModelChoice({ ...base, gear: "standard", last: null, chatTokens: 0, ...over });
    return { model: c.target.model, held: c.held };
  };
  // A new chat, or a short one: the task's model, a re-read costs little.
  assert.equal(pick({ gear: "fast" }).model, "haiku");
  assert.equal(pick({ gear: "fast", last: warm("sonnet"), chatTokens: 8_000 }).model, "haiku");
  // Long and warm: down to the cheaper model is held, said in words.
  const held = pick({ gear: "fast", last: warm("sonnet"), chatTokens: 60_000 });
  assert.equal(held.model, "sonnet");
  assert.match(held.held ?? "", /re-read the 60k-token chat without its cache/);
  // Long but cold: everything is re-read anyway, so the task's model costs nothing more.
  assert.deepEqual(pick({ gear: "fast", last: { provider: "anthropic", model: "sonnet", at: now - 10 * 60_000 }, chatTokens: 60_000 }), { model: "haiku", held: undefined });
  // Long and warm on the quick model: stays there for more quick work, and for standard work the router did not move.
  assert.equal(pick({ gear: "light", last: warm("haiku"), chatTokens: 60_000 }).model, "haiku");
  assert.equal(pick({ gear: "standard", last: warm("haiku"), chatTokens: 60_000 }).model, "haiku");
  // Up when the router changed the gear on this long chat (plainly different work, or asked): worth one re-read.
  assert.equal(pick({ gear: "standard", gearChanged: true, last: warm("haiku"), chatTokens: 60_000 }).model, "sonnet");
  assert.equal(pick({ gear: "deep", gearChanged: true, last: warm("sonnet"), chatTokens: 60_000 }).model, "opus");
  // ...but never down on that account.
  assert.equal(pick({ gear: "fast", gearChanged: true, last: warm("opus"), chatTokens: 60_000 }).model, "opus");
  // Never onto a model the chat would not fit in.
  const tooLong = pick({ gear: "fast", chatTokens: 180_000 });
  assert.equal(tooLong.model, "sonnet");
  assert.match(tooLong.held ?? "", /too long for haiku/);
  // The same model id on another provider is another model (its cache is its own).
  assert.equal(pick({ gear: "fast", last: { provider: "openrouter", model: "haiku", at: now - 60_000 }, chatTokens: 60_000 }).model, "sonnet");
});

await test("Automatic fills each role in itself, from the provider's own models", async () => {
  const { autoRoleModel } = await import("../server/providers");
  assert.equal(autoRoleModel("anthropic", "claude-sonnet-4-5", "quick"), "claude-haiku-5-5");
  assert.equal(autoRoleModel("anthropic", "claude-sonnet-4-5", "talk"), "claude-haiku-5-5");
  assert.equal(autoRoleModel("anthropic", "claude-sonnet-4-5", "background"), "claude-haiku-5-5");
  assert.equal(autoRoleModel("anthropic", "claude-haiku-5-5", "quick"), "", "already the quick one: the main model");
  assert.equal(autoRoleModel("anthropic", "claude-haiku-5-5", "hard"), "", "opus costs far more than haiku: never taken on its own");
  assert.equal(autoRoleModel("openai", "gpt-5", "hard"), "", "already the hard one");
  assert.equal(autoRoleModel("deepseek", "deepseek-flash", "quick"), "", "no quicker model listed");
  assert.equal(autoRoleModel("claude-cli", "sonnet", "quick"), "haiku", "a subscription is not billed per token");
  assert.equal(autoRoleModel("claude-cli", "sonnet", "hard"), "opus");
  assert.equal(autoRoleModel("local", "llama3", "hard"), "");
});

await test("a role chosen under Automatic is saved, used on its own provider, and given back", async () => {
  const { setAutoRole, autoRoleTarget } = await import("../server/state");
  state.keys.anthropic = "sk-ant-test";
  setAutoRole("quick", { provider: "deepseek", model: "deepseek-flash" });
  assert.deepEqual(state.autoRoles?.quick, { provider: "deepseek", model: "deepseek-flash" });
  const t = autoRoleTarget("quick", "anthropic", "claude-sonnet-4-5");
  assert.deepEqual([t.target?.provider, t.target?.model, t.chosen], ["deepseek", "deepseek-flash", true]);
  /* Talk mode's voice is the main provider's: a choice on another waits until Automatic is there. */
  setAutoRole("talk", { provider: "deepseek", model: "deepseek-flash" });
  assert.deepEqual([autoRoleTarget("talk", "anthropic", "claude-sonnet-4-5").target?.model, autoRoleTarget("talk", "anthropic", "claude-sonnet-4-5").chosen], ["claude-haiku-5-5", false]);
  setAutoRole("quick", null);
  setAutoRole("talk", null);
  assert.deepEqual(state.autoRoles, {});
  assert.equal(autoRoleTarget("quick", "anthropic", "claude-sonnet-4-5").target?.model, "claude-haiku-5-5", "back to Automatic's own");
});

await test("talk mode's and the background model saved per provider before become Automatic's", async () => {
  const { execFileSync } = await import("node:child_process");
  const old = fs.mkdtempSync(path.join(os.tmpdir(), "autora-roles-old-"));
  fs.writeFileSync(path.join(old, path.basename(stateFilePath())), JSON.stringify({
    provider: "anthropic",
    fastModels: { anthropic: "claude-haiku-5-5", openai: "gpt-5-nano" },
    backgroundModels: { anthropic: "deepseek-flash" },
    backgroundProviders: { anthropic: "deepseek" },
  }));
  const out = execFileSync(process.execPath, ["--import", "tsx", "-e",
    `const { state } = await import(${JSON.stringify(path.resolve("server/state.ts"))}); console.log(JSON.stringify(state.autoRoles));`,
  ], { env: { ...process.env, AUTORA_STATE_DIR: old }, encoding: "utf8" });
  assert.deepEqual(JSON.parse(out.trim().split("\n").pop()!), {
    talk: { provider: "anthropic", model: "claude-haiku-5-5" },
    background: { provider: "deepseek", model: "deepseek-flash" },
  });
});

console.log(`\n${passed} passed`);
