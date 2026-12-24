/**
 * How a link between two pieces is drawn (docs/PANACEA-SPEC.md S-L5, S-L7, S-L8): a curve that leaves the source square to its side and
 * arrives square to the receiver's, an arrowhead there, a round end at the source and the line's icon halfway. The marks keep their size
 * on the screen at any zoom, except where the gap between the pieces has no room for them: there they are as small as it is, since what
 * lies under a piece cannot be seen or pressed.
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

/** The line from one piece to another at this zoom; `nth` for one more part of the same source in the same receiver, whose icon stands beside the last's. */
export function linkLine(a: Box, b: Box, zoom: number, nth = 0): LinkLine {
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
  return {
    d: `M ${p.x} ${p.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${tail.x} ${tail.y}`,
    arrow: `${q.x},${q.y} ${corner(1)} ${corner(-1)}`,
    from: p, end: (END * fit) / zoom, at: { x: on("x"), y: on("y") }, icon,
  };
}
