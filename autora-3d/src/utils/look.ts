/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Sight for a model that cannot see pictures. The model drawn as text from the front, the side and above, each cell shaded
// by how near it is, with the problems a glance at a render would show written out: a part that floats, a form that came
// apart, a model that does not reach the ground, one side unlike the other. No GL, no DOM: the engine runs it headless.

import * as THREE from 'three';
import { Body3D } from '../types';
import { buildBodyGeometry } from './bodyGeometry';
import { frameMatrix } from './frame';

export type ViewName = 'front' | 'back' | 'left' | 'right' | 'top';
export const VIEW_NAMES: ViewName[] = ['front', 'back', 'left', 'right', 'top'];

export interface LookOptions {
  /** The views to draw (default front, right, top). */
  views?: ViewName[];
  /** Columns across the widest view (24 to 160, default 60). */
  width?: number;
  /** Only the part of the model between these heights (mm): a slice, to see the legs from above. */
  from?: number;
  to?: number;
  /** Each cell shows which shape is nearest (a letter) instead of how near it is. */
  byShape?: boolean;
  /**
   * Look at just this box of the model, at full resolution: a wingtip, an eye, the gap between two parts. Anything
   * outside it is cut away and the views frame the box. Give min and max corners, or center and size, or per-axis
   * [min, max] pairs; an axis left out keeps the model's own extent.
   */
  region?: RegionBox;
  /** Millimetres per cell (the simple zoom). Capped so the view stays within `width` columns; the reply says if it was. */
  mmPerCell?: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RegionBox {
  min?: Partial<Vec3>;
  max?: Partial<Vec3>;
  center?: Partial<Vec3>;
  size?: Partial<Vec3>;
  x?: [number, number];
  y?: [number, number];
  z?: [number, number];
}

/** A region as the box it means: Infinity where the model's own extent is kept. */
type Box = { lo: [number, number, number]; hi: [number, number, number] };

function parseRegion(r: RegionBox | undefined): Box | null {
  if (!r || typeof r !== 'object') return null;
  const lo: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const hi: [number, number, number] = [Infinity, Infinity, Infinity];
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const axes = ['x', 'y', 'z'] as const;
  axes.forEach((ax, i) => {
    const pair = r[ax];
    if (Array.isArray(pair) && pair.length === 2) {
      const a = Math.min(pair[0], pair[1]);
      const b = Math.max(pair[0], pair[1]);
      if (Number.isFinite(a)) lo[i] = a;
      if (Number.isFinite(b)) hi[i] = b;
      return;
    }
    const mn = num(r.min?.[ax]);
    const mx = num(r.max?.[ax]);
    if (mn !== undefined) lo[i] = mn;
    if (mx !== undefined) hi[i] = mx;
    const c = num(r.center?.[ax]);
    const s = num(r.size?.[ax]);
    if (c !== undefined && s !== undefined) {
      lo[i] = c - Math.abs(s) / 2;
      hi[i] = c + Math.abs(s) / 2;
    }
  });
  if (lo.every((v) => !Number.isFinite(v)) && hi.every((v) => !Number.isFinite(v))) return null;
  for (let i = 0; i < 3; i++) if (!(lo[i] <= hi[i])) return null;
  return { lo, hi };
}

/** One triangle clipped to a box, as 0 or more triangles (Sutherland-Hodgman against the six planes). */
function clipTri(t: Tri, box: Box): Tri[] {
  let poly: number[][] = [
    [t.p[0], t.p[1], t.p[2]],
    [t.p[3], t.p[4], t.p[5]],
    [t.p[6], t.p[7], t.p[8]],
  ];
  for (let axis = 0; axis < 3 && poly.length; axis++) {
    for (const side of [0, 1]) {
      const bound = side === 0 ? box.lo[axis] : box.hi[axis];
      if (!Number.isFinite(bound)) continue;
      const inside = (p: number[]) => (side === 0 ? p[axis] >= bound : p[axis] <= bound);
      const out: number[][] = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const ia = inside(a);
        const ib = inside(b);
        if (ia) out.push(a);
        if (ia !== ib) {
          const da = a[axis] - bound;
          const db = b[axis] - bound;
          const k = da / (da - db);
          out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
        }
      }
      poly = out;
    }
  }
  if (poly.length < 3) return [];
  const out: Tri[] = [];
  for (let i = 1; i + 1 < poly.length; i++) {
    out.push({ p: [...poly[0], ...poly[i], ...poly[i + 1]], shape: t.shape });
  }
  return out;
}

interface Tri {
  /** Corners in model space (mm; x right, y away from the front, z up), 9 numbers. */
  p: number[];
  shape: number;
}

/** A shape's triangles in model space, or none when it has no solid. */
function trianglesOf(body: Body3D, shape: number): Tri[] {
  const g = buildBodyGeometry(body, { fast: true });
  if (!g) return [];
  if (body.frame) g.applyMatrix4(frameMatrix(body.frame));
  const pos = g.getAttribute('position');
  const index = g.getIndex();
  const n = index ? index.count : pos.count;
  const out: Tri[] = [];
  for (let t = 0; t + 2 < n; t += 3) {
    const p: number[] = [];
    for (let k = 0; k < 3; k++) {
      const i = index ? index.getX(t + k) : t + k;
      // The geometry is three.js space (y up, z toward the viewer); the model's is z up, y away from the front.
      p.push(pos.getX(i), -pos.getZ(i), pos.getY(i));
    }
    out.push({ p, shape });
  }
  g.dispose();
  return out;
}

/** Where a model point lands in a view: across (u), up the page (v), and how far from the viewer (d). */
function project(view: ViewName, x: number, y: number, z: number): [number, number, number] {
  switch (view) {
    case 'front': return [x, z, y]; // standing at -y, looking toward +y
    case 'back': return [-x, z, -y];
    case 'right': return [y, z, -x]; // standing at +x: the front of the model is on the left
    case 'left': return [-y, z, x];
    case 'top': return [x, y, -z]; // above, the front of the model at the bottom of the page
  }
}

const AXES: Record<ViewName, string> = {
  front: 'seen from the front: x across (left of the page is -x), z up',
  back: 'seen from behind: x across (left of the page is +x), z up',
  right: 'seen from the +x side: y across (the front of the model is on the left), z up',
  left: 'seen from the -x side: y across (the front of the model is on the right), z up',
  top: 'seen from above: x across, y up the page (the front of the model is at the bottom)',
};

/** Near to far. */
const DEPTH = ['@', '#', '+', '-'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

interface Grid {
  cols: number;
  rows: number;
  /** Nearest depth per cell, Infinity where empty. */
  depth: Float64Array;
  shape: Int32Array;
  u0: number;
  v0: number;
  du: number;
  dv: number;
  dmin: number;
  dmax: number;
}

/** The triangles drawn into a grid, nearest wins. A triangle smaller than a cell still marks the cell it is in, so a thin leg shows. */
function rasterise(tris: Tri[], view: ViewName, cell: number, frame?: Box): Grid {
  const pr = tris.map((t) => [project(view, t.p[0], t.p[1], t.p[2]), project(view, t.p[3], t.p[4], t.p[5]), project(view, t.p[6], t.p[7], t.p[8])]);
  let [u0, u1, v0, v1, dmin, dmax] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (const c of pr) for (const [u, v, d] of c) {
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    dmin = Math.min(dmin, d); dmax = Math.max(dmax, d);
  }
  if (frame) {
    // A region fixes the frame: the box's own corners in this view, so the picture is the box, whatever lies in it.
    const cs = boxCorners(frame).map((c) => project(view, c[0], c[1], c[2]));
    u0 = Math.min(...cs.map((c) => c[0])); u1 = Math.max(...cs.map((c) => c[0]));
    v0 = Math.min(...cs.map((c) => c[1])); v1 = Math.max(...cs.map((c) => c[1]));
  }
  // Square cells: a column and a row cover the same millimetres, so the picture is not stretched.
  const du = cell;
  const dv = cell;
  const cols = Math.max(1, Math.ceil((u1 - u0) / du - 1e-9));
  // Centred across, so the middle column is the model's middle and its two halves can be compared cell for cell.
  u0 = (u0 + u1) / 2 - (cols * du) / 2;
  const rows = Math.max(1, Math.ceil((v1 - v0) / dv - 1e-9));
  const depth = new Float64Array(cols * rows).fill(Infinity);
  const shape = new Int32Array(cols * rows).fill(-1);
  const mark = (c: number, r: number, d: number, s: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (d < depth[i]) { depth[i] = d; shape[i] = s; }
  };
  pr.forEach((t, k) => {
    const [a, b, c] = t;
    const s = tris[k].shape;
    const toC = (u: number) => (u - u0) / du;
    const toR = (v: number) => (v - v0) / dv;
    const [ax, ay, bx, by, cx, cy] = [toC(a[0]), toR(a[1]), toC(b[0]), toR(b[1]), toC(c[0]), toR(c[1])];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    const cMin = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const cMax = Math.min(cols - 1, Math.floor(Math.max(ax, bx, cx)));
    const rMin = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const rMax = Math.min(rows - 1, Math.floor(Math.max(ay, by, cy)));
    const mid = (a[2] + b[2] + c[2]) / 3;
    // On the far edge of the model a point lands exactly on the grid's end: it belongs to the last cell.
    mark(Math.min(cols - 1, Math.floor((ax + bx + cx) / 3)), Math.min(rows - 1, Math.floor((ay + by + cy) / 3)), mid, s);
    if (Math.abs(area) < 1e-12) return;
    for (let r = rMin; r <= rMax; r++) for (let col = cMin; col <= cMax; col++) {
      const px = col + 0.5;
      const py = r + 0.5;
      const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
      const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
      mark(col, r, w0 * a[2] + w1 * b[2] + w2 * c[2], s);
    }
  });
  return { cols, rows, depth, shape, u0, v0, du, dv, dmin, dmax };
}

const fmt = (n: number) => String(Math.round(n));

function boxCorners(b: Box): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const x of [b.lo[0], b.hi[0]]) for (const y of [b.lo[1], b.hi[1]]) for (const z of [b.lo[2], b.hi[2]]) out.push([x, y, z]);
  return out;
}

function drawGrid(g: Grid, view: ViewName, byShape: boolean): string {
  const span = g.dmax - g.dmin || 1;
  const label = (r: number) => fmt(g.v0 + (r + 0.5) * g.dv);
  const pad = Math.max(...[0, g.rows - 1].map((r) => label(r).length));
  const lines: string[] = [];
  for (let r = g.rows - 1; r >= 0; r--) {
    let line = '';
    for (let c = 0; c < g.cols; c++) {
      const i = r * g.cols + c;
      if (!Number.isFinite(g.depth[i])) line += ' ';
      else if (byShape) line += LETTERS[g.shape[i] % LETTERS.length];
      else line += DEPTH[Math.min(DEPTH.length - 1, Math.floor(((g.depth[i] - g.dmin) / span) * DEPTH.length))];
    }
    // Every fourth row names its height (or its y, from above), so a number can be read off the picture.
    const tag = (g.rows - 1 - r) % 4 === 0 || r === 0 ? label(r).padStart(pad) : ' '.repeat(pad);
    lines.push(`${tag} |${line.replace(/\s+$/, '')}`);
  }
  const across = `${' '.repeat(pad)} +${'-'.repeat(g.cols)}`;
  const ends = `${' '.repeat(pad)}  ${fmt(g.u0)}${' '.repeat(Math.max(1, g.cols - fmt(g.u0).length - fmt(g.u0 + g.cols * g.du).length))}${fmt(g.u0 + g.cols * g.du)}`;
  const up = view === 'top' ? 'y' : 'z';
  return [`${view.toUpperCase()}, ${AXES[view]}. One column ${round1(g.du)} mm, one row ${round1(g.dv)} mm (square cells); the numbers down the left are ${up} in mm.`, ...lines, across, ends].join('\n');
}

const round1 = (n: number) => Math.round(n * 10) / 10;

interface Piece {
  shape: number;
  triangles: number;
  min: [number, number, number];
  max: [number, number, number];
}

/** The separate pieces of one shape's surface: triangles joined by shared corners (welded where they meet). */
function piecesOf(tris: Tri[], shape: number): Piece[] {
  const key = (x: number, y: number, z: number) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  const ids = new Map<string, number>();
  const parent: number[] = [];
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const vert = tris.map((t) => [0, 1, 2].map((k) => {
    const s = key(t.p[k * 3], t.p[k * 3 + 1], t.p[k * 3 + 2]);
    let id = ids.get(s);
    if (id === undefined) { id = parent.length; parent.push(id); ids.set(s, id); }
    return id;
  }));
  for (const [a, b, c] of vert) {
    const ra = find(a);
    parent[find(b)] = ra;
    parent[find(c)] = ra;
  }
  const by = new Map<number, Piece>();
  tris.forEach((t, k) => {
    const root = find(vert[k][0]);
    let p = by.get(root);
    if (!p) { p = { shape, triangles: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; by.set(root, p); }
    p.triangles++;
    for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) {
      p.min[c] = Math.min(p.min[c], t.p[i * 3 + c]);
      p.max[c] = Math.max(p.max[c], t.p[i * 3 + c]);
    }
  });
  return [...by.values()].sort((a, b) => b.triangles - a.triangles);
}

const boxesTouch = (a: Piece, b: Piece, gap: number) => [0, 1, 2].every((c) => a.min[c] <= b.max[c] + gap && b.min[c] <= a.max[c] + gap);
const at = (p: Piece) => `x ${fmt((p.min[0] + p.max[0]) / 2)}, y ${fmt((p.min[1] + p.max[1]) / 2)}, z ${fmt(p.min[2])} to ${fmt(p.max[2])}`;
const sizeOf = (p: Piece) => `${fmt(p.max[0] - p.min[0])} x ${fmt(p.max[1] - p.min[1])} x ${fmt(p.max[2] - p.min[2])} mm`;

/** What a look at a render would catch, in words. */
function findings(bodies: Body3D[], tris: Tri[], cell: number, sliced: boolean): string[] {
  const out: string[] = [];
  const name = (i: number) => `${bodies[i].name} (${bodies[i].id})`;
  const pieces: Piece[] = [];
  /** Pieces already named as islands of their shape: not named again as floating. */
  const told = new Set<Piece>();
  const whole = new Set<number>();
  bodies.forEach((_, i) => {
    const mine = piecesOf(tris.filter((t) => t.shape === i), i);
    if (mine.length === 1) whole.add(i);
    if (mine.length > 1) mine.slice(1).forEach((p) => told.add(p));
    if (mine.length > 1 && !sliced) {
      const loose = mine.slice(1);
      out.push(
        `${name(i)} came out as ${mine.length} separate pieces, not one form: ` +
          loose.slice(0, 4).map((p) => `a ${sizeOf(p)} piece at ${at(p)}`).join('; ') +
          (loose.length > 4 ? `; and ${loose.length - 4} more` : '') +
          '. A part that does not overlap the rest makes its own island: move it in so it overlaps its neighbour by a few mm, make it thicker, or take it out.',
      );
    }
    pieces.push(...mine);
  });
  if (!pieces.length || sliced) return out;
  // Which pieces hold each other up: boxes that touch (generous, so a piece reported as floating really touches nothing).
  const gap = Math.max(0.5, cell * 0.5);
  const lowest = Math.min(...pieces.map((p) => p.min[2]));
  const grounded = pieces.map((p) => p.min[2] <= Math.max(lowest, 0) + gap);
  const held = [...grounded];
  for (let changed = true; changed; ) {
    changed = false;
    pieces.forEach((p, i) => {
      if (held[i]) return;
      if (pieces.some((q, j) => held[j] && boxesTouch(p, q, gap))) { held[i] = true; changed = true; }
    });
  }
  const floating = pieces.filter((_, i) => !held[i]);
  for (const p of floating.filter((f) => !told.has(f)).slice(0, 6)) {
    out.push(whole.has(p.shape) ? `${name(p.shape)} floats: nothing under or beside it touches it (${sizeOf(p)} at ${at(p)}).` : `${name(p.shape)} has a piece that floats: nothing touches it (${sizeOf(p)} at ${at(p)}).`);
  }
  if (lowest > gap) out.push(`The model does not reach the ground: its lowest point is ${fmt(lowest)} mm up.`);
  return out;
}

/** How alike the two halves of a view are, mirrored about its middle, and where they differ most. */
function symmetry(g: Grid): { match: number; worst?: string } {
  let same = 0;
  let filled = 0;
  const rowsOff: number[] = [];
  for (let r = 0; r < g.rows; r++) {
    let off = 0;
    for (let c = 0; c < Math.floor(g.cols / 2); c++) {
      const a = Number.isFinite(g.depth[r * g.cols + c]);
      const b = Number.isFinite(g.depth[r * g.cols + g.cols - 1 - c]);
      if (a || b) filled++;
      if (a && b) same++;
      else if (a || b) off++;
    }
    rowsOff.push(off);
  }
  const match = filled ? same / filled : 1;
  const worst = rowsOff.indexOf(Math.max(...rowsOff));
  return { match, worst: rowsOff[worst] > 1 ? fmt(g.v0 + (worst + 0.5) * g.dv) : undefined };
}

export interface LookResult {
  text: string;
  findings: string[];
  size: { width: number; depth: number; height: number } | null;
  /** Separate islands of the visible surface (welded where triangles share a corner), largest first. */
  islands?: Array<{ triangles: number; shapes: string[]; min: [number, number, number]; max: [number, number, number] }>;
}

/** Separate islands of the whole visible surface: triangles joined where they share a corner, across shapes too. */
function surfaceIslands(tris: Tri[], bodies: Body3D[]): Array<{ triangles: number; shapes: string[]; min: [number, number, number]; max: [number, number, number] }> {
  const key = (x: number, y: number, z: number) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  const ids = new Map<string, number>();
  const parent: number[] = [];
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const vert = tris.map((t) => [0, 1, 2].map((k) => {
    const s = key(t.p[k * 3], t.p[k * 3 + 1], t.p[k * 3 + 2]);
    let id = ids.get(s);
    if (id === undefined) { id = parent.length; parent.push(id); ids.set(s, id); }
    return id;
  }));
  for (const [a, b, c] of vert) {
    const ra = find(a);
    parent[find(b)] = ra;
    parent[find(c)] = ra;
  }
  const by = new Map<number, { triangles: number; shapes: Set<number>; min: [number, number, number]; max: [number, number, number] }>();
  tris.forEach((t, k) => {
    const root = find(vert[k][0]);
    let p = by.get(root);
    if (!p) { p = { triangles: 0, shapes: new Set(), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; by.set(root, p); }
    p.triangles++;
    p.shapes.add(t.shape);
    for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) {
      p.min[c] = Math.min(p.min[c], t.p[i * 3 + c]);
      p.max[c] = Math.max(p.max[c], t.p[i * 3 + c]);
    }
  });
  return [...by.values()]
    .sort((a, b) => b.triangles - a.triangles)
    .map((p) => ({
      triangles: p.triangles,
      shapes: [...p.shapes].map((i) => `${bodies[i]?.name ?? 'shape'} (${bodies[i]?.id ?? i})`),
      min: p.min,
      max: p.max,
    }));
}

/** Separate islands of a drawn view's silhouette: filled cells joined up, down, left and right. */
function silhouetteIslands(g: Grid): Array<{ cells: number; min: [number, number]; max: [number, number] }> {
  const seen = new Uint8Array(g.cols * g.rows);
  const out: Array<{ cells: number; min: [number, number]; max: [number, number] }> = [];
  for (let start = 0; start < g.cols * g.rows; start++) {
    if (seen[start] || !Number.isFinite(g.depth[start])) continue;
    const stack = [start];
    seen[start] = 1;
    const isl = { cells: 0, min: [Infinity, Infinity] as [number, number], max: [-Infinity, -Infinity] as [number, number] };
    while (stack.length) {
      const i = stack.pop()!;
      const c = i % g.cols;
      const r = (i - c) / g.cols;
      isl.cells++;
      isl.min[0] = Math.min(isl.min[0], g.u0 + c * g.du);
      isl.max[0] = Math.max(isl.max[0], g.u0 + (c + 1) * g.du);
      isl.min[1] = Math.min(isl.min[1], g.v0 + r * g.dv);
      isl.max[1] = Math.max(isl.max[1], g.v0 + (r + 1) * g.dv);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= g.cols || nr >= g.rows) continue;
        const ni = nr * g.cols + nc;
        if (seen[ni] || !Number.isFinite(g.depth[ni])) continue;
        seen[ni] = 1;
        stack.push(ni);
      }
    }
    out.push(isl);
  }
  return out.sort((a, b) => b.cells - a.cells);
}

/** The model drawn as text and checked. `bodies` are the shapes to look at (visible ones). */
export function lookAt(bodies: Body3D[], o: LookOptions = {}): LookResult {
  const views = (o.views?.length ? o.views : (['front', 'right', 'top'] as ViewName[])).filter((v) => VIEW_NAMES.includes(v));
  const width = Math.max(24, Math.min(160, Math.round(o.width ?? 60)));
  let tris = bodies.flatMap((b, i) => trianglesOf(b, i));
  if (!tris.length) return { text: 'Nothing to look at: no visible shape has a solid.', findings: [], size: null };
  const all = tris;
  const sliced = o.from !== undefined || o.to !== undefined;
  if (sliced) {
    const lo = o.from ?? -Infinity;
    const hi = o.to ?? Infinity;
    tris = tris.filter((t) => {
      const z = (t.p[2] + t.p[5] + t.p[8]) / 3;
      return z >= lo && z <= hi;
    });
    if (!tris.length) return { text: `Nothing between z ${fmt(lo)} and ${fmt(hi)} mm.`, findings: [], size: null };
  }
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const t of all) for (let i = 0; i < 9; i++) {
    lo[i % 3] = Math.min(lo[i % 3], t.p[i]);
    hi[i % 3] = Math.max(hi[i % 3], t.p[i]);
  }
  const size = { width: round1(hi[0] - lo[0]), depth: round1(hi[1] - lo[1]), height: round1(hi[2] - lo[2]) };
  // A region: only what lies in the box, clipped to it, and the views frame the box at full resolution.
  const region = parseRegion(o.region);
  let frame: Box | undefined;
  if (region) {
    const box: Box = {
      lo: [0, 1, 2].map((i) => (Number.isFinite(region.lo[i]) ? region.lo[i] : lo[i])) as [number, number, number],
      hi: [0, 1, 2].map((i) => (Number.isFinite(region.hi[i]) ? region.hi[i] : hi[i])) as [number, number, number],
    };
    frame = box;
    tris = tris.flatMap((t) => clipTri(t, box));
    if (!tris.length) {
      return {
        text: `Nothing inside the region: x ${fmt(box.lo[0])} to ${fmt(box.hi[0])}, y ${fmt(box.lo[1])} to ${fmt(box.hi[1])}, z ${fmt(box.lo[2])} to ${fmt(box.hi[2])} mm.`,
        findings: [],
        size: null,
      };
    }
  }
  // One scale for every view, so the views can be compared with each other: the longest side fills `width` columns.
  // With a region, the frame is what the asked-for views actually show of the box (a front view does not see the depth).
  const span = frame
    ? Math.max(
        1,
        ...views.flatMap((v) => {
          const cs = boxCorners(frame).map((c) => project(v, c[0], c[1], c[2]));
          return [
            Math.max(...cs.map((c) => c[0])) - Math.min(...cs.map((c) => c[0])),
            Math.max(...cs.map((c) => c[1])) - Math.min(...cs.map((c) => c[1])),
          ];
        }),
      )
    : Math.max(size.width, size.depth, size.height, 1);
  const fit = span / width;
  const asked = o.mmPerCell !== undefined && o.mmPerCell > 0 ? o.mmPerCell : undefined;
  const cell = Math.max(fit, asked ?? fit);
  const clamped = asked !== undefined && asked < fit - 1e-9;
  const blocks: string[] = [];
  let front: Grid | null = null;
  const silhouettes: string[] = [];
  for (const v of views) {
    const g = rasterise(tris, v, cell, frame);
    if (v === 'front') front = g;
    blocks.push(drawGrid(g, v, !!o.byShape));
    const isl = silhouetteIslands(g);
    silhouettes.push(isl.length <= 1 ? `${v} ${isl.length}` : `${v} ${isl.length} (${isl.slice(0, 4).map((s) => `${fmt(s.max[0] - s.min[0])} x ${fmt(s.max[1] - s.min[1])} mm at ${fmt(s.min[0])} to ${fmt(s.max[0])}, ${fmt(s.min[1])} to ${fmt(s.max[1])}`).join('; ')}${isl.length > 4 ? `; and ${isl.length - 4} more` : ''})`);
  }
  const notes = findings(bodies, all, cell, sliced);
  const sym = symmetry(front ?? rasterise(tris, 'front', cell, frame));
  const legend = o.byShape
    ? `Letters: ${bodies.map((b, i) => `${LETTERS[i % LETTERS.length]} ${b.name} (${b.id})`).join(', ')}.`
    : 'Shading: @ nearest to you, then #, +, - farthest.';
  // Islands: the surface's own separate pieces, welded where triangles share a corner, across shapes too.
  const islands = surfaceIslands(tris, bodies);
  const islandLines = [
    `Islands (separate pieces of the visible surface, welded where triangles share a corner): ${islands.length}.`,
    ...islands.slice(0, 8).map((p, i) => `  ${i + 1}. ${p.triangles} triangles, ${fmt(p.max[0] - p.min[0])} x ${fmt(p.max[1] - p.min[1])} x ${fmt(p.max[2] - p.min[2])} mm, x ${fmt(p.min[0])} to ${fmt(p.max[0])}, y ${fmt(p.min[1])} to ${fmt(p.max[1])}, z ${fmt(p.min[2])} to ${fmt(p.max[2])} — ${p.shapes.slice(0, 3).join(', ')}${p.shapes.length > 3 ? `, and ${p.shapes.length - 3} more` : ''}`),
    ...(islands.length > 8 ? [`  and ${islands.length - 8} more`] : []),
    `Silhouette islands per view (filled cells joined up, down, left and right): ${silhouettes.join('; ')}.`,
  ];
  const head = [
    `The model is ${size.width} mm wide (x), ${size.depth} deep (y), ${size.height} tall (z), from z ${fmt(lo[2])}.${sliced ? ` Only what lies between z ${fmt(o.from ?? lo[2])} and ${fmt(o.to ?? hi[2])} is drawn.` : ''}${frame ? ` Region: x ${fmt(frame.lo[0])} to ${fmt(frame.hi[0])}, y ${fmt(frame.lo[1])} to ${fmt(frame.hi[1])}, z ${fmt(frame.lo[2])} to ${fmt(frame.hi[2])} mm, drawn at full resolution.` : ''}${clamped ? ` Asked for ${round1(asked!)} mm a cell; the view is kept to ${width} columns, so it is ${round1(cell)} mm a cell (ask for a region for finer).` : ''} ${legend}`,
    `Left and right are ${Math.round(sym.match * 100)}% mirror images in the front view${frame ? ' of the region' : ''}${sym.match < 0.92 && sym.worst ? `, differing most at z ${sym.worst}` : ''}.`,
  ];
  return { text: [...head, '', blocks.join('\n\n'), '', ...islandLines].join('\n'), findings: notes, size, islands };
}
