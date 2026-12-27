import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { PhoneRoom } from "../../lib/frameCoordinates";
import { surfaceBox, type Surface } from "../../lib/panacea/canvas";
import type { WorkBox } from "../../lib/workspaceViewport";

/** The closest a maximised photo, table or board is looked at: as close as the canvas goes. */
const CLOSEST = 2;
/** On a phone the card keeps the conversation's own margin on every side: the same 8px the sheet stands in. */
const INSET = 8;

type View = { x: number; y: number; zoom: number };
type Room = { w: number; h: number };

/** A maximised piece as it is drawn, the view that shows it, and (for the canvas's own pieces) a closer look at it by hand. */
interface Filled { box: WorkBox; view: View; look: ((v: View) => View) | null }

/**
 * How a maximised piece is drawn (docs/PANACEA-SPEC.md, S-W4): as large as the canvas is at the moment, edge to edge, at its real size,
 * from the corner of its own place there. The canvas is measured as it changes, so the piece goes on filling it when the conversation
 * beside it is pulled wider, the window is resized or the menu is folded. A photo keeps its shape and stands in the middle. The view
 * rests on the piece; a zoom by hand on a photo, a table or a board goes closer, and never past its edges.
 *
 * `own` is the piece's own box, `surface` the piece when it is the canvas's own (an app's zoom is its own), and `size` a phone's room: from the
 * header to the message box, which stands over the canvas there. The conversation opened over the piece does not change it.
 */
export function useFilled(root: RefObject<HTMLElement | null>, id: string | null, own: WorkBox | null, surface: Surface | null, size: PhoneRoom | null): Filled | null {
  const [room, setRoom] = useState<Room | null>(null);
  const [closer, setCloser] = useState<{ id: string; view: View } | null>(null);
  const on = id !== null;
  useLayoutEffect(() => {
    const el = root.current;
    if (!on || !el) return;
    const measure = () => {
      const { width: w, height: h } = el.getBoundingClientRect(), now: Room = { w, h };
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
  const all = { w: Math.max(320, (size?.width ?? room.w) - (size ? INSET * 2 : 0)), h: Math.max(120, (size?.whole ?? room.h) - (size ? INSET * 2 : 0)) };
  // A photo's own shape, as large as fits: its box on the canvas is rounded to the grid, which is not what fills this.
  const shape = surface?.kind === "image" ? surfaceBox(surface, all.w, all.h) : all, fit = Math.min(all.w / shape.w, all.h / shape.h);
  const box = { x: own.x, y: own.y, w: shape.w * fit, h: shape.h * fit };
  const held = (v: View): View => {
    const zoom = Math.min(CLOSEST, Math.max(1, v.zoom));
    // Along one side: between the piece's two edges while it is larger than the room, else in the middle of it.
    const along = (start: number, length: number, space: number, to: number) => {
      const end = start + length - space / zoom;
      return start >= end ? (start + end) / 2 : Math.min(end, Math.max(start, to));
    };
    // A phone's card stands the same 8px in from each edge as the conversation's sheet does.
    const pad = size ? INSET : 0;
    return { zoom, x: along(box.x, box.w, all.w, v.x) - pad, y: along(box.y, box.h, all.h, v.y) - pad };
  };
  const look = (v: View) => { const view = held(v); setCloser({ id, view }); return view; };
  return { box, view: held(closer?.id === id ? closer.view : { x: 0, y: 0, zoom: 1 }), look: surface ? look : null };
}
