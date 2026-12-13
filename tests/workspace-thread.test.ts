/**
 * A provider's error is shown where the person looks, on a phone too: it is not one of the hidden steps, and the folded
 * conversation shows it when nothing was said after it (the person, 2026-12-13).
 *
 *   npx tsx tests/workspace-thread.test.ts
 */
import assert from "node:assert/strict";
import type { Cell } from "../src/lib/derive";
import { hiddenStepCount, isDetailCell, lastProblem } from "../src/lib/workspaceThread";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const bad = { kind: "note", seq: 9, tone: "bad", text: "OpenAI (gpt-x) did not answer: 401 invalid key" } as Cell;
const plain = { kind: "note", seq: 5, tone: "plain", text: "Compacted." } as Cell;

test("an error note is not a hidden step; a plain note still is", () => {
  assert.equal(isDetailCell(bad), false);
  assert.equal(isDetailCell(plain), true);
  assert.equal(hiddenStepCount([plain, bad]), 1);
});

test("the folded conversation gets the last error when nothing was said after it, and not once a reply came", () => {
  assert.equal(lastProblem([plain, bad], 3), bad.kind === "note" ? bad.text : null);
  assert.equal(lastProblem([plain, bad], 12), null, "a reply after it: the error is old news");
  assert.equal(lastProblem([plain], 3), null);
});

console.log(`\n${passed} passed`);
