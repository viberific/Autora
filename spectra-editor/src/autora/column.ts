/**
 * A PDF's pages on the canvas, as a column (docs/PANACEA-SPEC.md, S-W1). Every page is as wide as the column, whatever its shape, as
 * a document's pages are: Spectra's own column gives every page the same height, so one on its side among upright pages was twice as
 * wide as the rest, and half of it was cut off.
 *
 * Every figure is at zoom 1, where a page of the usual shape is `base` high (Spectra's own measure), and scales with the zoom. Nothing
 * here touches the page, so tests/pdf-column.test.ts can hold it.
 */

/** One row of the column: a page, or two facing pages. `w` is its width were it `base` high, `points` its real width. */
export interface Row { w: number; points: number; pages: number }

export interface Column {
  width: number;
  /** The real width, in points, of the pages the column is measured by. */
  points: number;
  tops: number[];
  heights: number[];
  total: number;
}

/** The width most rows have, so that one odd page does not decide the size of the others. */
function usual(rows: Row[]): Row {
  const count = new Map<number, number>();
  let best = rows[0]!, most = 0;
  for (const r of rows) {
    const key = Math.round(r.w), n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    if (n > most) { most = n; best = Math.round(best.w) === key ? best : r; }
  }
  return best;
}

export function columnOf(rows: Row[], base: number, gap: number): Column {
  if (!rows.length) return { width: 0, points: 0, tops: [], heights: [], total: 0 };
  const full = Math.max(...rows.map((r) => r.pages));
  const by = usual(rows.filter((r) => r.pages === full));
  const tops: number[] = [], heights: number[] = [];
  let at = 0;
  for (const r of rows) {
    // A page alone among pairs (a cover, the last page) keeps the size of the others instead of filling both places.
    const k = r.w > 0 ? by.w / r.w : 1, h = base * (r.pages < full ? Math.min(1, k) : k);
    tops.push(at); heights.push(h);
    at += h + gap;
  }
  return { width: by.w, points: by.points, tops, heights, total: at - gap };
}

/** The row at `y`, or the gap under it. */
export function rowAt(col: Column, y: number): number {
  let lo = 0, hi = col.tops.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (col.tops[mid]! <= y) lo = mid; else hi = mid - 1; }
  return lo;
}

/** A place that can be scrolled to: pages can go while the view stands past the new end. */
const reach = (col: Column, zoom: number, top: number, height: number) => Math.min(Math.max(0, top), Math.max(0, col.total * zoom - height));

/** The rows to draw: those in view and `over` more on each side. `last < first` is none. */
export function rowsInView(col: Column, zoom: number, top: number, height: number, over: number): { first: number; last: number } {
  const n = col.tops.length;
  if (!n || zoom <= 0) return { first: 0, last: -1 };
  const at = reach(col, zoom, top, height);
  return { first: Math.max(0, rowAt(col, at / zoom) - over), last: Math.min(n - 1, rowAt(col, (at + height) / zoom) + over) };
}

/** The row being read: the first at the very top, the last at the very end, else the one with most in view, the nearer to the middle of two alike. */
export function currentRow(col: Column, zoom: number, top: number, height: number): number {
  const n = col.tops.length;
  if (!n || height <= 0 || zoom <= 0) return 0;
  const at = reach(col, zoom, top, height), first = rowAt(col, at / zoom), last = rowAt(col, (at + height - 1) / zoom);
  if (at <= 0) return first;
  if (at + height >= col.total * zoom - 1) return last;
  let best = first, seen = -1, off = Infinity;
  for (let r = first; r <= last; r++) {
    const y = col.tops[r]! * zoom, h = col.heights[r]! * zoom;
    const shown = Math.min(y + h, at + height) - Math.max(y, at), from = Math.abs(y + h / 2 - (at + height / 2));
    if (shown > seen + 0.5 || (shown > seen - 0.5 && from < off)) { seen = Math.max(seen, shown); off = from; best = r; }
  }
  return best;
}

/** A page grows to 125% of its real size and no further, as a document's does (office/patches/0007), and a small one at least to an A4 page's 125%. */
const REAL = 96 / 72, LARGEST = 1.25, A4 = 992;
/** The zoom that makes a page as wide as the room it has. */
export function fitZoom(col: Column, room: number): number {
  return col.width > 0 && room > 0 ? Math.min(room, Math.max(A4, col.points * REAL * LARGEST)) / col.width : 1;
}
/** The zoom at which a page is its real size on the screen (Ctrl+1): a document's 100%. */
export const realZoom = (col: Column): number => (col.width > 0 ? (col.points * REAL) / col.width : 1);
