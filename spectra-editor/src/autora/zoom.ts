/**
 * The size of a PDF's pages on the canvas, and the place read (docs/PANACEA-SPEC.md, S-W1, S-M10): a page is as wide as its piece, on a
 * phone too, and follows it until the person zooms. Ctrl (or ⌘) with the wheel, a trackpad's pinch and two fingers zoom about what is
 * under them, the keys about the middle. What is being read stays where it is: when it is zoomed, when the piece changes size, and when
 * Autora changes the file (the frame is then opened again, and is given the place back).
 *
 * Spectra's reading view had none of this. It opened every PDF at one size, so a phone cut off half of each page, and its zoom kept the
 * number of pixels scrolled instead of the place.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { realTopFor, scrollMapFor, virtualTopOf, type ScrollMap } from "../renderer/canvas/reading-page";
import { fitZoom, realZoom, rowAt, type Column } from "./column";

/** A place in the view, from its top left corner. */
interface Spot { x: number; y: number }
/** A point of the column: how far down as a share of the whole, and how far from its middle at zoom 1. Both hold at every zoom. */
export interface Point { down: number; across: number }
/** What the page around the frame keeps for the frame that opens the same file, changed (src/components/SpectraWindow.tsx). `zoom` null is fitted. */
interface View { zoom: number | null; row: number; y: number; across: number }

const VIEW = "autora-pdf-view";
/** Zoomed by a gesture, a page is no smaller than a quarter of its real size (on a touch screen: than its fit), and no larger than ten times it. */
const SMALLEST = 0.25, LARGEST = 10;
/** Within this of the fit, a zoom is the fit, and follows the piece again. */
const NEAR = 0.004;
const GLIDE = 90;
const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** The place this frame was given to open at. It is the first document's, and used once. */
let taken = false;
function viewGiven(): View | null {
  if (taken) return null;
  taken = true;
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? "null") as Partial<View> | null;
    if (v && [v.row, v.y, v.across, v.zoom ?? 0].every(Number.isFinite)) return { zoom: v.zoom ?? null, row: v.row!, y: v.y!, across: v.across! };
  } catch { /* none was given */ }
  return null;
}

/* A scroll that has come to rest: the pages are drawn sharp where they are seen then (PageView.tsx). */
const resting = new Set<() => void>();
let rest = 0;
export function onRest(fn: () => void): () => void { resting.add(fn); return () => { resting.delete(fn); }; }
const scrolled = () => { window.clearTimeout(rest); rest = window.setTimeout(() => { for (const fn of [...resting]) fn(); }, 120); };

export interface ColumnZoom {
  zoom: number;
  map: ScrollMap;
  /** The scroller's own place, and the column's (the same but in a file of thousands of pages: reading-page.ts, scrollMapFor). */
  scrollTop: number;
  top: number;
  viewportH: number;
  onScroll: () => void;
  fit: () => void;
  real: () => void;
  /** To a zoom, or by a step, about the middle of the view; at the very top the top stays. */
  to: (zoom: number) => void;
  by: (factor: number) => void;
  /** To a zoom with a point of the column in the middle of the view. */
  look: (zoom: number, at: Point) => void;
  /** The place this frame was given is still being kept: a jump the file asks for as it opens is not made. */
  keeping: () => boolean;
}

export function useColumnZoom({ scroller, column, clamp }: { scroller: RefObject<HTMLDivElement | null>; column: Column; clamp: (zoom: number) => number }): ColumnZoom {
  const kept = useRef<View | null | undefined>(undefined);
  if (kept.current === undefined) kept.current = viewGiven();
  /** What the person asked for; null is fitted to the piece. */
  const [asked, setAsked] = useState<number | null>(kept.current?.zoom ?? null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const zoom = clamp(asked ?? fitZoom(column, room.w));
  const map = scrollMapFor(column.total * zoom, room.h);
  const now = useRef({ asked, zoom, column, room, clamp });
  now.current = { asked, zoom, column, room, clamp };

  const topNow = useCallback(() => { const n = now.current; return virtualTopOf(scroller.current!.scrollTop, scrollMapFor(n.column.total * n.zoom, n.room.h)); }, [scroller]);
  const pointAt = useCallback((at: Spot): Point => {
    const { zoom: z, column: col, room: r } = now.current;
    return { down: (topNow() + at.y) / (col.total * z || 1), across: (scroller.current!.scrollLeft + at.x - Math.max(r.w, col.width * z) / 2) / z };
  }, [scroller, topNow]);

  /** The place, said to the page around the frame a moment after it changed. */
  const saying = useRef(0);
  const say = useCallback(() => {
    if (window.parent === window) return;
    window.clearTimeout(saying.current);
    saying.current = window.setTimeout(() => {
      const { asked: a, zoom: z, column: col, room: r } = now.current;
      if (!scroller.current || !r.h || !col.total) return;
      const at = topNow() / z, row = rowAt(col, at);
      const view: View = { zoom: a, row, y: (at - col.tops[row]!) / col.heights[row]!, across: pointAt({ x: r.w / 2, y: 0 }).across };
      window.parent.postMessage({ type: "autora:spectra:view", view: JSON.stringify(view) }, location.origin);
    }, 250);
  }, [pointAt, scroller, topNow]);
  useEffect(() => () => window.clearTimeout(saying.current), []);

  /** Lays the pages out for a zoom and a room, with `point` at `at`. Drawn at once (flushSync), so the place is set in the frame the size is. */
  const lay = useCallback((next: { asked: number | null; room?: { w: number; h: number } }, point: Point, at: Spot) => {
    const el = scroller.current;
    if (!el) return;
    const { column: col, clamp: hold } = now.current, r = next.room ?? now.current.room;
    const fit = hold(fitZoom(col, r.w)), ask = next.asked === null || Math.abs(next.asked / fit - 1) < NEAR ? null : hold(next.asked);
    const z = ask ?? fit, total = col.total * z, wide = Math.max(r.w, col.width * z);
    const top = realTopFor(within(point.down * total - at.y, 0, total - r.h), scrollMapFor(total, r.h));
    const left = within(point.across * z + wide / 2 - at.x, 0, wide - r.w);
    flushSync(() => { setAsked(ask); setRoom(r); setScrollTop(top); });
    el.scrollTop = top;
    el.scrollLeft = left;
    say();
  }, [say, scroller]);

  /** The place this frame was given, until the person does something of their own, or the file has settled. */
  const keeping = useCallback(() => !!kept.current, []);
  const putBack = useCallback((r?: { w: number; h: number }) => {
    const v = kept.current, col = now.current.column, size = r ?? now.current.room;
    if (!v || !col.total || !size.w) return false;
    const row = Math.min(v.row, col.tops.length - 1);
    lay({ asked: v.zoom, room: size }, { down: (col.tops[row]! + v.y * col.heights[row]!) / col.total, across: v.across }, { x: size.w / 2, y: 0 });
    return true;
  }, [lay]);
  useEffect(() => {
    if (!kept.current) return;
    const done = (e?: Event) => { if (!e || e.isTrusted) kept.current = null; };
    const own = ["pointerdown", "keydown", "wheel", "touchstart"] as const, timer = window.setTimeout(done, 3000);
    for (const t of own) window.addEventListener(t, done, { capture: true, passive: true });
    return () => { window.clearTimeout(timer); for (const t of own) window.removeEventListener(t, done, true); };
  }, []);
  // The sizes of the pages can come a moment after the pages. Not from inside the effect: what is laid out here is drawn at once.
  useLayoutEffect(() => { if (kept.current) queueMicrotask(() => { putBack(); }); }, [column, putBack]);

  /* The piece's size: the first time, before anything is painted; and whenever it changes, with the line at the top kept there. */
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      const was = now.current.room, r = { w: el.clientWidth, h: el.clientHeight };
      if (r.w === was.w && r.h === was.h) return;
      if (putBack(r)) return;
      lay({ asked: now.current.asked, room: r }, was.w ? pointAt({ x: was.w / 2, y: 0 }) : { down: 0, across: 0 }, { x: r.w / 2, y: 0 });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [lay, pointAt, putBack, scroller]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const spot = (x: number, y: number): Spot => { const r = el.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };
    const limit = (z: number, touch: boolean) => {
      const { column: col, room: r } = now.current, fit = fitZoom(col, r.w), real = realZoom(col);
      return within(z, touch ? fit : Math.min(fit, real * SMALLEST), Math.max(fit, real * LARGEST));
    };
    /** A zoom that ends almost at the fit is the fit. */
    const settle = () => {
      const { asked: a, column: col, room: r } = now.current;
      if (a !== null && Math.abs(a / fitZoom(col, r.w) - 1) < 0.01) lay({ asked: null }, pointAt({ x: r.w / 2, y: 0 }), { x: r.w / 2, y: 0 });
    };

    // The wheel: what is under the pointer is held for as long as the wheel turns and the pointer rests, so no rounding adds up.
    let grip: { point: Point; at: Spot; goal: number } | null = null, turned = 0, frame = 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const glide = () => {
      cancelAnimationFrame(frame);
      const from = now.current.zoom, began = performance.now();
      const step = (t: number) => {
        if (!grip) return;
        const p = Math.min(1, Math.max(0, t - began) / GLIDE);
        lay({ asked: from * (grip.goal / from) ** (1 - (1 - p) ** 3) }, grip.point, grip.at);
        if (p < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    /** The wheel is let go of. On a slow computer the glide has not arrived by then, or not begun: what was asked for is done now. */
    const release = () => {
      cancelAnimationFrame(frame);
      if (grip && Math.abs(now.current.zoom / grip.goal - 1) > NEAR) lay({ asked: grip.goal }, grip.point, grip.at);
      grip = null;
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) { release(); return; }
      e.preventDefault(); // never the browser's own zoom, which would make all of Autora larger
      if (!e.deltaY || !(e.target instanceof Node) || !el.contains(e.target)) return;
      const at = spot(e.clientX, e.clientY);
      if (!grip || Math.hypot(at.x - grip.at.x, at.y - grip.at.y) > 2) grip = { point: pointAt(at), at, goal: grip?.goal ?? now.current.zoom };
      // A trackpad's pinch comes in small pieces and is followed as it is; a mouse's notch is a tenth, and glides.
      const smooth = e.deltaMode === 0 && Math.abs(e.deltaY) < 50;
      grip.goal = limit(grip.goal * (smooth ? Math.exp(-e.deltaY * 0.01) : e.deltaY > 0 ? 1 / 1.1 : 1.1), false);
      if (smooth || still.matches) { cancelAnimationFrame(frame); lay({ asked: grip.goal }, grip.point, grip.at); } else glide();
      window.clearTimeout(turned);
      turned = window.setTimeout(() => { release(); settle(); }, 220);
    };

    /* Two fingers. A finger's moves go to what it was put down on, also when that has left the page (its words are drawn again as the
       size changes), so they are heard there. */
    let pinch: { point: Point; zoom: number; d: number; on: Set<EventTarget> } | null = null;
    const two = (t: TouchList) => { const a = t[0]!, b = t[1]!; return { ...spot((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2), d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }; };
    const move = (e: Event) => {
      const t = (e as TouchEvent).touches;
      if (!pinch || t.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const at = two(t);
      lay({ asked: limit((pinch.zoom * at.d) / pinch.d, true) }, pinch.point, at);
    };
    const end = () => {
      if (!pinch) return;
      for (const on of pinch.on) { on.removeEventListener("touchmove", move); on.removeEventListener("touchend", end); on.removeEventListener("touchcancel", end); }
      pinch = null;
      settle();
    };
    const start = (e: TouchEvent) => {
      end();
      if (e.touches.length !== 2 || ![...e.touches].every((t) => el.contains(t.target as Node))) return;
      const at = two(e.touches);
      pinch = { point: pointAt(at), zoom: now.current.zoom, d: at.d, on: new Set([...e.touches].map((t) => t.target)) };
      for (const on of pinch.on) { on.addEventListener("touchmove", move, { passive: false }); on.addEventListener("touchend", end); on.addEventListener("touchcancel", end); }
    };
    window.addEventListener("wheel", wheel, { capture: true, passive: false });
    el.addEventListener("touchstart", start, { capture: true, passive: true });
    return () => {
      window.removeEventListener("wheel", wheel, true);
      el.removeEventListener("touchstart", start, true);
      window.clearTimeout(turned); cancelAnimationFrame(frame); grip = null; pinch = null;
    };
  }, [lay, pointAt, scroller]);

  const middle = useCallback((next: number | null) => {
    const { room: r } = now.current, at = { x: r.w / 2, y: next !== null && topNow() > 1 ? r.h / 2 : 0 };
    lay({ asked: next }, pointAt(at), at);
  }, [lay, pointAt, topNow]);
  const by = useCallback((factor: number) => {
    const { zoom: z, column: col, room: r } = now.current, fit = fitZoom(col, r.w), real = realZoom(col);
    middle(within(z * factor, Math.min(fit, real * SMALLEST), Math.max(fit, real * LARGEST)));
  }, [middle]);
  const onScroll = useCallback(() => { if (scroller.current) setScrollTop(scroller.current.scrollTop); say(); scrolled(); }, [say, scroller]);

  return {
    zoom, map, scrollTop, top: virtualTopOf(scrollTop, map), viewportH: room.h, onScroll, keeping, by, to: middle,
    fit: useCallback(() => middle(null), [middle]),
    real: useCallback(() => middle(realZoom(now.current.column)), [middle]),
    look: useCallback((z: number, at: Point) => { const { room: r } = now.current; lay({ asked: z }, at, { x: r.w / 2, y: r.h / 2 }); }, [lay]),
  };
}
