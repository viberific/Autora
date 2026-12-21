/**
 * Typed event payloads (src/lib/types.ts EventPayloads, docs/REVIEW-2026-12.md R18). The checks that matter are made by
 * the typecheck (`npm run typecheck` covers tests/): each `@ts-expect-error` below must be an error, or the typecheck
 * fails. The run itself checks what derive() reads through payloadOf.
 *
 *   npx tsx tests/eventpayloads.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { derive } from "../src/lib/derive";
import { payloadOf, type AutoraEvent, type PayloadFor, type TypedEvent } from "../src/lib/types";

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
// @ts-expect-error the kinds derive() reads are all typed now (docs/REVIEW.md C5): a browser move names its address
emit("browser.nav", { title: "Example" });
// @ts-expect-error a delegate's finish says whether it worked
emit("vendor.done", { id: "v1", durationMs: 5, files: [] });
// @ts-expect-error a changed file's counts are numbers
emit("file.edit", { path: "a.ts", diff: "", added: "3", removed: 0, created: false });
// @ts-expect-error a route's gear is one of the four
emit("turn.route", { gear: "turbo", thinking: "on", effort: null, reason: "", pinned: false, label: "", provider: "", model: "", effort_supported: false });
emit("agent.back", { id: "c1", ok: true, reply: "done" });
// A log line is free-form on purpose: a message and whatever its caller adds.
emit("system.log", { message: "hi", anything: 1 });
// So is a kind nobody reads yet.
emit("ledger.update", { anything: 1 });

/** What a reader that switches on `kind` sees (derive()). Never called: the typecheck is the test. */
function typedEventChecks(t: TypedEvent) {
  if (t.kind === "vendor.done") {
    const ok: boolean | undefined = t.payload.ok;
    // @ts-expect-error a case sees only its own kind's fields
    void t.payload.okay;
    void ok;
  }
  // @ts-expect-error a kind EventPayloads does not list is no kind of TypedEvent, so a case for it does not compile
  if (t.kind === "no.such.kind") return;
}
void typedEventChecks;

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

test("the kinds typed in C5 fold as they did, and an old event missing fields still folds", () => {
  const d = derive([
    ev(1, "turn.user", { text: "go" }),
    ev(2, "vendor.handoff", { id: "v1", vendor: "claude", name: "Claude Code", text: "Handing over", cwd: "/w" }),
    ev(3, "vendor.delta", { id: "v1", text: "Half" }),
    ev(4, "vendor.delta", { id: "v1", text: " done" }),
    ev(5, "vendor.done", { id: "v1", ok: true, durationMs: 1200, files: ["a.ts", 7] }),
    ev(6, "agent.chime", { id: "c1", agent: "a1", name: "Ada", role: "Design", text: "On it" }),
    ev(7, "agent.progress", { id: "c1", text: "Reading", steps: 2 }),
    ev(8, "agent.back", { id: "c1", ok: false, reply: "Stuck" }),
    ev(9, "memory.recall", { ids: ["m1"], titles: ["Likes tea"], kinds: ["fact"] }),
    ev(10, "turn.route", { gear: "deep", label: "Deep", reason: "asked", pinned: true, provider: "p", model: "m" }),
    ev(11, "usage.turn", { provider: "p", model: "m", model_label: "Model M", context: { used: 10, limit: 100, compact_at: 0.8, window_from: "model" } }),
    // From an older build: no fields at all.
    ev(12, "vendor.done", {}),
    ev(13, "file.edit", { path: "b.ts" }),
    ev(14, "turn.agent.done", {}),
  ]);
  const cells = d.buckets.flatMap((b) => b.cells);
  const vendor = cells.find((c) => c.kind === "vendor");
  assert.ok(vendor && vendor.kind === "vendor");
  assert.equal(vendor.text, "Half done");
  assert.deepEqual(vendor.files, ["a.ts"], "only names are kept");
  assert.equal(vendor.durationMs, 1200);
  const chime = cells.find((c) => c.kind === "chime");
  assert.ok(chime && chime.kind === "chime");
  assert.equal(chime.done, true);
  assert.equal(chime.ok, false);
  assert.equal(chime.report, "Stuck");
  assert.equal(cells.some((c) => c.kind === "memory"), true);
  assert.equal(d.route?.gear, "deep");
  assert.equal(d.context?.used, 10);
  assert.equal(d.context?.windowFrom, "model");
  const file = cells.find((c) => c.kind === "file");
  assert.ok(file && file.kind === "file");
  assert.equal(file.file.added, 0);
});

test("derive() switches over TypedEvent, so each case reads its kind's own fields", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, "../src/lib/derive.ts"), "utf8");
  assert.match(src, /for \(const e of events as readonly TypedEvent\[\]\)/);
});

console.log(`\neventpayloads: ${passed} passed`);
