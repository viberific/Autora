/**
 * A reply's streamed words become a few events, not one per piece, and nothing said around them is reordered
 * (server/heldtext.ts).
 *
 *   npx tsx tests/heldtext.test.ts
 */
import assert from "node:assert/strict";
import { HeldText } from "../server/heldtext";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Sent = { kind: string; actor: string; payload: Record<string, unknown> };
function chat(held: HeldText, id = "a") {
  const sent: Sent[] = [];
  const emit = (kind: string, actor: string, payload: Record<string, unknown>) => sent.push({ kind, actor, payload });
  /* What emitEvent does in server.ts: anything else said in the chat sends the held words first. */
  const other = (kind: string) => { held.release(id); emit(kind, "agent", {}); };
  const say = (text: string, kind = "turn.agent.text", run?: string) =>
    held.hold(id, kind, "agent", run === undefined ? { text } : { text, id: run }, emit);
  return { sent, other, say };
}

console.log("streamed words are held and joined");

await test("a reply written in forty pieces is one event", async () => {
  const held = new HeldText(20, 10_000);
  const { sent, say } = chat(held);
  for (let i = 0; i < 40; i += 1) say(`w${i} `);
  assert.equal(sent.length, 0, "nothing goes out at once");
  await wait(40);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.text, Array.from({ length: 40 }, (_, i) => `w${i} `).join(""));
});

await test("another event sends the words before it, so a tool cell never lands mid-sentence", () => {
  const held = new HeldText(10_000, 10_000);
  const { sent, say, other } = chat(held);
  say("Let me ");
  say("look.");
  other("tool.call");
  say("Found it.");
  held.releaseAll();
  assert.deepEqual(sent.map((s) => [s.kind, s.payload.text]), [
    ["turn.agent.text", "Let me look."],
    ["tool.call", undefined],
    ["turn.agent.text", "Found it."],
  ]);
});

await test("two delegates' words are never joined, and keep their own ids", () => {
  const held = new HeldText(10_000, 10_000);
  const { sent, say } = chat(held);
  say("one ", "vendor.delta", "vd-1");
  say("two ", "vendor.delta", "vd-1");
  say("other", "vendor.delta", "vd-2");
  say("reply", "turn.agent.text");
  held.releaseAll();
  assert.deepEqual(sent.map((s) => s.payload), [
    { id: "vd-1", text: "one two " },
    { id: "vd-2", text: "other" },
    { text: "reply" },
  ]);
});

await test("a long run goes out before the timer", () => {
  const held = new HeldText(10_000, 100);
  const { sent, say } = chat(held);
  for (let i = 0; i < 30; i += 1) say("0123456789");
  assert.equal(sent.length, 3, "300 characters at 100 a run");
  assert.equal(sent.map((s) => s.payload.text).join(""), "0123456789".repeat(30));
  held.releaseAll();
});

await test("chats are held apart", () => {
  const held = new HeldText(10_000, 10_000);
  const a = chat(held, "a");
  const b = chat(held, "b");
  a.say("for a");
  b.say("for b");
  b.other("tool.call");
  assert.equal(a.sent.length, 0, "b's event does not send a's words");
  assert.equal(b.sent[0].payload.text, "for b");
  held.releaseAll();
  assert.equal(a.sent[0].payload.text, "for a");
});

await test("a forgotten chat's words are dropped, not written", async () => {
  const held = new HeldText(10, 10_000);
  const { sent, say } = chat(held);
  say("gone");
  held.drop("a");
  await wait(30);
  assert.equal(sent.length, 0);
});

console.log(`\nheldtext: ${passed} passed`);
