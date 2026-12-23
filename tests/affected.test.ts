/**
 * Choosing the tests a change can reach (tests/affected.ts), for `npm test -- --changed`.
 *
 *   npx tsx tests/affected.test.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { affectedTests } from "./affected";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const root = path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), "..");

console.log("affected tests");

test("a server module reaches the tests that import it, directly or through another module", () => {
  const hit = affectedTests(root, ["server/syntaxcheck.ts"]);
  assert.ok(hit.includes("syntaxcheck.test.ts"), "imports it");
  assert.ok(hit.includes("editfile.test.ts"), "imports editfile, which imports it");
  assert.ok(!hit.includes("todos.test.ts"));
});

test("server.ts reaches the tests that start the app, and only those through it", () => {
  const hit = affectedTests(root, ["server.ts"]);
  assert.ok(hit.includes("e2e-verify.test.ts"));
  assert.ok(!hit.includes("syntaxcheck.test.ts"));
});

test("a changed test is run; a doc reaches nothing", () => {
  assert.deepEqual(affectedTests(root, ["tests/todos.test.ts"]), ["todos.test.ts"]);
  assert.deepEqual(affectedTests(root, ["docs/MAP.md"]), []);
});

test("any source change reaches the size ratchet, which reads every file rather than importing one", () => {
  assert.ok(affectedTests(root, ["src/lib/poll.ts"]).includes("sizes.test.ts"));
  assert.ok(!affectedTests(root, ["tests/todos.test.ts"]).includes("sizes.test.ts"));
});

test("a framed editor's own files reach the tests that run it: its shims, its menu, its patches", () => {
  assert.ok(affectedTests(root, ["office/shim/rail.js"]).includes("pages-piece-menu.test.ts"), "runs the shims");
  assert.ok(affectedTests(root, ["office/shim/rail.js"]).includes("ui-office-menu.test.ts"), "drives the editor built from them");
  const menu = affectedTests(root, ["src/frames/menu.css"]);
  assert.ok(menu.includes("pages-piece-menu.test.ts") && menu.includes("ui-pdfwindow.test.ts"), "the one menu is in both");
  assert.ok(affectedTests(root, ["spectra-editor/overlay/renderer.patch"]).includes("ui-pdfwindow.test.ts"));
  assert.ok(!affectedTests(root, ["office/shim/rail.js"]).includes("ui-pdfwindow.test.ts"));
});

console.log(`${passed} passed`);
