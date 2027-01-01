/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// How a form is drawn in space, apart from what it is: the same person can be realistic, low poly, blocks or carved wood. A style
// is always made from the whole form (MeshData.from), so changing it never wears the model down. And what a skin is like close
// to: scales, wrinkles, bark, put on as real relief, all over or in one place.

import { surfaceNets } from '../utils/organic';
import { blur, bounds, decimate, Nearest, normals, outer, outside, pieces, refine, solidGrid, weld, type Surface } from './mesh';

export const STYLES = ['realistic', 'smooth', 'lowpoly', 'voxel', 'clay', 'carved'] as const;
export type StyleKind = (typeof STYLES)[number];
export const DETAILS = ['scales', 'feathers', 'fur', 'wrinkles', 'bark', 'bumps', 'pores', 'cracks', 'muscles'] as const;
export type DetailKind = (typeof DETAILS)[number];

/** A mesh shape holds this many triangles. */
export const MOST = 58000;

// ---- Chance that is the same every time -----------------------------------------------------------------

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const ease = (t: number) => t * t * (3 - 2 * t);
/** Smooth noise, -1 to 1, about one wave a unit. */
export function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
    sum += hash(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
  }
  return sum * 2 - 1;
}

// ---- Styles ---------------------------------------------------------------------------------------------

/** An eye: a small piece of its own with a black pupil. Where its middle is, which way it looks and how big it is. */
interface Eye { at: number[]; looks: number[]; r: number; color: number[] }
function eyesOf(mesh: Surface): Eye[] {
  const c = mesh.colors;
  if (!c) return [];
  const { of, many } = pieces(mesh);
  const biggest = Math.max(...many.values());
  const found = new Map<number, { sum: number[]; pupil: number[]; n: number; list: number[]; color: number[] }>();
  for (let i = 0; i < of.length; i++) if (many.get(of[i])! <= biggest * 0.06) {
    const e = found.get(of[i]) ?? found.set(of[i], { sum: [0, 0, 0], pupil: [0, 0, 0], n: 0, list: [], color: [] }).get(of[i])!;
    const black = c[i * 3] >= 0 && c[i * 3] + c[i * 3 + 1] + c[i * 3 + 2] < 0.16;
    for (let k = 0; k < 3; k++) { e.sum[k] += mesh.positions[i * 3 + k]; if (black) e.pupil[k] += mesh.positions[i * 3 + k]; }
    if (black) e.n++;
    e.list.push(i);
  }
  return [...found.values()].filter((e) => e.n > 0 && e.n < e.list.length * 0.6).map((e) => {
    const at = e.sum.map((v) => v / e.list.length);
    const to = e.pupil.map((v, k) => v / e.n - at[k]);
    const far = Math.hypot(...to) || 1;
    const r = Math.max(...e.list.map((i) => Math.hypot(...[0, 1, 2].map((k) => mesh.positions[i * 3 + k] - at[k]))));
    return { at, looks: to.map((v) => v / far), r, color: [0.07, 0.06, 0.06] };
  });
}

/** Simple dark eyes set into a face that has been made again: its own are too fine for it. */
function withEyes(made: Surface, eyes: Eye[], rings: number): Surface {
  if (!eyes.length || !made.colors) return made;
  const out: Surface = { positions: made.positions.slice(), indices: made.indices.slice(), colors: made.colors.slice() };
  for (const e of eyes) {
    const first = out.positions.length / 3;
    const r = e.r * 0.62;
    const middle = e.at.map((v, k) => v + e.looks[k] * e.r * 0.62);
    const put = (x: number, y: number, z: number) => { out.positions.push(middle[0] + x * r, middle[1] + y * r, middle[2] + z * r); out.colors!.push(...e.color); };
    const round = rings * 2;
    put(0, 0, -1);
    for (let i = 1; i < rings; i++) for (let j = 0; j < round; j++) { const a = (i / rings) * Math.PI, b = (j / round) * Math.PI * 2; put(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)); }
    put(0, 0, 1);
    const at = (i: number, j: number) => first + (i === 0 ? 0 : i === rings ? 1 + (rings - 1) * round : 1 + (i - 1) * round + (j % round));
    for (let i = 0; i < rings; i++) for (let j = 0; j < round; j++) {
      if (i > 0) out.indices.push(at(i, j), at(i, j + 1), at(i + 1, j));
      if (i < rings - 1) out.indices.push(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
    }
  }
  return out;
}

/** What the paint is taken from: what can be seen, without the pieces that are mostly shut inside (teeth) and without the eyes. */
function paintFrom(mesh: Surface, seen: Uint8Array): Uint8Array {
  const { of, many } = pieces(mesh);
  const biggest = Math.max(...many.values());
  const shown = new Map<number, number>();
  const c = mesh.colors!;
  const pupil = new Set<number>();
  for (let i = 0; i < of.length; i++) { if (seen[i]) shown.set(of[i], (shown.get(of[i]) ?? 0) + 1); if (c[i * 3] >= 0 && c[i * 3] + c[i * 3 + 1] + c[i * 3 + 2] < 0.16) pupil.add(of[i]); }
  return seen.map((v, i) => { const n = many.get(of[i])!; return v && (n > biggest * 0.06 || (!pupil.has(of[i]) && shown.get(of[i])! > n * 0.5)) ? 1 : 0; });
}

/**
 * A surface made round the form again: one skin with nothing inside it, in the old one's paint. `soft` rounds it over, filling the
 * hollows while thin parts (an arm, a tail) keep their thickness.
 */
function again(mesh: Surface, across: number, soft: number): Surface {
  const cell = Math.max(...bounds(mesh.positions).size) / across;
  const g = solidGrid(mesh, cell, 2 + soft);
  const air = outside(g);
  const seen = mesh.colors ? paintFrom(mesh, outer(mesh, g, air)) : null;
  for (let i = 0; i < air.length; i++) if (!air[i]) g.full[i] = 1;
  blur(g, 1);
  if (soft > 1) { const own = g.full.slice(); blur(g, soft - 1); for (let i = 0; i < own.length; i++) g.full[i] = Math.max(g.full[i], own[i] * 0.94); }
  const field = g.full.map((v) => 0.5 - v);
  // A grid's points are the middles of its cells.
  const made = surfaceNets(field, g.nx, g.ny, g.nz, { x: g.lo[0] + cell / 2, y: g.lo[1] + cell / 2, z: g.lo[2] + cell / 2 }, cell);
  // Of the separate surfaces that come out, the ones that face inwards are holes shut inside the form.
  const { of, many } = pieces(made);
  if (many.size > 1) {
    const room = new Map<number, number>();
    const p = made.positions;
    for (let t = 0; t < made.indices.length; t += 3) {
      const [a, b, c] = [made.indices[t] * 3, made.indices[t + 1] * 3, made.indices[t + 2] * 3];
      const v = p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
      room.set(of[a / 3], (room.get(of[a / 3]) ?? 0) + v);
    }
    made.indices = made.indices.filter((_, i) => room.get(of[made.indices[i - (i % 3)]])! > 0);
  }
  const whole = weld({ positions: made.positions, indices: made.indices });
  const slot = new Map<number, number>();
  const out: Surface = { positions: [], indices: [] };
  for (const v of whole.indices) { let at = slot.get(v); if (at === undefined) { slot.set(v, (at = slot.size)); out.positions.push(...whole.positions.slice(v * 3, v * 3 + 3)); } out.indices.push(at); }
  return { ...out, ...(seen ? { colors: painted(mesh, out.positions, cell, seen) } : {}) };
}

function painted(mesh: Surface, positions: number[], cell: number, seen: Uint8Array): number[] {
  const near = new Nearest(mesh.positions, cell * 2, seen);
  const colors: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const v = near.find(positions[i], positions[i + 1], positions[i + 2]);
    for (let c = 0; c < 3; c++) colors.push(v < 0 ? -1 : mesh.colors![v * 3 + c]);
  }
  return colors;
}

function blocks(mesh: Surface, across: number): Surface {
  const cell = Math.max(...bounds(mesh.positions).size) / across;
  const g = solidGrid(mesh, cell, 1);
  const { nx, ny, nz, lo } = g;
  const on = new Uint8Array(g.full.length);
  for (let i = 0; i < on.length; i++) on[i] = g.full[i] > 0.34 ? 1 : 0;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const has = (i: number, j: number, k: number) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && on[at(i, j, k)] === 1;
  const near = mesh.colors ? new Nearest(mesh.positions, cell, paintFrom(mesh, outer(mesh, solidGrid(mesh, Math.min(cell, Math.max(...bounds(mesh.positions).size) / 150), 2)))) : null;
  const eyes = eyesOf(mesh).map((e) => ({ ...e, front: e.at.map((v, k) => v + e.looks[k] * e.r) }));
  const out: Surface = { positions: [], indices: [], ...(near ? { colors: [] } : {}) };
  const SIDES: [number[], number[][]][] = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
    [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!on[at(i, j, k)]) continue;
    let paint: number[] | null = null;
    for (const [[dx, dy, dz], quad] of SIDES) {
      if (has(i + dx, j + dy, k + dz)) continue;
      if (near && !paint) { const v = near.find(lo[0] + (i + 0.5) * cell, lo[1] + (j + 0.5) * cell, lo[2] + (k + 0.5) * cell); paint = v < 0 ? [-1, -1, -1] : mesh.colors!.slice(v * 3, v * 3 + 3); }
      // The one block of an eye, seen from the way it looks.
      const eye = eyes.find((e) => { const d = [i, j, k].map((m, c) => lo[c] + (m + 0.5) * cell - e.front[c]); const deep = d[0] * e.looks[0] + d[1] * e.looks[1] + d[2] * e.looks[2]; return Math.abs(deep) < cell * 1.3 && d.every((v, c) => Math.abs(v - deep * e.looks[c]) <= Math.max(cell * 0.5, e.r * 0.5)); });
      if (eye) paint = eye.color;
      const first = out.positions.length / 3;
      for (const [a, b, c] of quad) { out.positions.push(lo[0] + (i + a) * cell, lo[1] + (j + b) * cell, lo[2] + (k + c) * cell); if (paint) out.colors!.push(...paint); }
      out.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  return out;
}

/** Places spread evenly over a surface, about `apart` from each other. */
function spots(p: ArrayLike<number>, apart: number): number[] {
  const taken: number[] = [];
  const cells = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / apart);
  // In a fixed but scattered order, so they do not follow the mesh's rows.
  const n = p.length / 3;
  const step = [7919, 104729, 15485863].find((s) => n % s !== 0) ?? 1;
  for (let m = 0; m < n; m++) {
    const i = ((m * step) % n) * 3;
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
    let free = true;
    for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) for (let c = -1; c <= 1 && free; c++)
      for (const t of cells.get(`${cell(x) + a},${cell(y) + b},${cell(z) + c}`) ?? []) if ((p[t * 3] - x) ** 2 + (p[t * 3 + 1] - y) ** 2 + (p[t * 3 + 2] - z) ** 2 < apart * apart) { free = false; break; }
    if (!free) continue;
    const key = `${cell(x)},${cell(y)},${cell(z)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(i / 3);
    taken.push(i / 3);
  }
  return taken;
}

/** Flat cuts of a knife: every place on the surface brought to the plane of the cut it is under. */
function carve(mesh: Surface, apart: number): Surface {
  const fine = refine(mesh, apart / 3, MOST);
  const n = normals(fine.positions, fine.indices);
  const p = fine.positions;
  const cuts = spots(p, apart);
  const near = new Nearest(cuts.flatMap((v) => p.slice(v * 3, v * 3 + 3)), apart);
  const out = p.slice();
  for (let i = 0; i < p.length; i += 3) {
    const c = cuts[near.find(p[i], p[i + 1], p[i + 2])] * 3;
    // A cut belongs to the side of a thin part it was made from, and only what faces its way.
    if (n[c] * n[i] + n[c + 1] * n[i + 1] + n[c + 2] * n[i + 2] < 0.35) continue;
    const off = (p[i] - p[c]) * n[c] + (p[i + 1] - p[c + 1]) * n[c + 1] + (p[i + 2] - p[c + 2]) * n[c + 2] + apart * 0.04;
    const most = Math.max(-apart * 0.3, Math.min(apart * 0.3, off));
    for (let k = 0; k < 3; k++) out[i + k] = p[i + k] - n[c + k] * most;
  }
  return { ...fine, positions: out };
}

/** A whole form in a style. `amount` 0 to 1 is how far it goes: how few triangles, how big the blocks or the cuts, how soft. */
export function styled(mesh: Surface, kind: StyleKind, amount: number): Surface & { shade: 'smooth' | 'flat' } {
  const t = Math.max(0, Math.min(1, amount));
  const size = Math.max(...bounds(mesh.positions).size);
  if (kind === 'lowpoly') {
    const many = Math.round(6000 * (260 / 6000) ** t);
    return { ...(mesh.indices.length / 3 <= many ? mesh : withEyes(decimate(again(mesh, 170, 1), many), eyesOf(mesh), 3)), shade: 'flat' };
  }
  if (kind === 'voxel') return { ...blocks(mesh, Math.round(80 - 62 * t)), shade: 'flat' };
  if (kind === 'smooth') return { ...withEyes(decimate(again(mesh, 180, 2 + Math.round(t * 16)), 40000), eyesOf(mesh), 8), shade: 'smooth' };
  if (kind === 'carved') return { ...carve(mesh, size * (0.012 + 0.035 * t)), shade: 'flat' };
  if (kind === 'clay') {
    const m = withEyes(decimate(again(mesh, 180, 2 + Math.round(t * 4)), 50000), eyesOf(mesh), 8);
    const n = normals(m.positions, m.indices);
    const s = size / 100;
    // Thumb presses, and the finer drag of a tool.
    const positions = m.positions.slice();
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i] / s, positions[i + 1] / s, positions[i + 2] / s];
      const off = (noise(x / 4, y / 4, z / 4) * 0.34 + noise(x / 1.7, y / 1.7, z / 3) * 0.16) * s * (0.35 + t);
      for (let c = 0; c < 3; c++) positions[i + c] += n[i + c] * off;
    }
    return { ...m, positions, shade: 'smooth' };
  }
  return { ...mesh, shade: 'smooth' };
}

// ---- Skin, close to ----------------------------------------------------------------------------------------

export interface DetailSpec {
  kind: DetailKind;
  /** How far it stands out, 0 to 2 (1 is natural). */
  amount: number;
  /** How big one scale, wrinkle or bump is, mm. */
  scale: number;
  /** Only round here (fading out at the edge); everywhere without it. */
  at?: { x: number; y: number; z: number; radius: number };
  /** The way scales, feathers and fur lie: from the head to the tail. Down, unless the form is longer than it is tall. */
  along?: [number, number, number];
}

export function detailed(given: Surface, s: DetailSpec): Surface {
  const { at } = s;
  // Eyes and teeth are small separate pieces: they stay as smooth as they are.
  const edge = (x: number, y: number, z: number) => (at ? Math.max(0, Math.min(1, (1 - Math.hypot(x - at.x, y - at.y, z - at.z) / at.radius) * 3)) : 1);
  const mesh = s.kind === 'muscles' ? given : refine(given, s.scale * (s.kind === 'pores' ? 0.45 : 0.3), MOST, (x, y, z) => edge(x, y, z) > 0);
  const p = mesh.positions;
  const n = normals(p, mesh.indices);
  // Corners at one place move as one, or the surface would come apart where two paints meet.
  const group = new Map<string, number[]>();
  for (let i = 0; i < p.length; i += 3) { const k = `${p[i].toFixed(3)},${p[i + 1].toFixed(3)},${p[i + 2].toFixed(3)}`; (group.get(k) ?? group.set(k, []).get(k)!).push(i); }
  for (const same of group.values()) if (same.length > 1) {
    const sum = [0, 1, 2].map((c) => same.reduce((t, i) => t + n[i + c], 0));
    const l = Math.hypot(...sum) || 1;
    for (const i of same) for (let c = 0; c < 3; c++) n[i + c] = sum[c] / l;
  }
  const { of, many } = pieces(mesh);
  const biggest = Math.max(...many.values());
  const skin = (i: number) => many.get(of[i])! > biggest * 0.04;
  const { size } = bounds(p);
  const along = s.along ?? (size[1] > size[2] * 1.05 ? [0, 1, -0.15] : [0, 0, -1]);
  const u = s.scale;
  const out = p.slice();
  const move = (i: number, off: number) => { for (let c = 0; c < 3; c++) out[i + c] = p[i + c] + n[i + c] * off; };
  if (s.kind === 'muscles') {
    // What swells and what is cut in, more so: the difference between the surface and the same surface evened out.
    const soft = Float64Array.from(p);
    const around = new Map<number, Set<number>>();
    for (let t = 0; t < mesh.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = mesh.indices[t + k], b = mesh.indices[t + ((k + 1) % 3)]; (around.get(a) ?? around.set(a, new Set()).get(a)!).add(b); (around.get(b) ?? around.set(b, new Set()).get(b)!).add(a); }
    for (let pass = 0; pass < 14; pass++) { const was = soft.slice(); for (const [i, near] of around) for (let c = 0; c < 3; c++) { let sum = 0; for (const j of near) sum += was[j * 3 + c]; soft[i * 3 + c] = was[i * 3 + c] * 0.4 + (sum / near.size) * 0.6; } }
    for (let i = 0; i < p.length; i += 3) {
      if (!skin(i / 3)) continue;
      const d = (p[i] - soft[i]) * n[i] + (p[i + 1] - soft[i + 1]) * n[i + 1] + (p[i + 2] - soft[i + 2]) * n[i + 2];
      move(i, Math.max(-u, Math.min(u, d * 0.9 * s.amount)) * edge(p[i], p[i + 1], p[i + 2]));
    }
    return { ...mesh, positions: out };
  }
  const cellular = s.kind === 'scales' || s.kind === 'feathers' || s.kind === 'bumps' || s.kind === 'pores' || s.kind === 'cracks';
  const places = cellular ? spots(p, u * 0.9) : [];
  const grid = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / u);
  for (const v of places) { const k = `${cell(p[v * 3])},${cell(p[v * 3 + 1])},${cell(p[v * 3 + 2])}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(v * 3); }
  for (const same of group.values()) {
    const i = same[0];
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
    const here = edge(x, y, z);
    if (!here || !skin(i / 3)) continue;
    // The lie of the skin here: along the body, kept on the surface.
    const d = along[0] * n[i] + along[1] * n[i + 1] + along[2] * n[i + 2];
    const lie = [along[0] - n[i] * d, along[1] - n[i + 1] * d, along[2] - n[i + 2] * d];
    const l = Math.hypot(...lie) || 1;
    for (let c = 0; c < 3; c++) lie[c] /= l;
    let off = 0;
    if (cellular) {
      let [f1, f2, best] = [Infinity, Infinity, -1];
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) for (const q of grid.get(`${cell(x) + a},${cell(y) + b},${cell(z) + c}`) ?? []) {
        if (n[q] * n[i] + n[q + 1] * n[i + 1] + n[q + 2] * n[i + 2] < 0) continue;
        const [dx, dy, dz] = [x - p[q], y - p[q + 1], z - p[q + 2]];
        const back = dx * lie[0] + dy * lie[1] + dz * lie[2];
        // A feather is long the way it lies.
        const far = s.kind === 'feathers' ? Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - back * back * 0.72)) : Math.hypot(dx, dy, dz);
        if (far < f1) { f2 = f1; f1 = far; best = q; } else if (far < f2) f2 = far;
      }
      if (best < 0) continue;
      const rim = Math.min(1, (f2 - f1) / (u * 0.35));
      const back = ((x - p[best]) * lie[0] + (y - p[best + 1]) * lie[1] + (z - p[best + 2]) * lie[2]) / u;
      if (s.kind === 'scales') off = (ease(rim) * 0.16 + (back + 0.5) * 0.13 * rim) * u;
      else if (s.kind === 'feathers') off = (ease(rim) * 0.1 + (back + 0.6) * 0.14 * rim) * u;
      else if (s.kind === 'bumps') off = ease(Math.max(0, 1 - f1 / (u * 0.5))) * 0.24 * u;
      else if (s.kind === 'pores') off = -ease(Math.max(0, 1 - f1 / (u * 0.38))) * 0.16 * u;
      else off = -(1 - ease(rim)) * 0.22 * u;
    } else {
      // Waves stretched the way the skin lies (fur, bark) or across it (wrinkles): the place measured short in that direction.
      const run = (x * lie[0] + y * lie[1] + z * lie[2]) / u;
      const stretch = s.kind === 'wrinkles' ? 0 : s.kind === 'bark' ? 0.78 : 0.86;
      const q = s.kind === 'wrinkles'
        ? [x / (u * 4), y / (u * 4), z / (u * 4)]
        : [0, 1, 2].map((c) => p[i + c] / u - lie[c] * run * stretch);
      if (s.kind === 'wrinkles') off = -((1 - Math.abs(Math.sin(run * Math.PI + noise(q[0], q[1], q[2]) * 3.2))) ** 2.2) * (0.5 + 0.5 * noise(q[0] * 1.3 + 9, q[1] * 1.3, q[2] * 1.3)) * 0.3 * u;
      else if (s.kind === 'bark') off = ((1 - Math.abs(noise(q[0], q[1], q[2]))) ** 2 - 0.5 + noise(x / (u * 0.5), y / (u * 0.5), z / (u * 0.5)) * 0.1) * 0.55 * u;
      else off = (noise(q[0], q[1], q[2]) * 0.6 + noise(q[0] * 2.3, q[1] * 2.3, q[2] * 2.3) * 0.4) * 0.36 * u;
    }
    for (const k of same) move(k, off * s.amount * here);
  }
  return { ...mesh, positions: out };
}

