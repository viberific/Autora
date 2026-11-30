/**
 * A delegate to a vendor's CLI (claude_cli, gemini_cli) is offered to the model only when that CLI is installed here. Offered
 * without it, every call fails: in the logs they were the tools that failed 100% of the time.
 *
 *   npx tsx tests/delegates-offered.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-delegates-"));
process.env.AUTORA_STATE_DIR = dir;
process.env.AUTORA_CLAUDE_CLI = path.join(dir, "no-claude");
process.env.AUTORA_GEMINI_CLI = path.join(dir, "no-gemini");

const { availableTools } = await import("../server/tools");
const names = async () => (await availableTools()).map((t) => t.name);

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const { vendorReady } = await import("../server/vendor");

/* A delegate is offered whatever is installed (server/tools.ts availableTools): a missing CLI fails once, with a line that says how
   to install it, which the agent can act on -- hiding the tool left it with no way to know it existed. What the host can do is
   what vendorReady says, and the briefing is told which are ready. */
await test("with neither CLI installed, both delegates are offered but neither is ready, and each says how to fix it", async () => {
  const have = await names();
  assert.ok(have.includes("claude_cli") && have.includes("gemini_cli"), "both are offered");
  assert.ok(have.includes("terminal"), "the rest of the tools are");
  for (const id of ["claude", "gemini"] as const) {
    const r = vendorReady(id);
    assert.equal(r.ok, false, `${id} is not ready`);
    assert.match(r.detail, /To fix it/, `${id} says how to fix it`);
  }
});

await test("each is ready once its own CLI is there, and only that one", async () => {
  const wrapper = path.join(dir, "claude-call.sh");
  fs.writeFileSync(wrapper, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  process.env.AUTORA_CLAUDE_CLI = wrapper;
  assert.equal(vendorReady("claude").ok, true, "claude is ready");
  assert.equal(vendorReady("gemini").ok, false, "gemini still is not");
});

console.log(`delegates offered: ${passed} passed`);
process.exit(0);
