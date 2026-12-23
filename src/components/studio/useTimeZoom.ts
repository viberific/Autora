/**
 * How far a song is zoomed in time: the width of a beat. Ctrl (or ⌘) with the wheel and a trackpad's pinch zoom about the pointer, two
 * fingers about their middle while the song fills a phone's screen (on the canvas they are the canvas's), Ctrl+= and Ctrl+- about the
 * middle. What is under the pointer stays there. No entry in the menu says it (docs/PANACEA-SPEC.md, S-M10).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { elementScale } from "../../lib/frameCoordinates";

const LEAST = 10, MOST = 80, FIRST = 28;
const within = (width: number) => Math.round(Math.min(MOST, Math.max(LEAST, width)) * 100) / 100;
const apart = (t: TouchList) => Math.max(1, Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY));

/** `head` is the width of the tracks' names, which stay at the left. Gives a beat's width, and a step in (1) or out (-1) for the keys. */
export function useTimeZoom(root: RefObject<HTMLElement>, head: number): { bw: number; step: (way: 1 | -1) => void } {
  const [bw, setBw] = useState(FIRST);
  const now = useRef(bw);
  const still = useRef<{ beat: number; x: number } | null>(null);
  const lanes = useCallback(() => root.current?.querySelector<HTMLElement>(".st-arr-scroll") ?? null, [root]);

  /** `at` is a place on the screen; the middle of what is shown without one. */
  const zoomTo = useCallback((width: number, at?: number) => {
    const el = lanes(), next = within(width);
    if (!el || next === now.current) return;
    const x = Math.max(head, at === undefined ? (head + el.clientWidth) / 2 : (at - el.getBoundingClientRect().left) / elementScale(el));
    still.current = { beat: (el.scrollLeft + x - head) / now.current, x };
    now.current = next;
    setBw(next);
  }, [head, lanes]);

  useLayoutEffect(() => {
    const el = lanes(), at = still.current;
    still.current = null;
    if (el && at) el.scrollLeft = head + at.beat * bw - at.x;
  }, [bw, head, lanes]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); // Or the browser zooms the whole of Autora.
      zoomTo(now.current * Math.exp(-e.deltaY * 0.0025), e.clientX);
    };
    let from: { apart: number; bw: number } | null = null;
    const touch = (e: TouchEvent) => { from = e.touches.length === 2 && el.closest(".is-takeover") ? { apart: apart(e.touches), bw: now.current } : null; };
    const move = (e: TouchEvent) => {
      if (!from || e.touches.length !== 2) return;
      e.preventDefault();
      zoomTo(from.bw * (apart(e.touches) / from.apart), (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", touch, { passive: true });
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", touch);
    };
  }, [root, zoomTo]);

  return { bw, step: useCallback((way) => zoomTo(now.current * (way > 0 ? 1.25 : 0.8)), [zoomTo]) };
}
