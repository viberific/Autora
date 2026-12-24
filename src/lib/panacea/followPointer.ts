import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * Follows the pointer that pressed something until it is let go, wherever it goes. On the window, and held by `keeper` (something that stays in the page):
 * what was pressed may be drawn anew in another place meanwhile, as a maximised piece's handle is once it is pulled out of the app's header,
 * and the drag would end there with it. Returns the way to stop.
 */
export function followPointer(e: ReactPointerEvent<HTMLElement>, keeper: HTMLElement | null, move: (ev: PointerEvent) => void, up: (ev: PointerEvent) => void): () => void {
  const target = e.currentTarget, id = e.pointerId;
  const hold = (el: HTMLElement | null) => { try { el?.setPointerCapture?.(id); } catch { /* it has been let go already */ } };
  hold(target);
  const moved = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    move(ev);
    if (!target.isConnected && keeper && !keeper.hasPointerCapture(id)) hold(keeper);
  };
  const off = () => {
    window.removeEventListener("pointermove", moved, true);
    window.removeEventListener("pointerup", ended, true);
    window.removeEventListener("pointercancel", ended, true);
  };
  const ended = (ev: PointerEvent) => { if (ev.pointerId === id) { off(); up(ev); } };
  window.addEventListener("pointermove", moved, true);
  window.addEventListener("pointerup", ended, true);
  window.addEventListener("pointercancel", ended, true);
  return () => {
    off();
    for (const el of [target, keeper]) if (el?.isConnected && el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
  };
}
