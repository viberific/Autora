/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, Point2D } from '../types';
import type { Doc } from '../core/doc';
import { matterOf } from '../physics/matter';
import { list, planOf, type Plan } from '../physics/plan';
import { circleOf, near, solidOf, type Solid } from '../physics/solid';
import { zip } from './threemf';

/**
 * From the model to the workbench: what to cut and from what, drawings of everything flat for a laser, a knife or a saw, and the order
 * it goes together in. All of it is read off the shapes as they are; what it is made of, how it is fastened and how it looks stay the
 * person's.
 */
export type Stock = 'sheet' | 'board' | 'bar' | 'shaped' | 'bought';

/** One thing to make, and how many of them. */
export interface CutItem {
  name: string;
  count: number;
  stock: Stock;
  /** The design's own word for the material, or the material's name. */
  material: string;
  /** Its sides, mm: thickness, width and length; for a round bar its width across and its length. */
  size: number[];
  round?: boolean;
  /** Across the hole down the middle of a tube, mm. */
  bore?: number;
  /** One that is no plain length: what its end looks like is in the cut file. */
  profile?: boolean;
  holes?: number;
  kg: number;
  /** What one looks like from its flat side, from its corner: outline first, then its holes. */
  outline?: Point2D[][];
  shapes: string[];
}

interface Flat { thick: number; size: [number, number]; loops: Point2D[][]; area: number }

const r1 = (v: number) => { const r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; };
const areaOf = (loop: Point2D[]) => loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p.x * q.y - q.x * p.y; }, 0) / 2;

/** The ways a shape's faces look, the most of its skin first. */
function facings(solid: Solid): THREE.Vector3[] {
  const found: { n: THREE.Vector3; area: number }[] = [];
  const s = solid.soup;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < s.length; i += 9) {
    a.set(s[i], s[i + 1], s[i + 2]); b.set(s[i + 3], s[i + 4], s[i + 5]).sub(a); c.set(s[i + 6], s[i + 7], s[i + 8]).sub(a);
    const n = b.clone().cross(c);
    const area = n.length() / 2;
    if (area < 1e-9) continue;
    n.divideScalar(2 * area);
    if (n.z < -1e-6 || (Math.abs(n.z) <= 1e-6 && (n.y < -1e-6 || (Math.abs(n.y) <= 1e-6 && n.x < 0)))) n.negate();
    const same = found.find((f) => f.n.dot(n) > 0.99995);
    if (same) same.area += area;
    else if (found.length < 400) found.push({ n, area });
  }
  const ways = found.sort((x, y) => y.area - x.area).slice(0, 12).map((f) => f.n);
  // The end of a long thin thing is a small part of its skin: it is square to the two biggest sides that are not the same way.
  const other = ways.find((n) => Math.abs(n.dot(ways[0])) < 0.99);
  const end = other && ways[0].clone().cross(other).normalize();
  return end && !ways.some((n) => Math.abs(n.dot(end)) > 0.99995) ? [...ways, end] : ways;
}

/** The edges round the faces at the top of a shape along `n`, joined into outlines, in a plane of their own. */
function loopsAt(solid: Solid, n: THREE.Vector3, top: number): { loops: Point2D[][]; u: THREE.Vector3; v: THREE.Vector3 } {
  const u = new THREE.Vector3(...(Math.abs(n.x) < 0.9 ? [1, 0, 0] : [0, 1, 0])).addScaledVector(n, -(Math.abs(n.x) < 0.9 ? n.x : n.y)).normalize();
  const v = n.clone().cross(u);
  const ids = new Map<string, number>();
  const points: Point2D[] = [];
  const id = (p: THREE.Vector3): number => {
    const q = { x: p.dot(u), y: p.dot(v) };
    const key = `${Math.round(q.x * 200)},${Math.round(q.y * 200)}`;
    let k = ids.get(key);
    if (k === undefined) { ids.set(key, (k = points.length)); points.push(q); }
    return k;
  };
  const edges = new Map<string, [number, number]>();
  const s = solid.soup;
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < s.length; i += 9) {
    p.forEach((q, k) => q.set(s[i + 3 * k], s[i + 3 * k + 1], s[i + 3 * k + 2]));
    if (p.some((q) => Math.abs(q.dot(n) - top) > 0.01)) continue;
    const k = p.map(id);
    const turn = (points[k[1]].x - points[k[0]].x) * (points[k[2]].y - points[k[0]].y) - (points[k[1]].y - points[k[0]].y) * (points[k[2]].x - points[k[0]].x);
    if (turn < 0) k.reverse();
    for (const [a, b] of [[k[0], k[1]], [k[1], k[2]], [k[2], k[0]]]) {
      if (a === b) continue;
      // An edge two triangles share is inside the face; what is left goes round it.
      if (edges.has(`${b},${a}`)) edges.delete(`${b},${a}`);
      else edges.set(`${a},${b}`, [a, b]);
    }
  }
  const next = new Map<number, number[]>();
  for (const [a, b] of edges.values()) next.set(a, [...(next.get(a) ?? []), b]);
  const loops: Point2D[][] = [];
  while (next.size) {
    const from = next.keys().next().value!;
    const loop: number[] = [];
    let at = from;
    for (;;) {
      const ways = next.get(at);
      if (!ways) break;
      loop.push(at);
      const to = ways.pop()!;
      if (!ways.length) next.delete(at);
      at = to;
      if (at === from) break;
    }
    if (at === from && loop.length > 2) loops.push(tidy(loop.map((k) => points[k])));
  }
  return { loops: loops.filter((l) => l.length > 2), u, v };
}

/** Without the corners that stand on a straight line. */
function tidy(loop: Point2D[]): Point2D[] {
  return loop.filter((p, i) => {
    const [a, b] = [loop[(i + loop.length - 1) % loop.length], loop[(i + 1) % loop.length]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    return long < 1e-6 || Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / long > 0.003;
  });
}

/** Turned so the least is left over round it, its longer side along x, and moved to its corner. */
function squared(loops: Point2D[][]): { loops: Point2D[][]; size: [number, number] } {
  const outer = loops[0];
  let best = { area: Infinity, t: 0 };
  for (let i = 0; i < outer.length; i++) {
    const [a, b] = [outer[i], outer[(i + 1) % outer.length]];
    const t = -Math.atan2(b.y - a.y, b.x - a.x);
    const [c, s] = [Math.cos(t), Math.sin(t)];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of outer) { const [x, y] = [c * p.x - s * p.y, s * p.x + c * p.y]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const area = (x1 - x0) * (y1 - y0);
    if (area < best.area * (1 - 1e-6)) best = { area, t: y1 - y0 > x1 - x0 + 1e-6 ? t + Math.PI / 2 : t };
  }
  const [c, s] = [Math.cos(best.t), Math.sin(best.t)];
  const turned = loops.map((l) => l.map((p) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y })));
  const [x0, y0] = [Math.min(...turned[0].map((p) => p.x)), Math.min(...turned[0].map((p) => p.y))];
  const moved = turned.map((l) => l.map((p) => ({ x: p.x - x0, y: p.y - y0 })));
  return { loops: moved, size: [Math.max(...moved[0].map((p) => p.x)), Math.max(...moved[0].map((p) => p.y))] };
}

const known = new WeakMap<Body3D, Flat[]>();
/** The ways a shape is one outline pushed straight through: a box three ways, a plate with holes one, a ball none. */
function throughs(body: Body3D): Flat[] {
  const had = known.get(body);
  if (had) return had;
  const out: Flat[] = [];
  const solid = solidOf(body);
  if (solid && solid.soup.length < 9 * 40_000) for (const n of facings(solid)) {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < solid.soup.length; i += 3) { const d = solid.soup[i] * n.x + solid.soup[i + 1] * n.y + solid.soup[i + 2] * n.z; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    const { loops } = loopsAt(solid, n, hi);
    const area = loops.reduce((sum, l) => sum + areaOf(l), 0);
    if (!loops.length || Math.abs(area * (hi - lo) - solid.volume) > 0.012 * solid.volume) continue;
    loops.sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)));
    // More than one piece from this side: not one thing to cut.
    if (loops.filter((l) => areaOf(l) > 0).length !== 1) continue;
    const fit = squared(loops);
    out.push({ thick: hi - lo, size: fit.size, loops: fit.loops, area });
  }
  known.set(body, out);
  return out;
}

const WOOD = new Set(['plywood', 'mdf', 'cardboard']);
/** What a shape is cut from. */
function stockOf(body: Body3D): Pick<CutItem, 'stock' | 'size' | 'round' | 'bore' | 'profile' | 'holes' | 'outline'> {
  const ways = throughs(body);
  const solid = solidOf(body)!;
  const matter = matterOf(body);
  for (const w of ways) {
    const disc = circleOf(w.loops[0]);
    if (!disc) continue;
    const bore = w.loops.length === 2 ? circleOf(w.loops[1]) : null;
    const middle = !!bore && Math.hypot(bore.x - disc.x, bore.y - disc.y) < 0.02 * disc.r;
    if (w.thick > 1.5 * disc.r && (w.loops.length === 1 || middle)) return { stock: 'bar', round: true, size: [r1(2 * disc.r), r1(w.thick)], ...(bore ? { bore: r1(2 * bore.r) } : {}) };
  }
  const flat = ways.slice().sort((a, b) => a.thick - b.thick)[0];
  if (!flat) {
    const { min, max } = solid.box;
    return { stock: 'shaped', size: max.map((v, k) => r1(v - min[k])).sort((a, b) => a - b) };
  }
  const [long, wide] = flat.size;
  const box = flat.loops.length === 1 && flat.area > 0.995 * long * wide;
  const size = [flat.thick, wide, long].sort((a, b) => a - b).map(r1);
  const [a, b, c] = size;
  const lumber = matter.family === 'wood' && !WOOD.has(matter.id);
  if (box && c >= 2 * b && (lumber ? b <= 300 : b <= 5 * a && c >= 3 * b)) return { stock: lumber ? 'board' : 'bar', size };
  if (flat.thick <= 40 && flat.thick <= wide / 2) return { stock: 'sheet', size, holes: flat.loops.length - 1, outline: flat.loops };
  // Long, with an end that is no rectangle: an angle, a channel, a moulding.
  const end = ways.slice().sort((x, y) => y.thick - x.thick)[0];
  if (end.thick > 2 * end.size[0]) return { stock: lumber ? 'board' : 'bar', profile: true, size: [r1(end.size[1]), r1(end.size[0]), r1(end.thick)], holes: end.loops.length - 1, outline: end.loops };
  return { stock: 'shaped', size };
}

/** "Leg 3", "Leg copy" and "Leg (2)" are all Legs. */
const plain = (name: string) => name.replace(/(?:[\s_-]*(?:copy|left|right|front|back|rear)?[\s_-]*\(?\d*\)?)$/i, '').trim() || name;

/** What there is to make: alike things together, by what they are cut from. */
export function cutList(doc: Doc): CutItem[] {
  const pieces: { name: string; material: string; bodies: Body3D[]; bought?: string | true }[] = [];
  const taken = new Set<string>();
  const shown = doc.bodies.filter((b) => b.visible && solidOf(b) && matterOf(b).family !== 'liquid');
  const take = (name: string, bodies: Body3D[], more: { material?: string; bought?: string | true } = {}) => {
    const left = bodies.filter((b) => !taken.has(b.id));
    if (!left.length) return;
    left.forEach((b) => taken.add(b.id));
    pieces.push({ name, bodies: left, material: more.material ?? matterOf(left[0]).name, ...(more.bought ? { bought: more.bought } : {}) });
  };
  for (const p of doc.design?.parts ?? []) take(p.name, shown.filter((b) => p.shapes.includes(b.id) || p.shapes.includes(b.repeatOf ?? '')), { material: p.material, ...(p.bought || p.designation ? { bought: p.designation ?? true } : {}) });
  for (const g of doc.groups) if (g.joined) take(g.name, shown.filter((b) => g.bodyIds.includes(b.id)));
  for (const b of shown) take(b.name, [b]);

  const out = new Map<string, CutItem & { names: string[] }>();
  for (const p of pieces) {
    const kg = p.bodies.reduce((sum, b) => sum + solidOf(b)!.volume * matterOf(b).density * 1e-9, 0);
    const boxes = p.bodies.map((b) => solidOf(b)!.box);
    const whole = [0, 1, 2].map((k) => r1(Math.max(...boxes.map((b) => b.max[k])) - Math.min(...boxes.map((b) => b.min[k])))).sort((a, b) => a - b);
    const what: Partial<CutItem> & Pick<CutItem, 'stock' | 'size'> = p.bought ? { stock: 'bought', size: whole } : p.bodies.length === 1 ? stockOf(p.bodies[0]) : { stock: 'shaped', size: whole };
    const key = [what.stock, p.material, typeof p.bought === 'string' ? p.bought : '', what.size.join('x'), what.bore ?? '', what.holes ?? '', Math.round(kg * 1e5) / 1e5, what.stock === 'shaped' || what.stock === 'bought' ? p.name : ''].join('|');
    const had = out.get(key);
    if (had) { had.count++; had.names.push(p.name); had.shapes.push(...p.bodies.map((b) => b.id)); continue; }
    out.set(key, { ...what, name: typeof p.bought === 'string' ? `${p.name}, ${p.bought}` : p.name, names: [p.name], count: 1, material: p.material, kg, shapes: p.bodies.map((b) => b.id) });
  }
  const order: Stock[] = ['sheet', 'board', 'bar', 'shaped', 'bought'];
  return [...out.values()].map(({ names, ...item }) => {
    const alike = [...new Set(names.map(plain))];
    return { ...item, name: names.length < 2 ? item.name : alike.length < 4 ? alike.join(', ') : `${alike.slice(0, 3).join(', ')} and others` };
  }).sort((a, b) => order.indexOf(a.stock) - order.indexOf(b.stock) || a.material.localeCompare(b.material) || b.kg - a.kg);
}

const mm = (v: number) => String(r1(v));
/** What one is, in a few words: "18 x 300 x 800 mm", "20 mm round, 400 mm long". */
export function sizeText(i: CutItem): string {
  if (i.round) return `${mm(i.size[0])} mm ${i.bore ? `tube, ${mm(i.bore)} mm inside` : 'round'}, ${mm(i.size[1])} mm long`;
  if (i.profile) return `${mm(i.size[0])} x ${mm(i.size[1])} mm profile, ${mm(i.size[2])} mm long`;
  return `${i.size.map(mm).join(' x ')} mm`;
}

export interface MakeOptions {
  /** A sheet to cut from, mm; worked out from the biggest part when absent. */
  sheet?: [number, number];
  /** How long a board or a bar is bought, mm. */
  length?: number;
  /** What a cut takes, mm, which is also the room left between parts. */
  cut?: number;
}
const SHEETS: [number, number][] = [[600, 400], [1220, 610], [2440, 1220]];
/** Around the rim of a sheet, mm. */
const RIM = 5;

/** What to buy it from: lengths and sheets, each with what is cut from it. */
export interface Buying { material: string; what: string; count: number; cuts: string[]; tooLong?: string[] }

/** The lengths, cut from bought ones with the least left over: the longest first, each into the first that has room. */
export function lengths(items: CutItem[], o: MakeOptions = {}): Buying[] {
  const [length, cut] = [o.length ?? 2400, o.cut ?? 3];
  const kinds = new Map<string, { material: string; what: string; pieces: { name: string; long: number }[] }>();
  for (const i of items) {
    if (i.stock !== 'board' && i.stock !== 'bar') continue;
    const what = i.round ? `${mm(i.size[0])} mm ${i.bore ? `tube (${mm(i.bore)} mm inside)` : 'round'}` : `${mm(i.size[0])} x ${mm(i.size[1])} mm${i.profile ? ' profile' : ''}`;
    const key = `${i.material}|${what}`;
    const kind = kinds.get(key) ?? { material: i.material, what, pieces: [] };
    kinds.set(key, kind);
    for (let n = 0; n < i.count; n++) kind.pieces.push({ name: i.name, long: i.size[i.size.length - 1] });
  }
  return [...kinds.values()].map(({ material, what, pieces }) => {
    const bars: { left: number; names: string[] }[] = [];
    const tooLong: string[] = [];
    for (const p of pieces.sort((a, b) => b.long - a.long)) {
      if (p.long > length) { tooLong.push(`${p.name} (${mm(p.long)} mm)`); continue; }
      const bar = bars.find((b) => b.left >= p.long) ?? bars[bars.push({ left: length, names: [] }) - 1];
      bar.left -= p.long + cut;
      bar.names.push(`${p.name} ${mm(p.long)}`);
    }
    return { material, what: `${what}, ${mm(length)} mm long`, count: bars.length, cuts: bars.map((b) => `${b.names.join(', ')} (${mm(Math.max(0, b.left))} mm left)`), ...(tooLong.length ? { tooLong } : {}) };
  });
}

export interface CutSheet { material: string; thick: number; size: [number, number]; number: number; of: number; items: { name: string; loops: Point2D[][] }[] }

/** Everything flat, laid out on sheets by material and thickness. */
export function sheets(items: CutItem[], o: MakeOptions = {}): { sheets: CutSheet[]; tooBig: string[] } {
  const gap = Math.max(2, o.cut ?? 3);
  const kinds = new Map<string, { material: string; thick: number; pieces: { name: string; loops: Point2D[][]; w: number; h: number }[] }>();
  for (const i of items) {
    if (i.stock !== 'sheet' || !i.outline) continue;
    const key = `${i.material}|${mm(i.size[0])}`;
    const kind = kinds.get(key) ?? { material: i.material, thick: i.size[0], pieces: [] };
    kinds.set(key, kind);
    const [w, h] = [Math.max(...i.outline[0].map((p) => p.x)), Math.max(...i.outline[0].map((p) => p.y))];
    for (let n = 0; n < i.count; n++) kind.pieces.push({ name: i.name, loops: i.outline, w, h });
  }
  const out: CutSheet[] = [];
  const tooBig: string[] = [];
  for (const { material, thick, pieces } of kinds.values()) {
    const fits = ([w, h]: [number, number], p: { w: number; h: number }) => p.w <= w - 2 * RIM && p.h <= h - 2 * RIM;
    const given = o.sheet && ([Math.max(...o.sheet), Math.min(...o.sheet)] as [number, number]);
    const size = given ?? SHEETS.find((s) => pieces.every((p) => fits(s, p))) ?? SHEETS[SHEETS.length - 1];
    const mine: CutSheet[] = [];
    let rows: { sheet: CutSheet; y: number; h: number; x: number }[] = [];
    // The tallest first, in rows: each goes in the first row with room for it, or begins one.
    for (const p of pieces.sort((a, b) => b.h - a.h || b.w - a.w)) {
      if (!fits(size, p)) { tooBig.push(`${p.name} (${mm(p.w)} x ${mm(p.h)} mm)`); continue; }
      let row = rows.find((r) => r.h >= p.h && r.x + p.w <= size[0] - RIM);
      if (!row) {
        const sheet = mine.find((s) => { const last = rows.filter((r) => r.sheet === s).reduce((y, r) => Math.max(y, r.y + r.h + gap), RIM); return last + p.h <= size[1] - RIM; })
          ?? mine[mine.push({ material, thick, size, number: mine.length + 1, of: 0, items: [] }) - 1];
        const y = rows.filter((r) => r.sheet === sheet).reduce((m, r) => Math.max(m, r.y + r.h + gap), RIM);
        row = { sheet, y, h: p.h, x: RIM };
        rows = [...rows, row];
      }
      const [dx, dy] = [row.x, row.y];
      row.sheet.items.push({ name: p.name, loops: p.loops.map((l) => l.map((q) => ({ x: q.x + dx, y: q.y + dy }))) });
      row.x += p.w + gap;
    }
    mine.forEach((s) => (s.of = mine.length));
    out.push(...mine);
  }
  return { sheets: out, tooBig: [...new Set(tooBig)] };
}

const f3 = (v: number) => String(Number(v.toFixed(3)));
const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A sheet as an SVG at its true size: what is cut in red hairlines, the names in blue on a layer of their own (to mark, or to leave out). */
export function sheetSVG(s: CutSheet): string {
  const [w, h] = s.size;
  const y = (v: number) => h - v;
  const shape = (l: Point2D[]) => { const c = circleOf(l); return c ? `<circle cx="${f3(c.x)}" cy="${f3(y(c.y))}" r="${f3(c.r)}"/>` : `<path d="M${l.map((p) => `${f3(p.x)} ${f3(y(p.y))}`).join('L')}Z"/>`; };
  const label = (i: CutSheet['items'][number]) => {
    const xs = i.loops[0].map((p) => p.x), ys = i.loops[0].map((p) => p.y);
    const [wide, high] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    const size = Math.min(8, high / 3, (wide * 0.9) / Math.max(1, i.name.length * 0.6));
    return size < 1.5 ? '' : `<text x="${f3(Math.min(...xs) + wide / 2)}" y="${f3(y(Math.min(...ys) + high / 2))}" font-size="${f3(size)}">${xml(i.name)}</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f3(w)}mm" height="${f3(h)}mm" viewBox="0 0 ${f3(w)} ${f3(h)}">
<title>${xml(`${s.material}, ${mm(s.thick)} mm${s.of > 1 ? `, sheet ${s.number} of ${s.of}` : ''}`)}</title>
<g id="CUT" fill="none" stroke="#ff0000" stroke-width="0.1">${s.items.flatMap((i) => i.loops.slice().reverse().map(shape)).join('\n')}</g>
<g id="NAMES" fill="#0000ff" font-family="sans-serif" text-anchor="middle" dominant-baseline="middle">${s.items.map(label).join('')}</g>
</svg>
`;
}

/** The same as a DXF (R12, which everything reads): CUT and NAMES are layers, and it is in millimetres. */
export function sheetDXF(s: CutSheet): string {
  const out: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 2, 0, 'LAYER', 2, 'CUT', 70, 0, 62, 1, 6, 'CONTINUOUS', 0, 'LAYER', 2, 'NAMES', 70, 0, 62, 5, 6, 'CONTINUOUS', 0, 'ENDTAB', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES'];
  for (const i of s.items) {
    for (const l of i.loops) {
      const c = circleOf(l);
      if (c) out.push(0, 'CIRCLE', 8, 'CUT', 10, f3(c.x), 20, f3(c.y), 30, 0, 40, f3(c.r));
      else {
        out.push(0, 'POLYLINE', 8, 'CUT', 66, 1, 70, 1, 10, 0, 20, 0, 30, 0);
        for (const p of l) out.push(0, 'VERTEX', 8, 'CUT', 10, f3(p.x), 20, f3(p.y), 30, 0);
        out.push(0, 'SEQEND', 8, 'CUT');
      }
    }
    const [x, y] = [Math.min(...i.loops[0].map((p) => p.x)), Math.min(...i.loops[0].map((p) => p.y))];
    out.push(0, 'TEXT', 8, 'NAMES', 10, f3(x + 3), 20, f3(y + 3), 30, 0, 40, 4, 1, i.name.replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, (ch) => `\\U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`));
  }
  out.push(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}

export interface MadeFile { filename: string; mime: string; data: Uint8Array; sheets: number; tooBig: string[] }

/** The cut files: one drawing, or a zip of them when there is more than one sheet. Null when nothing is flat. */
export function cutFiles(doc: Doc, as: 'svg' | 'dxf', o: MakeOptions = {}): MadeFile | null {
  const made = sheets(cutList(doc), o);
  if (!made.sheets.length) return null;
  const enc = new TextEncoder();
  const files = made.sheets.map((s) => ({
    name: `${`${s.material} ${mm(s.thick)} mm${s.of > 1 ? ` sheet ${s.number}` : ''}`.replace(/[^\w .-]+/g, '').replace(/\s+/g, '-').toLowerCase()}.${as}`,
    data: enc.encode(as === 'svg' ? sheetSVG(s) : sheetDXF(s)),
  }));
  const one = files.length === 1;
  return { filename: one ? files[0].name : `cut-files-${as}.zip`, mime: one ? (as === 'svg' ? 'image/svg+xml' : 'image/vnd.dxf') : 'application/zip', data: one ? files[0].data : zip(files), sheets: files.length, tooBig: made.tooBig };
}

const MAKE: Record<Stock, string> = { sheet: 'Cut from sheet', board: 'Cut to length', bar: 'Cut to length', shaped: 'Shape or print', bought: 'Buy' };

/** The list for a spreadsheet. */
export function cutCSV(items: CutItem[]): string {
  const cell = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) || /^[=+@-]/.test(t) ? `"${t.replace(/^([=+@-])/, "'$1").replace(/"/g, '""')}"` : t; };
  const rows = items.map((i) => [i.count, i.name, MAKE[i.stock], i.material, i.round ? '' : mm(i.size[0]), i.round ? '' : mm(i.size[1]), mm(i.size[i.size.length - 1]), i.round ? mm(i.size[0]) : '', i.holes || '', Number((i.kg * i.count).toPrecision(3))]);
  return [['Count', 'Part', 'How', 'Material', 'Thickness mm', 'Width mm', 'Length mm', 'Across mm', 'Holes', 'Weight kg, all'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** How it goes together: from the piece the rest stands on, each next one against what is there, the alike ones at once. */
export function steps(doc: Doc, plan: Plan = planOf(doc), items: CutItem[] = cutList(doc)): string[] {
  const itemOf = new Map(items.flatMap((i, n) => i.shapes.map((s) => [s, n] as const)));
  const pieces = new Map<string, { item: number; bodies: Body3D[]; part: number }>();
  const unit = new Map<string, string>();
  for (const p of doc.design?.parts ?? []) for (const s of p.shapes) unit.set(s, `d:${p.name}`);
  for (const g of doc.groups) if (g.joined) for (const s of g.bodyIds) if (!unit.has(s)) unit.set(s, `g:${g.id}`);
  plan.parts.forEach((part, n) => part.bodies.forEach((b) => {
    const item = itemOf.get(b.id);
    if (item === undefined) return;
    const key = unit.get(b.id) ?? b.id;
    const had = pieces.get(key);
    if (had) had.bodies.push(b);
    else pieces.set(key, { item, bodies: [b], part: n });
  }));
  const all = [...pieces.values()];
  if (all.length < 2) return [];
  const grown = (b: Body3D) => solidOf(b)!.box;
  const touch = (a: typeof all[number], b: typeof all[number]) => a.bodies.some((x) => b.bodies.some((y) => near(grown(x), grown(y), 1)));
  const box = (p: typeof all[number]) => { const s = p.bodies.map(grown); return { min: [0, 1, 2].map((k) => Math.min(...s.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...s.map((b) => b.max[k]))) }; };
  const room = (p: typeof all[number]) => { const { min, max } = box(p); return max.reduce((v, m, k) => v * Math.max(1, m - min[k]), 1); };
  const fixed = (p: typeof all[number]) => (plan.parts[p.part].fixed ? 1 : 0);
  const reach = new Map(all.map((p) => [p, all.filter((q) => q !== p && touch(p, q)).length]));
  /** Begin with what most of the rest is held by: a bolted base, else the piece most others touch, else the biggest. */
  const first = all.slice().sort((a, b) => fixed(b) - fixed(a) || reach.get(b)! - reach.get(a)! || room(b) - room(a))[0];
  const name = (p: typeof all[number]) => items[p.item].name;
  const out = [`Start with ${name(first)}.`];
  const done = [first];
  let left = all.filter((p) => p !== first);
  while (left.length) {
    const ready = left.map((p) => ({ p, on: done.filter((q) => touch(p, q)) })).filter((x) => x.on.length);
    if (!ready.length) { out.push(`${list([...new Set(left.map(name))])} ${left.length > 1 ? 'touch' : 'touches'} none of it: put ${left.length > 1 ? 'them' : 'it'} where the model shows.`); break; }
    const low = (p: typeof all[number]) => box(p).min[2];
    const { p: next, on } = ready.sort((a, b) => b.on.length - a.on.length || low(a.p) - low(b.p) || room(b.p) - room(a.p))[0];
    const host = on.sort((a, b) => room(b) - room(a))[0];
    const joint = (p: typeof all[number]) => plan.joints.find((j) => (j.a === p.part && (j.b === host.part || (j.b < 0 && fixed(host)))) || (j.b === p.part && j.a === host.part))?.joint;
    const how = joint(next);
    // All that are alike and go on the same piece the same way are one step.
    const same = ready.filter((x) => x.p.item === next.item && x.on.includes(host) && joint(x.p)?.kind === how?.kind).map((x) => x.p);
    const many = `${same.length > 1 ? `the ${same.length} ` : ''}${name(next)}${same.length > 1 && !/s$/i.test(name(next)) ? 's' : ''}`;
    const to = name(host);
    out.push(how && how.kind !== 'fixed'
      ? `Put ${many} on ${to} so that ${same.length > 1 ? 'they' : 'it'} ${{ hinge: same.length > 1 ? 'turn' : 'turns', slider: same.length > 1 ? 'slide' : 'slides', ball: same.length > 1 ? 'turn every way' : 'turns every way' }[how.kind]}${how.name ? ` (${how.name})` : ''}.`
      : `Fasten ${many} to ${to}${on.length > 1 ? `, against ${list([...new Set(on.filter((q) => q !== host).map(name))].filter((x) => x !== to).slice(0, 3)) || 'the other'}` : ''}.`);
    done.push(...same);
    left = left.filter((p) => !same.includes(p));
  }
  return out;
}

/** All of it in words: what to cut, what to buy it from, what does not fit, and how it goes together. */
export function makingText(doc: Doc, o: MakeOptions = {}): string[] {
  const items = cutList(doc);
  if (!items.length) return ['There is nothing to make: no shape is visible.'];
  const out = ['Parts:', ...items.map((i) => `  ${i.count} x ${i.name}: ${i.stock === 'bought' ? 'bought' : `${i.material}, ${sizeText(i)}`}${i.holes ? `, ${i.holes} hole${i.holes > 1 ? 's' : ''}` : ''}${i.stock === 'shaped' ? ' (shape it from a block, or print it)' : ''}`)];
  const long = lengths(items, o);
  const flat = sheets(items, o);
  if (long.length || flat.sheets.length) out.push('To cut them from:');
  for (const b of long) out.push(...(b.count ? [`  ${b.count} x ${b.material} ${b.what}`, ...b.cuts.map((c) => `    ${c}`)] : []), ...(b.tooLong ? [`  TOO LONG for one: ${b.tooLong.join(', ')}`] : []));
  for (const s of flat.sheets) if (s.number === 1) out.push(`  ${s.of} x ${s.material} sheet, ${mm(s.thick)} mm thick, ${mm(s.size[0])} x ${mm(s.size[1])} mm`);
  if (flat.tooBig.length) out.push(`  TOO BIG for the sheet: ${flat.tooBig.join(', ')}`);
  out.push(`All of it weighs ${Number(items.reduce((sum, i) => sum + i.kg * i.count, 0).toPrecision(3))} kg.`);
  const order = steps(doc, undefined, items);
  if (order.length) out.push('Putting it together:', ...order.map((s, i) => `  ${i + 1}. ${s}`));
  return out;
}
