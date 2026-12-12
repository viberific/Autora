/**
 * The canvas menus name their shortcuts (docs/PANACEA-SPEC.md, S-S4), the way the person's keyboard writes them.
 *
 *   npx tsx tests/panacea-keys.test.ts
 */
import assert from "node:assert/strict";
import { isMac, shortcut } from "../src/lib/panacea/keys";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("Windows and Linux write Ctrl, a Mac writes ⌘", () => {
  assert.equal(shortcut("undo", false), "Ctrl+Z");
  assert.equal(shortcut("redo", false), "Ctrl+Y");
  assert.equal(shortcut("undo", true), "⌘Z");
  assert.equal(shortcut("paste", false), "Ctrl+V");
  assert.equal(shortcut("paste", true), "⌘V");
  assert.equal(shortcut("redo", true), "⌘⇧Z");
  // Save canvas, in the canvas menu (S-C3c).
  assert.equal(shortcut("save", false), "Ctrl+S");
  assert.equal(shortcut("save", true), "⌘S");
});

test("Rename, Remove and Add piece name their keys", () => {
  assert.equal(shortcut("rename", false), "F2");
  assert.equal(shortcut("remove", false), "Del");
  assert.equal(shortcut("remove", true), "⌫");
  assert.equal(shortcut("add", true), "/");
});

test("a Mac is known by its platform or its user agent, and no browser is not a Mac", () => {
  assert.equal(isMac({ platform: "MacIntel" }), true);
  assert.equal(isMac({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" }), true);
  assert.equal(isMac({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" }), false);
  assert.equal(isMac(undefined), false);
});

console.log(`\n${passed} passed`);
