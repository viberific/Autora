/**
 * A menu closes when the screen is resized (docs/PANACEA-SPEC.md S-M4), but a phone's keyboard coming up does not close it.
 *
 *   npx tsx tests/panacea-menu-resize.test.ts
 */
import assert from "node:assert/strict";
import { closeOnResize } from "../src/lib/panacea/menuResize";

function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

function screen(touch: boolean) {
  const handlers = new Set<() => void>();
  const win = {
    innerWidth: 1280,
    matchMedia: () => ({ matches: touch }) as MediaQueryList,
    addEventListener: (_: string, h: () => void) => { handlers.add(h); },
    removeEventListener: (_: string, h: () => void) => { handlers.delete(h); },
  };
  return { win: win as unknown as Window, resize: (width = win.innerWidth) => { win.innerWidth = width; for (const h of [...handlers]) h(); }, handlers };
}

test("on a desktop any resize closes the menu", () => {
  const s = screen(false);
  let closed = 0;
  closeOnResize(() => { closed++; }, s.win);
  s.resize();
  assert.equal(closed, 1);
});

test("on a touch screen a change of height alone (the keyboard) keeps it open; a change of width closes it", () => {
  const s = screen(true);
  let closed = 0;
  closeOnResize(() => { closed++; }, s.win);
  s.resize();
  assert.equal(closed, 0, "the keyboard came up");
  s.resize(800);
  assert.equal(closed, 1, "the phone was turned");
});

test("once the menu is gone it listens no more", () => {
  const s = screen(false);
  const stop = closeOnResize(() => undefined, s.win);
  assert.equal(s.handlers.size, 1);
  stop();
  assert.equal(s.handlers.size, 0);
});
