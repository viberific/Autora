/**
 * A finger held until a menu opens does not also press what is under it. The browser can still send a click when that
 * finger is lifted, so holding a starter card in Music opened the menu and made a track (docs/REVIEW-2027-01.md, J-B8).
 * Listened for on the window, so every piece has it, whichever of them opened the menu.
 */
const menus = () => document.querySelectorAll('[role="menu"], .pa-board-menu, .chat-menu').length;

export function quietLongPress(): void {
  let press: { at: number; menus: number } | null = null;
  window.addEventListener("pointerdown", (e) => { press = e.pointerType === "touch" ? { at: Date.now(), menus: menus() } : null; }, true);
  window.addEventListener("click", (e) => {
    const was = press;
    press = null;
    // A tap, and a click the page makes itself, go through; so does a long press that opened nothing.
    if (!was || !e.isTrusted || Date.now() - was.at < 400 || menus() <= was.menus) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
