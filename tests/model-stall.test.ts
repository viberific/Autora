/**
 * A model that goes quiet is given up on, not waited on for ever.
 *
 * The agent "hung": a turn spun with nothing happening because the main model call had no deadline. A vendor that is
 * busy (DeepSeek, measured) holds the request open and sends only `: keep-alive` comments, and the turn waited on the
 * open socket for as long as the vendor kept it there. The stall guard in streamChat gives up once nothing of the
 * answer has come for the model's quiet limit (server/modelprofile.ts quietLimits), with a StallError the loop retries.
 *
 * Also DeepSeek's own ways of ending a reply it could not give: `insufficient_system_resource` before a word (asked
 * again, like a 503), the same after some words (the turn is told it was cut short), and a stream that closes with
 * nothing in it (asked again, not read as an empty answer).
 *
 * The body is read off a real HTTP server, as in thinking-off.test.ts.
 *
 *   npx tsx tests/model-stall.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autora-model-stall-"));
const { streamChat, ProviderError, StallError, stallGuard } = await import("../server/llm");
const { quietLimits } = await import("../server/modelprofile");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const data = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;
type Script = (res: http.ServerResponse) => void;
let script: Script = () => undefined;
const open = new Set<http.ServerResponse>();
const vendor = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    open.add(res);
    res.on("close", () => open.delete(res));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    script(res);
  });
});
vendor.listen(0);
await new Promise((r) => vendor.once("listening", r));
const base = `http://127.0.0.1:${(vendor.address() as { port: number }).port}/v1`;

const ask = (signal?: AbortSignal) => streamChat({
  provider: "deepseek", model: "deepseek-flash", key: "k", baseUrl: base,
  system: "", messages: [{ role: "user", text: "hi" }], signal,
}, () => undefined);

/* One second each, so the test takes seconds. */
process.env.AUTORA_MODEL_WAIT_S = "1";
process.env.AUTORA_MODEL_IDLE_S = "1";

await test("a vendor that answers nothing at all is given up on as stalled", async () => {
  script = () => undefined;
  const started = Date.now();
  await assert.rejects(ask(), (err: unknown) => err instanceof StallError && /sent nothing back for 1s/.test((err as Error).message));
  assert.ok(Date.now() - started < 5000, "within a few seconds of the limit");
});

await test("keep-alive comments are not the model speaking", async () => {
  script = (res) => {
    const beat = setInterval(() => res.write(": keep-alive\n\n"), 200);
    res.on("close", () => clearInterval(beat));
  };
  await assert.rejects(ask(), (err: unknown) => err instanceof StallError);
});

await test("a model that stops partway through is given up on as well", async () => {
  script = (res) => { res.write(data({ choices: [{ delta: { reasoning_content: "thinking" } }] })); };
  await assert.rejects(ask(), (err: unknown) => err instanceof StallError && /partway/.test((err as Error).message));
});

await test("a long answer that keeps coming is never cut short, however long it takes in all", async () => {
  script = (res) => {
    let n = 0;
    const beat = setInterval(() => {
      n += 1;
      if (n <= 8) return void res.write(data({ choices: [{ delta: { reasoning_content: "." } }] }));
      clearInterval(beat);
      res.write(data({ choices: [{ delta: { content: "done" } }] }));
      res.write(data({ choices: [{ delta: {}, finish_reason: "stop" }] }));
      res.end("data: [DONE]\n\n");
    }, 400);
    res.on("close", () => clearInterval(beat));
  };
  const turn = await ask();
  assert.equal(turn.text, "done");
  assert.equal(turn.reasoning, "........");
});

await test("Stop is Stop, not a stall", async () => {
  script = () => undefined;
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(ask(stop.signal), (err: unknown) => !(err instanceof StallError));
});

await test("DeepSeek out of capacity before a word is a 503, asked again", async () => {
  script = (res) => {
    res.write(data({ choices: [{ delta: { content: "" }, finish_reason: "insufficient_system_resource" }] }));
    res.end("data: [DONE]\n\n");
  };
  await assert.rejects(ask(), (err: unknown) => err instanceof ProviderError && err.status === 503 && !(err instanceof StallError));
});

await test("DeepSeek out of capacity after some words is an answer cut short", async () => {
  script = (res) => {
    res.write(data({ choices: [{ delta: { content: "Half of" } }] }));
    res.write(data({ choices: [{ delta: {}, finish_reason: "insufficient_system_resource" }] }));
    res.end("data: [DONE]\n\n");
  };
  const turn = await ask();
  assert.equal(turn.text, "Half of");
  assert.equal(turn.interrupted, true);
});

await test("a stream that closes with nothing in it is a failure to retry, not an empty answer", async () => {
  script = (res) => res.end(": keep-alive\n\n");
  await assert.rejects(ask(), (err: unknown) => err instanceof ProviderError && err.status === null && /closed before/.test((err as Error).message));
});

await test("an ordinary answer is untouched", async () => {
  script = (res) => {
    res.write(data({ choices: [{ delta: { content: "hi" } }] }));
    res.write(data({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    res.end("data: [DONE]\n\n");
  };
  const turn = await ask();
  assert.equal(turn.text, "hi");
  assert.equal(turn.interrupted, undefined);
});

delete process.env.AUTORA_MODEL_WAIT_S;
delete process.env.AUTORA_MODEL_IDLE_S;

await test("quiet limits: minutes for most, longer for hidden reasoning and local servers", async () => {
  const deepseek = quietLimits("deepseek", "deepseek-flash", "https://api.deepseek.com/v1");
  assert.deepEqual(deepseek, { firstMs: 120_000, idleMs: 90_000 });
  assert.ok(quietLimits("openai", "o3").firstMs > deepseek.firstMs, "OpenAI reasoning thinks without a word");
  assert.ok(quietLimits("openrouter", "openai/gpt-5.1").firstMs > deepseek.firstMs);
  assert.ok(quietLimits("local", "qwen3", "http://localhost:8000/v1").firstMs > deepseek.firstMs);
});

await test("the guard's timer does not outlive it", async () => {
  const guard = stallGuard({ firstMs: 50, idleMs: 50 });
  guard.dispose();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(guard.signal.aborted, false);
  assert.equal(guard.stalled, null);
});

for (const res of open) res.destroy();
vendor.close();
console.log(`model-stall: ${passed} passed`);
