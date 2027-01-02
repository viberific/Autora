/**
 * How a link between two pieces is drawn (docs/PANACEA-SPEC.md S-L5, S-L7, S-L8): a curve that leaves the source square to its side and
 * arrives square to the receiver's, an arrowhead there, a round end at the source and the line's icon halfway. The marks keep their size
 * on the screen at any zoom, except where the gap between the pieces has no room for them: there they are as small as it is, since what
 * lies under a piece cannot be seen or pressed. A piece standing between the two is gone round, over or under it, whichever is shorter.
 */
import { sideLink, type Side } from "./windows";

type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
/** The room (px on the screen) an arrowhead, the icon and the round end take in a row. */
const ROOMY = 56;
const ARROW = 14, END = 6, ICONS_APART = 26;

interface LinkLine {
  /** The curve, for a path. */
  d: string;
  /** The arrowhead, for a polygon: its point first. */
  arrow: string;
  from: Point;
  /** The round end's radius, on the canvas. */
  end: number;
  /** Where the icon stands, and how much of its full size it has. */
  at: Point;
  icon: number;
}

/** How far from a piece in its way a line passes (px on the screen). */
const CLEAR = 18;

/** The corners of a line's way round the pieces between two others; null when the straight way is clear, or there is no way round
    that leaves and arrives at the sides it should (the three stand over one another). */
function wayRound(p: Point, q: Point, flat: boolean, others: readonly Box[], zoom: number): Point[] | null {
  // Worked out as if the line ran across; one that runs down is the same with x and y changed over.
  const turn = (o: Point): Point => (flat ? o : { x: o.y, y: o.x });
  const a = turn(p), b = turn(q), left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  const boxes = others.map((o) => (flat ? o : { x: o.y, y: o.x, w: o.h, h: o.w })).filter((o) => o.x + o.w > left && o.x < right);
  const inBand = (top: number, bottom: number) => boxes.filter((o) => o.y < bottom && o.y + o.h > top);
  if (!inBand(Math.min(a.y, b.y) - 1, Math.max(a.y, b.y) + 1).length) return null;
  const from = Math.min(...boxes.map((o) => o.x)), to = Math.max(...boxes.map((o) => o.x + o.w));
  if (from <= left || to >= right) return null;
  const near = (left + from) / 2, far = (to + right) / 2, [x1, x2] = a.x < b.x ? [near, far] : [far, near];
  const gap = CLEAR / zoom;
  // Over or under: each level that just clears a piece, the nearest first, and the first with nothing across it.
  const levels = boxes.flatMap((o) => [o.y - gap, o.y + o.h + gap]);
  const cost = (y: number) => Math.abs(y - a.y) + Math.abs(y - b.y);
  const y = levels.sort((m, n) => cost(m) - cost(n)).find((l) => !inBand(l - gap / 2, l + gap / 2).length);
  return y === undefined ? null : [a, { x: x1, y: a.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: b.y }, b].map(turn);
}

/** A path through these corners, each one rounded as far as its sides allow. */
function rounded(points: readonly Point[], most: number): string {
  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, c, b] = [points[i - 1]!, points[i]!, points[i + 1]!], la = Math.hypot(c.x - a.x, c.y - a.y), lb = Math.hypot(b.x - c.x, b.y - c.y);
    const r = Math.min(most, la / 2, lb / 2);
    const on = (to: Point, l: number) => (l ? `${c.x + ((to.x - c.x) * r) / l} ${c.y + ((to.y - c.y) * r) / l}` : `${c.x} ${c.y}`);
    d += ` L ${on(a, la)} Q ${c.x} ${c.y} ${on(b, lb)}`;
  }
  const end = points.at(-1)!;
  return `${d} L ${end.x} ${end.y}`;
}

/** The line from one piece to another at this zoom; `others` are the pieces it goes round, and `nth` for one more part of the same source in the same receiver, whose icon stands beside the last's. */
export function linkLine(a: Box, b: Box, zoom: number, nth = 0, others: readonly Box[] = []): LinkLine {
  const { p, q, from, to } = sideLink(a, b);
  const dx = Math.abs(q.x - p.x), dy = Math.abs(q.y - p.y);
  const across = (s: Side) => (OUT[s].x ? dx : dy);
  const room = Math.min(across(from), across(to)) * zoom;
  const fit = Math.min(1, Math.max(0.3, room / ROOMY)), icon = Math.min(1, Math.max(0.5, room / ROOMY));
  const n = OUT[to], long = (ARROW * fit) / zoom;
  const tail = { x: q.x + n.x * long, y: q.y + n.y * long };
  const c1 = { x: p.x + (OUT[from].x * across(from)) / 2, y: p.y + (OUT[from].y * across(from)) / 2 };
  const c2 = { x: q.x + (n.x * across(to)) / 2, y: q.y + (n.y * across(to)) / 2 };
  const t = Math.min(0.9, 0.5 + (nth * ICONS_APART * icon) / zoom / (Math.hypot(dx, dy) || 1)), u = 1 - t;
  const on = (k: "x" | "y") => u * u * u * p[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * q[k];
  const corner = (side: number) => `${tail.x + (side * n.y * long) / 2},${tail.y + (side * n.x * long) / 2}`;
  const ends = { arrow: `${q.x},${q.y} ${corner(1)} ${corner(-1)}`, from: p, end: (END * fit) / zoom, icon };
  const way = others.length && Boolean(OUT[from].x) === Boolean(n.x) ? wayRound(p, q, Boolean(n.x), others, zoom) : null;
  if (way) {
    const [m1, m2] = [way[2]!, way[3]!], long2 = Math.hypot(m2.x - m1.x, m2.y - m1.y) || 1;
    const k = Math.min(0.9, 0.5 + (nth * ICONS_APART) / zoom / long2);
    return { ...ends, icon: 1, d: rounded([...way.slice(0, -1), tail], 24 / zoom), at: { x: m1.x + (m2.x - m1.x) * k, y: m1.y + (m2.y - m1.y) * k } };
  }
  return {
    ...ends, d: `M ${p.x} ${p.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${tail.x} ${tail.y}`,
    at: { x: on("x"), y: on("y") },
  };
}
