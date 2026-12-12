/**
 * A menu closes when the screen is resized (docs/PANACEA-SPEC.md S-M4), but a phone's keyboard coming up does not close it.
 *
 *   npx tsx tests/panacea-menu-resize.test.ts
 */
import assert from "node:assert/strict";
import { closeOnResize, roomLeft } from "../src/lib/panacea/menuResize";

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

test("a menu is kept inside what a phone's keyboard leaves (MN-11)", () => {
  // No visual viewport: all of the host.
  assert.deepEqual(roomLeft({ top: 50, height: 700 }), { top: 0, bottom: 700 });
  // The keyboard covers the screen below 400: the host, from 50 down, has 350 left.
  assert.deepEqual(roomLeft({ top: 50, height: 700 }, { offsetTop: 0, height: 400 }), { top: 0, bottom: 350 });
  // The page scrolled 120 under a pinch: the top of what shows is 70 into the host.
  assert.deepEqual(roomLeft({ top: 50, height: 700 }, { offsetTop: 120, height: 400 }), { top: 70, bottom: 470 });
  // A screen taller than the host leaves all of it.
  assert.deepEqual(roomLeft({ top: 0, height: 500 }, { offsetTop: 0, height: 900 }), { top: 0, bottom: 500 });
});
