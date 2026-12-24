type WorkView = { x: number; y: number; zoom: number };
export type WorkBox = { x: number; y: number; w: number; h: number };
type WorkViewport = { width: number; height: number };

/** Fit world coordinates, never animated screen rectangles; hidden modes cannot establish a view. `viewport` is the room there is
    for work (lib/frameCoordinates.ts), already clear of everything that stands on the canvas. */
export function fitWorkView(boxes: readonly WorkBox[], viewport: WorkViewport, padding = 16): WorkView | null {
  if (viewport.width <= 40 || viewport.height <= 40) return null;
  if (!boxes.length) return { x: -viewport.width / 2, y: -viewport.height / 3, zoom: 1 };
  if (viewport.width <= 64 || viewport.height <= 140) return null;
  const bounds = unionBounds(boxes.map((box) => ({ x: box.x, y: box.y, width: box.w, height: box.h })));
  /* Fitted work is shown at its real size at most, as on a laptop; a wide screen has room to show it larger, in step with its
     width (1.33 at 1920 px, 1.6 from 2300), so a table and a chart do not sit small in a sea of dotted grid. */
  const maxZoom = Math.min(1.6, Math.max(1, viewport.width / 1440));
  const camera = fitAll(bounds ? [bounds] : [], viewport, padding, maxZoom);
  return { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, zoom: camera.zoom };
}

/** World bounds make queued reveals independent of an in-flight CSS glide. */
export function revealWorkView(view: WorkView, boxes: readonly WorkBox[], viewport: WorkViewport, padding = 16): WorkView {
  if (!boxes.length || viewport.width <= 40 || viewport.height <= 40) return view;
  const margin = padding / view.zoom;
  const floor = view.y + viewport.height / view.zoom - margin;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  const dx = left < view.x + margin ? left - view.x - margin
    : right > view.x + viewport.width / view.zoom - margin
      ? Math.min(right - view.x - viewport.width / view.zoom + margin, left - view.x - margin) : 0;
  const dy = top < view.y + margin ? top - view.y - margin
    : bottom > floor ? Math.min(bottom - floor, top - view.y - margin) : 0;
  return dx || dy ? { ...view, x: view.x + dx, y: view.y + dy } : view;
}
import { fitAll, unionBounds } from "./panacea/workspace-camera";
