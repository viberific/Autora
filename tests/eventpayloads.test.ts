/**
 * Typed event payloads (src/lib/types.ts EventPayloads, docs/REVIEW-2026-12.md R18). The checks that matter are made by
 * the typecheck (`npm run typecheck` covers tests/): each `@ts-expect-error` below must be an error, or the typecheck
 * fails. The run itself checks what derive() reads through payloadOf.
 *
 *   npx tsx tests/eventpayloads.test.ts
 */
import assert from "node:assert/strict";
import { derive } from "../src/lib/derive";
import { payloadOf, type AutoraEvent, type PayloadFor } from "../src/lib/types";

/** The signature emitEvent (server.ts) has for its payload. */
const emit = <K extends string>(_kind: K, payload: PayloadFor<K>) => payload;

emit("tool.call", { name: "terminal", args: { command: "ls" } });
// @ts-expect-error a tool call names its tool
emit("tool.call", { args: {} });
// @ts-expect-error and its arguments are an object, not text
emit("tool.call", { name: "terminal", args: "ls" });
// @ts-expect-error a field the kind does not have is a typo until it is added to EventPayloads
emit("turn.agent.text", { text: "hi", txt: "hi" });
// @ts-expect-error a refused call's field names are a list
emit("tool.error", { error: "no", received: "title" });
// A kind not typed yet takes anything.
emit("browser.nav", { url: "https://example.com", anything: 1 });

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("event payloads");

const ev = (seq: number, kind: string, payload: Record<string, unknown>, span: string | null = null): AutoraEvent =>
  ({ seq, ts: 0, kind, actor: "agent", span, payload, blob: null });

test("payloadOf reads a typed kind, and an old event without a field still folds", () => {
  const e = ev(1, "tool.call", { name: "terminal", args: { command: "ls" } });
  assert.equal(payloadOf(e, "tool.call").name, "terminal");
  const d = derive([
    ev(1, "turn.user", { text: "hi" }),
    ev(2, "turn.agent.text", { text: "Hello" }),
    ev(3, "tool.call", { name: "terminal", args: { command: "ls" } }, "s1"),
    ev(4, "tool.result", { ok: true, preview: "", duration_ms: 5, display: { exit_code: 0 } }, "s1"),
    ev(5, "tool.call", {}, "s2"),
    ev(6, "tool.error", { error: "no" }, "s2"),
    ev(7, "turn.agent.done", {}),
  ]);
  assert.equal(d.transcript[0].text, "hi");
  assert.equal(d.spansById.get("s1")?.exitCode, 0);
  assert.equal(d.spansById.get("s1")?.status, "ok");
  assert.equal(d.spansById.get("s2")?.name, "tool", "a call recorded without its name still shows");
  assert.equal(d.spansById.get("s2")?.preview, "no");
});

console.log(`\neventpayloads: ${passed} passed`);
