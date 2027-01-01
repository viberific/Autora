/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { surfaceKey } from '../utils/creases';
import { drumsOf } from './tyre';
import * as THREE from 'three';
import type { Body3D, Point2D } from '../types';
import { buildBodyGeometry } from '../utils/bodyGeometry';
import { frameMatrix } from '../utils/frame';
import { getPolygonSignedArea } from '../utils/geometry';
import { convexSplit, overlapVolume, shuts } from '../utils/manifoldBoolean';

/**
 * A shape as the physics sees it: the real solid it fills (whatever it was made with: an outline, a blend, an imported mesh),
 * its weight and balance, and the simple pieces it touches things with. Everything here is in the model's numbers: mm, x to
 * the right, y away, z up.
 */
export type V3 = [number, number, number];

/** What a shape touches things with. A physics engine wants simple convex solids: a true ball or cylinder rolls smoothly. */
export type Piece =
  | { kind: 'ball'; at: V3; radius: number }
  | { kind: 'cylinder'; at: V3; axis: V3; radius: number; half: number }
  /** `turn` is the direction of its sides: x, y and z of the box, as a rotation (w, x, y, z). */
  | { kind: 'box'; at: V3; half: V3; turn: [number, number, number, number] }
  | { kind: 'hull'; points: number[] };

export interface Solid {
  /** Triangle corners, one after the other. */
  soup: Float64Array;
  box: { min: V3; max: V3 };
  /** mm³. */
  volume: number;
  /** Centre of its volume. */
  centre: V3;
  /** Second moments about its centre for a density of 1 (mm⁵): xx, yy, zz, xy, xz, yz of the inertia tensor. */
  inertia: [number, number, number, number, number, number];
  pieces: Piece[];
  /** Its surface is not closed, so it is taken as the shape a sheet stretched round it would make. */
  open?: boolean;
}

const built = new WeakMap<Body3D, Solid | null>();
/** Splitting a mesh is the slow part, and the same mesh is asked about again after every small change elsewhere. */
const splits = new WeakMap<object, { hulls: number[][] | null; at: V3 }>();
/** The same by what the shape is, wherever it stands: a design is made anew at every edit, and most of its shapes are as they were. */
const alike = new Map<string, { hulls?: number[][] | null; closed?: boolean; at: V3 }>();
function likeOf(soup: Float64Array, at: V3): { hulls?: number[][] | null; closed?: boolean; at: V3 } {
  let [a, b] = [0x811c9dc5, 0x1b873593];
  for (let i = 0; i < soup.length; i++) { const v = Math.round((soup[i] - at[i % 3]) * 1e5) | 0; a = Math.imul(a ^ v, 0x01000193); b = Math.imul(b + v, 0x5bd1e995) ^ (b >>> 13); }
  const key = `${soup.length} ${a} ${b}`;
  const had = alike.get(key);
  if (had) return had;
  const made = { at };
  if (alike.size > 400) alike.delete(alike.keys().next().value!);
  alike.set(key, made);
  return made;
}
const middleOf = (min: V3, max: V3) => min.map((v, k) => (v + max[k]) / 2) as V3;

/** The solid a shape fills; null for one with nothing in it. Kept for as long as the shape is the same object. */
export function solidOf(body: Body3D): Solid | null {
  if (built.has(body)) return built.get(body)!;
  const made = make(body);
  built.set(body, made);
  return made;
}

function make(body: Body3D): Solid | null {
  const g = buildBodyGeometry(body);
  if (!g) return null;
  if (body.frame) g.applyMatrix4(frameMatrix(body.frame));
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const count = idx ? idx.count : pos.count;
  const soup = new Float64Array(count * 3);
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const v = idx ? idx.getX(i) : i;
    const p = [pos.getX(v), -pos.getZ(v), pos.getY(v)];
    for (let k = 0; k < 3; k++) {
      soup[i * 3 + k] = p[k];
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  }
  g.dispose();
  if (!count) return null;
  const balance = balanceOf(soup, min, max);
  if (!balance) return null;
  // Worked out when something has to touch it: weighing a sculpted shape should not wait for it to be split up.
  let touch: ReturnType<typeof piecesOf> | null = null;
  const parts = () => (touch ??= piecesOf(body, soup, min, max, balance.volume));
  // Whether it is shut can be told long before it is in pieces.
  const open = () => { const like = likeOf(soup, middleOf(min, max)); if (like.hulls !== undefined) return like.hulls === null || undefined; return !(like.closed ??= shuts(soup) ?? undefined) || undefined; };
  return { soup, box: { min, max }, ...balance, get pieces() { return parts().pieces; }, get open() { return !body.mesh ? undefined : touch ? touch.open : open(); } };
}

/** Volume, centre and inertia, summed over the tetrahedra each triangle makes with a point inside (exact for a closed surface). */
function balanceOf(soup: Float64Array, min: V3, max: V3): Pick<Solid, 'volume' | 'centre' | 'inertia'> | null {
  const o = min.map((v, k) => (v + max[k]) / 2);
  let volume = 0;
  const first = [0, 0, 0];
  // Integrals of xx, yy, zz, xy, xz, yz over the solid, about `o`.
  const second = [0, 0, 0, 0, 0, 0];
  const p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let t = 0; t + 8 < soup.length; t += 9) {
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) p[c][k] = soup[t + c * 3 + k] - o[k];
    const [a, b, c] = p;
    const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    volume += det / 6;
    for (let k = 0; k < 3; k++) first[k] += (det / 24) * (a[k] + b[k] + c[k]);
    const pair = (i: number, j: number) =>
      (det / 120) * (2 * (a[i] * a[j] + b[i] * b[j] + c[i] * c[j]) + a[i] * b[j] + a[j] * b[i] + a[i] * c[j] + a[j] * c[i] + b[i] * c[j] + b[j] * c[i]);
    second[0] += pair(0, 0);
    second[1] += pair(1, 1);
    second[2] += pair(2, 2);
    second[3] += pair(0, 1);
    second[4] += pair(0, 2);
    second[5] += pair(1, 2);
  }
  // A surface facing inwards measures negative; one that is not closed can measure next to nothing.
  const sign = volume < 0 ? -1 : 1;
  volume *= sign;
  const boxVolume = Math.max(1e-9, (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]));
  if (volume < boxVolume * 1e-6) return null;
  const c = first.map((v) => (v * sign) / volume);
  const [xx, yy, zz, xy, xz, yz] = second.map((v) => v * sign);
  const about = (v: number, i: number, j: number) => v - volume * c[i] * c[j];
  const [Xx, Yy, Zz] = [about(xx, 0, 0), about(yy, 1, 1), about(zz, 2, 2)];
  return {
    volume,
    centre: [o[0] + c[0], o[1] + c[1], o[2] + c[2]],
    inertia: [Yy + Zz, Xx + Zz, Xx + Yy, -about(xy, 0, 1), -about(xz, 0, 2), -about(yz, 1, 2)],
  };
}

/** An outline that is a circle: its centre and radius. */
export function circleOf(points: Point2D[]): { x: number; y: number; r: number } | null {
  if (points.length < 12) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const d = points.map((p) => Math.hypot(p.x - x, p.y - y));
  const r = Math.max(...d);
  // A square rounded all the way (how the Cylinder is drawn) is a circle to within two parts in a hundred: take its area's.
  return r > 0 && Math.min(...d) > r * 0.975 ? { x, y, r: Math.sqrt(Math.abs(getPolygonSignedArea(points)) / Math.PI) } : null;
}

/** A shape that is a round bar or a disc: its axis, from the middle of one end to the other. Null for anything else. */
export function axleOf(body: Body3D): { at: V3; axis: V3; radius: number; half: number } | null {
  if (body.mesh) return null;
  const circle = circleOf(body.points);
  if (!circle) return null;
  const half = body.extrusionHeight / 2;
  const middle = new THREE.Vector3(circle.x, (body.elevation ?? 0) + half, -circle.y);
  const up = new THREE.Vector3(0, 1, 0);
  if (body.frame) {
    const m = frameMatrix(body.frame);
    middle.applyMatrix4(m);
    up.transformDirection(m);
  }
  return { at: [middle.x, -middle.z, middle.y], axis: [up.x, -up.z, up.y], radius: circle.r, half };
}

function piecesOf(body: Body3D, soup: Float64Array, min: V3, max: V3, volume: number): { pieces: Piece[]; open?: boolean } {
  if (body.mesh) {
    const at = middleOf(min, max);
    const ball = ballOf(soup, at, volume);
    if (ball) return { pieces: [ball] };
    // The mesh keeps its triangles when the shape is only moved up or down, so its pieces are kept with it.
    let kept = splits.get(surfaceKey(body));
    if (!kept) {
      const like = likeOf(soup, at);
      if (like.hulls === undefined) { const hulls = convexSplit(soup); if (shuts(soup) === null) return { pieces: [{ kind: 'hull', points: distinct(soup) }], open: true }; like.hulls = hulls; like.at = at; }
      splits.set(surfaceKey(body), (kept = { hulls: like.hulls, at: like.at }));
    }
    // A wheel's own round is exact where it rolls. One that is a ring stays a ring in pieces, unless it is a tyre, whose wheel fills it.
    if (kept.hulls && (body.physical?.pressure !== undefined || kept.hulls.length <= 2)) {
      const drums = drumsOf(soup, min, max);
      if (drums) return { pieces: drums.map((d) => ({ kind: 'cylinder', ...d })) };
    }
    if (!kept.hulls) return { pieces: [{ kind: 'hull', points: distinct(soup) }], open: true };
    const shift = at.map((v, k) => v - kept.at[k]);
    return { pieces: kept.hulls.map((h) => ({ kind: 'hull', points: h.map((v, i) => v + shift[i % 3]) })) };
  }
  const holes = body.holes ?? [];
  const axle = holes.length ? null : axleOf(body);
  const cut = Math.max(0, ...(body.edgeBevels ?? []).map((b) => b.size));
  if (axle && cut < axle.radius * 0.25) return { pieces: [{ kind: 'cylinder', ...axle }] };
  const thin = Math.min(body.extrusionHeight, ...[0, 1].map((k) => max[k] - min[k]));
  const plain = cut < thin * 0.06;
  if (!holes.length && !plain && convex(body.points)) return { pieces: [{ kind: 'hull', points: distinct(soup) }] };
  // An L, a ring, a plate with holes: the outline in convex pieces, each pushed up as the shape is (its bevels are left out).
  const lo = body.elevation ?? 0;
  const hi = lo + body.extrusionHeight;
  const m = body.frame ? frameMatrix(body.frame) : null;
  const v = new THREE.Vector3();
  // What touches need not be as fine as what is drawn and weighed: each piece more is time in every step.
  const pieces = convexPieces(coarse(body.points), holes.map(coarse)).map((poly): Piece => {
    const box = boxOf(poly, lo, hi, m);
    if (box) return box;
    const points: number[] = [];
    for (const p of poly) for (const h of [lo, hi]) {
      v.set(p.x, h, -p.y);
      if (m) v.applyMatrix4(m);
      points.push(v.x, -v.z, v.y);
    }
    return { kind: 'hull', points };
  });
  return { pieces: pieces.length ? pieces : [{ kind: 'hull', points: distinct(soup) }] };
}

/** An outline of four square corners, pushed up: a plain box, which stands on its whole face rather than on a corner. */
function boxOf(poly: Point2D[], lo: number, hi: number, m: THREE.Matrix4 | null): Piece | null {
  if (poly.length !== 4) return null;
  const [a, b, c, d] = poly;
  const [w, h] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
  if (Math.hypot(a.x + c.x - b.x - d.x, a.y + c.y - b.y - d.y) > 0.02 * Math.min(w, h) + 0.01) return null;
  if (Math.abs((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) > 0.01 * w * h) return null;
  const at = new THREE.Vector3((a.x + c.x) / 2, (lo + hi) / 2, -(a.y + c.y) / 2);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(b.y - a.y, b.x - a.x));
  if (m) {
    at.applyMatrix4(m);
    q.premultiply(new THREE.Quaternion().setFromRotationMatrix(m));
  }
  return { kind: 'box', at: [at.x, -at.z, at.y], half: [w / 2, h / 2, (hi - lo) / 2], turn: [q.w, q.x, -q.z, q.y] };
}

function ballOf(soup: Float64Array, at: V3, volume: number): Piece | null {
  let lo = Infinity;
  let hi = 0;
  for (let i = 0; i < soup.length; i += 3) {
    const d = Math.hypot(soup[i] - at[0], soup[i + 1] - at[1], soup[i + 2] - at[2]);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  if (!(hi > 0) || lo < hi * 0.97) return null;
  // The radius a ball of this volume has: facets sit a little inside the true surface.
  return { kind: 'ball', at, radius: Math.cbrt((volume * 3) / (4 * Math.PI)) };
}

/** The points of a triangle soup, each once. */
function distinct(soup: ArrayLike<number>): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  for (let i = 0; i < soup.length; i += 3) {
    const key = `${soup[i].toFixed(3)},${soup[i + 1].toFixed(3)},${soup[i + 2].toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(soup[i], soup[i + 1], soup[i + 2]);
  }
  return out;
}

const turn = (a: Point2D, b: Point2D, c: Point2D) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/** Whether an outline has no dent in it (a dent under a hundredth of a millimetre deep is none). */
function convex(points: Point2D[]): boolean {
  let side = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    const t = turn(a, b, c);
    if (Math.abs(t) <= 0.01 * Math.hypot(c.x - a.x, c.y - a.y)) continue;
    if (side && Math.sign(t) !== side) return false;
    side = Math.sign(t);
  }
  return true;
}

/** A ring without the points that hardly bend it: a finely drawn circle keeps about 36. */
function coarse(ring: Point2D[]): Point2D[] {
  if (ring.length <= 40) return ring;
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const off = 0.002 * Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const kept = [ring[0]];
  for (let from = 0, i = 2; i <= ring.length; i++) {
    const a = ring[from], b = ring[i % ring.length];
    const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const strays = i - from > 1 && ring.slice(from + 1, i).some((p) => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / long > off);
    if (strays) { from = i - 1; kept.push(ring[from]); }
  }
  return kept.length >= 3 ? kept : ring;
}

/** An outline with holes, as convex polygons that fill it exactly: cut into triangles, then joined back up while they stay convex. */
function convexPieces(points: Point2D[], holes: Point2D[][]): Point2D[][] {
  const v2 = (loop: Point2D[]) => loop.map((p) => new THREE.Vector2(p.x, p.y));
  const outer = v2(points);
  const inner = holes.map(v2);
  if (THREE.ShapeUtils.isClockWise(outer)) outer.reverse();
  inner.forEach((h) => { if (!THREE.ShapeUtils.isClockWise(h)) h.reverse(); });
  const all = [outer, ...inner].flat();
  const polys: (number[] | null)[] = THREE.ShapeUtils.triangulateShape(outer, inner).map((t) => {
    const [a, b, c] = t;
    return turn(all[a], all[b], all[c]) < 0 ? [a, c, b] : [a, b, c];
  });
  const owner = new Map<string, number>();
  polys.forEach((p, n) => p!.forEach((a, i) => owner.set(`${a},${p![(i + 1) % 3]}`, n)));
  for (const key of [...owner.keys()]) {
    const [a, b] = key.split(',').map(Number);
    const one = owner.get(`${a},${b}`);
    const two = owner.get(`${b},${a}`);
    if (one === undefined || two === undefined || one === two) continue;
    const p = polys[one]!;
    const q = polys[two]!;
    // p runs … a b …, q runs … b a …: together they run p from b round to a, then q from a round to b.
    const pi = p.indexOf(b);
    const qi = q.indexOf(a);
    const joined = [...p.slice(pi), ...p.slice(0, pi), ...q.slice(qi + 1), ...q.slice(0, qi)].filter((x, i, l) => x !== l[(i + 1) % l.length]);
    if (!joined.every((x, i) => turn(all[x], all[joined[(i + 1) % joined.length]], all[joined[(i + 2) % joined.length]]) >= -1e-6)) continue;
    polys[one] = joined;
    polys[two] = null;
    joined.forEach((x, i) => owner.set(`${x},${joined[(i + 1) % joined.length]}`, one));
    owner.delete(`${a},${b}`);
    owner.delete(`${b},${a}`);
  }
  return polys.filter((p): p is number[] => !!p).map((p) => p.map((i) => ({ x: all[i].x, y: all[i].y })));
}

/** Whether two boxes come within `reach` mm of each other. */
export const near = (a: Solid['box'], b: Solid['box'], reach = 0) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + reach && b.min[k] <= a.max[k] + reach);

/** How much of two solids is in the same place, as a part of the smaller one (0 to 1); `moved` moves the first one before asking. */
export function overlapOf(a: Solid, b: Solid, moved?: THREE.Matrix4): number {
  if (!moved && !near(a.box, b.box, -0.01)) return 0;
  // Every joint that is added asks the same of all parts again: what was worked out for two forms stays true.
  const of = known.get(a.soup) ?? new WeakMap<Float64Array, Map<string, number>>();
  known.set(a.soup, of);
  const pair = of.get(b.soup) ?? new Map<string, number>();
  of.set(b.soup, pair);
  const way = moved ? moved.elements.map((v) => Math.round(v * 1e6)).join() : '';
  let share = pair.get(way);
  if (share === undefined) {
    share = overlapVolume(a.soup, b.soup, moved) / Math.min(a.volume, b.volume);
    if (shuts(a.soup) !== null) pair.set(way, share);
  }
  return share;
}
const known = new WeakMap<Float64Array, WeakMap<Float64Array, Map<string, number>>>();
