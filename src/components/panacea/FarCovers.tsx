import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

/** A finger that stays this long, or goes this far, is a hold or a pan of the canvas, not a tap. */
const TAP_MS = 400, TAP_PX = 10;

/**
 * A phone's canvas with all the work on it (Show all work): the pieces are too small to work in, so a tap anywhere on one goes to it, and
 * it has the room again (docs/PANACEA-SPEC.md, S-F1a). A tap inside it would press whatever of the tool's happened to be under the finger.
 * A finger that travels pans the canvas from a piece as from the ground.
 */
export function FarCovers({ pieces, onGo }: { pieces: { id: string; title: string; box: { x: number; y: number; w: number; h: number } }[]; onGo: (id: string) => void }) {
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);
  const press = (e: ReactPointerEvent, id: string) => {
    waiting.current?.abort();
    const { clientX: x, clientY: y, timeStamp: at } = e;
    const once = waiting.current = new AbortController();
    // The canvas captures the pointer to pan, so the click that ends a tap may be sent to it: heard wherever it lands.
    window.addEventListener("click", (c) => {
      once.abort();
      if (c.timeStamp - at > TAP_MS || Math.hypot(c.clientX - x, c.clientY - y) > TAP_PX) return;
      c.stopPropagation();
      onGo(id);
    }, { capture: true, signal: once.signal });
  };
  return <>{pieces.map(({ id, title, box }) => (
    <button key={id} type="button" className="pa-far-cover" aria-label={`Go to ${title}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      onPointerDown={(e) => press(e, id)} onClick={(e) => { if (e.detail === 0) onGo(id); }} />
  ))}</>;
}
