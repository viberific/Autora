import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { workViewport } from "../../lib/frameCoordinates";
import { surfaceBox, type Surface } from "../../lib/panacea/canvas";
import type { WorkBox } from "../../lib/workspaceViewport";

/** What is left clear around a piece that fills the room for work: enough to see it is a piece on the canvas, and no more. */
const EDGE = 8;
/** The closest a maximised photo, table or board is looked at: as close as the canvas goes. */
const CLOSEST = 2;

type View = { x: number; y: number; zoom: number };
type Room = { x: number; y: number; w: number; h: number };

/** A maximised piece as it is drawn, the view that shows it, and (for the canvas's own pieces) a closer look at it by hand. */
interface Filled { box: WorkBox; view: View; look: ((v: View) => View) | null }

/**
 * How a maximised piece is drawn (docs/PANACEA-SPEC.md, S-W4): as large as the room for work is at the moment, at its real size, from
 * the corner of its own place on the canvas. The room is measured as it changes, so the piece goes on filling it when the conversation
 * beside it is pulled wider, the window is resized or the menu is folded. A photo keeps its shape and stands in the middle. The view
 * rests on the piece; a zoom by hand on a photo, a table or a board goes closer, and never past its edges.
 *
 * `own` is the piece's own box, `surface` the piece when it is the canvas's own (an app's zoom is its own), and `size` the room where it
 * is not the board's to say (a phone's, which the conversation opened over it does not change).
 */
export function useFilled(root: RefObject<HTMLElement | null>, id: string | null, own: WorkBox | null, surface: Surface | null, size: { width: number; height: number } | null): Filled | null {
  const [room, setRoom] = useState<Room | null>(null);
  const [closer, setCloser] = useState<{ id: string; view: View } | null>(null);
  const on = id !== null;
  useLayoutEffect(() => {
    const el = root.current;
    if (!on || !el) return;
    const measure = () => {
      const at = el.getBoundingClientRect(), r = workViewport(el);
      const now: Room = { x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height };
      setRoom((was) => (was && (Object.keys(now) as (keyof Room)[]).every((k) => Math.abs(was[k] - now[k]) < 0.5) ? was : now));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [root, on]);
  // Maximised again, it is shown whole.
  useEffect(() => () => setCloser(null), [id]);
  if (!id || !own || !room) return null;
  const width = Math.max(320, size?.width ?? room.w), height = Math.max(240, size?.height ?? room.h);
  const all = { w: width - EDGE * 2, h: height - EDGE * 2 };
  const box = { x: own.x, y: own.y, ...(surface?.kind === "image" ? surfaceBox(surface, all.w, all.h) : all) };
  const held = (v: View): View => {
    const zoom = Math.min(CLOSEST, Math.max(1, v.zoom)), edge = EDGE / zoom;
    // Along one side: between the piece's two edges while it is larger than the room, else in the middle of it.
    const along = (start: number, length: number, inset: number, space: number, to: number) => {
      const low = start - edge, high = start + length + edge - space / zoom;
      return (low >= high ? (low + high) / 2 : Math.min(high, Math.max(low, to + inset / zoom))) - inset / zoom;
    };
    return { zoom, x: along(box.x, box.w, room.x, width, v.x), y: along(box.y, box.h, room.y, height, v.y) };
  };
  const look = (v: View) => { const view = held(v); setCloser({ id, view }); return view; };
  return { box, view: held(closer?.id === id ? closer.view : { x: 0, y: 0, zoom: 1 }), look: surface ? look : null };
}
