/**
 * The phone's keyboard (src/lib/keyboard.ts): how much of the screen it covers, so the work, the conversation and the message
 * box are sized to what is left above it (docs/PANACEA-SPEC.md, S-F7).
 *
 *   npx tsx tests/keyboard.test.ts
 */
import assert from "node:assert/strict";
import { KEYBOARD_MIN_PX, followKeyboard, keyboardCover } from "../src/lib/keyboard";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("an iPhone's keyboard over the page is the height it covers", () => {
  assert.equal(keyboardCover(844, { height: 508, scale: 1 }), 336);
});
test("nothing up, or a page the browser already made shorter (Android), covers nothing", () => {
  assert.equal(keyboardCover(844, { height: 844, scale: 1 }), 0);
  assert.equal(keyboardCover(508, { height: 508 }), 0);
  assert.equal(keyboardCover(844, null), 0);
  assert.equal(keyboardCover(0, { height: 300 }), 0);
});
test("a browser bar sliding in or out is not a keyboard", () => {
  assert.equal(keyboardCover(844, { height: 844 - (KEYBOARD_MIN_PX - 1) }), 0);
  assert.equal(keyboardCover(844, { height: 844 - KEYBOARD_MIN_PX }), KEYBOARD_MIN_PX);
});
test("a pinch-zoom shows less of the page but is not a keyboard", () => {
  assert.equal(keyboardCover(844, { height: 422, scale: 2 }), 0);
  // Zoomed in with the keyboard up: still the keyboard's height.
  assert.equal(keyboardCover(844, { height: 254, scale: 2 }), 336);
});

test("the page is told while the keyboard is up, and the scroll an iPhone adds is put back", () => {
  const listeners: Record<string, () => void> = {};
  const vv = { height: 844, scale: 1, addEventListener: (k: string, f: () => void) => { listeners[k] = f; }, removeEventListener: (k: string) => { delete listeners[k]; } };
  const props = new Map<string, string>();
  const attrs = new Set<string>();
  const root = {
    style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k) },
    setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k),
  };
  let scrolledTo: number | null = null;
  const win = { innerHeight: 844, scrollY: 0, visualViewport: vv, scrollTo: (_x: number, y: number) => { scrolledTo = y; } };
  const doc = { documentElement: root, scrollingElement: null };
  const stop = followKeyboard(doc as unknown as Document, win as unknown as Window);
  assert.equal(props.get("--kb"), "0px");
  assert.equal(attrs.has("data-keyboard"), false);
  vv.height = 508;
  win.scrollY = 200;
  listeners.resize();
  assert.equal(props.get("--kb"), "336px");
  assert.equal(attrs.has("data-keyboard"), true);
  assert.equal(scrolledTo, 0, "the page is scrolled back to its top");
  vv.height = 844;
  listeners.resize();
  assert.equal(attrs.has("data-keyboard"), false);
  stop();
  assert.equal(props.has("--kb"), false);
  assert.deepEqual(Object.keys(listeners), []);
});

console.log(`\n${passed} passed`);
