/**
 * A finger on a PDF, on a phone or a tablet. One finger scrolls the page, unless what is in hand is drawn by dragging: then it draws,
 * and the page keeps still (`data-finger`, with `touch-action` in autora.css). Before this every stroke was taken away by the browser's
 * own scrolling, so nothing could be drawn, marked or blacked out with a finger. Two fingers always move and zoom the page (zoom.ts),
 * and what the first had begun is let go. A tool that is put down by a press (a note, a stamp) waits for the tap to end, so a finger
 * that turns out to scroll leaves nothing behind.
 */
import type { CanvasTool, ShapeType } from "../renderer/state/types";

const NOT_DRAWN: readonly CanvasTool[] = ["select", "hand", "outputpreview", "flattenpreview", "tablereview", "forms", "edit"];
const BY_PRESS: readonly CanvasTool[] = ["note", "stamp", "count", "measureperim", "measurearea"];
const BY_CORNERS: readonly ShapeType[] = ["polygon", "polyline", "cloud"];

/** Put down by a tap: a note, a stamp, each corner of a shape. */
export const byTap = (tool: CanvasTool, shape: ShapeType): boolean => BY_PRESS.includes(tool) || (tool === "shape" && BY_CORNERS.includes(shape));
/** Drawn by dragging, so one finger is the tool's and not the page's. */
export const byDrag = (tool: CanvasTool, shape: ShapeType): boolean => !NOT_DRAWN.includes(tool) && !byTap(tool, shape);

/** A press to give a tool later, once it proves to be a tap: React takes `currentTarget` off an event when its handler is done. */
export function pressLater<E extends React.PointerEvent<HTMLElement>>(e: E): E {
  return Object.create(e, { currentTarget: { value: e.currentTarget } }) as E;
}

/** The tap being answered ends without the mouse press a browser sends after it: that took the caret out of a new note's box, and an empty
    note takes itself away, so none could be put down with a finger. */
export function noEcho(): void {
  const end = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
  window.addEventListener("touchend", end, { capture: true, once: true, passive: false });
  window.setTimeout(() => window.removeEventListener("touchend", end, true), 100);
}

let onGlass = 0;
let first: { id: number; on: EventTarget } | null = null;

/** Whatever the finger on the page has begun ends with nothing done: the page is being zoomed, or the menu has opened under it. */
export function letGo(): void {
  const f = first;
  first = null;
  if (!f) return;
  const on = f.on instanceof Node && !f.on.isConnected ? window : f.on;
  on.dispatchEvent(new PointerEvent("pointercancel", { pointerId: f.id, pointerType: "touch", isPrimary: true, bubbles: true, composed: true }));
}

export function installFingers(): void {
  const count = (e: TouchEvent) => { onGlass = e.touches.length; };
  for (const t of ["touchstart", "touchend", "touchcancel"] as const) window.addEventListener(t, count, { capture: true, passive: true });
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !e.isTrusted) return;
    if (onGlass === 0) { first = e.target ? { id: e.pointerId, on: e.target } : null; return; }
    if (!(e.target instanceof Element) || !e.target.closest(".docview-scroll")) return;
    letGo();
    e.stopImmediatePropagation();
  }, true);
  const lifted = (e: PointerEvent) => { if (e.isTrusted && first?.id === e.pointerId) first = null; };
  window.addEventListener("pointerup", lifted, true);
  window.addEventListener("pointercancel", lifted, true);
}
