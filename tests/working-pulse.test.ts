/**
 * The working pulse (src/lib/followPane.ts `runningPanes`; docs/PANACEA-SPEC.md, S-W2, S-G8): while a tool call is still
 * running in a piece, that piece's handle shows it; between steps none does.
 *
 *   npx tsx tests/working-pulse.test.ts
 */
import assert from "node:assert/strict";
import { runningPanes } from "../src/lib/followPane";
import type { Bucket } from "../src/lib/derive";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const tool = (seq: number, name: string, status: "running" | "ok", args: Record<string, unknown> = {}) =>
  ({ kind: "tool", seq, span: { id: `s${seq}`, name, args, status, output: "", preview: "", durationMs: null, exitCode: null, seq } });
const turn = (...cells: unknown[]) => [{ cells }] as unknown as Bucket[];

test("a running step in a piece names that piece", () => {
  assert.equal(runningPanes(turn(tool(1, "pdf_read", "ok"), tool(2, "video_edit", "running")), []).now, "video");
  assert.equal(runningPanes(turn(tool(1, "office_edit", "running", { file: "Plan.docx" })), []).now, "pages");
});

test("between steps, or in a step that is in no piece, none is named", () => {
  assert.equal(runningPanes(turn(tool(1, "video_edit", "ok")), []).now, null);
  assert.equal(runningPanes(turn(tool(1, "terminal", "running")), []).now, null);
  assert.equal(runningPanes([], []).now, null);
});

test("every piece is listed, so the others are told they are not being worked in", () => {
  const { all } = runningPanes([], []);
  for (const mode of ["pages", "sheets", "slides", "pdf", "video", "studio", "photo", "cad", "game", "panacea"]) assert.ok(all.includes(mode as never), mode);
});

console.log(`working-pulse: ${passed} passed`);
