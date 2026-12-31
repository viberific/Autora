/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';
import { cutUp, type Blocks } from './blocks';
import { matterOf, ROOM_C, strengthLeft, type Matter } from './matter';
import { solidOf, type Solid, type V3 } from './solid';

/**
 * How hot the parts get: heat goes in where something makes it, through the parts by how well each conducts, from one part to
 * the next where they touch, and off the outside into the air and by radiation. The real shapes, cut into small blocks as the
 * strength test cuts them; settled, or after so many seconds. Watts, °C, mm.
 */
export const COOLING: Record<NonNullable<NonNullable<Body3D['physical']>['cooling']>, { label: string; hint: string; film: number }> = {
  still: { label: 'Still air', hint: 'It rises off the hot part by itself', film: 0 },
  breeze: { label: 'A small fan', hint: 'About 3 m/s of air', film: 25 },
  wind: { label: 'Wind or a big fan', hint: 'About 15 m/s: an engine in the airstream', film: 80 },
  water: { label: 'Water', hint: 'Flowing past it', film: 1500 },
  wrapped: { label: 'Wrapped up', hint: 'Lagged: next to nothing gets off', film: 1 },
};

/** Two parts pressed together let heat through as well as this, W/m²·K (dry metal, not polished, not greased). */
const CONTACT = 8000;
/** Air standing in a gap, W/m·K. */
const AIR_K = 0.027;
const SIGMA = 5.670e-8;
const KELVIN = 273.15;
const BLOCKS = 16000;

export interface WarmOptions {
  /** The air round it, °C. */
  ambientC?: number;
  /** Heat from elsewhere: a circuit, a brake, an engine's gas, W by shape. */
  extra?: Map<string, number>;
  /** After this many seconds; settled when absent. */
  after?: number;
  /** What it starts at, °C: the air when absent. */
  fromC?: number;
  blocks?: number;
}

export interface WarmPart {
  id: string;
  name: string;
  matter: Matter;
  /** °C. */
  hottest: number;
  coolest: number;
  mean: number;
  /** W made in it. */
  makes: number;
  /** W off its outside. */
  sheds: number;
  /** How much it has grown along its longest side, mm. */
  grown: number;
  /** The share of its strength left at its hottest. */
  keeps: number;
  says: string | null;
  /** Too small to be worked out by itself: as warm as what is next to it. */
  small?: boolean;
}

/** The temperature all through a shape: an even grid over its box, filled out past its skin so that it can be read anywhere on it. */
export interface WarmField { lo: V3; step: V3; size: V3; values: Float32Array }

export interface Warm {
  parts: WarmPart[];
  fields: Map<string, WarmField>;
  coolest: number;
  hottest: number;
  ambientC: number;
  /** W in, and W out through the air; the same once it has settled. */
  makes: number;
  sheds: number;
  /** Seconds, or null when settled. */
  after: number | null;
  /** Seconds until it is two thirds of the way there. */
  pace: number;
}

export class WarmError extends Error {}

/** How well a surface radiates: bare metal hardly does, most else nearly as well as black. */
const shines = (b: Body3D, m: Matter) => (m.family !== 'metal' ? 0.9 : b.materialType === 'made' && !b.surface ? (/iron|cast/.test(m.id) ? 0.6 : 0.2) : 0.85);

const areaOf = (soup: ArrayLike<number>) => {
  let sum = 0;
  for (let t = 0; t + 8 < soup.length; t += 9) {
    const [ux, uy, uz, vx, vy, vz] = [soup[t + 3] - soup[t], soup[t + 4] - soup[t + 1], soup[t + 5] - soup[t + 2], soup[t + 6] - soup[t], soup[t + 7] - soup[t + 1], soup[t + 8] - soup[t + 2]];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
};

/** Whether anything here is warmer or colder than the air at all. */
export const heated = (bodies: Body3D[], extra?: Map<string, number>) => bodies.some((b) => b.visible && ((b.physical?.heat ?? 0) !== 0 || b.physical?.heldC !== undefined || (extra?.get(b.id) ?? 0) !== 0));

/** Works it out a little at a time: each step gives how much is done, 0 to 1. */
export function* warmSteps(all: Body3D[], o: WarmOptions = {}): Generator<number, Warm> {
  const air = o.ambientC ?? ROOM_C;
  const lumps = all.filter((b) => b.visible).flatMap((body) => { const solid = solidOf(body); return solid && solid.volume > 0 ? [{ body, solid, matter: matterOf(body) }] : []; });
  if (!lumps.length) throw new WarmError('There is nothing visible to warm.');
  const makes = lumps.map(({ body }) => (body.physical?.heat ?? 0) + (o.extra?.get(body.id) ?? 0));
  const blocks: Blocks = cutUp(lumps, o.blocks ?? BLOCKS);
  yield 0.2;
  const { cuts, size: [nx, ny, nz], cell, full, matter: of } = blocks;
  const n = cell.length;
  if (!n) throw new WarmError('The shapes are too thin to work out.');
  const where = new Int32Array(nx * ny * nz).fill(-1);
  cell.forEach((c, i) => (where[c] = i));
  const wide = cuts.map((c) => Float64Array.from({ length: c.length - 1 }, (_, i) => (c[i + 1] - c[i]) * 1e-3));
  const place = (c: number): V3 => [c % nx, Math.floor(c / nx) % ny, Math.floor(c / (nx * ny))];
  // A liquid carries heat round by itself far better than it conducts.
  const k = lumps.map(({ matter: m }) => (m.conducts ?? 1) * ((m.family as string) === 'liquid' ? 20 : 1));
  const heatOf = lumps.map(({ matter: m }) => m.density * (m.heats ?? 900));

  // ---- What is next to what ---------------------------------------------------------------------------------------------
  const [ia, ib, g]: [number[], number[], number[]] = [[], [], []];
  const [skin, store] = [new Float64Array(n), new Float64Array(n)];
  const stride = [1, nx, nx * ny];
  const outer = new Float64Array(lumps.length);
  const count = new Int32Array(lumps.length);
  for (let i = 0; i < n; i++) {
    const at = place(cell[i]);
    const w = [wide[0][at[0]], wide[1][at[1]], wide[2][at[2]]];
    const a = of[i];
    count[a]++;
    store[i] = heatOf[a] * w[0] * w[1] * w[2] * full[i];
    for (let d = 0; d < 3; d++) {
      const face = w[(d + 1) % 3] * w[(d + 2) % 3];
      for (const s of [-1, 1]) {
        const inside = at[d] + s >= 0 && at[d] + s < [nx, ny, nz][d];
        const j = inside ? where[cell[i] + s * stride[d]] : -1;
        if (j < 0) { skin[i] += face; outer[a] += face; continue; }
        if (s < 0) continue;
        const b = of[j];
        const next = wide[d][at[d] + 1];
        let resists = w[d] / 2 / (k[a] * full[i]) + next / 2 / (k[b] * full[j]);
        if (a !== b) resists += 1 / CONTACT + ((1 - full[i]) * w[d] + (1 - full[j]) * next) / 2 / AIR_K;
        ia.push(i); ib.push(j); g.push(face / resists);
      }
    }
  }
  // Blocks have steps where the shape has a slope: their skin is brought to the size of the real one, less what touches another part.
  const real = lumps.map((l) => areaOf(l.solid.soup) * 1e-6);
  const own = new Float64Array(lumps.length);
  for (let e = 0; e < ia.length; e++) if (of[ia[e]] !== of[ib[e]]) {
    const [p, q] = [place(cell[ia[e]]), place(cell[ib[e]])];
    const d = [0, 1, 2].findIndex((c) => p[c] !== q[c]);
    const face = wide[(d + 1) % 3][p[(d + 1) % 3]] * wide[(d + 2) % 3][p[(d + 2) % 3]];
    own[of[ia[e]]] += face; own[of[ib[e]]] += face;
  }
  const fits = lumps.map((_, l) => Math.min(1.15, Math.max(0.4, real[l] / Math.max(1e-12, outer[l] + own[l]))));
  for (let i = 0; i < n; i++) skin[i] *= fits[of[i]];
  yield 0.25;

  // ---- What is made, what is held --------------------------------------------------------------------------------------
  const near = lumps.map((l, i) => (count[i] ? -1 : nearest(blocks, l.solid.centre)));
  const makesIn = new Float64Array(n);
  const room = new Float64Array(lumps.length);
  for (let i = 0; i < n; i++) room[of[i]] += store[i];
  for (let i = 0; i < n; i++) makesIn[i] = (makes[of[i]] * store[i]) / (room[of[i]] || 1);
  near.forEach((c, i) => { if (c >= 0) makesIn[c] += makes[i]; });
  const heldAt = lumps.map(({ body }) => body.physical?.heldC);
  const hold = new Float64Array(n);
  let stiffest = 0;
  for (const v of g) stiffest = Math.max(stiffest, v);
  for (let i = 0; i < n; i++) if (heldAt[of[i]] !== undefined) hold[i] = Math.max(1, stiffest) * 1e4;

  // ---- Solving ------------------------------------------------------------------------------------------------------------
  const film = new Float64Array(n);
  const tall = lumps.map((l) => Math.max(0.005, (l.solid.box.max[2] - l.solid.box.min[2]) * 1e-3));
  const gives = lumps.map(({ body, matter }) => shines(body, matter));
  const films = lumps.map(({ body }) => COOLING[body.physical?.cooling ?? 'still'] ?? COOLING.still);
  const T = new Float64Array(n).fill(o.fromC ?? air);
  const refilm = () => {
    for (let i = 0; i < n; i++) {
      if (!skin[i]) continue;
      const l = of[i];
      const over = Math.min(3000, Math.abs(T[i] - air));
      // Air rising off a wall by itself (h goes with the fourth root), or blown past; then what it radiates.
      const h = films[l].film || Math.max(2, 1.4 * Math.pow(over / tall[l], 0.25));
      const [a, b] = [Math.min(3000, T[i]) + KELVIN, air + KELVIN];
      film[i] = skin[i] * (h + (films[l] === COOLING.wrapped || films[l] === COOLING.water ? 0 : gives[l] * SIGMA * (a * a + b * b) * (a + b)));
    }
  };
  const diag = new Float64Array(n);
  const [r, z, p, q] = [0, 1, 2, 3].map(() => new Float64Array(n));
  // Beside each block alone, all of a part goes up or down together: that is what takes long otherwise.
  const live = [...new Set(of)];
  const seat = new Int32Array(lumps.length).fill(-1);
  live.forEach((l, i) => (seat[l] = i));
  const m = live.length;
  const both = m <= 160;
  const small = new Float64Array(both ? m * m : 0);
  const [sr, sz] = [new Float64Array(m), new Float64Array(m)];
  const prepare = (keep: number) => {
    for (let i = 0; i < n; i++) diag[i] = film[i] + hold[i] + store[i] * keep;
    if (both) { small.fill(0); for (let i = 0; i < n; i++) { const s = seat[of[i]]; small[s * m + s] += diag[i]; } }
    for (let e = 0; e < g.length; e++) {
      diag[ia[e]] += g[e]; diag[ib[e]] += g[e];
      const [a, b] = [seat[of[ia[e]]], seat[of[ib[e]]]];
      if (both && a !== b) { small[a * m + a] += g[e]; small[b * m + b] += g[e]; small[a * m + b] -= g[e]; small[b * m + a] -= g[e]; }
    }
    if (both) for (let j = 0; j < m; j++) {
      for (let c = 0; c < j; c++) small[j * m + j] -= small[j * m + c] ** 2;
      small[j * m + j] = Math.sqrt(Math.max(1e-30, small[j * m + j]));
      for (let i = j + 1; i < m; i++) { for (let c = 0; c < j; c++) small[i * m + j] -= small[i * m + c] * small[j * m + c]; small[i * m + j] /= small[j * m + j]; }
    }
  };
  const ease = () => {
    for (let i = 0; i < n; i++) z[i] = r[i] / diag[i];
    if (!both) return;
    sr.fill(0);
    for (let i = 0; i < n; i++) sr[seat[of[i]]] += r[i];
    for (let i = 0; i < m; i++) { let s = sr[i]; for (let c = 0; c < i; c++) s -= small[i * m + c] * sz[c]; sz[i] = s / small[i * m + i]; }
    for (let i = m - 1; i >= 0; i--) { let s = sz[i]; for (let c = i + 1; c < m; c++) s -= small[c * m + i] * sz[c]; sz[i] = s / small[i * m + i]; }
    for (let i = 0; i < n; i++) z[i] += sz[seat[of[i]]];
  };
  const times = (x: Float64Array, y: Float64Array) => {
    for (let i = 0; i < n; i++) y[i] = diag[i] * x[i];
    for (let e = 0; e < g.length; e++) { const [a, b] = [ia[e], ib[e]]; y[a] -= g[e] * x[b]; y[b] -= g[e] * x[a]; }
  };
  const dot = (x: Float64Array, y: Float64Array) => { let s = 0; for (let i = 0; i < n; i++) s += x[i] * y[i]; return s; };
  /** One balance of heat; `keep` is 1 over the time step (0: settled). */
  const solve = (keep: number, from: Float64Array | null, near: number) => {
    prepare(keep);
    times(T, q);
    let size = 0;
    for (let i = 0; i < n; i++) {
      const b = makesIn[i] + film[i] * air + hold[i] * (heldAt[of[i]] ?? 0) + (from ? store[i] * keep * from[i] : 0);
      r[i] = b - q[i];
      size += (b * b) / diag[i];
    }
    ease();
    p.set(z);
    let rz = dot(r, z);
    for (let go = 0; go < 1500 && rz > near * near * size; go++) {
      times(p, q);
      const a = rz / dot(p, q);
      for (let i = 0; i < n; i++) { T[i] += a * p[i]; r[i] -= a * q[i]; }
      ease();
      const was = rz;
      rz = dot(r, z);
      const b = rz / was;
      for (let i = 0; i < n; i++) p[i] = z[i] + b * p[i];
    }
  };
  if (o.after === undefined) {
    for (let go = 0; go < 14; go++) {
      const was = T.slice();
      refilm();
      solve(0, null, 1e-6);
      yield 0.3 + 0.05 * go;
      let moved = 0;
      let far = 1;
      for (let i = 0; i < n; i++) { moved = Math.max(moved, Math.abs(T[i] - was[i])); far = Math.max(far, Math.abs(T[i] - air)); }
      if (go && moved < far * 0.002) break;
      // Going too far the first time and back again is halved.
      if (go > 1) for (let i = 0; i < n; i++) T[i] = (T[i] + was[i]) / 2;
    }
  } else {
    // Short steps at first and longer ones later: most happens at the start.
    const steps = 28;
    const grows = 1.22;
    let dt = (o.after * (grows - 1)) / (grows ** steps - 1);
    for (let s = 0; s < steps && dt > 0; s++, dt *= grows) {
      const was = T.slice();
      refilm();
      solve(1 / dt, was, 1e-5);
      if (s % 4 === 3) yield 0.3 + (0.6 * s) / steps;
    }
  }
  refilm();
  yield 0.92;

  // ---- What came of it ----------------------------------------------------------------------------------------------------
  const sheds = new Float64Array(lumps.length);
  const [hot, cool, sum] = [new Float64Array(lumps.length).fill(-Infinity), new Float64Array(lumps.length).fill(Infinity), new Float64Array(lumps.length)];
  let [away, holdsBack] = [0, 0];
  for (let i = 0; i < n; i++) {
    const l = of[i];
    hot[l] = Math.max(hot[l], T[i]); cool[l] = Math.min(cool[l], T[i]); sum[l] += T[i] * store[i];
    sheds[l] += film[i] * (T[i] - air);
    away += film[i];
    holdsBack += store[i];
  }
  const parts = lumps.map(({ body, solid, matter }, l): WarmPart => {
    const c = near[l];
    const [hottest, coolest, mean] = c >= 0 ? [T[c], T[c], T[c]] : [hot[l], cool[l], sum[l] / (room[l] || 1)];
    const longest = Math.max(...solid.box.max.map((v, d) => v - solid.box.min[d]));
    return { id: body.id, name: body.name, matter, hottest, coolest, mean, makes: makes[l], sheds: sheds[l], grown: (mean - ROOM_C) * matter.expand * 1e-6 * longest, keeps: strengthLeft(matter, hottest), says: takes(matter, hottest), ...(c >= 0 ? { small: true } : {}) };
  });
  const fields = new Map(lumps.map(({ body, solid }, l) => [body.id, near[l] >= 0 ? level(solid, T[near[l]]) : fieldOf(solid, l, blocks, where, T)] as [string, WarmField]));
  return {
    parts, fields, ambientC: air, coolest: Math.min(...parts.map((x) => x.coolest)), hottest: Math.max(...parts.map((x) => x.hottest)),
    makes: makes.reduce((a, b) => a + b, 0), sheds: sheds.reduce((a, b) => a + b, 0), after: o.after ?? null, pace: holdsBack / Math.max(1e-12, away),
  };
}

export function warmth(bodies: Body3D[], o: WarmOptions = {}): Warm {
  const steps = warmSteps(bodies, o);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}

/** What a temperature does to a material, in words; null when it minds nothing of it. */
export function takes(m: Matter, atC: number): string | null {
  const c = Math.round(atC);
  if (m.meltC !== undefined && atC >= m.meltC) return `melts (${m.meltC} °C)`;
  if (atC >= m.softenC) return m.family === 'wood' ? `chars at ${c} °C` : `goes soft (${m.softenC} °C)`;
  if (m.hotC !== undefined && atC > m.hotC) return `too hot for long: it works up to ${m.hotC} °C`;
  return null;
}

/** Reads a field at a point of the model, °C. */
export function readField(f: WarmField, x: number, y: number, z: number): number {
  const [sx, sy, sz] = f.size;
  const c = (v: number, k: number) => Math.max(0, Math.min(f.size[k] - 1.0001, (v - f.lo[k]) / f.step[k]));
  const [u, v, w] = [c(x, 0), c(y, 1), c(z, 2)];
  const [i, j, l] = [Math.floor(u), Math.floor(v), Math.floor(w)];
  const [fu, fv, fw] = [u - i, v - j, w - l];
  const at = (a: number, b: number, d: number) => f.values[Math.min(sx - 1, i + a) + sx * (Math.min(sy - 1, j + b) + sy * Math.min(sz - 1, l + d))];
  const row = (b: number, d: number) => at(0, b, d) * (1 - fu) + at(1, b, d) * fu;
  return (row(0, 0) * (1 - fv) + row(1, 0) * fv) * (1 - fw) + (row(0, 1) * (1 - fv) + row(1, 1) * fv) * fw;
}

function nearest({ cuts, size: [nx, ny], cell }: Blocks, at: V3): number {
  let [best, far] = [0, Infinity];
  cell.forEach((c, i) => {
    const p = [c % nx, Math.floor(c / nx) % ny, Math.floor(c / (nx * ny))];
    const d = p.reduce((s, v, k) => s + ((cuts[k][v] + cuts[k][v + 1]) / 2 - at[k]) ** 2, 0);
    if (d < far) [best, far] = [i, d];
  });
  return best;
}

const level = (s: Solid, t: number): WarmField => ({ lo: s.box.min, step: s.box.max.map((v, k) => Math.max(1e-6, v - s.box.min[k])) as V3, size: [2, 2, 2], values: new Float32Array(8).fill(t) });

/** One part's own temperatures on an even grid, its edges carried outwards. */
function fieldOf(solid: Solid, lump: number, { cuts, size: [nx, ny], matter: of }: Blocks, where: Int32Array, T: Float64Array): WarmField {
  const [lo, hi] = [solid.box.min, solid.box.max];
  const spans = cuts.map((c, k) => { let count = 0; for (let i = 0; i + 1 < c.length; i++) if (c[i + 1] > lo[k] + 1e-6 && c[i] < hi[k] - 1e-6) count++; return count; });
  const size = spans.map((s) => Math.max(2, Math.min(26, s + 1))) as V3;
  const step = size.map((s, k) => Math.max(1e-6, (hi[k] - lo[k]) / (s - 1))) as V3;
  const values = new Float32Array(size[0] * size[1] * size[2]).fill(NaN);
  const slot = cuts.map((c, k) => Int32Array.from({ length: size[k] }, (_, i) => {
    // A touch inside the part's own box, so that its faces read its own blocks.
    const v = lo[k] + (0.02 + 0.96 * (i / (size[k] - 1))) * (hi[k] - lo[k]);
    let a = 0;
    while (a + 2 < c.length && c[a + 1] <= v) a++;
    return a;
  }));
  let missing = 0;
  for (let z = 0, o = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++, o++) {
    const c = where[slot[0][x] + nx * (slot[1][y] + ny * slot[2][z])];
    if (c >= 0 && of[c] === lump) values[o] = T[c]; else missing++;
  }
  if (missing === values.length) { const c = [...of].indexOf(lump); values.fill(c >= 0 ? T[c] : ROOM_C); return { lo, step, size, values }; }
  for (let go = 0; missing && go < 90; go++) {
    const was = values.slice();
    for (let z = 0, o = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++, o++) {
      if (was[o] === was[o]) continue;
      let [s, c] = [0, 0];
      const look = (ok: boolean, at: number) => { if (ok && was[at] === was[at]) { s += was[at]; c++; } };
      look(x > 0, o - 1); look(x + 1 < size[0], o + 1);
      look(y > 0, o - size[0]); look(y + 1 < size[1], o + size[0]);
      look(z > 0, o - size[0] * size[1]); look(z + 1 < size[2], o + size[0] * size[1]);
      if (c) { values[o] = s / c; missing--; }
    }
  }
  return { lo, step, size, values };
}
