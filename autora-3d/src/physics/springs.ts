/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Matter } from './matter';
import type { Blocks } from './blocks';
import { elementOf, type Element } from './element';
import type { V3 } from './solid';

/** Gives other things a turn between two steps of long work; throws when the work is no longer wanted. */
export type Pause = () => Promise<void> | void;

/** The blocks joined at their corners: where the corners are, and how far each goes when they are pushed. Newtons and mm. */
export class Springs {
  readonly count: number;
  /** x, y, z of every corner. */
  readonly at: Float64Array;
  /** The eight corners of each block. */
  readonly corners: Int32Array;
  readonly element: Element[] = [];
  /** How stiff each block is, MPa, as full as it is. */
  readonly stiff: Float64Array;
  private point: Int32Array;
  private grid: [number, number];
  /** 1 where a corner is held from moving along x, y or z. */
  readonly held: Uint8Array;
  /** The lightest of holds on what only rests, so that it has a place to be. */
  private soft: Float64Array;
  private inverse!: Float64Array;
  private coarse: Coarse | null = null;
  private own: Float64Array | null = null;
  /** Every corner's springs to the corners round it: whose they are (`to`, from `from[p]` on) and 3 × 3 numbers for each. */
  private from!: Int32Array;
  private to!: Int32Array;
  private between!: Float64Array;

  constructor(readonly blocks: Blocks, readonly matters: Matter[]) {
    const { cuts, size: [nx, ny], cell } = blocks;
    const [px, py] = [nx + 1, ny + 1];
    this.grid = [px, py];
    this.point = new Int32Array(px * py * cuts[2].length).fill(-1);
    this.corners = new Int32Array(cell.length * 8);
    this.stiff = new Float64Array(cell.length);
    const at: number[] = [];
    for (let e = 0; e < cell.length; e++) {
      const [x, y, z] = this.place(e);
      for (let c = 0; c < 8; c++) {
        const [cx, cy, cz] = [x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)];
        const i = cx + px * (cy + py * cz);
        if (this.point[i] < 0) {
          this.point[i] = at.length / 3;
          at.push(cuts[0][cx], cuts[1][cy], cuts[2][cz]);
        }
        this.corners[e * 8 + c] = this.point[i];
      }
      const m = matters[blocks.matter[e]];
      this.stiff[e] = m.stiff * blocks.full[e];
      this.element.push(elementOf(cuts[0][x + 1] - cuts[0][x], cuts[1][y + 1] - cuts[1][y], cuts[2][z + 1] - cuts[2][z], m.narrows));
    }
    this.at = Float64Array.from(at);
    this.count = at.length / 3;
    this.held = new Uint8Array(this.count * 3);
    this.soft = new Float64Array(this.count * 3);
  }

  /** Which block along x, y and z a filled one is. */
  place(e: number): V3 {
    const { cell, size: [nx, ny] } = this.blocks;
    return [cell[e] % nx, Math.floor(cell[e] / nx) % ny, Math.floor(cell[e] / (nx * ny))];
  }

  /** The corner at a crossing of the cuts; -1 where there is nothing. */
  cornerAt(x: number, y: number, z: number): number {
    return this.point[x + this.grid[0] * (y + this.grid[1] * z)];
  }

  /**
   * Ready to be pushed: call once everything that is held is held. `resting` corners are free to slide. `afresh` works the whole
   * thing out again; without it a few more or fewer held corners are taken in at little cost.
   */
  settle(resting: Iterable<number>, afresh = true) {
    const n = this.count * 3;
    if (!this.own) {
      this.join();
      this.own = new Float64Array(this.count * 9);
      for (let p = 0; p < this.count; p++) for (let i = this.from[p]; i < this.from[p + 1]; i++) if (this.to[i] === p) this.own.set(this.between.subarray(i * 9, i * 9 + 9), p * 9);
    }
    const own = this.own.slice();
    this.soft.fill(0);
    let mean = 0;
    for (let p = 0; p < this.count; p++) mean += (own[p * 9] + own[p * 9 + 4] + own[p * 9 + 8]) / n;
    for (const p of resting) for (let k = 0; k < 3; k++) if (!this.held[p * 3 + k]) {
      this.soft[p * 3 + k] = mean * 1e-6;
      own[p * 9 + k * 4] += mean * 1e-6;
    }
    this.inverse = new Float64Array(this.count * 9);
    for (let p = 0; p < this.count; p++) {
      const m = own.slice(p * 9, p * 9 + 9);
      for (let k = 0; k < 3; k++) if (this.held[p * 3 + k]) for (let j = 0; j < 3; j++) m[k * 3 + j] = m[j * 3 + k] = 0;
      for (let k = 0; k < 3; k++) if (this.held[p * 3 + k]) m[k * 4] = 1;
      const [a, b, c, d, e, f, g, h, i] = m;
      const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      this.inverse.set([e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det), p * 9);
    }
    if (afresh || !this.coarse) this.coarse = new Coarse(this, this.soft);
  }

  /** Adds up the springs of the blocks that share a corner: a third of the work, each time they are pushed, of asking every block. */
  private join() {
    const { corners, element, stiff, count } = this;
    const round: number[][] = Array.from({ length: count }, () => []);
    for (let e = 0; e < corners.length; e += 8) for (let a = 0; a < 8; a++) {
      const list = round[corners[e + a]];
      for (let b = 0; b < 8; b++) if (!list.includes(corners[e + b])) list.push(corners[e + b]);
    }
    this.from = new Int32Array(count + 1);
    round.forEach((list, p) => { list.sort((a, b) => a - b); this.from[p + 1] = this.from[p] + list.length; });
    this.to = Int32Array.from(round.flat());
    this.between = new Float64Array(this.to.length * 9);
    for (let e = 0; e < element.length; e++) for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
      const p = corners[e * 8 + a];
      const o = (this.from[p] + round[p].indexOf(corners[e * 8 + b])) * 9;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) this.between[o + i * 3 + j] += stiff[e] * element[e].k[(a * 3 + i) * 24 + b * 3 + j];
    }
  }

  /** What the springs push back with when the corners are moved by u. */
  push(u: Float64Array, out: Float64Array) {
    const { from, to, between: k, soft, count } = this;
    for (let p = 0, o = 0; p < count; p++) {
      let [x, y, z] = [0, 0, 0];
      for (let i = from[p]; i < from[p + 1]; i++, o += 9) {
        const q = to[i] * 3;
        const a = u[q];
        const b = u[q + 1];
        const c = u[q + 2];
        x += k[o] * a + k[o + 1] * b + k[o + 2] * c;
        y += k[o + 3] * a + k[o + 4] * b + k[o + 5] * c;
        z += k[o + 6] * a + k[o + 7] * b + k[o + 8] * c;
      }
      const q = p * 3;
      out[q] = x + soft[q] * u[q];
      out[q + 1] = y + soft[q + 1] * u[q + 1];
      out[q + 2] = z + soft[q + 2] * u[q + 2];
    }
  }

  /**
   * How far every corner goes under these forces: conjugate gradients, with the big slow moves solved for directly. It is done
   * when what the last rounds added (as work done, which is what a bend is) is this small a part of the whole: how far the
   * forces are from balancing says little about a long thin thing. `from` is a guess to start at.
   */
  async moves(force: Float64Array, pause: Pause, tolerance = 1e-3, from?: Float64Array): Promise<{ u: Float64Array; rounds: number; done: boolean }> {
    const n = this.count * 3;
    const u = new Float64Array(n);
    const r = Float64Array.from(force, (f, i) => (this.held[i] ? 0 : f));
    const z = new Float64Array(n);
    const q = new Float64Array(n);
    if (!(dot(r, r) > 0)) return { u, rounds: 0, done: true };
    if (from) {
      for (let i = 0; i < n; i++) u[i] = this.held[i] ? 0 : from[i];
      this.push(u, q);
      for (let i = 0; i < n; i++) r[i] = this.held[i] ? 0 : r[i] - q[i];
    }
    this.guess(r, z);
    const p = z.slice();
    let rz = dot(r, z);
    if (!(rz > 0)) return { u, rounds: 0, done: true };
    const added: number[] = [];
    let total = from ? Math.abs(dot(force, u)) : 0;
    for (let round = 1; round <= MOST_ROUNDS; round++) {
      this.push(p, q);
      for (let i = 0; i < n; i++) if (this.held[i]) q[i] = 0;
      const a = rz / dot(p, q);
      for (let i = 0; i < n; i++) { u[i] += a * p[i]; r[i] -= a * q[i]; }
      added.push(a * rz);
      total += a * rz;
      if (added.length > LOOK_BACK) {
        added.shift();
        if (added.reduce((x, y) => x + y, 0) < total * tolerance * tolerance) return { u, rounds: round, done: true };
      }
      this.guess(r, z);
      const next = dot(r, z);
      if (!(next > 0)) return { u, rounds: round, done: true };
      const b = next / rz;
      rz = next;
      for (let i = 0; i < n; i++) p[i] = z[i] + b * p[i];
      await pause();
    }
    return { u, rounds: MOST_ROUNDS, done: false };
  }

  private guess(r: Float64Array, z: Float64Array) {
    const m = this.inverse;
    for (let p = 0, i = 0, o = 0; p < this.count; p++, i += 3, o += 9) {
      const [a, b, c] = [r[i], r[i + 1], r[i + 2]];
      z[i] = m[o] * a + m[o + 1] * b + m[o + 2] * c;
      z[i + 1] = m[o + 3] * a + m[o + 4] * b + m[o + 5] * c;
      z[i + 2] = m[o + 6] * a + m[o + 7] * b + m[o + 8] * c;
    }
    this.coarse!.add(r, z);
    for (let i = 0; i < z.length; i++) if (this.held[i]) z[i] = 0;
  }
}

const MOST_ROUNDS = 1500;
const LOOK_BACK = 8;

const dot = (a: Float64Array, b: Float64Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Lumps of neighbouring corners moving and turning as one: few enough to solve outright, and what plain rounds are slowest at. */
class Coarse {
  private lump: Int32Array;
  private arm: Float64Array;
  private n: number;
  private low: Float64Array;
  private x: Float64Array;

  constructor(private s: Springs, soft: Float64Array) {
    const { at, count, corners } = s;
    const lo = [0, 1, 2].map((k) => s.blocks.cuts[k][0]);
    const span = [0, 1, 2].map((k) => s.blocks.cuts[k][s.blocks.size[k]] - lo[k]);
    // Lumps as big as leaves some 150 of them, each all in one piece.
    let side = Math.cbrt((span[0] * span[1] * span[2]) / 100);
    let lumps = 0;
    this.lump = new Int32Array(count);
    for (let go = 0; go < 12; go++) {
      const n = span.map((v) => Math.max(1, Math.round(v / side)));
      const box = (p: number) => { const [x, y, z] = [0, 1, 2].map((k) => Math.min(n[k] - 1, Math.floor(((at[p * 3 + k] - lo[k]) / span[k]) * n[k]))); return x + n[0] * (y + n[1] * z); };
      const boxes = Int32Array.from({ length: count }, (_, p) => box(p));
      const parent = Int32Array.from({ length: count }, (_, p) => p);
      const find = (p: number): number => { while (parent[p] !== p) p = parent[p] = parent[parent[p]]; return p; };
      for (let e = 0; e < corners.length; e += 8) for (let i = 1; i < 8; i++) for (let j = 0; j < i; j++) if (boxes[corners[e + i]] === boxes[corners[e + j]]) parent[find(corners[e + i])] = find(corners[e + j]);
      const number = new Map<number, number>();
      for (let p = 0; p < count; p++) {
        const root = find(p);
        if (!number.has(root)) number.set(root, number.size);
        this.lump[p] = number.get(root)!;
      }
      lumps = number.size;
      if (lumps > 190) side *= 1.2;
      else if (lumps < 90 && go < 6 && count > 3000) side /= 1.25;
      else break;
    }
    const middle = new Float64Array(lumps * 4);
    for (let p = 0; p < count; p++) { const l = this.lump[p] * 4; for (let k = 0; k < 3; k++) middle[l + k] += at[p * 3 + k]; middle[l + 3]++; }
    this.arm = new Float64Array(count * 3);
    for (let p = 0; p < count; p++) { const l = this.lump[p] * 4; for (let k = 0; k < 3; k++) this.arm[p * 3 + k] = (at[p * 3 + k] - middle[l + k] / middle[l + 3]) / side; }
    const n = (this.n = lumps * 6);
    const A = new Float64Array(n * n);
    const P = new Float64Array(24 * 6);
    const KP = new Float64Array(24 * 6);
    for (let e = 0; e < s.element.length; e++) {
      const k = s.element[e].k;
      for (let c = 0; c < 8; c++) this.rows(corners[e * 8 + c], P, c * 18);
      const ls = Array.from({ length: 8 }, (_, c) => this.lump[corners[e * 8 + c]]);
      for (const l of new Set(ls)) {
        KP.fill(0);
        for (let i = 0; i < 24; i++) for (let c = 0; c < 8; c++) if (ls[c] === l) for (let d = 0; d < 3; d++) { const v = k[i * 24 + c * 3 + d] * s.stiff[e]; for (let m = 0; m < 6; m++) KP[i * 6 + m] += v * P[(c * 3 + d) * 6 + m]; }
        for (let c = 0; c < 8; c++) for (let d = 0; d < 3; d++) for (let a = 0; a < 6; a++) { const v = P[(c * 3 + d) * 6 + a]; if (v) for (let m = 0; m < 6; m++) A[(ls[c] * 6 + a) * n + l * 6 + m] += v * KP[(c * 3 + d) * 6 + m]; }
      }
    }
    for (let p = 0; p < count; p++) for (let d = 0; d < 3; d++) if (soft[p * 3 + d]) {
      this.rows(p, P, 0);
      const l = this.lump[p] * 6;
      for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) A[(l + a) * n + l + b] += soft[p * 3 + d] * P[d * 6 + a] * P[d * 6 + b];
    }
    // Cholesky; a move that is no move (a lump in a line, one held all over) is left out.
    for (let j = 0; j < n; j++) {
      const was = A[j * n + j];
      let d = was;
      for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
      const good = d > was * 1e-9 && was > 0;
      const root = good ? Math.sqrt(d) : 0;
      A[j * n + j] = root;
      for (let i = j + 1; i < n; i++) {
        let v = A[i * n + j];
        if (good) for (let k = 0; k < j; k++) v -= A[i * n + k] * A[j * n + k];
        A[i * n + j] = good ? v / root : 0;
      }
    }
    this.low = A;
    this.x = new Float64Array(n);
  }

  /** How a corner's x, y and z follow its lump's three moves and three turns. */
  private rows(p: number, out: Float64Array, o: number) {
    const [x, y, z] = [this.arm[p * 3], this.arm[p * 3 + 1], this.arm[p * 3 + 2]];
    const h = this.s.held;
    const v = [1, 0, 0, 0, z, -y, 0, 1, 0, -z, 0, x, 0, 0, 1, y, -x, 0];
    for (let i = 0; i < 18; i++) out[o + i] = h[p * 3 + Math.floor(i / 6)] ? 0 : v[i];
  }

  add(r: Float64Array, z: Float64Array) {
    const { n, x, low, arm, lump } = this;
    const h = this.s.held;
    x.fill(0);
    for (let p = 0, i = 0; p < lump.length; p++, i += 3) {
      const l = lump[p] * 6;
      const [a, b, c] = [h[i] ? 0 : r[i], h[i + 1] ? 0 : r[i + 1], h[i + 2] ? 0 : r[i + 2]];
      const [ax, ay, az] = [arm[i], arm[i + 1], arm[i + 2]];
      x[l] += a; x[l + 1] += b; x[l + 2] += c;
      x[l + 3] += ay * c - az * b; x[l + 4] += az * a - ax * c; x[l + 5] += ax * b - ay * a;
    }
    for (let i = 0; i < n; i++) { let v = x[i]; for (let k = 0; k < i; k++) v -= low[i * n + k] * x[k]; x[i] = low[i * n + i] ? v / low[i * n + i] : 0; }
    for (let i = n - 1; i >= 0; i--) { const v = (x[i] = low[i * n + i] ? x[i] / low[i * n + i] : 0); if (v) for (let k = 0; k < i; k++) x[k] -= low[i * n + k] * v; }
    for (let p = 0, i = 0; p < lump.length; p++, i += 3) {
      const l = lump[p] * 6;
      const [ax, ay, az] = [arm[i], arm[i + 1], arm[i + 2]];
      z[i] += x[l] + x[l + 4] * az - x[l + 5] * ay;
      z[i + 1] += x[l + 1] - x[l + 3] * az + x[l + 5] * ax;
      z[i + 2] += x[l + 2] + x[l + 3] * ay - x[l + 4] * ax;
    }
  }
}
