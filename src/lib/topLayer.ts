import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Puts what floats (a menu, the picker, a lesson's ring) above everything else on the page, where it stands in the page's tree: the
 * browser's own top layer, which no z-index and no clipping of what holds it can keep it under. The canvas's menus opened under the
 * conversation's window before. What is raised last is on top. An older browser has no such layer: false, and the thing stays where its
 * styles put it.
 */
export function raise(el: HTMLElement): boolean {
  if (typeof el.showPopover !== "function") return false;
  el.setAttribute("popover", "manual");
  if (el.matches(":popover-open")) el.hidePopover();
  el.showPopover();
  return true;
}

/**
 * Raises a floating box as it appears. `host` is what it is placed in (nothing is, once raised: the layer is the whole window), and `from`
 * where that starts on the screen: what the box's own left and top, still counted from its host, have added to them.
 */
export function useRaised(ref: RefObject<HTMLElement | null>, on = true): { host: RefObject<HTMLElement | null>; from: { x: number; y: number } } {
  const host = useRef<HTMLElement | null>(null);
  const [from, setFrom] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    if (el.offsetParent instanceof HTMLElement) host.current = el.offsetParent;
    const at = host.current?.getBoundingClientRect();
    if (at && raise(el)) setFrom({ x: at.left + host.current!.clientLeft, y: at.top + host.current!.clientTop });
  }, [ref, on]);
  return { host, from };
}
