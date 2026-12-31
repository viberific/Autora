/** Focus moving to a frame this soon after a press on the page itself was moved by what was pressed, not by a touch in the frame. */
const HANDED_BACK_MS = 300;

/**
 * A touch on part of the page, where a frame inside it counts too. A touch inside a frame never reaches the page: what the page
 * sees is its own window losing focus to that frame. Nearly every piece on the board is a frame, so a phone's "reaching for
 * the work folds the conversation" (docs/PANACEA-SPEC.md, S-F7) needs both. Returns the way to stop listening.
 */
export function onReach(within: string, except: string | null, act: () => void, doc: Document = document): () => void {
  const win = doc.defaultView;
  if (!win) return () => undefined;
  const counts = (el: Element | null) => Boolean(el?.closest?.(within) && !(except && el.closest(except)));
  let pending = 0, elsewhere = -Infinity;
  const touch = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    if (counts(event.target as Element | null)) act();
    else elsewhere = performance.now();
  };
  const lift = (event: PointerEvent) => { if (!counts(event.target as Element | null)) elsewhere = performance.now(); };
  const left = () => {
    win.clearTimeout(pending);
    // The frame has focus only once the blur is over.
    pending = win.setTimeout(() => {
      const frame = doc.activeElement;
      /* Only the person's own touch: a frame that takes focus by itself as it loads is not someone reaching for the work. A tap
         inside a frame activates the page too (user activation reaches the frame's ancestors); focus a frame moves by script
         does not. A browser that cannot say is taken at its word. */
      const touched = win.navigator.userActivation?.isActive ?? true;
      // Nor is a frame given its focus back by a press on the page: a menu's × (a touch inside the frame is never seen here).
      if (frame instanceof win.HTMLIFrameElement && counts(frame) && touched && performance.now() - elsewhere > HANDED_BACK_MS) act();
    }, 0);
  };
  doc.addEventListener("pointerdown", touch, true);
  doc.addEventListener("pointerup", lift, true);
  win.addEventListener("blur", left);
  return () => {
    win.clearTimeout(pending);
    doc.removeEventListener("pointerdown", touch, true);
    doc.removeEventListener("pointerup", lift, true);
    win.removeEventListener("blur", left);
  };
}

/** How long a hold in a frame has to bring its menu, which the page is asked for by message. */
const MENU_MS = 250;

/**
 * As `onReach`, once the touch is over: what moves the work on the screen must not do it under a finger that is still down, which
 * would lose the hold or the pinch it is making. A hold that opened a piece's menu is about that menu, and is not reaching for the work.
 */
export function onReached(within: string, except: string | null, act: () => void): () => void {
  let down = false, reached = false, timer = 0;
  const settle = () => {
    // An editor in a frame says when a finger is on it: it may be a hold, with its menu still to come.
    if (document.querySelector("iframe[data-finger]")) { window.clearTimeout(timer); timer = window.setTimeout(settle, 80); return; }
    reached = false;
    if (!document.querySelector(".pa-board-menu, iframe[data-menu-up]")) act();
  };
  const press = () => { down = true; };
  const lift = () => { down = false; if (reached) settle(); };
  window.addEventListener("pointerdown", press, true);
  window.addEventListener("pointerup", lift, true);
  window.addEventListener("pointercancel", lift, true);
  const off = onReach(within, except, () => {
    if (down) { reached = true; return; }
    window.clearTimeout(timer);
    timer = window.setTimeout(settle, MENU_MS);
  });
  return () => {
    off();
    window.clearTimeout(timer);
    window.removeEventListener("pointerdown", press, true);
    window.removeEventListener("pointerup", lift, true);
    window.removeEventListener("pointercancel", lift, true);
  };
}
