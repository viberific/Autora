/**
 * The decisions inside a turn's model call (server/modelcall.ts): what a failure leads to (a lower output limit, the
 * same provider again, the next provider, or the error said), how hard the model is asked to think, and the per-turn
 * bridge a subscription CLI reaches Autora's tools through (server/clibridge.ts bridgeForTurn).
 *
 *   npx tsx tests/modelcall.test.ts
 */
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterFailure, effortFromEnv, saidEchoOf, thinkingFor, FALLBACK_OUTPUT_TOKENS, MODEL_RETRIES } from "../server/modelcall";
import { bridgeForTurn, bridgeRoutes } from "../server/clibridge";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const base = {
  status: 503 as number | null, detail: "Service Unavailable", stalled: false, stalls: 0, delivered: 0, attempt: 0,
  limitRetried: false, outputTokens: 8192, mayMove: false, talkFast: false,
};
const failure = (over: Partial<typeof base>) => afterFailure({ ...base, ...over });
/** A failure that is not about the output limit: retried, set aside, or said. */
const settled = (over: Partial<typeof base>) => {
  const v = failure(over);
  if (v.shrink) throw new Error(`asked to lower the output limit for ${JSON.stringify(over)}`);
  return v;
};

await test("a 400 about the output limit is asked again at the fallback limit, once", () => {
  assert.deepEqual(failure({ status: 400, detail: "max_tokens: 8192 > 4096, which is the maximum" }), { shrink: true });
  assert.equal(failure({ status: 400, detail: "max_tokens too large", limitRetried: true }).shrink, false);
  assert.equal(failure({ status: 400, detail: "max_tokens too large", outputTokens: FALLBACK_OUTPUT_TOKENS }).shrink, false);
  assert.equal(failure({ status: 400, detail: "max_tokens too large", delivered: 12 }).shrink, false);
  // Any other 400 is the request's fault: not retried, and nobody is set aside for it.
  assert.deepEqual(failure({ status: 400, detail: "messages: field required", mayMove: true }), { shrink: false, retryable: false, cool: null });
});

await test("a transient status is retried until the attempts run out, and never once anything was said", () => {
  for (const status of [429, 500, 502, 503, 504, null]) assert.equal(settled({ status }).retryable, true, String(status));
  for (const status of [401, 403, 404, 422]) assert.equal(settled({ status }).retryable, false, String(status));
  assert.equal(settled({ attempt: MODEL_RETRIES - 1 }).retryable, true);
  assert.equal(settled({ attempt: MODEL_RETRIES }).retryable, false);
  assert.equal(settled({ delivered: 1 }).retryable, false);
});

await test("a model that went quiet is retried twice, then given up on", () => {
  const quiet = (stalls: number) => settled({ status: null, detail: "no answer in 90s", stalled: true, stalls }).retryable;
  assert.deepEqual([quiet(1), quiet(2), quiet(3)], [true, true, false]);
});

await test("where the chat may move, a provider that cannot answer is set aside, for the reason that fits", () => {
  const cool = (over: Partial<typeof base>) => settled({ mayMove: true, ...over }).cool;
  assert.equal(cool({ status: 429, detail: "Too Many Requests" }), "rate_limit");
  assert.equal(cool({ status: 402, detail: "Payment Required" }), "quota");
  assert.equal(cool({ status: 401, detail: "invalid api key" }), "auth");
  assert.equal(cool({ status: 503, detail: "The server is overloaded" }), "busy");
  // Went quiet: set aside at once, whatever retries are left.
  assert.equal(cool({ status: null, detail: "no answer", stalled: true, stalls: 1 }), "silent");
  // A 5xx with nothing to name: still retried on the same provider while attempts remain, then set aside as busy.
  assert.equal(cool({ status: 502, detail: "Bad Gateway" }), null);
  assert.equal(cool({ status: 502, detail: "Bad Gateway", attempt: MODEL_RETRIES }), "busy");
  assert.equal(cool({ status: 408, detail: "Request Timeout" }), "busy");
  // Never moved: a chat pinned to its provider, an answer already under way, or talk mode's voice.
  assert.equal(settled({ status: 429, detail: "rate limit" }).cool, null);
  assert.equal(cool({ status: 429, detail: "rate limit", delivered: 5 }), null);
  assert.equal(cool({ status: 429, detail: "rate limit", talkFast: true }), null);
});

const route = (over: { thinking?: "on" | "off"; effort?: "low" | "medium" | "high"; pinned?: boolean } = {}) => ({ thinking: "on" as const, ...over });

await test("a vendor's own failure line, streamed as the answer, is recognised and taken back", () => {
  const limit = "You've hit your weekly limit · resets Dec 29, 9pm (America/Edmonton)";
  // Claude Code streams the limit as its reply, cut short, then reports it in full.
  assert.equal(saidEchoOf("You've hit your weekly limit · resets Dec 29, 9pm (America", `It hit its rate limit or quota. It said: ${limit}`), true);
  assert.equal(saidEchoOf(limit, `It hit its rate limit or quota. It said: ${limit}`), true);
  // A real answer is not mistaken for the error, and neither is nothing at all.
  assert.equal(saidEchoOf("Here is what I found in the file.", `It hit its rate limit or quota. It said: ${limit}`), false);
  assert.equal(saidEchoOf("", `It said: ${limit}`), false);
  assert.equal(saidEchoOf("hi", ""), false);
});

await test("thinking: Fast turns off thinking, at the least effort for a model that takes one", () => {
  const auto = () => { throw new Error("not asked for"); };
  assert.deepEqual(thinkingFor({ takes: true, route: route({ thinking: "off" }), fromEnv: "high", auto, quiet: false }), { thinking: "off", effort: "low" });
  assert.deepEqual(thinkingFor({ takes: false, route: route({ thinking: "off" }), fromEnv: undefined, auto, quiet: false }), { thinking: "off" });
});

await test("thinking: a pinned level wins, then AUTORA_EFFORT, then the route's, then the model's own", () => {
  let asked = 0;
  const auto = () => { asked += 1; return "medium" as const; };
  assert.deepEqual(thinkingFor({ takes: true, route: route({ effort: "low", pinned: true }), fromEnv: "high", auto, quiet: false }), { effort: "low" });
  assert.deepEqual(thinkingFor({ takes: true, route: route({ effort: "low" }), fromEnv: "high", auto, quiet: false }), { effort: "high" });
  assert.deepEqual(thinkingFor({ takes: true, route: route({ effort: "low" }), fromEnv: undefined, auto, quiet: false }), { effort: "low" });
  assert.equal(asked, 0);
  assert.deepEqual(thinkingFor({ takes: true, route: route(), fromEnv: undefined, auto, quiet: false }), { effort: "medium" });
  assert.equal(asked, 1);
  // A model that takes no effort is sent none.
  assert.deepEqual(thinkingFor({ takes: false, route: route({ effort: "high" }), fromEnv: undefined, auto, quiet: false }), {});
});

await test("thinking: the voice, or a Fast turn before it hands over, does not think", () => {
  const auto = () => "high" as const;
  assert.deepEqual(thinkingFor({ takes: true, route: route(), fromEnv: undefined, auto, quiet: true }), { effort: "high", thinking: "off" });
  assert.deepEqual(thinkingFor({ takes: false, route: route(), fromEnv: undefined, auto, quiet: true }), { thinking: "off" });
});

await test("AUTORA_EFFORT is read as one of the three levels, or not at all", () => {
  assert.equal(effortFromEnv(" High "), "high");
  assert.equal(effortFromEnv("low"), "low");
  assert.equal(effortFromEnv("max"), undefined);
  assert.equal(effortFromEnv(""), undefined);
  assert.equal(effortFromEnv(undefined), undefined);
});

await test("the CLI bridge offers the turn's tools but the CLI's own, runs calls one at a time, and closes", async () => {
  const app = express();
  app.use(express.json());
  bridgeRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cli-bridge`;
  try {
    const tools = [
      { name: "panacea_open", description: "Open a piece", parameters: { type: "object" } },
      { name: "terminal", description: "Run a command", parameters: { type: "object" } },
    ];
    let stopped = false;
    let inFlight = 0;
    const ran: string[] = [];
    const bridge = bridgeForTurn({
      tools: () => tools,
      stopped: () => stopped,
      run: async (name, args, at) => {
        inFlight += 1;
        assert.equal(inFlight, 1, "one call at a time");
        await new Promise((r) => setTimeout(r, 20));
        ran.push(`${at}:${name}:${JSON.stringify(args)}`);
        inFlight -= 1;
        return { ok: true, text: `ran ${name}` };
      },
    });
    assert.deepEqual(bridge.names, ["panacea_open", "autora_tool"]);
    const post = async (body: unknown, token = bridge.token) => {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() as { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean } };
    };
    // A family loaded mid-turn shows up in the next list.
    tools.push({ name: "sheet_read", description: "Read a sheet", parameters: { type: "object" } });
    assert.deepEqual((await post({ op: "list" })).body.tools?.map((t) => t.name), ["panacea_open", "sheet_read", "autora_tool"]);

    const calls = await Promise.all([
      post({ op: "call", name: "panacea_open", arguments: { id: "a" } }),
      post({ op: "call", name: "autora_tool", arguments: { name: "sheet_read", args: { id: "b" } } }),
      post({ op: "call", name: "autora_tool", arguments: { name: "terminal", args: { command: "ls" } } }),
      post({ op: "call", name: "autora_tool", arguments: {} }),
    ]);
    assert.deepEqual(ran, ['0:panacea_open:{"id":"a"}', '1:sheet_read:{"id":"b"}']);
    assert.equal(calls[0].body.isError, false);
    assert.match(calls[2].body.content?.[0]?.text ?? "", /not offered to you here/);
    assert.match(calls[3].body.content?.[0]?.text ?? "", /Say which/);

    stopped = true;
    const late = await post({ op: "call", name: "panacea_open", arguments: {} });
    assert.match(late.body.content?.[0]?.text ?? "", /stopped the turn/);
    assert.equal(ran.length, 2);

    bridge.close();
    assert.equal((await post({ op: "list" })).status, 401);
  } finally {
    server.close();
  }
});

console.log(`\n${passed} passed`);
