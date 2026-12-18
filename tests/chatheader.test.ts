/**
 * The chat header's right half and the Mind's big box: the harness log's dot, the model chip's name, a trait in words,
 * and the thinking pill keeping "Auto" when the header is short of room.
 *
 *   npx tsx tests/chatheader.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { newestOpen } from "../src/lib/harnessSeen";
import { modelShort } from "../src/components/ChatStatus";
import { traitWord } from "../src/components/AgentProfile";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

await test("the dot counts only open entries of the harness log", () => {
  assert.equal(newestOpen([]), 0);
  assert.equal(newestOpen([{ lastSeen: 50 }, { lastSeen: 90, fixedAt: 95 }, { lastSeen: 70 }]), 70);
});

await test("the model chip drops a provider prefix and a date stamp", () => {
  assert.equal(modelShort("anthropic/claude-sonnet-5-5-20261001"), "claude-sonnet-5-5");
  assert.equal(modelShort("deepseek-v4.1"), "deepseek-v4.1");
  assert.equal(modelShort("llama3:latest"), "llama3");
});

await test("a trait reads as a word", () => {
  assert.equal(traitWord(90), "strong");
  assert.equal(traitWord(50), "middling");
  assert.equal(traitWord(5), "very low");
});

await test("short of room, the thinking pill on Auto still says Auto, not the gear Auto picked", () => {
  const src = fs.readFileSync(new URL("../src/components/EffortPill.tsx", import.meta.url), "utf8");
  assert.match(src, /const text = compact \? shown\.label : full;/);
});

await test("an open menu in the header does not count as the header's width", () => {
  const src = fs.readFileSync(new URL("../src/lib/railfit.ts", import.meta.url), "utf8");
  assert.match(src, /querySelector\('\[aria-expanded="true"\]'\)\) return;/);
});

console.log(`${passed} passed`);
