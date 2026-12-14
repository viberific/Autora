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

const { resolveProvider } = await import("../server/state");
const { answeredBy, clearCooling, coolDown, isModelPin } = await import("../server/router");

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

console.log(`\n${passed} passed, 0 failed`);
process.exit(0);
