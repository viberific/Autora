/**
 * The phone tools open the Phone window by calling it, not by sending an HTTP request to their own server
 * (server/phone.ts `openPhone`, review R20).
 *
 *   npx tsx tests/phone-open.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-phone-"));
/* A phonedriver that knows no phone: it answers `devices` with nothing. */
const bin = path.join(dir, "phonedriver");
fs.writeFileSync(bin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
process.env.PHONEDRIVER_BIN = bin;
process.env.PHONEDRIVER_HOME = dir;
const { onPhoneChange, openPhone, phoneState } = await import("../server/phone");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("opening the Phone window");

await test("the agent's first phone tool opens the window and says why there is no phone", async () => {
  const told: string[] = [];
  onPhoneChange((session) => told.push(session));
  assert.equal(phoneState("chat-one").open, false);
  const state = await openPhone("chat-one");
  assert.equal(state.open, true);
  assert.match(state.trouble ?? "", /No phone is connected/);
  assert.equal(phoneState("chat-one").open, true, "the window stays open");
  assert.ok(told.includes("chat-one"), "the page is told, so the window appears");
  assert.equal(phoneState("chat-two").open, false, "another chat's window is not opened");
});

await test("opening again keeps when it was first opened", async () => {
  const since = phoneState("chat-one").since;
  await openPhone("chat-one");
  assert.equal(phoneState("chat-one").since, since);
});

const tools = fs.readFileSync(new URL("../server/tools.ts", import.meta.url), "utf8");
await test("no tool calls its own server over HTTP to open a window", async () => {
  assert.doesNotMatch(tools, /fetch\(`http:\/\/127\.0\.0\.1:\$\{[^}]*PORT/);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\nphone-open: ${passed} passed`);
