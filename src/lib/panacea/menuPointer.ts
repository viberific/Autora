import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

/** How long the mouse rests on a row before the menu follows it, and how long while a group is open beside the list. */
const REST = 90, CROSSING = 280;

/**
 * Pointing at a menu's rows, the same in every menu (src/frames/menu.ts, `pointed`, for the editors in frames). A group
 * opens once the mouse has rested on its row: longer while another is open, since the hand crosses other rows on its way to that
 * group's entries and they must not snatch it away. Only a mouse that really moved counts: a menu that comes up or grows under a
 * pointer at rest is told the pointer has entered it, which opened a group nobody pointed at, or closed the one opened by the keys.
 */
export function usePointing() {
  const last = useRef({ x: NaN, y: NaN, real: false });
  const over = useRef<Element | null>(null);
  const timer = useRef(0);
  useEffect(() => {
    const moved = (e: PointerEvent) => { last.current = { x: e.clientX, y: e.clientY, real: e.clientX !== last.current.x || e.clientY !== last.current.y }; };
    window.addEventListener("pointermove", moved, true);
    return () => { window.removeEventListener("pointermove", moved, true); window.clearTimeout(timer.current); };
  }, []);
  /** Whether the pointer event being handled is a hand moving the mouse. */
  const real = () => last.current.real;
  /** What a row needs to be pointed at. `crossing`: a group is open beside its list. */
  const pointed = (crossing: boolean, act: () => void) => ({
    onPointerMove: (e: ReactPointerEvent) => {
      if (e.pointerType !== "mouse" || over.current === e.currentTarget || !real()) return;
      over.current = e.currentTarget;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(act, crossing ? CROSSING : REST);
    },
    onPointerLeave: () => { over.current = null; window.clearTimeout(timer.current); },
  });
  /** The keys have taken over, or something was pressed: what the mouse was about to do is not done after it. */
  const stop = () => window.clearTimeout(timer.current);
  return { pointed, real, stop };
}
