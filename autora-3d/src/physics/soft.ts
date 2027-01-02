/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Body3D } from '../types';
import type { Solid, V3 } from './solid';

/**
 * Things that bend: a cloth, a flag, a strap, a rope, a cable. A shape told to (`physical.soft`) is worked out as a net of points that keep
 * their distance from each other and bend freely between them, by the same engine as everything else, and its drawn surface is carried along
 * by the points nearest to it. Which net comes from the shape itself: a flat sheet gets a mesh of squares, something long and thin a line of points.
 * Nothing stretches, and nothing is stiff against bending: cloth and rope, not a rubber block or a sheet of steel.
 */
export interface SoftForm {
  kind: 'cloth' | 'rope';
  /** Where its points are as it is drawn, mm. */
  points: V3[];
  /** Which points hang together: triangles of a cloth, pieces of a rope. */
  elements: number[][];
  /** Half as thick as it is, mm. */
  radius: number;
  /** How far apart its points are, mm. */
  spacing: number;
  /** The squares of a cloth: their corners in the net, along u and v. */
  skin: ClothSkin | RopeSkin;
}
interface ClothSkin { kind: 'cloth'; origin: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; cell: [number, number]; count: [number, number]; at: Map<number, number>; cells: Set<number> }
interface RopeSkin { kind: 'rope' }

/** One of a model's soft shapes: its net, and which of its points something else holds. */
export interface Soft {
  body: Body3D;
  form: SoftForm;
  /** kg. */
  mass: number;
  friction: number;
  /** What holds each point: a part's number, -1 the world, null nothing. */
  held: (number | null)[];
}

/** About as many points as a cloth has, and the most a rope has: as fine as a page can still work out while one watches. */
const CLOTH_POINTS = 120;
const ROPE_POINTS = 40;

/** The three axes a solid lies along, its longest first. */
function axesOf(points: THREE.Vector3[], centre: THREE.Vector3): THREE.Vector3[] {
  const c = [0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const [x, y, z] = [p.x - centre.x, p.y - centre.y, p.z - centre.z];
    [x * x, x * y, x * z, y * y, y * z, z * z].forEach((v, i) => (c[i] += v));
  }
  // Jacobi: turn the matrix until only its diagonal is left.
  const a = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]];
  const e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let round = 0; round < 30; round++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-12 * (Math.abs(a[p][p]) + Math.abs(a[q][q]))) continue;
    const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const [s, k] = [Math.sin(t), Math.cos(t)];
    for (let i = 0; i < 3; i++) [a[i][p], a[i][q]] = [k * a[i][p] - s * a[i][q], s * a[i][p] + k * a[i][q]];
    for (let i = 0; i < 3; i++) [a[p][i], a[q][i]] = [k * a[p][i] - s * a[q][i], s * a[p][i] + k * a[q][i]];
    for (let i = 0; i < 3; i++) [e[i][p], e[i][q]] = [k * e[i][p] - s * e[i][q], s * e[i][p] + k * e[i][q]];
  }
  return [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]).map((i) => new THREE.Vector3(e[0][i], e[1][i], e[2][i]).normalize());
}

const extent = (points: THREE.Vector3[], axis: THREE.Vector3): [number, number] => {
  let [lo, hi] = [Infinity, -Infinity];
  for (const p of points) { const d = p.dot(axis); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  return [lo, hi];
};

const cornersOf = (soup: Float64Array): THREE.Vector3[] => Array.from({ length: soup.length / 3 }, (_, i) => new THREE.Vector3(soup[i * 3], soup[i * 3 + 1], soup[i * 3 + 2]));

/** Cut finely enough that its surface can follow a net. */
export function fine(geometry: THREE.BufferGeometry, edge: number): THREE.BufferGeometry {
  return new TessellateModifier(edge, 8).modify(geometry);
}

/** How a shape bends, or why it does not. */
export function softOf(body: Body3D, solid: Solid): SoftForm | string {
  const corners = cornersOf(solid.soup);
  let area = 0;
  for (let i = 0; i < corners.length; i += 3) area += corners[i + 1].clone().sub(corners[i]).cross(corners[i + 2].clone().sub(corners[i])).length() / 2;
  const axes = axesOf(corners, new THREE.Vector3(...solid.centre));
  const size = axes.map((a) => { const [lo, hi] = extent(corners, a); return hi - lo; }).sort((x, y) => y - x);
  // A sheet's volume is half its skin times its thickness; a round's is half its skin times its radius.
  const thick = (2 * solid.volume) / area;
  if (size[2] <= 0.2 * size[1] && solid.volume > 0.3 * size[0] * size[1] * size[2]) return clothOf(corners, axes, thick / 2);
  const length = solid.volume / (Math.PI * thick * thick);
  if (length > 10 * thick) return ropeOf(solid.soup, thick, length) ?? `${body.name} goes round or branches, and only a rope with two ends can bend: it is taken as stiff.`;
  return `${body.name} is neither a flat sheet nor something long and thin, so it is taken as stiff.`;
}

const asked = new WeakMap<Body3D, SoftForm['kind'] | null>();
/** Which way a shape could bend, if it could. Kept for as long as the shape is the same object: a menu asks at every redraw. */
export function bendsAs(body: Body3D, solid: Solid): SoftForm['kind'] | null {
  let kind = asked.get(body);
  if (kind === undefined) {
    const form = solid.soup.length > 9 * 60_000 ? '' : softOf(body, solid);
    asked.set(body, (kind = typeof form === 'string' ? null : form.kind));
  }
  return kind;
}

function clothOf(corners: THREE.Vector3[], axes: THREE.Vector3[], half: number): SoftForm {
  // The way it lies flat, and the way round in which the least is left over: a square one's own sides, not its diagonal.
  const w = axes.find((a) => { const [lo, hi] = extent(corners, a); return axes.every((b) => { const [l, h] = extent(corners, b); return h - l >= hi - lo - 1e-9; }); })!;
  let best = { area: Infinity, u: axes[0], v: axes[1] };
  const [one, two] = axes.filter((a) => a !== w);
  for (let step = 0; step < 90; step++) {
    const t = (step * Math.PI) / 180;
    const u = one.clone().multiplyScalar(Math.cos(t)).addScaledVector(two, Math.sin(t));
    const v = w.clone().cross(u);
    const [[a, b], [c, d]] = [extent(corners, u), extent(corners, v)];
    const area = (b - a) * (d - c);
    if (area < best.area * (1 - 1e-6)) best = { area, u, v };
  }
  const { u, v } = best;
  const [[u0, u1], [v0, v1], [w0, w1]] = [extent(corners, u), extent(corners, v), extent(corners, w)];
  const spacing = Math.max(Math.sqrt(((u1 - u0) * (v1 - v0)) / CLOTH_POINTS), 2 * half);
  const count: [number, number] = [Math.max(1, Math.round((u1 - u0) / spacing)), Math.max(1, Math.round((v1 - v0) / spacing))];
  const cell: [number, number] = [(u1 - u0) / count[0], (v1 - v0) / count[1]];
  const origin = u.clone().multiplyScalar(u0).addScaledVector(v, v0).addScaledVector(w, (w0 + w1) / 2);
  const flat = corners.map((p) => { const d = p.clone().sub(origin); return [d.dot(u) / cell[0], d.dot(v) / cell[1]]; });
  /** Only the squares the sheet is in: a round cloth is round. */
  const cells = new Set<number>();
  const inside = (x: number, y: number) => {
    for (let i = 0; i < flat.length; i += 3) {
      const [a, b, c] = [flat[i], flat[i + 1], flat[i + 2]];
      const s = (p: number[], q: number[]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
      const [d, e, f] = [s(a, b), s(b, c), s(c, a)];
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 1e-9 && ((d >= 0 && e >= 0 && f >= 0) || (d <= 0 && e <= 0 && f <= 0))) return true;
    }
    return false;
  };
  for (let j = 0; j < count[1]; j++) for (let i = 0; i < count[0]; i++) {
    if ([[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].some(([x, y]) => inside(i + x, j + y))) cells.add(j * count[0] + i);
  }
  const at = new Map<number, number>();
  const points: V3[] = [];
  const point = (i: number, j: number): number => {
    const key = j * (count[0] + 1) + i;
    let n = at.get(key);
    if (n === undefined) {
      at.set(key, (n = points.length));
      points.push(origin.clone().addScaledVector(u, i * cell[0]).addScaledVector(v, j * cell[1]).toArray());
    }
    return n;
  };
  const elements: number[][] = [];
  for (const key of cells) {
    const [i, j] = [key % count[0], Math.floor(key / count[0])];
    const [a, b, c, d] = [point(i, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1)];
    // The slant goes the other way in every other square, or it would fold more easily along one way.
    elements.push(...((i + j) % 2 ? [[a, b, c], [b, d, c]] : [[a, b, d], [a, d, c]]));
  }
  return { kind: 'cloth', points, elements, radius: half, spacing, skin: { kind: 'cloth', origin, u, v, w, cell, count, at, cells } };
}

/** The line down the middle of something long and thin, however it is bent; null when it has no two ends. */
function ropeOf(soup: Float64Array, thick: number, length: number): SoftForm | null {
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(soup), 3));
  const spacing = Math.max(2 * thick, length / ROPE_POINTS);
  const net = mergeVertices(fine(raw, Math.max(thick, spacing / 3)), thick * 1e-3);
  const at = net.getAttribute('position');
  const p = Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
  const index = net.getIndex()!.array;
  const near: [number, number][][] = p.map(() => []);
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [index[i + k], index[i + ((k + 1) % 3)]];
    const d = p[a].distanceTo(p[b]);
    near[a].push([b, d]);
    near[b].push([a, d]);
  }
  /** How far every corner is along the skin from one of them. */
  const walk = (from: number): Float64Array => {
    const out = new Float64Array(p.length).fill(Infinity);
    out[from] = 0;
    const heap: [number, number][] = [[0, from]];
    while (heap.length) {
      const [d, a] = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let least = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[least][0]) least = c;
          if (least === i) break;
          [heap[i], heap[least]] = [heap[least], heap[i]];
          i = least;
        }
      }
      if (d > out[a]) continue;
      for (const [b, step] of near[a]) if (d + step < out[b]) {
        out[b] = d + step;
        heap.push([out[b], b]);
        for (let i = heap.length - 1; i && heap[(i - 1) >> 1][0] > heap[i][0]; i = (i - 1) >> 1) [heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1], heap[i]];
      }
    }
    return out;
  };
  /** The middle of what stands round a spot, across the way the line goes there: halfway between its sides, however the skin is cut. */
  const centred = (line: V3[], i: number): V3 => {
    const at = new THREE.Vector3(...line[i]);
    const way = new THREE.Vector3(...line[Math.min(line.length - 1, i + 2)]).sub(new THREE.Vector3(...line[Math.max(0, i - 2)])).normalize();
    const side = new THREE.Vector3(...(Math.abs(way.x) < 0.7 ? [1, 0, 0] : [0, 1, 0])).cross(way).normalize();
    const other = way.clone().cross(side);
    const box = [Infinity, -Infinity, Infinity, -Infinity];
    for (const q of p) {
      const off = q.clone().sub(at);
      if (Math.abs(off.dot(way)) > Math.max(thick, spacing / 2) || off.length() > 3 * Math.max(thick, spacing / 2)) continue;
      const [x, y] = [off.dot(side), off.dot(other)];
      box[0] = Math.min(box[0], x); box[1] = Math.max(box[1], x); box[2] = Math.min(box[2], y); box[3] = Math.max(box[3], y);
    }
    return box.every(Number.isFinite) ? at.addScaledVector(side, (box[0] + box[1]) / 2).addScaledVector(other, (box[2] + box[3]) / 2).toArray() : line[i];
  };
  const farthest = (d: Float64Array) => d.reduce((best, v, i) => (Number.isFinite(v) && v > d[best] ? i : best), 0);
  const d = walk(farthest(walk(0)));
  if (d.some((v) => !Number.isFinite(v))) return null;
  const whole = d.reduce((a, b) => Math.max(a, b), 0);
  const count = Math.max(3, Math.round(whole / spacing));
  let points: V3[] = [];
  for (let i = 0; i <= count; i++) {
    const s = (whole * i) / count;
    const ring = p.filter((_, k) => Math.abs(d[k] - s) <= Math.max(whole / count / 2, thick));
    if (!ring.length) return null;
    const middle = ring.reduce((sum, q) => sum.add(q), new THREE.Vector3()).divideScalar(ring.length);
    // Somewhere the skin is in two places at once: it goes round, or it forks.
    if (ring.some((q) => q.distanceTo(middle) > 2.5 * Math.max(thick, whole / count))) return null;
    points.push(middle.toArray());
  }
  for (let round = 0; round < 2; round++) points = points.map((_, i) => centred(points, i));
  return { kind: 'rope', points, elements: points.slice(1).map((_, i) => [i, i + 1]), radius: thick, spacing: whole / count, skin: { kind: 'rope' } };
}

/** Whether a spot is inside a solid: how often a line from it goes through the skin. */
export function within(solid: Solid, [x, y, z]: V3): boolean {
  const { min, max } = solid.box;
  if (x < min[0] || y < min[1] || z < min[2] || x > max[0] || y > max[1] || z > max[2]) return false;
  // Not along an axis: that runs exactly along the edges of most things that are made.
  const ray = new THREE.Ray(new THREE.Vector3(x, y, z), new THREE.Vector3(0.5377, 0.6124, 0.5794).normalize());
  const [a, b, c, hit] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let times = 0;
  for (let i = 0; i < solid.soup.length; i += 9) {
    const s = solid.soup;
    if (ray.intersectTriangle(a.set(s[i], s[i + 1], s[i + 2]), b.set(s[i + 3], s[i + 4], s[i + 5]), c.set(s[i + 6], s[i + 7], s[i + 8]), false, hit)) times++;
  }
  return times % 2 === 1;
}

/** A surface tied to a net: given where its points are now, where the surface is. All in the model's own numbers (mm, z up). */
export interface Skin { count: number; place: (points: ArrayLike<number>, at: Float32Array, normal: Float32Array) => void }

/** Ties corners (and the way they face) to the net, as both are drawn. */
export function tieSkin(form: SoftForm, at: ArrayLike<number>, normal: ArrayLike<number>): Skin {
  const count = at.length / 3;
  const corner = (i: number, from: ArrayLike<number>) => new THREE.Vector3(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]);
  return form.skin.kind === 'cloth' ? clothSkin(form, form.skin, count, (i) => corner(i, at), (i) => corner(i, normal)) : ropeSkin(form, count, (i) => corner(i, at), (i) => corner(i, normal));
}

function clothSkin(form: SoftForm, skin: ClothSkin, count: number, at: (i: number) => THREE.Vector3, normal: (i: number) => THREE.Vector3): Skin {
  const [across, down] = skin.count;
  const cells = [...skin.cells];
  const ties = Array.from({ length: count }, (_, k) => {
    const d = at(k).sub(skin.origin);
    const [x, y, h] = [d.dot(skin.u) / skin.cell[0], d.dot(skin.v) / skin.cell[1], d.dot(skin.w)];
    let key = Math.min(down - 1, Math.max(0, Math.floor(y))) * across + Math.min(across - 1, Math.max(0, Math.floor(x)));
    // A rim just outside the squares goes with the nearest of them.
    if (!skin.cells.has(key)) key = cells.reduce((best, c) => { const far = (e: number) => Math.hypot((e % across) + 0.5 - x, Math.floor(e / across) + 0.5 - y); return far(c) < far(best) ? c : best; });
    const [i, j] = [key % across, Math.floor(key / across)];
    const on = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => skin.at.get(b * (across + 1) + a)!);
    const n = normal(k);
    return { on, x: x - i, y: y - j, h, n: [n.dot(skin.u), n.dot(skin.v), n.dot(skin.w)] };
  });
  const [su, sv, sw] = [0, 1, 2].map(() => new Float32Array(form.points.length * 3));
  const v = Array.from({ length: 6 }, () => new THREE.Vector3());
  return {
    count,
    place(points, out, facing) {
      // Which way each point of the net lies now: the middle of the squares round it, so the surface curves and has no facets.
      su.fill(0); sv.fill(0);
      const q = (n: number, into: THREE.Vector3) => into.set(points[n * 3], points[n * 3 + 1], points[n * 3 + 2]);
      const add = (list: Float32Array, n: number, d: THREE.Vector3) => { list[n * 3] += d.x; list[n * 3 + 1] += d.y; list[n * 3 + 2] += d.z; };
      for (const key of skin.cells) {
        const [i, j] = [key % across, Math.floor(key / across)];
        const [a, b, c, d] = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([x, y]) => skin.at.get(y * (across + 1) + x)!);
        const [pa, pb, pc, pd] = [q(a, v[0]), q(b, v[1]), q(c, v[2]), q(d, v[3])];
        const [one, two] = [v[4], v[5]];
        for (const n of [a, b]) add(su, n, one.copy(pb).sub(pa).normalize());
        for (const n of [c, d]) add(su, n, one.copy(pd).sub(pc).normalize());
        for (const n of [a, c]) add(sv, n, two.copy(pc).sub(pa).normalize());
        for (const n of [b, d]) add(sv, n, two.copy(pd).sub(pb).normalize());
      }
      for (let n = 0; n < form.points.length; n++) {
        const [a, b] = [v[0].fromArray(su, n * 3), v[1].fromArray(sv, n * 3)];
        v[2].copy(a).cross(b).normalize().toArray(sw, n * 3);
        a.normalize().toArray(su, n * 3);
        b.normalize().toArray(sv, n * 3);
      }
      ties.forEach(({ on, x, y, h, n }, k) => {
        const share = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y];
        for (let c = 0; c < 3; c++) {
          let [p, a, b, d] = [0, 0, 0, 0];
          for (let m = 0; m < 4; m++) {
            const i = on[m] * 3 + c;
            p += share[m] * points[i]; a += share[m] * su[i]; b += share[m] * sv[i]; d += share[m] * sw[i];
          }
          out[k * 3 + c] = p + h * d;
          facing[k * 3 + c] = n[0] * a + n[1] * b + n[2] * d;
        }
      });
    },
  };
}

function ropeSkin(form: SoftForm, count: number, at: (i: number) => THREE.Vector3, normal: (i: number) => THREE.Vector3): Skin {
  const drawn = form.points.map((p) => new THREE.Vector3(...p));
  const along = (p: THREE.Vector3[], i: number, out: THREE.Vector3) => out.copy(p[Math.min(p.length - 1, i + 1)]).sub(p[Math.max(0, i - 1)]).normalize();
  const were = drawn.map((_, i) => along(drawn, i, new THREE.Vector3()));
  const d = new THREE.Vector3();
  const ties = Array.from({ length: count }, (_, k) => {
    const p = at(k);
    let best = { far: Infinity, i: 0, t: 0 };
    for (let i = 0; i + 1 < drawn.length; i++) {
      d.copy(drawn[i + 1]).sub(drawn[i]);
      const t = Math.min(1, Math.max(0, p.clone().sub(drawn[i]).dot(d) / d.lengthSq()));
      const far = drawn[i].clone().addScaledVector(d, t).distanceToSquared(p);
      if (far < best.far) best = { far, i, t };
    }
    const { i, t } = best;
    return { i, t, off: p.sub(drawn[i].clone().lerp(drawn[i + 1], t)), n: normal(k) };
  });
  const now = drawn.map(() => new THREE.Vector3());
  const turns = drawn.map(() => new THREE.Quaternion());
  const [way, was, q, bend, spot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3()];
  return {
    count,
    place(points, out, facing) {
      now.forEach((p, i) => p.fromArray(points as number[], i * 3));
      // Each piece is turned as the one before it was, and then as little more as it takes: a rope does not twist.
      turns.forEach((turn, i) => {
        turn.copy(i ? turns[i - 1] : turn.identity());
        bend.setFromUnitVectors(was.copy(were[i]).applyQuaternion(turn), along(now, i, way));
        turn.premultiply(bend);
      });
      ties.forEach(({ i, t, off, n }, k) => {
        q.copy(turns[i]).slerp(turns[i + 1], t);
        spot.copy(off).applyQuaternion(q).add(way.copy(now[i]).lerp(now[i + 1], t)).toArray(out, k * 3);
        spot.copy(n).applyQuaternion(q).toArray(facing, k * 3);
      });
    },
  };
}
