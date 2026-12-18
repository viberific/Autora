/**
 * The canvas menus name their shortcuts (docs/PANACEA-SPEC.md, S-S4), the way the person's keyboard writes them.
 *
 *   npx tsx tests/panacea-keys.test.ts
 */
import assert from "node:assert/strict";
import { isMac, keyLabel, shortcut } from "../src/lib/panacea/keys";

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

test("Copy, Cut and Duplicate name their keys", () => {
  assert.equal(shortcut("copy", false), "Ctrl+C");
  assert.equal(shortcut("cut", true), "⌘X");
  assert.equal(shortcut("duplicate", false), "Ctrl+D");
  assert.equal(shortcut("duplicate", true), "⌘D");
});

test("every piece's keys read the same way in the menu, whoever wrote them (S-S4)", () => {
  assert.equal(keyLabel("Ctrl+S", true), "⌘S");
  assert.equal(keyLabel("Ctrl+Shift+Z", true), "⌘⇧Z");
  assert.equal(keyLabel("Alt+Shift+F", true), "⌥⇧F");
  assert.equal(keyLabel("Delete", true), "⌫");
  assert.equal(keyLabel("Delete", false), "Del");
  assert.equal(keyLabel("Ctrl+Shift+Z", false), "Ctrl+Shift+Z");
  assert.equal(keyLabel("F2", true), "F2");
  // Already written for the Mac, it stays as it is.
  assert.equal(keyLabel("⌘Z", true), "⌘Z");
});

test("a Mac is known by its platform or its user agent, and no browser is not a Mac", () => {
  assert.equal(isMac({ platform: "MacIntel" }), true);
  assert.equal(isMac({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" }), true);
  assert.equal(isMac({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" }), false);
  assert.equal(isMac(undefined), false);
});

console.log(`\n${passed} passed`);
