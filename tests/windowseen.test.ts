/**
 * A window that never came up: which of the two it was (server/windowseen.ts). Its page is open and the editor did not start, which is a
 * fault to fix; or the chat is open in no browser (a job at night), which is nobody's fault, is not waited out, and is not logged as one.
 *
 *   npx tsx tests/windowseen.test.ts
 */
import assert from "node:assert/strict";
import { classifyFailure } from "../server/harnesslog";
import { notShownLine, onSomeoneThere, waitStarted, whereNow } from "../server/windowseen";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const why = (p: Promise<void>) => p.then(() => "", (e: Error) => e.message);

await test("the page is there and the editor never starts: it says so, and it is a fault", async () => {
  onSomeoneThere(() => true);
  const said = await why(waitStarted("s", "The video editor", () => false, 400, 200));
  assert.match(said, /did not start in the page that has this chat open/);
  assert.equal(classifyFailure("video_open", said).fault, "harness");
});

await test("the chat is open nowhere: not waited out, said as it is, and no fault of Autora's or the model's", async () => {
  onSomeoneThere(() => false);
  const from = Date.now(), said = await why(waitStarted("s", "The video editor", () => true, 5_000, 200));
  assert.ok(Date.now() - from < 1_500, "it did not wait the whole time, though the window said it was up before its page was closed");
  assert.match(said, /open in none now/);
  assert.equal(classifyFailure("video_open", said).fault, "unclear");
  assert.match(notShownLine("s", "plan.docx", "the Documents window"), /is there when the person opens this chat/);
});

await test("a page that comes back meanwhile (a phone that woke) is waited for", async () => {
  let there = false;
  onSomeoneThere(() => there);
  setTimeout(() => { there = true; }, 250);
  assert.equal(await why(waitStarted("s", "The music window", () => there, 3_000, 600)), "");
});

await test("in a chat nobody has open: a document is made and opened without a failed step, and a song says what waits for the person", async () => {
  const app = await startApp();
  try {
    const steps = [{ tools: [{ name: "office_create", args: { type: "docx", name: "plan", markdown: "# Plan" } }] }, { tools: [{ name: "office_open", args: { file: "plan.docx" } }] }, { tools: [{ name: "studio_play", args: { action: "play" } }] }];
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : req.tools.length === 0 ? { text: "SKIP" } : steps.shift() ?? { text: "Done." };
    const done = await app.turn(await app.newSession("night", "build"), "make the plan and open it", 90_000);
    assert.ok(done.some((e) => e.kind.startsWith("tool.")), "it worked");
    const said = app.seen.flatMap((r) => r.messages.filter((m) => m.role === "tool").map((m) => JSON.stringify(m.content))).join("\n");
    assert.match(said, /plan\.docx is loaded in the [A-Za-z ]+ window and is there when the person opens this chat/);
    assert.match(said, /The music window works in the person's browser, and this chat is open in none now/);
    assert.doesNotMatch(said, /reload the page/);
    assert.deepEqual((await app.api("GET", "/api/harness-issues")).body.issues, []);
  } finally { await app.stop(); }
});

await test("where a file can be seen: in its window, or, with the chat open nowhere, when they come back (P2-C3)", async () => {
  onSomeoneThere(() => true);
  assert.equal(whereNow("s", "the Documents window"), "It is open in the Documents window.");
  onSomeoneThere(() => false);
  assert.match(whereNow("s", "the Documents window"), /^Nobody has this chat open now.*in the Documents window when/);
  onSomeoneThere(() => true);
});

console.log(`\n${passed} passed`);
