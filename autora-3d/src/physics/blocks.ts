/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Matter } from './matter';
import type { Solid, V3 } from './solid';

/**
 * A solid cut into small blocks, for working out what goes on inside it. Any closed surface will do, exact or sculpted: a block
 * is as full as the solid fills it. The cuts follow the flat faces that run along x, y and z, so a plate is as thick as it is
 * drawn and not to the nearest block.
 */
export interface Blocks {
  /** Where the cuts are, mm, along x, y and z. */
  cuts: [Float64Array, Float64Array, Float64Array];
  /** How many blocks along x, y and z. */
  size: V3;
  /** The blocks with something in them: their place (x + nx·(y + ny·z)), how full they are (0 to 1) and which `matters` fills them. */
  cell: Int32Array;
  full: Float32Array;
  matter: Uint16Array;
}

/** A block less full than this is left out. */
const EMPTY = 0.15;
const MOST_CELLS = 2_500_000;
/** Lines a block is looked through by, along x and along y. */
const LINES = 3;

export interface Lump { solid: Solid; matter: Matter }

export function cutUp(lumps: Lump[], budget: number): Blocks {
  const min: V3 = [0, 1, 2].map((k) => Math.min(...lumps.map((l) => l.solid.box.min[k]))) as V3;
  const max: V3 = [0, 1, 2].map((k) => Math.max(...lumps.map((l) => l.solid.box.max[k]))) as V3;
  const flats = flatsOf(lumps, min, max);
  const volume = lumps.reduce((sum, l) => sum + l.solid.volume, 0);
  let h = Math.cbrt(volume / budget);
  let best: Blocks | null = null;
  for (let go = 0; go < 6; go++) {
    let cuts = cutsFor(flats, min, max, h);
    while ((cuts[0].length - 1) * (cuts[1].length - 1) * (cuts[2].length - 1) > MOST_CELLS) cuts = cutsFor(flats, min, max, (h *= 1.15));
    const blocks = fill(lumps, cuts);
    const n = blocks.cell.length;
    if (n <= budget * 1.25 && (!best || n > best.cell.length)) best = blocks;
    if (n <= budget * 1.25 && n >= budget * 0.6) break;
    // Too many, or fewer than there is room for: another size, not further than twice at a time.
    h *= Math.min(2, Math.max(0.6, Math.cbrt(Math.max(1, n) / budget)));
  }
  return best ?? fill(lumps, cutsFor(flats, min, max, h * 1.3));
}

/** The flat faces across each axis: where they are and how big. */
function flatsOf(lumps: Lump[], min: V3, max: V3): Map<number, number>[] {
  const out = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()];
  for (const { solid: { soup } } of lumps) for (let t = 0; t + 8 < soup.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      const at = soup[t + k];
      if (Math.abs(soup[t + 3 + k] - at) > 1e-4 || Math.abs(soup[t + 6 + k] - at) > 1e-4) continue;
      const [i, j] = [(k + 1) % 3, (k + 2) % 3];
      const area = Math.abs((soup[t + 3 + i] - soup[t + i]) * (soup[t + 6 + j] - soup[t + j]) - (soup[t + 3 + j] - soup[t + j]) * (soup[t + 6 + i] - soup[t + i])) / 2;
      const key = Math.round(at * 1000) / 1000;
      out[k].set(key, (out[k].get(key) ?? 0) + area);
    }
  }
  return out.map((faces, k) => {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3];
    const all = (max[i] - min[i]) * (max[j] - min[j]);
    return new Map([...faces].filter(([, area]) => area > all * 0.002));
  });
}

function cutsFor(flats: Map<number, number>[], min: V3, max: V3, h: number): Blocks['cuts'] {
  return [0, 1, 2].map((k) => {
    const keep = [min[k], max[k]];
    // The biggest faces first; one too close to another is taken as being where that one is.
    for (const [at] of [...flats[k]].sort((a, b) => b[1] - a[1])) if (keep.every((c) => Math.abs(c - at) > h * 0.18)) keep.push(at);
    keep.sort((a, b) => a - b);
    const cuts = [keep[0]];
    for (let i = 1; i < keep.length; i++) {
      const n = Math.max(1, Math.ceil((keep[i] - keep[i - 1]) / h - 1e-6));
      for (let s = 1; s <= n; s++) cuts.push(keep[i - 1] + ((keep[i] - keep[i - 1]) * s) / n);
    }
    return Float64Array.from(cuts);
  }) as Blocks['cuts'];
}

/** How full each block is: lines up through it, and how much of each line is inside. */
function fill(lumps: Lump[], cuts: Blocks['cuts']): Blocks {
  const [nx, ny, nz] = cuts.map((c) => c.length - 1);
  // A hair off the middle of each third, and not the same hair both ways, so that no line runs along an edge or a diagonal.
  const lines = (c: Float64Array, off: number) => {
    const out = new Float64Array((c.length - 1) * LINES);
    for (let i = 0; i + 1 < c.length; i++) for (let s = 0; s < LINES; s++) out[i * LINES + s] = c[i] + ((c[i + 1] - c[i]) * (s + 0.5 + off * (s - 0.6))) / LINES;
    return out;
  };
  const [xs, ys] = [lines(cuts[0], 0.00731), lines(cuts[1], -0.01173)];
  const all = new Float32Array(nx * ny * nz);
  const of = new Uint16Array(nx * ny * nz);
  const most = lumps.length > 1 ? new Float32Array(nx * ny * nz) : all;
  lumps.forEach((l, n) => {
    const own = lumps.length > 1 ? new Float32Array(nx * ny * nz) : all;
    throughLines(l.solid.soup, xs, ys, (ix, iy, from, to) => {
      const base = Math.floor(ix / LINES) + nx * Math.floor(iy / LINES);
      for (let z = Math.max(0, after(cuts[2], from) - 1); z < nz && cuts[2][z] < to; z++) {
        const part = (Math.min(to, cuts[2][z + 1]) - Math.max(from, cuts[2][z])) / (cuts[2][z + 1] - cuts[2][z]);
        if (part > 0) own[base + nx * ny * z] += part / (LINES * LINES);
      }
    });
    if (own !== all) for (let i = 0; i < own.length; i++) {
      if (own[i] > most[i]) { most[i] = own[i]; of[i] = n; }
      all[i] = Math.min(1, all[i] + own[i]);
    }
  });
  const cell: number[] = [];
  for (let i = 0; i < all.length; i++) if (all[i] > EMPTY) cell.push(i);
  return { cuts, size: [nx, ny, nz], cell: Int32Array.from(cell), full: Float32Array.from(cell, (i) => Math.min(1, all[i])), matter: Uint16Array.from(cell, (i) => of[i]) };
}

/** The first cut that is past `v`. */
export function after(cuts: Float64Array, v: number): number {
  let [lo, hi] = [0, cuts.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cuts[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Sends a line up at every x and y, and says each stretch of it that is inside the surface. */
export function throughLines(soup: ArrayLike<number>, xs: Float64Array, ys: Float64Array, inside: (ix: number, iy: number, from: number, to: number) => void) {
  const line: number[] = [];
  const height: number[] = [];
  const way: number[] = [];
  for (let t = 0; t + 8 < soup.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [soup[t], soup[t + 1], soup[t + 2], soup[t + 3], soup[t + 4], soup[t + 5], soup[t + 6], soup[t + 7], soup[t + 8]];
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(det) < 1e-12) continue;
    const y1 = after(ys, Math.max(ay, by, cy));
    const x0 = after(xs, Math.min(ax, bx, cx));
    const x1 = after(xs, Math.max(ax, bx, cx));
    for (let iy = after(ys, Math.min(ay, by, cy)); iy < y1; iy++) for (let ix = x0; ix < x1; ix++) {
      const [px, py] = [xs[ix] - ax, ys[iy] - ay];
      const u = (px * (cy - ay) - py * (cx - ax)) / det;
      const v = ((bx - ax) * py - (by - ay) * px) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      line.push(ix + xs.length * iy);
      height.push(az + u * (bz - az) + v * (cz - az));
      way.push(det > 0 ? 1 : -1);
    }
  }
  const order = Uint32Array.from(line.keys()).sort((a, b) => line[a] - line[b] || height[a] - height[b]);
  for (let i = 0; i < order.length; ) {
    const at = line[order[i]];
    let wound = 0;
    let from = 0;
    for (; i < order.length && line[order[i]] === at; i++) {
      const was = wound;
      wound += way[order[i]];
      if (!was && wound) from = height[order[i]];
      else if (was && !wound) inside(at % xs.length, Math.floor(at / xs.length), from, height[order[i]]);
    }
  }
}
