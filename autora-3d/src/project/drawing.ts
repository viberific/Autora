/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Drawings brought in as outlines: DXF (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC) and SVG (path, rect, circle, ellipse,
 * polygon, polyline, line), turned into closed outlines in mm that a part can extrude. No dependency: the two formats are
 * read directly, so this runs in Node and in the browser.
 */
import type { Point2D } from '../types';

export interface Outline {
  /** Corners in order, mm, x right, y away. */
  points: Point2D[];
  /** For each side (corner i to i+1), a point it passes through when the side is a curve, else null. */
  bends: (Point2D | null)[];
  /** A circle or a full arc: drawn as one round outline, not a polygon. */
  circle?: { center: Point2D; radius: number };
  layer?: string;
}

export interface Drawing {
  format: 'dxf' | 'svg';
  outlines: Outline[];
  /** What was in the file but not turned into an outline. */
  skipped: string[];
  /** The box the outlines fill, mm. */
  box: { min: Point2D; max: Point2D } | null;
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

const boxOf = (outlines: Outline[]): Drawing['box'] => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const put = (p: Point2D) => {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  };
  for (const o of outlines) {
    if (o.circle) {
      put({ x: o.circle.center.x - o.circle.radius, y: o.circle.center.y - o.circle.radius });
      put({ x: o.circle.center.x + o.circle.radius, y: o.circle.center.y + o.circle.radius });
    }
    for (const p of o.points) put(p);
  }
  return Number.isFinite(minX) ? { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } } : null;
};

/** Joins loose segments into closed loops where their ends meet. */
function closeLoops(segments: { a: Point2D; b: Point2D }[], tol = 0.01): Point2D[][] {
  const loops: Point2D[][] = [];
  const used = new Array(segments.length).fill(false);
  const near = (p: Point2D, q: Point2D) => Math.hypot(p.x - q.x, p.y - q.y) <= tol;
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain: Point2D[] = [segments[i].a, segments[i].b];
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const s = segments[j];
        if (near(chain[chain.length - 1], s.a)) { chain.push(s.b); used[j] = true; grew = true; }
        else if (near(chain[chain.length - 1], s.b)) { chain.push(s.a); used[j] = true; grew = true; }
        else if (near(chain[0], s.b)) { chain.unshift(s.a); used[j] = true; grew = true; }
        else if (near(chain[0], s.a)) { chain.unshift(s.b); used[j] = true; grew = true; }
      }
    }
    if (chain.length >= 4 && near(chain[0], chain[chain.length - 1])) loops.push(chain.slice(0, -1));
  }
  return loops;
}

// ---- DXF ----------------------------------------------------------------------------------------------------------------

interface DxfEntity { type: string; layer: string; codes: [number, string][]; corners?: boolean }

function dxfEntities(text: string): DxfEntity[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: DxfEntity[] = [];
  let inEntities = false;
  let cur: DxfEntity | null = null;
  let corner = true;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    const value = lines[i + 1];
    if (code === 0 && value === 'SECTION') {
      inEntities = false;
      cur = null;
      continue;
    }
    if (code === 2 && value === 'ENTITIES') {
      inEntities = true;
      continue;
    }
    if (code === 0 && value === 'ENDSEC') {
      if (cur) out.push(cur);
      cur = null;
      inEntities = false;
      continue;
    }
    if (!inEntities) continue;
    if (code === 0) {
      // The old kind of polyline has its corners after it, each a thing of its own: they are put in with it.
      if (cur?.type === 'POLYLINE' && (value === 'VERTEX' || value === 'SEQEND')) {
        // Its own 10 and 20 say only how high it lies.
        if (!cur.corners) cur.codes = cur.codes.filter(([c]) => c !== 10 && c !== 20);
        cur.corners = true;
        corner = value === 'VERTEX';
        continue;
      }
      corner = true;
      if (cur) out.push(cur);
      cur = { type: value, layer: '0', codes: [] };
      continue;
    }
    if (!cur || (cur.corners && !(corner && [10, 20, 42].includes(code)))) continue;
    cur.codes.push([code, value]);
    if (code === 8) cur.layer = value;
  }
  if (cur) out.push(cur);
  return out;
}

const dxfNum = (e: DxfEntity, code: number, fallback = 0): number => {
  const hit = e.codes.find(([c]) => c === code);
  return hit ? Number(hit[1]) : fallback;
};

/** Bulge (the DXF arc between two corners) to the point the side passes through. */
function bulgeBend(a: Point2D, b: Point2D, bulge: number): Point2D | null {
  if (!bulge) return null;
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 1e-9) return null;
  // The bulge is the arc's height over half its chord; a positive one runs anticlockwise, so it stands out to the right of a to b.
  const out = bulge / 2;
  return { x: r4((a.x + b.x) / 2 + (b.y - a.y) * out), y: r4((a.y + b.y) / 2 - (b.x - a.x) * out) };
}

/** An arc or circle as a polygon, or a circle outline. */
function arcPoints(center: Point2D, radius: number, a0: number, a1: number, steps = 48): Point2D[] {
  // A DXF arc always runs anticlockwise, so one from 270 to 90 goes through 0.
  const sweep = (((((a1 - a0) % 360) + 360) % 360 || 360) * Math.PI) / 180;
  const n = Math.max(6, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * steps * 2));
  const pts: Point2D[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 * (Math.PI / 180) + (sweep * i) / n;
    pts.push({ x: r4(center.x + radius * Math.cos(t)), y: r4(center.y + radius * Math.sin(t)) });
  }
  return pts;
}

/** What one unit of a DXF is in mm, by its $INSUNITS; a file that does not say is taken as mm. */
const dxfUnit = (text: string): number => ({ 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 })[Number(/\$INSUNITS\s+70\s+(\d+)/.exec(text)?.[1] ?? 4)] ?? 1;

export function parseDXF(text: string, unitScale = dxfUnit(text)): Drawing {
  const entities = dxfEntities(text);
  const outlines: Outline[] = [];
  const skipped: string[] = [];
  const segments: { a: Point2D; b: Point2D; layer: string }[] = [];
  for (const e of entities) {
    const s = unitScale;
    if (e.type === 'LINE') {
      const a = { x: r4(dxfNum(e, 10) * s), y: r4(dxfNum(e, 20) * s) };
      const b = { x: r4(dxfNum(e, 11) * s), y: r4(dxfNum(e, 21) * s) };
      segments.push({ a, b, layer: e.layer });
    } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
      const pts: Point2D[] = [];
      const bulges: number[] = [];
      for (const [c, v] of e.codes) {
        if (c === 10) pts.push({ x: r4(Number(v) * s), y: 0 });
        else if (c === 20 && pts.length) pts[pts.length - 1].y = r4(Number(v) * s);
        else if (c === 42 && pts.length) bulges[pts.length - 1] = Number(v);
        else if (c === 0) break;
      }
      let closed = !!(dxfNum(e, 70) & 1);
      // One that comes back to where it began is closed, whether it says so or not.
      if (pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01) { pts.pop(); closed = true; }
      if (pts.length >= 3) {
        const bends: (Point2D | null)[] = [];
        for (let i = 0; i < pts.length; i++) {
          const next = pts[(i + 1) % pts.length];
          if (i === pts.length - 1 && !closed) break;
          bends.push(bulgeBend(pts[i], next, bulges[i] ?? 0));
        }
        if (!closed && bends.length === pts.length - 1) bends.push(null);
        outlines.push({ points: pts, bends, layer: e.layer });
      } else if (pts.length === 2) {
        segments.push({ a: pts[0], b: pts[1], layer: e.layer });
      } else skipped.push(`${e.type} on layer ${e.layer} (an old kind of polyline, not read; save it as a newer DXF)`);
    } else if (e.type === 'CIRCLE') {
      const c = { x: r4(dxfNum(e, 10) * s), y: r4(dxfNum(e, 20) * s) };
      const r = r4(dxfNum(e, 40) * s);
      if (r > 0) outlines.push({ points: [], bends: [], circle: { center: c, radius: r }, layer: e.layer });
    } else if (e.type === 'ARC') {
      const c = { x: r4(dxfNum(e, 10) * s), y: r4(dxfNum(e, 20) * s) };
      const r = r4(dxfNum(e, 40) * s);
      const pts = arcPoints(c, r, dxfNum(e, 50), dxfNum(e, 51));
      // An arc is a side of something: it meets the lines and arcs next to it.
      for (let k = 0; k + 1 < pts.length; k++) segments.push({ a: pts[k], b: pts[k + 1], layer: e.layer });
    } else if (e.type === 'SPLINE' || e.type === 'ELLIPSE' || e.type === 'INSERT') {
      skipped.push(`${e.type} on layer ${e.layer} (not read; export it as a polyline or lines)`);
    }
  }
  // Loose lines that meet end to end become closed outlines.
  if (segments.length) {
    const byLayer = new Map<string, { a: Point2D; b: Point2D }[]>();
    for (const s of segments) {
      const l = byLayer.get(s.layer) ?? [];
      l.push({ a: s.a, b: s.b });
      byLayer.set(s.layer, l);
    }
    for (const [layer, segs] of byLayer) {
      const loops = closeLoops(segs);
      for (const loop of loops) outlines.push({ points: loop, bends: loop.map(() => null), layer });
      const loose = segs.length - loops.reduce((n, l) => n + l.length, 0);
      if (loose > 0) skipped.push(`${loose} line${loose > 1 ? 's' : ''} on layer ${layer} that close${loose > 1 ? '' : 's'} nothing in`);
    }
  }
  return { format: 'dxf', outlines, skipped, box: boxOf(outlines) };
}

// ---- SVG ----------------------------------------------------------------------------------------------------------------

/** A tiny path reader: enough of SVG's path grammar for drawings (M L H V C S Q T A Z, absolute and relative). */
function svgPath(d: string): Point2D[][] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const loops: Point2D[][] = [];
  let i = 0;
  let cmd = '';
  let cur: Point2D = { x: 0, y: 0 };
  let start: Point2D = { x: 0, y: 0 };
  let loop: Point2D[] = [];
  let lastCtrl: Point2D | null = null;
  const num = () => Number(tokens[i++]);
  const push = (p: Point2D) => {
    const q = { x: r4(p.x), y: r4(p.y) };
    if (!loop.length || Math.hypot(loop[loop.length - 1].x - q.x, loop[loop.length - 1].y - q.y) > 1e-6) loop.push(q);
  };
  const closeLoop = () => {
    if (loop.length >= 3) loops.push(loop);
    loop = [];
  };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'M') {
      closeLoop();
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      cur = p; start = p;
      push(p);
      cmd = rel ? 'l' : 'L';
      lastCtrl = null;
    } else if (C === 'L') {
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      cur = p; push(p); lastCtrl = null;
    } else if (C === 'H') {
      const p = { x: num() + (rel ? cur.x : 0), y: cur.y };
      cur = p; push(p); lastCtrl = null;
    } else if (C === 'V') {
      const p = { x: cur.x, y: num() + (rel ? cur.y : 0) };
      cur = p; push(p); lastCtrl = null;
    } else if (C === 'C') {
      const c1 = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      const c2 = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      for (let k = 1; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        push({ x: u * u * u * cur.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p.y });
      }
      lastCtrl = c2; cur = p;
    } else if (C === 'S') {
      const c1 = lastCtrl ? { x: 2 * cur.x - lastCtrl.x, y: 2 * cur.y - lastCtrl.y } : cur;
      const c2 = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      for (let k = 1; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        push({ x: u * u * u * cur.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p.y });
      }
      lastCtrl = c2; cur = p;
    } else if (C === 'Q') {
      const c = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      for (let k = 1; k <= 10; k++) {
        const t = k / 10, u = 1 - t;
        push({ x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y });
      }
      lastCtrl = c; cur = p;
    } else if (C === 'T') {
      const c: Point2D = lastCtrl ? { x: 2 * cur.x - lastCtrl.x, y: 2 * cur.y - lastCtrl.y } : cur;
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      for (let k = 1; k <= 10; k++) {
        const t = k / 10, u = 1 - t;
        push({ x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y });
      }
      lastCtrl = c; cur = p;
    } else if (C === 'A') {
      // rx ry rot large sweep x y: a straight chord is close enough for a drawing's outline.
      num(); num(); num(); num(); num();
      const p = { x: num() + (rel ? cur.x : 0), y: num() + (rel ? cur.y : 0) };
      cur = p; push(p); lastCtrl = null;
    } else if (C === 'Z') {
      cur = start;
      closeLoop();
      lastCtrl = null;
    } else {
      i++;
    }
  }
  closeLoop();
  return loops;
}

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`));
  return m ? m[1] ?? m[2] ?? null : null;
};

/** SVG user units to mm: its width as written against the width of its viewBox; units with no size said are px, or mm when only a plain number is given. */
function svgScale(text: string): number {
  const root = text.match(/<svg[^>]*>/i)?.[0] ?? '';
  const w = attr(root, 'width')?.trim();
  const across = Number(attr(root, 'viewBox')?.trim().split(/[\s,]+/)[2]);
  const size = w ? parseFloat(w) : NaN;
  if (!w || !Number.isFinite(size) || size <= 0 || w.endsWith('%')) return 1;
  const unit = w.replace(/^[-\d.\s]+/, '').toLowerCase();
  const mm = ({ mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 } as Record<string, number>)[unit] ?? 1;
  if (across > 0) return (size * mm) / across;
  // Without a viewBox a unit of the drawing is a px, whatever its width is said in.
  return unit ? 25.4 / 96 : 1;
}

export function parseSVG(text: string): Drawing {
  const scale = svgScale(text);
  const outlines: Outline[] = [];
  const skipped: string[] = [];
  const tags = text.match(/<(path|rect|circle|ellipse|polygon|polyline|line)\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = tag.match(/^<(\w+)/i)![1].toLowerCase();
    const s = scale;
    const n = (k: string, d = 0) => {
      const v = attr(tag, k);
      return v === null ? d : parseFloat(v) * s;
    };
    if (name === 'path') {
      const d = attr(tag, 'd');
      if (!d) continue;
      for (const loop of svgPath(d)) {
        outlines.push({ points: loop.map((p) => ({ x: r4(p.x * s), y: r4(p.y * s) })), bends: loop.map(() => null) });
      }
    } else if (name === 'rect') {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      if (w > 0 && h > 0) {
        const pts = [
          { x: r4(x), y: r4(y) },
          { x: r4(x + w), y: r4(y) },
          { x: r4(x + w), y: r4(y + h) },
          { x: r4(x), y: r4(y + h) },
        ];
        outlines.push({ points: pts, bends: pts.map(() => null) });
      }
    } else if (name === 'circle' || name === 'ellipse') {
      const cx = n('cx'), cy = n('cy');
      const rx = name === 'circle' ? n('r') : n('rx');
      const ry = name === 'circle' ? n('r') : n('ry');
      if (rx > 0 && ry > 0) {
        if (Math.abs(rx - ry) < 1e-6) outlines.push({ points: [], bends: [], circle: { center: { x: r4(cx), y: r4(cy) }, radius: r4(rx) } });
        else {
          const pts: Point2D[] = [];
          for (let k = 0; k < 64; k++) {
            const t = (k / 64) * Math.PI * 2;
            pts.push({ x: r4(cx + rx * Math.cos(t)), y: r4(cy + ry * Math.sin(t)) });
          }
          outlines.push({ points: pts, bends: pts.map(() => null) });
        }
      }
    } else if (name === 'polygon' || name === 'polyline') {
      const raw = attr(tag, 'points') ?? '';
      const nums = raw.split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v));
      const pts: Point2D[] = [];
      for (let k = 0; k + 1 < nums.length; k += 2) pts.push({ x: r4(nums[k] * s), y: r4(nums[k + 1] * s) });
      if (pts.length >= 3) outlines.push({ points: pts, bends: pts.map(() => null) });
      else if (pts.length === 2) skipped.push('a two-point polyline (not closed)');
    } else if (name === 'line') {
      skipped.push('a line (not closed; draw it as a polygon)');
    }
  }
  if (/\stransform\s*=/i.test(text)) skipped.push('transforms (moved, turned or scaled parts are where they were before that; flatten the drawing to bring them in right)');
  // SVG counts down the page and the model counts away from the front: turned over, so that it is not its own mirror picture.
  const box = boxOf(outlines);
  const up = <P extends Point2D | null>(p: P): P => (p && box ? { x: p.x, y: r4(box.min.y + box.max.y - p.y) } : p) as P;
  const right = outlines.map((o) => ({ ...o, points: o.points.map(up), bends: o.bends.map(up), ...(o.circle ? { circle: { ...o.circle, center: up(o.circle.center) } } : {}) }));
  return { format: 'svg', outlines: right, skipped, box };
}

export function parseDrawing(name: string, text: string): Drawing {
  const lower = name.toLowerCase();
  if (lower.endsWith('.dxf')) return parseDXF(text);
  if (lower.endsWith('.svg')) return parseSVG(text);
  throw new Error(`${name}: only .dxf and .svg drawings are read.`);
}

/** Whether a point is inside an outline. */
function inside(o: Outline, p: Point2D): boolean {
  if (o.circle) return Math.hypot(p.x - o.circle.center.x, p.y - o.circle.center.y) < o.circle.radius;
  let on = false;
  for (let i = 0, j = o.points.length - 1; i < o.points.length; j = i++) {
    const [a, b] = [o.points[i], o.points[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on;
  }
  return on;
}
const areaOf = (o: Outline) => (o.circle ? Math.PI * o.circle.radius ** 2 : Math.abs(o.points.reduce((sum, p, i) => { const q = o.points[(i + 1) % o.points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2);

/** The drawing's outlines as a part file, ready to compile and extrude: an outline inside another is a hole in it, and one inside a hole is solid again. */
export function drawingPart(drawing: Drawing, opts: { name?: string; height?: number; material?: string; color?: string } = {}): Record<string, unknown> {
  const height = opts.height ?? 6;
  const form = (o: Outline) => (o.circle
    ? { form: 'circle', center: { x: o.circle.center.x, y: o.circle.center.y }, radius: o.circle.radius }
    : { form: 'polygon', points: o.points.map((p) => ({ x: p.x, y: p.y })), ...(o.bends.some(Boolean) ? { bends: o.bends } : {}) });
  const all = drawing.outlines.map((o, i) => {
    const spot = o.circle ? o.circle.center : o.points[0];
    const round = drawing.outlines.map((x, k) => ({ k, area: areaOf(x) })).filter(({ k, area }) => k !== i && area > areaOf(o) && inside(drawing.outlines[k], spot)).sort((a, b) => a.area - b.area);
    return { o, name: `outline_${i + 1}`, hole: round.length % 2 === 1, of: round[0]?.k };
  });
  const holes = all.filter((x) => x.hole);
  return {
    part: opts.name ?? 'Drawing',
    ...(opts.material ? { material: opts.material } : {}),
    ...(opts.color ? { color: opts.color } : {}),
    madeBy: ['print'],
    shapes: all.filter((x) => !x.hole).map((x) => ({ draw: { ...form(x.o), height }, name: x.name })),
    ...(holes.length ? { features: holes.map((x) => ({ tool: 'shape_cut', args: { target: `@outline_${x.of! + 1}`, ...form(x.o) } })) } : {}),
  };
}

export function drawingText(d: Drawing): string[] {
  const out = [`  ${d.format.toUpperCase()}: ${d.outlines.length} outline${d.outlines.length === 1 ? '' : 's'}`];
  if (d.box) out.push(`  Size: ${r4(d.box.max.x - d.box.min.x)} × ${r4(d.box.max.y - d.box.min.y)} mm`);
  for (const s of d.skipped) out.push(`  Skipped: ${s}`);
  return out;
}
