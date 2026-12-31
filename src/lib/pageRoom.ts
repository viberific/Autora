/**
 * What a window that shows a page of the server's browser says to the server about it: how it shows it (the live copy or
 * pictures) and the room it has for it. The web piece (ScreencastCell) and the app window (AppPreview) both say it.
 *
 * A page drawn at 1280 by 800 was a thumbnail in the middle of a phone, and sat between bands in a window of any other shape. So
 * the page takes the shape of its window. In a narrow one (a phone) it is the window's own size, and lays out as it does in a
 * phone's browser; in a wider one it is as wide as ever, so it lays out as on a desktop, and as tall as the window is for that
 * width. The room is part of the lease each window keeps with the server (`LiveBrowser.setView`), so a phone that is put away
 * gives the page back to the computer it was also open on.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** A size for the page, in its own pixels. */
type PageRoom = { w: number; h: number };

/** How wide a page is in a window that is not narrow, and what narrow is: below it 1280 across is words too small to read. */
const WIDE = 1280, NARROW = 800;
const MIN_W = 320, MIN_H = 240, MAX_H = 2560;

/** The page for a window of this size, in the window's own pixels. */
export function roomFor(w: number, h: number): PageRoom | null {
  if (w < 100 || h < 100) return null;
  const across = w < NARROW ? Math.max(MIN_W, Math.round(w)) : WIDE;
  return { w: across, h: Math.round(Math.min(MAX_H, Math.max(MIN_H, (across * h) / w))) };
}

/**
 * The room `stage` has, or null while the page keeps its usual size. `hold` keeps the last one: a page being commented on must
 * not lay itself out again because a keyboard came up. Said once the window has settled: a size for every frame of the
 * board's move would lay the page out as many times. On a phone a menu takes the lower half of the window while it is up (S-F2a), so a
 * hold chosen in that menu keeps the size from before the menu, not the half it had under it.
 */
export function usePageRoom(stage: RefObject<HTMLElement>, on: boolean, hold = false): PageRoom | null {
  const [room, setRoom] = useState<PageRoom | null>(null);
  /** The last room measured with no docked menu up. */
  const whole = useRef<PageRoom | null>(null);
  useEffect(() => {
    const el = stage.current;
    if (!on || !el) { whole.current = null; setRoom(null); return; }
    if (hold && whole.current) { setRoom(whole.current); return; }
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (hold) return;
        const cs = getComputedStyle(el);
        const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        const next = roomFor(w, h);
        if (!next) return;
        if (!document.querySelector(".pa-board-menu.is-docked")) whole.current = next;
        setRoom((was) => (was && was.w === next.w && was.h === next.h ? was : next));
      }, 250);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => { window.clearTimeout(timer); ro.disconnect(); };
  }, [stage, on, hold]);
  return room;
}

/** Say `mode` and `room` to the server while `on`: at once, whenever one changes, every 15 seconds (the server forgets a
    window it has not heard from in 40), and when a phone comes back to the page; and that it is over when it is. */
export function useViewLease(on: boolean, url: string, viewer: string, mode: "mirror" | "picture", room: PageRoom | null) {
  const say = useCallback((body: Record<string, unknown>) => {
    void fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewer, ...body }), keepalive: true,
    }).catch(() => undefined);
  }, [url, viewer]);
  useEffect(() => {
    if (!on) return;
    const tell = () => { if (document.visibilityState === "visible") say({ mode, room }); };
    tell();
    const timer = window.setInterval(tell, 15_000);
    document.addEventListener("visibilitychange", tell);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tell); };
  }, [on, say, mode, room]);
  useEffect(() => {
    if (!on) return;
    const over = () => say({ mode: "none" });
    window.addEventListener("pagehide", over);
    return () => { window.removeEventListener("pagehide", over); over(); };
  }, [on, say]);
}
