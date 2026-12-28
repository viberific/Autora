/**
 * Automatic's router (server/router.ts): Fast or thinking, and how hard, from the message; thinking harder when a turn
 * goes badly; a signed-in subscription before a paid key, and a provider that just hit its limit set aside.
 *
 * The corpus below is the accuracy check: messages of the kinds people send Autora, each with the gear a person would
 * expect. A change to the rules must keep every one of them where it is (or move the expectation, with a reason).
 *
 *   npx tsx tests/router.test.ts
 */
import assert from "node:assert/strict";
import {
  clearCooling, coolDown, coolReasonFor, coolSentence, coolWordsFor, coolingFor, coolingReset, coolingUntil, lastTurnOf, rankProviders, resetAfterMs, restoreCooling, coolingSnapshot, routeTurn, stepUp, switchCost, type Gear,
} from "../server/router";
import { perTokenPrice } from "../server/providers";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ok  ${name}`); } catch (err) { failed++; console.error(`  FAIL ${name}\n`, err); }
}

/** Messages and the gear a person would expect for each. "fast" = no thinking; "light" = a little; "standard"; "deep". */
const CORPUS: Array<[string, Gear | Gear[]]> = [
  // Small, named edits and lookups: no thinking.
  ["rename the file to notes.md", "fast"],
  ["fix the typo in the title", "fast"],
  ["make the heading bold", "fast"],
  ["change the background colour to blue", "fast"],
  ["delete the last row", "fast"],
  ["what time is it in Tokyo?", "fast"],
  ["open the spreadsheet", "fast"],
  ["undo that", "fast"],
  ["translate this paragraph into French", ["fast", "light"]],
  ["just tell me the answer, no need to explain", "fast"],
  ["quickly, what's the capital of Australia?", "fast"],
  ["add a row for March", "fast"],
  // Everyday work: thinking a little, or the model's usual.
  ["Write a one page document on cats.", ["light", "standard"]],
  ["make me a slide deck about our Q3 results", ["light", "standard"]],
  ["draft an email to the team about the offsite next week", ["light", "standard"]],
  ["add a dark mode toggle to the settings page", ["light", "standard"]],
  ["summarize this article for me", ["fast", "light"]],
  // Work that rewards thinking.
  ["why does the login page crash when I submit an empty form?", ["standard", "deep"]],
  ["refactor the auth module to use the new session store", ["standard", "deep"]],
  ["what's the best way to structure the database for multi-tenant billing? compare the options", "deep"],
  ["the build is broken after the upgrade, figure out what's causing it", "deep"],
  ["design an architecture for syncing offline edits between devices, with the trade-offs", "deep"],
  ["investigate why the tests are flaky on CI", "deep"],
  ["optimize the image pipeline, it's too slow on large files", ["standard", "deep"]],
  ["build me a budgeting app with a database and login", ["standard", "deep"]],
  ["TypeError: Cannot read properties of undefined (reading 'map')\n    at List (src/List.tsx:12:20)\n    at renderWithHooks (react-dom.js:1:1)", ["standard", "deep"]],
  ["1. move the nav to the left\n2. add a search box\n3. make the cards wider\n4. fix the footer on mobile", ["standard", "deep"]],
  // Fresh messages, checked after the rules were first tuned (kept here so a later change cannot undo them).
  ["make the font bigger in the second paragraph", "fast"],
  ["change the title to Weekly Report", "fast"],
  ["add page numbers", "fast"],
  ["send the deck to Dana", "fast"],
  ["what's 15% of 240", "fast"],
  ["list my files", "fast"],
  ["hi can you help me with something", ["light", "standard"]],
  ["write a cover letter for a junior designer role", ["light", "standard"]],
  ["can you explain how compound interest works", ["light", "standard"]],
  ["help me plan a 5 day trip to Japan with a budget of $3000", ["light", "standard"]],
  ["I want to brainstorm characters for my novel", ["light", "standard"]],
  ["why is my chart showing the wrong totals?", ["standard", "deep"]],
  ["the video export keeps failing at 90%", ["standard", "deep"]],
  ["it still doesn't work", ["standard", "deep"]],
  ["write a function that parses ISO dates and handles time zones", ["standard", "deep"]],
  ["add tests for the payment module", ["standard", "deep"]],
  ["should I use postgres or mongodb for this?", ["standard", "deep"]],
  ["set up a github action that runs the tests on every push", ["standard", "deep"]],
  // Said outright.
  ["think hard about this: how should we price the product?", "deep"],
  ["take your time and go through the contract carefully", "deep"],
  ["rename the variable, think it through step by step", "deep"],
  ["quickly debug why the payment webhook fails with a race condition and a deadlock in the queue", "light"],
];

test("the corpus: each message gets the gear a person would expect", () => {
  const wrong: string[] = [];
  for (const [text, want] of CORPUS) {
    const got = routeTurn({ text });
    const ok = Array.isArray(want) ? want.includes(got.gear) : got.gear === want;
    if (!ok) wrong.push(`  "${text.slice(0, 70)}" -> ${got.gear} (${got.reason}, score ${got.score}), wanted ${[want].flat().join(" or ")}`);
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${CORPUS.length} routed wrong:\n${wrong.join("\n")}`);
});

test("Fast turns thinking off; deep asks for high effort; standard leaves the model's own default", () => {
  const fast = routeTurn({ text: "rename it to notes.md" });
  assert.equal(fast.thinking, "off");
  const deep = routeTurn({ text: "think hard about the pricing" });
  assert.deepEqual([deep.thinking, deep.effort], ["on", "high"]);
  const std = routeTurn({ text: "refactor the auth module to use the session store" });
  assert.equal(std.thinking, "on");
  assert.equal(std.effort, undefined);
});

test("small talk is Fast, and so is a quick edit from a document's menu", () => {
  assert.equal(routeTurn({ text: "thanks!", quick: true }).gear, "fast");
  assert.equal(routeTurn({ text: "make this sentence about the architecture shorter", quick: true }).gear, "fast");
});

test("a level the person chose holds, and says so", () => {
  const r = routeTurn({ text: "think hard about everything", setting: "off" });
  assert.deepEqual([r.gear, r.thinking, r.pinned], ["fast", "off", true]);
  const h = routeTurn({ text: "rename it", setting: "high" });
  assert.deepEqual([h.gear, h.effort, h.pinned], ["deep", "high", true]);
  assert.equal(routeTurn({ text: "rename it", setting: "medium" }).effort, "medium");
});

test("a go-ahead keeps the gear of the work it continues", () => {
  assert.equal(routeTurn({ text: "ok, go ahead", previous: "deep" }).gear, "deep");
  assert.equal(routeTurn({ text: "yes", previous: "fast" }).gear, "fast");
  assert.equal(routeTurn({ text: "continue" }).gear, "standard");
});

test("after a turn that went wrong, the next thinks harder", () => {
  const before = routeTurn({ text: "try again with the other approach" });
  const after = routeTurn({ text: "try again with the other approach", previousFailed: true });
  assert.ok(["fast", "light", "standard", "deep"].indexOf(after.gear) > ["fast", "light", "standard", "deep"].indexOf(before.gear));
});

test("unattended work thinks, but at the least effort unless it is plainly hard", () => {
  assert.equal(routeTurn({ text: "post the daily summary to the channel", automated: true }).gear, "light");
  assert.equal(routeTurn({ text: "investigate why the nightly backup failed and fix the root cause", automated: true }).gear, "standard");
});

test("deterministic: the same message is the same route", () => {
  for (const [text] of CORPUS) assert.deepEqual(routeTurn({ text }), routeTurn({ text }));
});

test("stepping up: a failed step lifts Fast to thinking; failures in a row go further; never down, never past a pinned level", () => {
  const fast = routeTurn({ text: "rename it" });
  assert.equal(stepUp(fast, { rounds: 1, errors: 0, repeats: 0, nudges: 0 }), null);
  assert.equal(stepUp(fast, { rounds: 1, errors: 1, repeats: 0, nudges: 0 })?.gear, "light");
  assert.equal(stepUp(fast, { rounds: 2, errors: 2, repeats: 0, nudges: 0 })?.gear, "standard");
  assert.equal(stepUp(fast, { rounds: 2, errors: 1, repeats: 1, nudges: 0 })?.gear, "deep");
  assert.equal(stepUp(fast, { rounds: 4, errors: 0, repeats: 0, nudges: 0 })?.gear, "light");
  const light = routeTurn({ text: "write a short poem" });
  assert.equal(stepUp(light, { rounds: 12, errors: 0, repeats: 0, nudges: 0 })?.gear, "standard");
  assert.equal(stepUp(routeTurn({ text: "think hard" }), { rounds: 9, errors: 9, repeats: 9, nudges: 9 }), null);
  assert.equal(stepUp(routeTurn({ text: "x", setting: "off" }), { rounds: 9, errors: 9, repeats: 9, nudges: 9 }), null);
  assert.match(stepUp(fast, { rounds: 1, errors: 1, repeats: 0, nudges: 0 })!.reason, /^stepped up/);
});

test("the last turn is read from the log: its gear, and whether it failed", () => {
  const log = [
    { kind: "turn.user", payload: { text: "fix the build" } },
    { kind: "turn.route", payload: { gear: "deep" } },
    { kind: "system.error", payload: { error: "boom" } },
    { kind: "turn.agent.done", payload: {} },
    { kind: "turn.user", payload: { text: "ok go" } },
  ];
  assert.deepEqual(lastTurnOf(log), { previous: "deep", previousFailed: true });
  assert.deepEqual(lastTurnOf([{ kind: "turn.user", payload: {} }]), {});
});

test("a long chat holds its gear for a one-step change, and moves for a big one or when asked", () => {
  const long = { previous: "standard" as Gear, chatTokens: 80_000 };
  /* One step down (standard -> light) or up (standard -> deep) is not worth re-reading 80k tokens uncached. */
  const small = routeTurn({ text: "add a chart of the totals", ...long });
  assert.equal(small.gear, "standard");
  assert.match(small.reason, /80k-token chat/);
  assert.equal(routeTurn({ text: "why does the build fail on Windows but not on Linux?", previous: "light", chatTokens: 80_000 }).gear, "light");
  /* Two gears apart, or said outright: it moves. */
  assert.equal(routeTurn({ text: "rename the file to notes.md", previous: "deep", chatTokens: 80_000 }).gear, "fast");
  assert.equal(routeTurn({ text: "think hard about this one", ...long }).gear, "deep");
  assert.equal(routeTurn({ text: "add a chart of the totals", ...long, setting: "off" }).gear, "fast");
  /* A short chat moves freely. */
  assert.notEqual(routeTurn({ text: "rename the file to notes.md", previous: "standard", chatTokens: 3_000 }).gear, "standard");
  const log = [
    { kind: "turn.user", payload: {} }, { kind: "turn.route", payload: { gear: "light" } },
    { kind: "usage.turn", payload: { context: { used: 41_000 } } }, { kind: "turn.user", payload: {} },
  ];
  assert.deepEqual(lastTurnOf(log), { previous: "light", chatTokens: 41_000 });
});

test("providers: a signed-in subscription first, keys by cost, the local server last", () => {
  clearCooling();
  const order = rankProviders([
    { id: "local", subscription: false, local: true, avg: Infinity, calls: 0 },
    { id: "anthropic", subscription: false, local: false, avg: 0.04, calls: 10 },
    { id: "deepseek", subscription: false, local: false, avg: 0.002, calls: 3 },
    { id: "claude-cli", subscription: true, local: false, avg: Infinity, calls: 0 },
  ]).map((c) => c.id);
  assert.deepEqual(order, ["claude-cli", "deepseek", "anthropic", "local"]);
});

test("a vendor's own reset time is read, and the provider stays aside until then", () => {
  const now = 1_000_000;
  /* What Antigravity's Gemini says when its quota is spent. */
  const gemini = "ERROR: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 122h38m55s.";
  assert.equal(resetAfterMs(gemini, now), (122 * 3600 + 38 * 60 + 55) * 1000);
  assert.equal(resetAfterMs("Rate limit reached. Resets in 2 hours 30 minutes.", now), (2 * 3600 + 30 * 60) * 1000);
  assert.equal(resetAfterMs("Claude usage limit reached. Your limit will reset at 5pm.", now) !== null, true);
  assert.equal(resetAfterMs("try again in 20 minutes", now), 20 * 60_000);
  assert.equal(resetAfterMs("rate limited", now), null, "nothing said: the default wait is used");

  clearCooling();
  coolDown("gemini-cli", "quota", now, gemini);
  const until = coolingUntil("gemini-cli", now)!;
  assert.equal(until - now, (122 * 3600 + 38 * 60 + 55) * 1000, "aside until the reset it named, not for the default hour");
  assert.equal(coolingFor("gemini-cli", now + 3 * 3600_000), "quota", "still aside three hours later");
  assert.equal(coolingFor("gemini-cli", until + 1), null, "back once the reset has passed");
  clearCooling();
});

test("the cooldown, with its reset time, survives a restart", () => {
  const now = 1_000_000;
  clearCooling();
  coolDown("gemini-cli", "quota", now, "Resets in 5h");
  const saved = JSON.parse(JSON.stringify(coolingSnapshot()));
  clearCooling();
  assert.equal(coolingFor("gemini-cli", now + 1000), null, "forgotten on a restart before this");
  restoreCooling(saved);
  assert.equal(coolingFor("gemini-cli", now + 1000), "quota", "restored, so the limited model is not tried again on boot");
  clearCooling();
});

test("a subscription is said to have reached its limit, not to be out of credit", () => {
  assert.equal(coolWordsFor("gemini-cli", "quota", true), "has used its allowance for now");
  assert.equal(coolWordsFor("deepseek", "quota", false), "is out of quota or credit");
  const now = 1_000_000;
  const until = now + 5 * 3600_000;
  const line = coolSentence("gemini-cli", "Gemini (subscription)", "quota", true, until, now);
  assert.match(line, /^Gemini \(subscription\) has used its command-line allowance for now \(the vendor's own app has its own\), back .+$/, line);
  /* The default wait is not the vendor's own reset time, so it is not said as one. */
  clearCooling();
  coolDown("deepseek", "silent", now);
  assert.equal(coolingReset("deepseek", now + 1000), null, "no reset time was given");
  coolDown("deepseek", "quota", now, "Resets in 3h");
  assert.equal(coolingReset("deepseek", now + 1000), now + 3 * 3600_000, "the vendor's own reset time is kept");
  clearCooling();
  assert.equal(coolSentence("gemini-cli", "Gemini (subscription)", "quota", true, null, now), "Gemini (subscription) has used its command-line allowance for now (the vendor's own app has its own)");
});

test("a provider that hit its limit is set aside for a while, and comes back", () => {
  clearCooling();
  const now = 1_000_000;
  coolDown("claude-cli", "quota", now);
  const list = [
    { id: "claude-cli", subscription: true, local: false, avg: Infinity, calls: 0 },
    { id: "deepseek", subscription: false, local: false, avg: 0.002, calls: 3 },
  ];
  assert.deepEqual(rankProviders(list, now + 1000).map((c) => c.id), ["deepseek", "claude-cli"]);
  assert.equal(coolingFor("claude-cli", now + 1000), "quota");
  assert.equal(coolingFor("claude-cli", now + 2 * 60 * 60_000), null, "back after the cool-down");
  assert.deepEqual(rankProviders(list, now + 2 * 60 * 60_000).map((c) => c.id), ["claude-cli", "deepseek"]);
  clearCooling();
});

test("which failures set a provider aside, and which are only retried", () => {
  assert.equal(coolReasonFor(429, "Too Many Requests"), "rate_limit");
  /* A concurrency cap or an overloaded gateway is not a rate limit on the account: the credit is untouched. */
  assert.equal(coolReasonFor(429, "concurrency limit exceeded"), "busy");
  assert.equal(coolReasonFor(429, "Rate limit: too many concurrent requests"), "busy");
  assert.equal(coolReasonFor(503, "Service Unavailable"), "busy");
  assert.equal(coolReasonFor(503, "The server is overloaded"), "busy");
  assert.equal(coolReasonFor(429, "It hit its rate limit or quota."), "quota");
  assert.equal(coolReasonFor(null, "Claude usage limit reached. Your limit will reset at 5pm."), "quota");
  assert.equal(coolReasonFor(402, "Payment Required"), "quota");
  assert.equal(coolReasonFor(401, "invalid x-api-key"), "auth");
  assert.equal(coolReasonFor(404, "model: claude-opus-9 not found"), "model");
  assert.equal(coolReasonFor(500, "Internal server error"), null);
  assert.equal(coolReasonFor(400, "messages: field required"), null);
  assert.equal(coolReasonFor(null, "socket hang up"), null);
  /* A subscription's own weekly limit (Claude, 2026-12-29): the wording is "You've hit your weekly limit", which no
     earlier pattern matched, so the chat sat on a dead provider instead of moving to the next one (R17). */
  assert.equal(coolReasonFor(422, "You've hit your weekly limit · resets Dec 29, 9pm (America/Edmonton)"), "quota");
  assert.equal(coolReasonFor(null, "You've hit your 5-hour limit"), "quota");
  assert.equal(coolReasonFor(null, "You are out of usage for now"), "quota");
});

test("a weekly limit's reset time is read, in the zone the vendor named", () => {
  /* "resets Dec 29, 9pm (America/Edmonton)": a date then a clock time, which the clock branch could not see, and the
     zone is the vendor's, not this server's. 9pm in America/Edmonton on 29 Dec 2026 is 03:00 UTC on the 30th (the zone
     is UTC-6 on that date). */
  const now = Date.parse("2026-12-29T12:00:00Z");
  const ms = resetAfterMs("You've hit your weekly limit · resets Dec 29, 9pm (America/Edmonton)", now);
  assert.equal(ms, Date.parse("2026-12-30T03:00:00Z") - now);
  /* With no zone named, the server's own clock stands. */
  assert.ok((resetAfterMs("resets Dec 29, 9pm", now) ?? 0) > 0);
  /* A date already past this year is next year's. */
  const later = Date.parse("2026-12-30T12:00:00Z");
  assert.equal(resetAfterMs("resets Dec 29, 9pm (America/Edmonton)", later), Date.parse("2027-12-30T03:00:00Z") - later);
});

test("a switch that costs much more is asked about; Automatic never makes a severe one alone", () => {
  const cheap = { label: "Cheap", price: { input: 0.3, output: 1.2 } };
  const near = { label: "Near", price: { input: 0.5, output: 2 } };
  const dear = { label: "Dear", price: { input: 3, output: 15 } };
  const sub = { label: "Subscription", price: null };
  // Down in price, or about the same, on a small chat: nothing to ask.
  assert.equal(switchCost(dear, cheap, 50_000).warn, false);
  assert.equal(switchCost(cheap, near, 2_000).warn, false);
  assert.equal(switchCost(cheap, sub, 200_000).warn, false, "onto a subscription costs nothing per token");
  // Ten times the price: asked, severe, and the words say how much.
  const up = switchCost(cheap, dear, 80_000);
  assert.deepEqual([up.warn, up.severe], [true, true]);
  assert.match(up.text, /Dear costs 13× as much per token as Cheap/);
  assert.match(up.text, /about 80k tokens.*about \$0\.24/);
  // Off a subscription onto a bill: always asked.
  const bill = switchCost(sub, cheap, 0);
  assert.equal(bill.warn, true);
  assert.match(bill.text, /has no per-token charge.*billed for every message/);
  assert.equal(switchCost(sub, dear, 0).severe, true, "a dear model off a subscription is never moved to alone");
  // About the same price, but a huge chat re-read on it: asked.
  const big = switchCost(cheap, near, 800_000);
  assert.equal(big.warn, true);
  assert.equal(big.severe, false);
});

test("a model's price per token is known only where it is billed per token", () => {
  assert.deepEqual(perTokenPrice("deepseek", "deepseek-v4-pro"), { input: 1.32, output: 3.96 });
  assert.equal(perTokenPrice("local", "anything"), null);
  assert.equal(perTokenPrice("deepseek", "no-such-model"), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
