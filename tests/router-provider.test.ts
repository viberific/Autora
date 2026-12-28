/**
 * Which provider a chat's turn goes to (server/state.ts resolveProvider, server/router.ts): Automatic keeps a chat on the
 * provider that has answered it while that one can still answer, since moving a conversation re-reads all of it with no
 * cache and changes the voice of the replies halfway; a provider set aside (a quota, a rate limit) is left; and a chat's own
 * model, from /model, is used as if Settings named it.
 *
 *   npx tsx tests/router-provider.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-router-provider-"));
process.env.DEEPSEEK_API_KEY = "sk-test-a";
process.env.OPENAI_API_KEY = "sk-test-b";
process.env.AUTORA_AUTO_SUBSCRIPTIONS = "0";

const { resolveProvider, state } = await import("../server/state");
const { answeredBy, clearCooling, coolDown, coolWords, firstToSay, isModelPin, providerBack, restoreSaid, saidSnapshot } = await import("../server/router");
const { perTokenPrice } = await import("../server/providers");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const first = resolveProvider().provider;
const other = first === "openai" ? "deepseek" : "openai";

await test("Automatic keeps a chat on the provider that answered it, while that one can answer", () => {
  assert.ok(["openai", "deepseek"].includes(first), first);
  assert.equal(resolveProvider({ prefer: other }).provider, other, "the chat's own provider, though the other ranks first now");
  assert.equal(resolveProvider({ prefer: "anthropic" }).provider, first, "a provider with no key is not kept");
});

await test("a provider set aside is left, even for a chat it answered", () => {
  coolDown(other, "quota");
  assert.equal(resolveProvider({ prefer: other }).provider, first);
  clearCooling();
});

await test("a chat's own model (/model) is used as named, whatever Automatic would choose", () => {
  const r = resolveProvider({ pin: { provider: other, model: "some-model" }, prefer: first });
  assert.deepEqual([r.provider, r.model, r.problem], [other, "some-model", null]);
  assert.equal(resolveProvider({ pin: { provider: "no-such-vendor", model: "x" } }).provider, first, "an unknown provider is ignored");
  assert.equal(isModelPin({ provider: "openai", model: "gpt" }), true);
  assert.equal(isModelPin({ provider: "", model: "gpt" }), false);
  assert.equal(isModelPin("openai/gpt"), false);
});

await test("the provider that answered a chat is read from its log", () => {
  assert.deepEqual(answeredBy([
    { kind: "usage.turn", payload: { provider: "deepseek", model: "a" } },
    { kind: "turn.user", payload: {} },
    { kind: "usage.turn", payload: { provider: "openai", model: "b" } },
  ]), { provider: "openai", model: "b" });
  assert.equal(answeredBy([{ kind: "turn.user", payload: {} }]), null);
});

await test("a provider named in Settings that is out of credit or not answering is stood in for, until it is back", () => {
  state.provider = "deepseek";
  state.models.deepseek = "deepseek-flash";
  state.models.openai = "gpt-5-nano";
  assert.equal(resolveProvider().provider, "deepseek", "named and able: used as named");
  coolDown("deepseek", "quota");
  const r = resolveProvider();
  assert.deepEqual([r.provider, r.standIn, r.problem], ["openai", "deepseek", null], "the next that can answer stands in");
  coolDown("deepseek", "silent");
  assert.equal(resolveProvider().provider, "openai", "not answering at all counts the same");
  assert.equal(coolWords("silent"), "did not answer");
  assert.equal(coolWords("busy"), "is busy right now (too many requests at once)");
  /* /model's choice for one chat, the same way. */
  const pinned = resolveProvider({ pin: { provider: "deepseek", model: "deepseek-flash" } });
  assert.deepEqual([pinned.provider, pinned.standIn], ["openai", "deepseek"]);
  providerBack("deepseek");
  assert.equal(resolveProvider().provider, "deepseek", "back once it has answered");
});

await test("a stand-in that costs severely more is still taken, with the cost said", () => {
  state.provider = "openai";
  state.models.openai = "gpt-5-nano";
  state.models.deepseek = "deepseek-flash";
  const from = perTokenPrice("openai", "gpt-5-nano")!;
  const to = perTokenPrice("deepseek", "deepseek-flash")!;
  assert.ok(Math.max(to.input / from.input, to.output / from.output) >= 3, "DeepSeek Flash is several times nano's price");
  coolDown("openai", "quota");
  const r = resolveProvider();
  assert.equal(r.provider, "deepseek", "the message goes to the next choice rather than waiting");
  assert.equal(r.standIn, "openai");
  assert.equal(r.held, undefined, "not held back any more");
  assert.match(r.why ?? "", /out of quota or credit.*costs much more/);
  clearCooling();
  state.provider = "auto";
});

await test("an outage is said once: not every round, not in every chat, and again only after the provider came back", () => {
  clearCooling();
  let saved = 0;
  restoreSaid({ anthropic: { why: "quota", at: 1 }, junk: { why: "nonsense", at: 2 } }, () => { saved += 1; });
  assert.equal(firstToSay("anthropic", "quota"), false, "said before the restart: not said again");
  assert.equal(firstToSay("deepseek", "quota"), true, "news the first time");
  assert.equal(firstToSay("deepseek", "quota"), false, "the next round");
  assert.equal(firstToSay("deepseek", "silent"), false, "the next chat, or another reason for the same outage");
  assert.deepEqual(Object.keys(saidSnapshot()).sort(), ["anthropic", "deepseek"], "a malformed entry is skipped");
  assert.equal(providerBack("deepseek"), true, "it answered: was down");
  assert.equal(providerBack("deepseek"), false);
  assert.equal(firstToSay("deepseek", "quota"), true, "a new outage is news again");
  assert.ok(saved >= 3, "each change is told, so it is kept");
  clearCooling();
});

console.log(`\n${passed} passed, 0 failed`);
process.exit(0);
