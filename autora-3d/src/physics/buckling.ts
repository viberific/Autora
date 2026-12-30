/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Springs, Pause } from './springs';

/**
 * When something long or thin bows sideways and folds, which it can do long before the stuff it is made of gives way. What it is
 * squeezed by takes away from how stiff it is sideways; it folds at the load where nothing of that is left (linear buckling: the
 * least load at which the springs, less what the squeeze takes, no longer push back against some bowed shape).
 */

/** What the stress in a set of moves takes from (or, where it pulls, adds to) the stiffness, for each block: 8 × 8, the same along x, y and z. */
class Squeeze {
  private take: Float64Array;

  constructor(private s: Springs, u: Float64Array) {
    const { element, corners, blocks: { cuts }, stiff } = s;
    this.take = new Float64Array(element.length * 64);
    const g = 1 / Math.sqrt(3);
    // How each corner counts (and which way it slopes) at the eight points a block is summed over: the same for every block.
    const points = Array.from({ length: 8 }, (_, q) => {
      const p = [0, 1, 2].map((k) => ((q >> k) & 1 ? g : -g));
      return Array.from({ length: 8 }, (_c, c) => {
        const way = [0, 1, 2].map((k) => ((c >> k) & 1 ? 1 : -1));
        const w = way.map((v, k) => 1 + v * p[k]);
        return { share: (w[0] * w[1] * w[2]) / 8, slope: [(way[0] * w[1] * w[2]) / 4, (way[1] * w[0] * w[2]) / 4, (way[2] * w[0] * w[1]) / 4] };
      });
    });
    const v = new Float64Array(24);
    const at = new Float64Array(48);
    for (let e = 0; e < element.length; e++) {
      const table = element[e].s;
      for (let c = 0; c < 8; c++) for (let k = 0; k < 3; k++) v[c * 3 + k] = u[corners[e * 8 + c] * 3 + k];
      for (let r = 0; r < 48; r++) { let sum = 0; for (let j = 0; j < 24; j++) sum += table[r * 24 + j] * v[j]; at[r] = sum * stiff[e]; }
      const size = s.place(e).map((i, k) => cuts[k][i + 1] - cuts[k][i]);
      const part = (size[0] * size[1] * size[2]) / 8;
      for (const point of points) {
        const [xx, yy, zz, xy, yz, zx] = [0, 1, 2, 3, 4, 5].map((r) => point.reduce((sum, c, n) => sum + c.share * at[n * 6 + r], 0));
        const d = point.map((c) => c.slope.map((x, k) => x / size[k]));
        for (let a = 0; a < 8; a++) {
          const [x, y, z] = d[a];
          const pull = [xx * x + xy * y + zx * z, xy * x + yy * y + yz * z, zx * x + yz * y + zz * z];
          for (let b = 0; b < 8; b++) this.take[e * 64 + a * 8 + b] -= (pull[0] * d[b][0] + pull[1] * d[b][1] + pull[2] * d[b][2]) * part;
        }
      }
    }
  }

  on(u: Float64Array): Float64Array {
    const { corners, held } = this.s;
    const out = new Float64Array(u.length);
    for (let e = 0; e * 8 < corners.length; e++) for (let a = 0; a < 8; a++) {
      const p = corners[e * 8 + a] * 3;
      for (let b = 0; b < 8; b++) {
        const t = this.take[e * 64 + a * 8 + b];
        const q = corners[e * 8 + b] * 3;
        out[p] += t * u[q];
        out[p + 1] += t * u[q + 1];
        out[p + 2] += t * u[q + 2];
      }
    }
    for (let i = 0; i < out.length; i++) if (held[i]) out[i] = 0;
    return out;
  }
}

const dot = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const MOST_TRIES = 14;

/**
 * How many times over the squeeze that comes with the moves `u` it takes to fold it; Infinity when that is past `enough` times, which
 * is as far as anyone needs to know. The springs must be settled as they were when `u` was found.
 */
export async function foldsAt(springs: Springs, u: Float64Array, enough: number, pause: Pause): Promise<number> {
  const squeeze = new Squeeze(springs, u);
  const n = u.length;
  // Any uneven push will do to start from: a perfectly even one could miss the way it folds. The same each time, so the answer is too.
  let seed = 1;
  let next: Float64Array = Float64Array.from({ length: n }, (_, i) => (springs.held[i] ? 0 : (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.3));
  const shapes: { v: Float64Array; kv: Float64Array; sv: Float64Array }[] = [];
  const table: number[][] = [];
  let most = 0;
  for (let round = 0; round < MOST_TRIES; round++) {
    const v = (await springs.moves(next, pause, 0.03)).u;
    for (let twice = 0; twice < 2; twice++) for (const s of shapes) { const c = dot(v, s.kv); for (let i = 0; i < n; i++) v[i] -= c * s.v[i]; }
    const kv = new Float64Array(n);
    springs.push(v, kv);
    for (let i = 0; i < n; i++) if (springs.held[i]) kv[i] = 0;
    const size = Math.sqrt(dot(v, kv));
    if (!(size > 0)) break;
    for (let i = 0; i < n; i++) { v[i] /= size; kv[i] /= size; }
    const sv = squeeze.on(v);
    shapes.push({ v, kv, sv });
    table.push([]);
    shapes.forEach((s, i) => { table[round][i] = table[i][round] = dot(s.v, sv); });
    const was = most;
    most = highest(table);
    next = sv;
    if (round >= 3 && most > 0 && most - was < most * 0.01) break;
    // Nowhere near: more rounds would only bring it down a little.
    if (round >= 2 && most * enough * 10 < 1) break;
    await pause();
  }
  return most * enough > 1 ? 1 / most : Infinity;
}

/** The highest eigenvalue of a small symmetric table (Jacobi's rotations). */
function highest(table: number[][]): number {
  const a = table.map((row) => [...row]);
  const n = a.length;
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      off = Math.max(off, Math.abs(a[p][q]));
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const half = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(half || 1) / (Math.abs(half) + Math.hypot(half, 1));
      const c = 1 / Math.hypot(t, 1);
      const s = t * c;
      for (let k = 0; k < n; k++) { const [x, y] = [a[k][p], a[k][q]]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const [x, y] = [a[p][k], a[q][k]]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    }
    if (off < 1e-14 * Math.max(...a.map((row, i) => Math.abs(row[i])))) break;
  }
  return Math.max(...a.map((row, i) => row[i]));
}
