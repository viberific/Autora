/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// What every generated form and every style is made with: fewer triangles where a surface is plain, more where detail is wanted,
// and a form as a grid of inside and outside. Positions are [x, y, z] triples in mm, z up; colours are one r, g, b (0..1) a corner,
// -1 where the corner takes the shape's own colour.

export interface Surface {
  positions: number[];
  indices: number[];
  colors?: number[];
}

/** Corners at one place become one corner, so that what moves it moves every triangle that meets there. */
export function weld(mesh: Surface): Surface {
  const seen = new Map<string, number>();
  const to: number[] = [];
  const positions: number[] = [];
  const colors: number[] | undefined = mesh.colors && [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const key = `${Math.round(mesh.positions[i] * 1e3)},${Math.round(mesh.positions[i + 1] * 1e3)},${Math.round(mesh.positions[i + 2] * 1e3)}`;
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = positions.length / 3));
      positions.push(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]);
      colors?.push(mesh.colors![i], mesh.colors![i + 1], mesh.colors![i + 2]);
    }
    to.push(at);
  }
  const indices: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [to[mesh.indices[t]], to[mesh.indices[t + 1]], to[mesh.indices[t + 2]]];
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  return { positions, indices, ...(colors ? { colors } : {}) };
}

/** The direction each corner faces: its triangles' directions, the larger ones counting for more. */
export function normals(positions: ArrayLike<number>, indices: ArrayLike<number>): Float64Array {
  const n = new Float64Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

export const bounds = (p: ArrayLike<number>) => {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const c = i % 3;
    if (p[i] < lo[c]) lo[c] = p[i];
    if (p[i] > hi[c]) hi[c] = p[i];
  }
  return { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
};

// ---- Fewer triangles ------------------------------------------------------------------------------

/** A heap of numbered things by cost, smallest first. Old entries stay in and are passed over when they come up. */
class Heap {
  private cost: number[] = [];
  private item: number[] = [];
  get size() { return this.cost.length; }
  push(cost: number, item: number) {
    let i = this.cost.length;
    this.cost.push(cost);
    this.item.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cost[p] <= cost) break;
      this.cost[i] = this.cost[p];
      this.item[i] = this.item[p];
      i = p;
    }
    this.cost[i] = cost;
    this.item[i] = item;
  }
  pop(): [number, number] {
    const top: [number, number] = [this.cost[0], this.item[0]];
    const cost = this.cost.pop()!;
    const item = this.item.pop()!;
    const n = this.cost.length;
    if (n) {
      let i = 0;
      for (;;) {
        let k = i * 2 + 1;
        if (k >= n) break;
        if (k + 1 < n && this.cost[k + 1] < this.cost[k]) k++;
        if (this.cost[k] >= cost) break;
        this.cost[i] = this.cost[k];
        this.item[i] = this.item[k];
        i = k;
      }
      this.cost[i] = cost;
      this.item[i] = item;
    }
    return top;
  }
}

/**
 * Brings a mesh down to about `target` triangles by folding away the edge that changes the surface least, over and over (quadric
 * error): flat places lose their triangles first, a nose and a finger keep theirs, and the edge between two paints is held. A
 * closed mesh stays closed.
 */
export function decimate(given: Surface, target: number): Surface {
  if (given.indices.length / 3 <= target) return given;
  const mesh = weld(given);
  const p = Float64Array.from(mesh.positions);
  const col = mesh.colors;
  const idx = Int32Array.from(mesh.indices);
  const nv = p.length / 3;
  let left = idx.length / 3;
  const q = new Float64Array(nv * 10);
  const faces: number[][] = Array.from({ length: nv }, () => []);
  const addPlane = (v: number, a: number, b: number, c: number, d: number, w: number) => {
    const o = v * 10;
    q[o] += w * a * a; q[o + 1] += w * a * b; q[o + 2] += w * a * c; q[o + 3] += w * a * d;
    q[o + 4] += w * b * b; q[o + 5] += w * b * c; q[o + 6] += w * b * d;
    q[o + 7] += w * c * c; q[o + 8] += w * c * d; q[o + 9] += w * d * d;
  };
  const normalOf = (a: number, b: number, c: number): [number, number, number, number] => {
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    return l ? [x / l, y / l, z / l, l / 2] : [0, 0, 0, 0];
  };
  const edgeFaces = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * nv + b : b * nv + a);
  const far = col && ((a: number, b: number) => Math.abs(col[a * 3] - col[b * 3]) + Math.abs(col[a * 3 + 1] - col[b * 3 + 1]) + Math.abs(col[a * 3 + 2] - col[b * 3 + 2]));
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    const [a, b, c, area] = normalOf(v[0], v[1], v[2]);
    const d = -(a * p[v[0] * 3] + b * p[v[0] * 3 + 1] + c * p[v[0] * 3 + 2]);
    for (let k = 0; k < 3; k++) {
      faces[v[k]].push(t);
      addPlane(v[k], a, b, c, d, area);
      const e = key(v[k], v[(k + 1) % 3]);
      edgeFaces.set(e, (edgeFaces.get(e) ?? 0) + 1);
    }
  }
  // An open edge, and the line where one paint meets another, are held by a wall standing on them.
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + ((k + 1) % 3)], c = idx[t + ((k + 2) % 3)];
    const open = edgeFaces.get(key(a, b)) === 1;
    const painted = far && far(a, b) < 0.05 && far(a, c) > 0.25;
    if (!open && !painted) continue;
    const [nx, ny, nz] = normalOf(a, b, c);
    const ex = p[b * 3] - p[a * 3], ey = p[b * 3 + 1] - p[a * 3 + 1], ez = p[b * 3 + 2] - p[a * 3 + 2];
    let x = ny * ez - nz * ey, y = nz * ex - nx * ez, z = nx * ey - ny * ex;
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    const d = -(x * p[a * 3] + y * p[a * 3 + 1] + z * p[a * 3 + 2]);
    const w = (ex * ex + ey * ey + ez * ez) * (open ? 10 : 0.6);
    addPlane(a, x, y, z, d, w);
    addPlane(b, x, y, z, d, w);
  }
  const gone = new Uint8Array(nv);
  const stamp = new Uint32Array(nv);
  const edges: { a: number; b: number; sa: number; sb: number; x: number; y: number; z: number }[] = [];
  const heap = new Heap();
  const costAt = (o: Float64Array, x: number, y: number, z: number) =>
    o[0] * x * x + 2 * o[1] * x * y + 2 * o[2] * x * z + 2 * o[3] * x + o[4] * y * y + 2 * o[5] * y * z + 2 * o[6] * y + o[7] * z * z + 2 * o[8] * z + o[9];
  const s = new Float64Array(10);
  const consider = (a: number, b: number) => {
    for (let k = 0; k < 10; k++) s[k] = q[a * 10 + k] + q[b * 10 + k];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2], bx = p[b * 3], by = p[b * 3 + 1], bz = p[b * 3 + 2];
    let x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2;
    let cost = costAt(s, x, y, z);
    const len2 = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
    // The place that fits the planes best, when there is one and it is near; else an end or the middle.
    const det = s[0] * (s[4] * s[7] - s[5] * s[5]) - s[1] * (s[1] * s[7] - s[5] * s[2]) + s[2] * (s[1] * s[5] - s[4] * s[2]);
    const scale = (s[0] + s[4] + s[7]) / 3;
    if (Math.abs(det) > 1e-4 * scale * scale * scale) {
      const ox = -(s[3] * (s[4] * s[7] - s[5] * s[5]) - s[1] * (s[6] * s[7] - s[5] * s[8]) + s[2] * (s[6] * s[5] - s[4] * s[8])) / det;
      const oy = -(s[0] * (s[6] * s[7] - s[8] * s[5]) - s[3] * (s[1] * s[7] - s[5] * s[2]) + s[2] * (s[1] * s[8] - s[6] * s[2])) / det;
      const oz = -(s[0] * (s[4] * s[8] - s[5] * s[6]) - s[1] * (s[1] * s[8] - s[6] * s[2]) + s[3] * (s[1] * s[5] - s[4] * s[2])) / det;
      const c = costAt(s, ox, oy, oz);
      if ((ox - x) ** 2 + (oy - y) ** 2 + (oz - z) ** 2 < len2 && c < cost) { x = ox; y = oy; z = oz; cost = c; }
    }
    for (const [ex, ey, ez] of [[ax, ay, az], [bx, by, bz]]) {
      const c = costAt(s, ex, ey, ez);
      if (c < cost) { x = ex; y = ey; z = ez; cost = c; }
    }
    // A little for length, so a flat place is thinned evenly and not into slivers.
    heap.push(Math.max(0, cost) + len2 * scale * 1e-5, edges.push({ a, b, sa: stamp[a], sb: stamp[b], x, y, z }) - 1);
  };
  for (const e of edgeFaces.keys()) consider(Math.floor(e / nv), e % nv);
  const near = (v: number) => { const out = new Set<number>(); for (const t of faces[v]) for (let k = 0; k < 3; k++) if (idx[t + k] !== v) out.add(idx[t + k]); return out; };
  const flips = (v: number, other: number, x: number, y: number, z: number) => faces[v].some((t) => {
    const k = idx[t] === v ? 0 : idx[t + 1] === v ? 1 : 2;
    const b = idx[t + ((k + 1) % 3)], c = idx[t + ((k + 2) % 3)];
    if (b === other || c === other) return false;
    const [nx, ny, nz] = normalOf(v, b, c);
    const ux = p[b * 3] - x, uy = p[b * 3 + 1] - y, uz = p[b * 3 + 2] - z, vx = p[c * 3] - x, vy = p[c * 3 + 1] - y, vz = p[c * 3 + 2] - z;
    const mx = uy * vz - uz * vy, my = uz * vx - ux * vz, mz = ux * vy - uy * vx;
    return mx * nx + my * ny + mz * nz < 0.2 * Math.hypot(mx, my, mz);
  });
  while (left > target && heap.size) {
    const e = edges[heap.pop()[1]];
    const { a, b } = e;
    if (gone[a] || gone[b] || stamp[a] !== e.sa || stamp[b] !== e.sb) continue;
    // Folding it must not pinch the surface together: the ends share just the corners across the edge's own triangles.
    const na = near(a);
    let shared = 0;
    for (const v of near(b)) if (na.has(v)) shared++;
    const between = faces[a].filter((t) => idx[t] === b || idx[t + 1] === b || idx[t + 2] === b);
    if (shared !== between.length || na.size + faces[b].length < 6 || flips(a, b, e.x, e.y, e.z) || flips(b, a, e.x, e.y, e.z)) continue;
    if (col && (e.x - p[b * 3]) ** 2 + (e.y - p[b * 3 + 1]) ** 2 + (e.z - p[b * 3 + 2]) ** 2 < (e.x - p[a * 3]) ** 2 + (e.y - p[a * 3 + 1]) ** 2 + (e.z - p[a * 3 + 2]) ** 2) {
      for (let k = 0; k < 3; k++) col[a * 3 + k] = col[b * 3 + k];
    }
    p[a * 3] = e.x; p[a * 3 + 1] = e.y; p[a * 3 + 2] = e.z;
    for (let k = 0; k < 10; k++) q[a * 10 + k] += q[b * 10 + k];
    gone[b] = 1;
    stamp[a]++;
    left -= between.length;
    const dead = new Set(between);
    for (const t of between) for (let k = 0; k < 3; k++) { const v = idx[t + k]; if (v !== a && v !== b) faces[v] = faces[v].filter((f) => f !== t); }
    faces[a] = faces[a].filter((t) => !dead.has(t));
    for (const t of faces[b]) if (!dead.has(t)) { for (let k = 0; k < 3; k++) if (idx[t + k] === b) idx[t + k] = a; faces[a].push(t); }
    faces[b] = [];
    for (const t of between) idx[t] = -1;
    for (const v of near(a)) consider(a, v);
  }
  const slot = new Int32Array(nv).fill(-1);
  const out: Surface = { positions: [], indices: [], ...(col ? { colors: [] } : {}) };
  for (let t = 0; t < idx.length; t += 3) {
    if (idx[t] < 0) continue;
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k];
      if (slot[v] < 0) {
        slot[v] = out.positions.length / 3;
        out.positions.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
        if (col) out.colors!.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]);
      }
      out.indices.push(slot[v]);
    }
  }
  return out;
}

// ---- More triangles, where they are wanted ---------------------------------------------------------------

/** Splits every edge longer than `longest` whose middle is `wanted`. When that would pass `most` triangles, only as fine as fits. Closed stays closed. */
export function refine(mesh: Surface, longest: number, most: number, wanted: (x: number, y: number, z: number) => boolean = () => true): Surface {
  const positions = mesh.positions.slice();
  const colors = mesh.colors?.slice();
  let indices = mesh.indices;
  let kept = positions.length;
  for (let round = 0; round < 14; round++) {
    const middle = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      const has = middle.get(k);
      if (has !== undefined) return has;
      const [x, y, z] = [0, 1, 2].map((c) => (positions[a * 3 + c] + positions[b * 3 + c]) / 2);
      const long = Math.hypot(positions[a * 3] - positions[b * 3], positions[a * 3 + 1] - positions[b * 3 + 1], positions[a * 3 + 2] - positions[b * 3 + 2]) > longest;
      let at = -1;
      if (long && wanted(x, y, z)) {
        at = positions.push(x, y, z) / 3 - 1;
        // Painted on one side only: the new corner takes one paint or the other, never a mix with "the shape's own".
        if (colors) for (let c = 0; c < 3; c++) colors.push(colors[a * 3] < 0 || colors[b * 3] < 0 ? colors[a * 3 + c] : (colors[a * 3 + c] + colors[b * 3 + c]) / 2);
      }
      middle.set(k, at);
      return at;
    };
    const next: number[] = [];
    let split = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const v = [indices[t], indices[t + 1], indices[t + 2]];
      const m = [mid(v[0], v[1]), mid(v[1], v[2]), mid(v[2], v[0])];
      const n = m.filter((x) => x >= 0).length;
      split += n;
      if (n === 0) next.push(...v);
      else if (n === 3) next.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      else if (n === 1) { const k = m.findIndex((x) => x >= 0); const [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]]; next.push(a, m[k], c, m[k], b, c); }
      else { const k = m.findIndex((x) => x < 0); const [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]]; const [bc, ca] = [m[(k + 1) % 3], m[(k + 2) % 3]]; next.push(a, b, bc, a, bc, ca, ca, bc, c); }
    }
    if (!split) break;
    if (next.length / 3 > most) {
      // Too many: this round again with only its longer edges.
      positions.length = kept;
      if (colors) colors.length = kept;
      longest *= 1.35;
      continue;
    }
    indices = next;
    kept = positions.length;
  }
  return { positions, indices, ...(colors ? { colors } : {}) };
}

/** Evens a surface out without shrinking it (Taubin), `held` corners staying where they are. */
export function even(positions: Float64Array, indices: ArrayLike<number>, passes: number, strength = 0.5, moves?: (i: number) => boolean): void {
  const n = positions.length / 3;
  const around: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = indices[t + k], b = indices[t + ((k + 1) % 3)]; around[a].add(b); around[b].add(a); }
  for (let pass = 0; pass < passes * 2; pass++) {
    const k = pass % 2 ? -strength * 1.04 : strength;
    const was = positions.slice();
    for (let i = 0; i < n; i++) {
      if (!around[i].size || (moves && !moves(i))) continue;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const j of around[i]) sum += was[j * 3 + c];
        positions[i * 3 + c] += k * (sum / around[i].size - was[i * 3 + c]);
      }
    }
  }
}

// ---- A form as a grid --------------------------------------------------------------------------------

export interface Grid {
  nx: number;
  ny: number;
  nz: number;
  lo: [number, number, number];
  cell: number;
  /** How much of each cell is inside, 0 to 1. */
  full: Float32Array;
}

/**
 * Which cells of a grid are inside the form. Upright rays count how many times they have gone in and not yet out, so shells that
 * overlap (an eye in its socket) are one solid.
 */
export function solidGrid(mesh: Surface, cell: number, pad: number): Grid {
  const { lo, hi } = bounds(mesh.positions);
  const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + pad * 2;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + pad * 2;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + pad * 2;
  const at: [number, number, number] = [centre[0] - (nx * cell) / 2, centre[1] - (ny * cell) / 2, lo[2] - pad * cell];
  const full = new Float32Array(nx * ny * nz);
  // Two rays a side in each column of cells: four in all, so a slope comes out as part cells.
  const side = 2;
  const wide = nx * side, deep = ny * side, step = cell / side;
  const hits: { z: number; way: number }[][] = [];
  const p = mesh.positions;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [mesh.indices[t] * 3, mesh.indices[t + 1] * 3, mesh.indices[t + 2] * 3];
    const area = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1]);
    if (Math.abs(area) < 1e-12) continue;
    // A hair off the corners, so no ray runs down an edge.
    const ox = at[0] + step * 0.5 + 1.37e-5 * cell, oy = at[1] + step * 0.5 + 2.91e-5 * cell;
    const x0 = Math.max(0, Math.ceil((Math.min(p[a], p[b], p[c]) - ox) / step)), x1 = Math.min(wide - 1, Math.floor((Math.max(p[a], p[b], p[c]) - ox) / step));
    const y0 = Math.max(0, Math.ceil((Math.min(p[a + 1], p[b + 1], p[c + 1]) - oy) / step)), y1 = Math.min(deep - 1, Math.floor((Math.max(p[a + 1], p[b + 1], p[c + 1]) - oy) / step));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const x = ox + i * step, y = oy + j * step;
      const u = ((p[b] - x) * (p[c + 1] - y) - (p[c] - x) * (p[b + 1] - y)) / area;
      const v = ((p[c] - x) * (p[a + 1] - y) - (p[a] - x) * (p[c + 1] - y)) / area;
      const w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      (hits[j * wide + i] ??= []).push({ z: u * p[a + 2] + v * p[b + 2] + w * p[c + 2], way: area > 0 ? -1 : 1 });
    }
  }
  const share = 1 / (side * side);
  hits.forEach((list, k) => {
    list.sort((m, n) => m.z - n.z);
    const i = Math.floor((k % wide) / side), j = Math.floor(Math.floor(k / wide) / side);
    let deepIn = 0;
    let from = 0;
    for (const h of list) {
      const was = deepIn;
      deepIn += h.way;
      if (was <= 0 && deepIn > 0) from = h.z;
      else if (was > 0 && deepIn <= 0) {
        const z0 = (from - at[2]) / cell, z1 = (h.z - at[2]) / cell;
        for (let c = Math.max(0, Math.floor(z0)); c <= Math.min(nz - 1, Math.floor(z1)); c++) full[(c * ny + j) * nx + i] += share * Math.max(0, Math.min(c + 1, z1) - Math.max(c, z0));
      }
    }
  });
  return { nx, ny, nz, lo: at, cell, full };
}

/** Softens a grid by a few passes of a three-cell blur each way: what is smaller than that goes. */
export function blur(g: Grid, passes: number): void {
  const strides = [1, g.nx, g.nx * g.ny];
  const sizes = [g.nx, g.ny, g.nz];
  for (let pass = 0; pass < passes; pass++) for (let axis = 0; axis < 3; axis++) {
    const was = g.full.slice();
    const s = strides[axis];
    for (let i = 0; i < was.length; i++) {
      const k = Math.floor(i / s) % sizes[axis];
      g.full[i] = was[i] * 0.5 + ((k > 0 ? was[i - s] : 0) + (k < sizes[axis] - 1 ? was[i + s] : 0)) * 0.25;
    }
  }
}

/** Each corner's separate piece of the mesh (a body, an eye), by the lowest corner in it, and how many corners each piece has. */
export function pieces(mesh: Surface): { of: Int32Array; many: Map<number, number> } {
  const n = mesh.positions.length / 3;
  const of = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => { while (of[i] !== i) i = of[i] = of[of[i]]; return i; };
  const join = (a: number, b: number) => { const [x, y] = [root(a), root(b)]; if (x !== y) of[Math.max(x, y)] = Math.min(x, y); };
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) { const k = `${Math.round(mesh.positions[i * 3] * 1e3)},${Math.round(mesh.positions[i * 3 + 1] * 1e3)},${Math.round(mesh.positions[i * 3 + 2] * 1e3)}`; const at = seen.get(k); if (at === undefined) seen.set(k, i); else join(i, at); }
  for (let t = 0; t < mesh.indices.length; t += 3) { join(mesh.indices[t], mesh.indices[t + 1]); join(mesh.indices[t], mesh.indices[t + 2]); }
  const many = new Map<number, number>();
  for (let i = 0; i < n; i++) { const r = (of[i] = root(i)); many.set(r, (many.get(r) ?? 0) + 1); }
  return { of, many };
}

/**
 * The cells of the air outside a form. It goes only where there is room for it, so it does not creep in between closed lips or up a
 * nostril: what lies behind a slit narrower than three cells is inside.
 */
export function outside(g: Grid): Uint8Array {
  const { nx, ny, nz, full } = g;
  const strides: [number, number][] = [[1, nx], [nx, ny], [nx * ny, nz]];
  const spread = (from: Uint8Array): Uint8Array => {
    let now = from;
    for (const [s, size] of strides) {
      const next = now.slice();
      for (let i = 0; i < now.length; i++) if (now[i]) { const k = Math.floor(i / s) % size; if (k > 0) next[i - s] = 1; if (k < size - 1) next[i + s] = 1; }
      now = next;
    }
    return now;
  };
  const tight = spread(Uint8Array.from(full, (v) => (v >= 0.3 ? 1 : 0)));
  const open = new Uint8Array(full.length);
  const line = [0];
  open[0] = 1;
  while (line.length) {
    const i = line.pop()!;
    for (const [s, size] of strides) {
      const k = Math.floor(i / s) % size;
      if (k > 0 && !open[i - s] && !tight[i - s]) { open[i - s] = 1; line.push(i - s); }
      if (k < size - 1 && !open[i + s] && !tight[i + s]) { open[i + s] = 1; line.push(i + s); }
    }
  }
  return spread(open);
}

/** The corners that can be seen from outside, by the air round the form: teeth behind closed lips are not among them. */
export function outer(mesh: Surface, g: Grid, open = outside(g)): Uint8Array {
  const { nx, ny, lo, cell } = g;
  const out = new Uint8Array(mesh.positions.length / 3);
  for (let v = 0; v < out.length; v++) {
    const c = [0, 1, 2].map((k) => Math.floor((mesh.positions[v * 3 + k] - lo[k]) / cell));
    for (let a = -1; a <= 1 && !out[v]; a++) for (let b = -1; b <= 1 && !out[v]; b++) for (let d = -1; d <= 1; d++) if (open[((c[2] + d) * ny + c[1] + b) * nx + c[0] + a]) { out[v] = 1; break; }
  }
  return out;
}

/** The corners of a mesh by place, to ask which is nearest: how a surface made again gets the old one's paint. */
export class Nearest {
  private cells = new Map<number, number[]>();
  private readonly size: number;
  constructor(private readonly p: number[], spacing: number, only?: Uint8Array) {
    this.size = Math.max(spacing, 1e-3);
    for (let i = 0; i < p.length; i += 3) {
      if (only && !only[i / 3]) continue;
      const k = this.key(Math.floor(p[i] / this.size), Math.floor(p[i + 1] / this.size), Math.floor(p[i + 2] / this.size));
      const at = this.cells.get(k);
      if (at) at.push(i / 3);
      else this.cells.set(k, [i / 3]);
    }
  }
  private key(x: number, y: number, z: number) { return ((x + 20000) * 40009 + (y + 20000)) * 40013 + (z + 20000); }
  find(x: number, y: number, z: number): number {
    const c = [x, y, z].map((v) => Math.floor(v / this.size));
    let best = -1;
    let near = Infinity;
    for (let ring = 0; ring < 24; ring++) {
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) for (let k = -ring; k <= ring; k++) {
        if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== ring) continue;
        for (const v of this.cells.get(this.key(c[0] + i, c[1] + j, c[2] + k)) ?? []) {
          const d = (this.p[v * 3] - x) ** 2 + (this.p[v * 3 + 1] - y) ** 2 + (this.p[v * 3 + 2] - z) ** 2;
          if (d < near) { near = d; best = v; }
        }
      }
      if (best >= 0 && near <= (ring * this.size) ** 2) break;
    }
    return best;
  }
}
