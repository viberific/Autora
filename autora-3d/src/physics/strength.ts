/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';
import { after, cutUp, throughLines, type Blocks } from './blocks';
import { matterOf, warmthOf, type Matter } from './matter';
import type { Plan } from './plan';
import { solidOf, type Solid, type V3 } from './solid';
import { Springs, type Pause } from './springs';
import { foldsAt } from './buckling';

/**
 * How strong something is: a load is put on it, and out comes where it is strained, how far it bends and how much it would take
 * before it gives way. What is tested is taken as one glued piece that bends a little and springs back. Newtons and mm; the
 * model's own axes (x right, y away, z up).
 */
export type HeldBy = 'stands' | 'left' | 'right' | 'front' | 'back' | 'top' | 'bottom' | 'joints';
export const HELD_BY: HeldBy[] = ['stands', 'left', 'right', 'front', 'back', 'top', 'bottom', 'joints'];

export interface Load {
  at: V3;
  /** Which way it pushes (a unit vector). */
  way: V3;
  newtons: number;
  /** On a spot, or shared out over the whole flat face the spot is on. */
  over: 'spot' | 'face';
}

export interface Outcome {
  load: Load;
  /** Every force in the test, when there was more than one. */
  loads?: Load[];
  held: HeldBy;
  /** The most that any of it is strained at this load: 1 is where it gives way. */
  worst: number;
  /** Where that is. */
  weakest: V3;
  /** The shape that is weakest, by its place in what was tested. */
  weakestShape: number;
  /** How far the furthest of it goes, mm. */
  bends: number;
  /** Newtons, this way on this spot, before it gives way; Infinity when no load would do it. */
  holds: number;
  /** Newtons before it bows sideways and folds, when it does so before it gives way; null when it does not. */
  buckles: number | null;
  /** Newtons before it tips over or lifts off; null when it is bolted or never would. */
  tips: number | null;
  notes: string[];
}

/** Where a tested thing is joined to what holds it. */
export interface Pin { at: V3; axis: V3; round: boolean }

/**
 * Where the tested parts are held by their joints: on the ground, on something bolted down, or on something that stands (by
 * itself or by its own joints). What only hangs from the tested parts holds nothing.
 */
export function pinsOf(plan: Plan, tested: Set<number>): Pin[] {
  const floor = Math.min(0, ...plan.parts.map((p) => p.box.min[2]));
  const size = Math.max(...plan.parts.flatMap((p) => p.box.max.map((v, k) => v - p.box.min[k])));
  const stands = new Set<number>([-1, ...plan.parts.flatMap((p, i) => (!tested.has(i) && (p.fixed || p.box.min[2] < floor + size * 0.01) ? [i] : []))]);
  for (let more = true; more; ) {
    more = false;
    for (const { a, b } of plan.joints) for (const [x, y] of [[a, b], [b, a]]) if (stands.has(x) && y >= 0 && !tested.has(y) && !stands.has(y)) { stands.add(y); more = true; }
  }
  return plan.joints.flatMap(({ joint, a, b }) => ((tested.has(a) && stands.has(b)) || (b >= 0 && tested.has(b) && stands.has(a)) ? [{ at: joint.at, axis: joint.axis, round: joint.kind === 'ball' }] : []));
}

/** Whether what is tested is up in the air, held by nothing but its joints. */
export const hangs = (plan: Plan, tested: Set<number>) => {
  const floor = Math.min(0, ...plan.parts.map((p) => p.box.min[2]));
  const size = Math.max(...plan.parts.flatMap((p) => p.box.max.map((v, k) => v - p.box.min[k])));
  return [...tested].every((i) => plan.parts[i].box.min[2] > floor + size * 0.01) && pinsOf(plan, tested).length > 0;
};

const G = 9.81;
const SIDE: Record<Exclude<HeldBy, 'stands' | 'joints'>, [axis: 0 | 1 | 2, end: 0 | 1]> = { left: [0, 0], right: [0, 1], front: [1, 0], back: [1, 1], bottom: [2, 0], top: [2, 1] };
const TOO_FAR = 0.1;

interface Face { axis: 0 | 1 | 2; out: 1 | -1; at: V3; area: number; corners: number[] }

export class StrengthTest {
  solids: Solid[];
  bodies: Body3D[];
  matters: Matter[];
  blocks: Blocks;
  readonly box: { min: V3; max: V3 };
  /** About how big a block is, mm. */
  readonly grain: number;
  /** kg, and its point of balance. */
  readonly mass: number;
  readonly balance: V3;
  springs: Springs;
  private faces: Face[];
  private others: Solid[];
  private own: Float64Array;
  /** How far each corner goes for each newton of the load, and under its own weight. */
  private perNewton: Float64Array | null = null;
  private byItself: Float64Array | null = null;
  /** Strain (stress tensors) at each corner, for each material, for the same two. */
  private tensor: [Float64Array, Float64Array] | null = null;
  /** Corners left out when looking for the weakest spot: right under the load, and where it is held. */
  private near: Uint8Array;
  /** Where it is joined to something that stands: see pinsOf. */
  pins: Pin[] = [];
  /** Spots a test clamps down (a stress test's clamps), held as if bolted there. Each clamp is the box its points span. */
  clamps: V3[][] = [];
  /** Names of small shapes that touch nothing and so were left out. */
  leftOut: string[] = [];
  private feet: number[];
  private settled = '';

  /** `bodies` are tested as one piece; `others` are what else is there, for it to stand on. `ambientC` is the temperature (or each shape's own)
      it is tested at, °C: at or past a material's softening point it has given up its stiffness and strength. */
  constructor(bodies: Body3D[], others: Body3D[], budget = 5000, ambientC: number | ((body: Body3D) => number) = 20) {
    // A liquid holds nothing up and has nothing to break.
    const firm = (b: Body3D) => matterOf(b).family !== 'liquid';
    if (bodies.length && !bodies.some(firm)) throw new StrengthError('A liquid has no strength to test: test what holds it.');
    [bodies, others] = [bodies.filter(firm), others.filter(firm)];
    let lumps = bodies.flatMap((body) => { const solid = solidOf(body); return solid ? [{ body, solid, matter: matterOf(body) }] : []; });
    // Warmth scales what the material can take: at room temperature (20 °C) nothing changes.
    for (const l of lumps) {
      const { keeps: k, stiffKeeps } = warmthOf(l.matter, typeof ambientC === 'number' ? ambientC : ambientC(l.body));
      if (k < 1) l.matter = { ...l.matter, stiff: l.matter.stiff * Math.max(0.02, stiffKeeps), strength: l.matter.strength * Math.max(0.02, k), ...(l.matter.crush !== undefined ? { crush: l.matter.crush * Math.max(0.02, k) } : {}) };
    }
    if (!lumps.length) throw new StrengthError('There is nothing solid here to test.');
    if (lumps.length > 250) throw new StrengthError('That is too many shapes to test at once. Pick a few of them.');
    this.bodies = lumps.map((l) => l.body);
    this.solids = lumps.map((l) => l.solid);
    this.matters = lumps.map((l) => l.matter);
    this.others = others.flatMap((b) => solidOf(b) ?? []);
    this.blocks = cutUp(lumps, budget);
    if (!this.blocks.cell.length) throw new StrengthError('It is too thin to test.');
    this.springs = new Springs(this.blocks, this.matters);
    let loose = this.loose();
    // A few small things that touch nothing (a chain drawn beside its frame) are left out, not a reason to give up.
    const without = lumps.filter((l) => !loose.some((x) => x.body === l.body));
    const bulk = (all: typeof lumps) => all.reduce((sum, l) => sum + l.solid.volume, 0);
    if (loose.length && without.length && without.length < lumps.length && bulk(without) > 0.8 * bulk(lumps)) {
      this.leftOut = lumps.filter((l) => !without.includes(l)).map((l) => l.body.name);
      lumps = without;
      this.bodies = lumps.map((l) => l.body);
      this.solids = lumps.map((l) => l.solid);
      this.matters = lumps.map((l) => l.matter);
      this.blocks = cutUp(lumps, budget);
      this.springs = new Springs(this.blocks, this.matters);
      loose = this.loose();
    }
    if (loose.length) throw new StrengthError(`${loose.slice(0, 3).map((x) => x.name).join(', ')}${loose.length > 3 ? ` and ${loose.length - 3} more` : ''} ${loose.length > 1 ? 'do' : 'does'} not touch the rest, so a load on one would not reach the other. Pick one part, or parts that touch.`);
    this.box = { min: [0, 1, 2].map((k) => Math.min(...this.solids.map((s) => s.box.min[k]))) as V3, max: [0, 1, 2].map((k) => Math.max(...this.solids.map((s) => s.box.max[k]))) as V3 };
    const { cuts, cell, full, matter } = this.blocks;
    let [mass, volume] = [0, 0];
    const middle: V3 = [0, 0, 0];
    this.own = new Float64Array(this.springs.count * 3);
    for (let e = 0; e < cell.length; e++) {
      const p = this.springs.place(e);
      const size = p.map((i, k) => cuts[k][i + 1] - cuts[k][i]);
      const v = size[0] * size[1] * size[2] * full[e];
      const m = v * this.matters[matter[e]].density * 1e-9;
      volume += v / full[e];
      mass += m;
      p.forEach((i, k) => (middle[k] += m * (cuts[k][i] + size[k] / 2)));
      for (let c = 0; c < 8; c++) this.own[this.springs.corners[e * 8 + c] * 3 + 2] -= (m * G) / 8;
    }
    this.mass = mass;
    this.balance = middle.map((v) => v / mass) as V3;
    this.grain = Math.cbrt(volume / cell.length);
    this.near = new Uint8Array(this.springs.count);
    this.faces = this.outside();
    this.feet = [];
  }

  /** The shapes that hang together with the biggest lump of blocks in no way. */
  private loose(): { name: string; body?: Body3D }[] {
    const { corners, count } = this.springs;
    const parent = Int32Array.from({ length: count }, (_, i) => i);
    const find = (p: number) => { while (parent[p] !== p) p = parent[p] = parent[parent[p]]; return p; };
    for (let e = 0; e < corners.length; e += 8) for (let c = 1; c < 8; c++) parent[find(corners[e + c])] = find(corners[e]);
    const lumps = new Map<number, { size: number; shapes: Set<number> }>();
    for (let e = 0; e * 8 < corners.length; e++) {
      const root = find(corners[e * 8]);
      const lump = lumps.get(root) ?? { size: 0, shapes: new Set() };
      lumps.set(root, lump);
      lump.size++;
      lump.shapes.add(this.blocks.matter[e]);
    }
    const [most, ...rest] = [...lumps.values()].sort((a, b) => b.size - a.size);
    // Two lumps of one shape hang together by what lies between the blocks: a thin neck. It still cannot be worked out.
    const apart = [...new Set(rest.flatMap((l) => [...l.shapes].filter((s) => !most.shapes.has(s))))].map((s) => ({ name: this.bodies[s].name, body: this.bodies[s] }));
    return apart.length || !rest.length ? apart : [{ name: `Part of ${this.bodies[[...rest[0].shapes][0]].name}` }];
  }

  /** The sides of blocks with nothing next to them. */
  private outside(): Face[] {
    const { cuts, size, cell } = this.blocks;
    const filled = new Set(cell);
    const step = [1, size[0], size[0] * size[1]];
    const out: Face[] = [];
    for (let e = 0; e < cell.length; e++) {
      const p = this.springs.place(e);
      for (const axis of [0, 1, 2] as const) for (const way of [-1, 1] as const) {
        const next = p[axis] + way;
        if (next >= 0 && next < size[axis] && filled.has(cell[e] + way * step[axis])) continue;
        const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
        const at = p.map((n, k) => (cuts[k][n] + cuts[k][n + 1]) / 2) as V3;
        at[axis] = cuts[axis][p[axis] + (way > 0 ? 1 : 0)];
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => ((c >> axis) & 1) === (way > 0 ? 1 : 0)).map((c) => this.springs.corners[e * 8 + c]);
        out.push({ axis, out: way, at, area: (cuts[i][p[i] + 1] - cuts[i][p[i]]) * (cuts[j][p[j] + 1] - cuts[j][p[j]]), corners });
      }
    }
    return out;
  }

  /** The corners it stands on: where it meets the ground or something under it. */
  private standing(notes: string[]): number[] {
    const { at } = this.springs;
    const under = new Set(this.faces.filter((f) => f.axis === 2 && f.out < 0).flatMap((f) => f.corners));
    const floor = Math.min(this.box.min[2], ...this.others.map((s) => s.box.min[2]));
    const close = Math.max(0.2, this.grain * 0.1);
    const found = new Set<number>();
    const reaches = (z: number) => { for (const p of under) if (at[p * 3 + 2] <= z) found.add(p); };
    if (this.box.min[2] <= floor + close) {
      reaches(floor + close);
      // A rounded foot has no flat of its own on the ground: the lowest layer of it stands.
      if (!found.size) reaches(Math.min(...[...under].map((p) => at[p * 3 + 2])) + this.grain * 0.6);
    }
    const { cuts } = this.blocks;
    for (const s of this.others) {
      if (s.box.max[2] < this.box.min[2] - close) continue;
      const tops = new Map<string, number[]>();
      // A hair inwards of each cut, so that a corner right over an edge still counts.
      const nudge = this.grain * 1e-3;
      const mid = [0, 1].map((k) => (s.box.min[k] + s.box.max[k]) / 2);
      const line = (k: number) => cuts[k].map((v) => v + (v < mid[k] ? nudge : -nudge));
      const [xs, ys] = [line(0), line(1)];
      throughLines(s.soup, xs, ys, (ix, iy, _from, to) => { const key = `${ix},${iy}`; tops.set(key, [...(tops.get(key) ?? []), to]); });
      for (const p of under) {
        const key = `${after(cuts[0], at[p * 3] - 1e-9)},${after(cuts[1], at[p * 3 + 1] - 1e-9)}`;
        if (tops.get(key)?.some((z) => Math.abs(z - at[p * 3 + 2]) <= Math.max(close, this.grain * 0.3))) found.add(p);
      }
    }
    if (!found.size) {
      notes.push('It touches nothing under it, so it is taken as standing on its lowest points.');
      reaches(Math.min(...[...under].map((p) => at[p * 3 + 2])) + close);
    }
    return [...found];
  }

  /** The corners round where it is joined to what stands. */
  private pinned(): number[] {
    const { at, count } = this.springs;
    const out = new Set<number>();
    for (const pin of this.pins) {
      const n = Math.hypot(...pin.axis);
      const far = (p: number) => {
        const d = pin.at.map((v, k) => at[p * 3 + k] - v);
        const along = pin.round ? 0 : d.reduce((s, v, k) => s + (v * pin.axis[k]) / n, 0);
        return Math.hypot(...d.map((v, k) => v - (along * pin.axis[k]) / n));
      };
      let least = Infinity;
      for (let p = 0; p < count; p++) least = Math.min(least, far(p));
      for (let p = 0; p < count; p++) if (far(p) <= least + this.grain * 0.75) out.add(p);
    }
    // A clamp holds every corner inside the face it names (padded by one grain), as a bolted flange would.
    for (const face of this.clamps) {
      if (!face.length) continue;
      const lo = [0, 1, 2].map((k) => Math.min(...face.map((p) => p[k])) - this.grain * 0.75);
      const hi = [0, 1, 2].map((k) => Math.max(...face.map((p) => p[k])) + this.grain * 0.75);
      for (let p = 0; p < count; p++) {
        if ([0, 1, 2].every((k) => at[p * 3 + k] >= lo[k] && at[p * 3 + k] <= hi[k])) out.add(p);
      }
    }
    return [...out];
  }

  private ending(side: Exclude<HeldBy, 'stands'>): number[] {
    if (side === 'joints') return this.pinned();
    const { at, count } = this.springs;
    const [axis, end] = SIDE[side];
    let edge = end ? -Infinity : Infinity;
    for (let p = 0; p < count; p++) edge = end ? Math.max(edge, at[p * 3 + axis]) : Math.min(edge, at[p * 3 + axis]);
    const flat = Math.abs(edge - (end ? this.box.max : this.box.min)[axis]) < 1e-6 ? 1e-6 : this.grain * 0.6;
    return Array.from({ length: count }, (_, p) => p).filter((p) => Math.abs(at[p * 3 + axis] - edge) <= flat);
  }

  /** The load of one newton, shared out over the corners it presses on. */
  private pressed(load: Load, notes: string[], near: Uint8Array): Float64Array {
    const far = (f: Face) => Math.hypot(...f.at.map((v, k) => v - load.at[k]));
    const nearest = this.faces.reduce((a, b) => (far(b) < far(a) ? b : a));
    let on: Face[];
    if (load.over === 'face') {
      on = this.faces.filter((f) => f.axis === nearest.axis && f.out === nearest.out && Math.abs(f.at[f.axis] - nearest.at[f.axis]) < 1e-3);
      // On a rounded thing that is a sliver: everything on the same side near that height is meant.
      if (on.length < 4) on = this.faces.filter((f) => f.axis === nearest.axis && f.out === nearest.out && far(f) < this.grain * 3);
    } else {
      const reach = Math.max(this.grain * 1.1, 0.025 * Math.hypot(...this.box.max.map((v, k) => v - this.box.min[k])));
      on = this.faces.filter((f) => far(f) <= reach);
    }
    if (!on.length) on = [nearest];
    if (far(nearest) > this.grain * 4) notes.push('The load was put on the nearest spot of the thing.');
    const area = on.reduce((sum, f) => sum + f.area, 0);
    const force = new Float64Array(this.springs.count * 3);
    for (const f of on) for (const c of f.corners) {
      for (let k = 0; k < 3; k++) force[c * 3 + k] += (load.way[k] * f.area) / area / f.corners.length;
      near[c] = 1;
    }
    return force;
  }

  /** Newtons of this load before the thing tips over or lifts off its feet; null for never. */
  private tipsAt(force: Float64Array): number | null {
    const { at } = this.springs;
    const hull = hullOf(this.feet.map((p) => [at[p * 3], at[p * 3 + 1]]));
    const ground = this.feet.reduce((low, p) => Math.min(low, at[p * 3 + 2]), Infinity);
    // Down force, and its turning moments about x and y at ground height, for one newton of load and for its own weight.
    const sum = [0, 0, 0];
    for (let p = 0; p < force.length / 3; p++) {
      const [x, y, z] = [at[p * 3], at[p * 3 + 1], at[p * 3 + 2] - ground];
      const [fx, fy, fz] = [force[p * 3], force[p * 3 + 1], force[p * 3 + 2]];
      sum[0] -= fz;
      sum[1] += -fz * x + fx * z;
      sum[2] += -fz * y + fy * z;
    }
    const w = this.mass * G;
    const own = [w, w * this.balance[0], w * this.balance[1]];
    let least = Infinity;
    // Each edge of what it stands on is a line it could tip over; where they all pull its way it stays.
    for (let i = 0; i < hull.length; i++) {
      const [a, b] = [hull[i], hull[(i + 1) % hull.length]];
      const n = [-(b[1] - a[1]), b[0] - a[0]];
      const stays = (s: number[]) => n[0] * (s[1] - s[0] * a[0]) + n[1] * (s[2] - s[0] * a[1]);
      const [self, each] = [stays(own), stays(sum)];
      if (each < -1e-6 * Math.hypot(...n) * (1 + Math.abs(sum[0])) * this.grain) least = Math.min(least, Math.max(0, self) / -each);
    }
    if (sum[0] < -1e-9) least = Math.min(least, w / -sum[0]);
    return least === Infinity ? null : least;
  }

  /** Puts the load on and works out everything. Give the same load with other `newtons` to `at`, which is instant. */
  async solve(load: Load, held: HeldBy, pause: Pause = () => {}): Promise<Outcome> {
    return this.solveAll([load], held, pause);
  }

  /** Several loads at once (a hand and a rod, a rider and a pedal), each on its own spot. The most it is strained is at their sum. */
  async solveAll(loads: Load[], held: HeldBy, pause: Pause = () => {}): Promise<Outcome> {
    if (!loads.length) throw new StrengthError('A test needs at least one force.');
    const load = loads[0];
    const newtons = loads.reduce((sum, l) => sum + l.newtons, 0);
    const { springs } = this;
    const notes: string[] = [];
    const near = new Uint8Array(springs.count);
    const force = new Float64Array(springs.count * 3);
    for (const l of loads) {
      const one = this.pressed(l, notes, near);
      for (let i = 0; i < force.length; i++) force[i] += one[i];
    }
    this.feet = held === 'stands' ? this.standing(notes) : this.ending(held);
    if (this.leftOut.length) notes.push(`Left out, because ${this.leftOut.length > 1 ? 'they touch' : 'it touches'} nothing: ${this.leftOut.slice(0, 4).join(', ')}.`);
    if (!this.feet.length) throw new StrengthError('No joint holds it to anything that stands. Say another way it is held.');
    if (held === 'joints') {
      const how = this.clamps.length
        ? `${this.clamps.length > 1 ? `${this.clamps.length} clamps` : 'its clamp'}, as if bolted there`
        : `${this.pins.length > 1 ? `its ${this.pins.length} joints` : 'its joint'}, as if ${this.pins.length > 1 ? 'they were' : 'it was'} locked where ${this.pins.length > 1 ? 'they are' : 'it is'} drawn`;
      notes.push(`Held at ${how}.`);
    }
    let tips = held === 'stands' ? this.tipsAt(force) : null;
    const topples = tips !== null && tips < newtons;
    if (held === 'stands' && this.tipsAt(new Float64Array(force.length)) === 0) tips = 0;
    // A thing that only rests lifts where it is pulled up: those feet let go, until none of what is left is pulling.
    const down = new Set(this.feet);
    const sideways = loads.some((l) => Math.hypot(l.way[0], l.way[1]) > 0.02);
    const rests = held === 'stands' && !topples;
    /** Holds the feet that press: from sinking, and from sliding too when they `grip`. */
    const hold = async (grip: boolean, afresh: boolean) => {
      const key = `${grip}|${[...down].sort((a, b) => a - b).join()}`;
      if (key === this.settled) return;
      springs.held.fill(0);
      for (const p of down) springs.held.fill(1, p * 3 + (grip ? 0 : 2), p * 3 + 3);
      if (!grip) this.anchor([...down]);
      springs.settle(rests ? this.feet : [], afresh);
      this.settled = key;
      await pause();
    };
    const all = this.own.map((v, i) => v + newtons * force[i]);
    const back = new Float64Array(all.length);
    let first: Float64Array | undefined;
    /** Lets go of the feet that would be pulling on the ground, until none is. */
    const letGo = async (grip: boolean) => {
      const total = this.mass * G + newtons;
      await hold(grip, true);
      for (let round = 0; round < 8; round++) {
        first = (await springs.moves(all, pause, 0.01, first)).u;
        springs.push(first, back);
        let changed = 0;
        for (const p of this.feet) {
          if (down.has(p)) { if (back[p * 3 + 2] - all[p * 3 + 2] < -total * 1e-4 && down.size > 3) { down.delete(p); changed++; } }
          else if (first[p * 3 + 2] < -1e-7) { down.add(p); changed++; }
        }
        if (changed <= this.feet.length * 0.02) break;
        await hold(grip, false);
      }
      await hold(grip, false);
    };
    if (rests) await letGo(true);
    else await hold(true, true);
    // Feet pushed apart by the load grip only as far as friction goes; past that they slide, held back by what grip there is.
    let gripped = 1;
    if (rests && !sideways) {
      let [across, press] = [0, 0];
      for (const p of down) {
        across += Math.hypot(back[p * 3] - all[p * 3], back[p * 3 + 1] - all[p * 3 + 1]);
        press += Math.max(0, back[p * 3 + 2] - all[p * 3 + 2]);
      }
      gripped = Math.min(1, (Math.min(...this.matters.map((m) => m.friction)) * press) / Math.max(across, 1e-12));
    }
    let done = true;
    const answer = async () => {
      const [a, b] = [await springs.moves(force, pause), await springs.moves(this.own, pause)];
      done &&= a.done && b.done;
      return [a.u, b.u];
    };
    let [each, own] = gripped > 0.15 ? await answer() : [];
    if (gripped < 0.95) {
      await letGo(false);
      const slid = await answer();
      const mixed = (grip: Float64Array | undefined, free: Float64Array) => (grip ? free.map((v, i) => v + gripped * (grip[i] - v)) : free);
      [each, own] = [mixed(each, slid[0]), mixed(own, slid[1])];
    }
    this.perNewton = each;
    this.byItself = own;
    this.tensor = [this.strains(each), this.strains(own)];
    const { corners } = springs;
    const feet = new Set(this.feet);
    for (let e = 0; e < corners.length; e += 8) if (corners.subarray(e, e + 8).some((c) => feet.has(c))) for (let c = 0; c < 8; c++) near[corners[e + c]] = 1;
    this.near = near.every((v) => v) ? new Uint8Array(springs.count) : near;

    if (topples) notes.push('It would tip over first, so what is shown is as if its feet were held down.');
    let filled = 0;
    const { full, cell } = this.blocks;
    for (let e = 0; e < cell.length; e++) filled += full[e];
    if (filled / cell.length < 0.62) notes.push('It is thin and curved, so this is rough: a thicker wall gives a surer answer.');
    if (!done) notes.push('It was not worked out all the way, so this is rough.');
    const holds = this.holdsUpTo();
    const buckles = await this.foldsUpTo(holds, pause);
    if (buckles !== null) notes.push('It is so long or thin that it bows sideways and folds (buckles) before what it is made of gives way. That is worked out for a perfectly straight one pushed dead centre: a real one folds sooner.');
    const now = this.at(newtons);
    const longest = Math.max(...this.box.max.map((v, k) => v - this.box.min[k]));
    if (now.bends > longest * TOO_FAR) notes.push('It bends so far that the figures are only a rough guide.');
    return { load, loads, held, ...now, holds, buckles, tips, notes };
  }

  /** Keeps what only rests from drifting, without holding it: one foot stays put, and another cannot swing round it. */
  private anchor(down: number[]) {
    const { at, held } = this.springs;
    const mid = [0, 1].map((k) => down.reduce((s, p) => s + at[p * 3 + k], 0) / down.length);
    const from = (p: number, x: number, y: number) => Math.hypot(at[p * 3] - x, at[p * 3 + 1] - y);
    const one = down.reduce((a, b) => (from(b, mid[0], mid[1]) < from(a, mid[0], mid[1]) ? b : a));
    const two = down.reduce((a, b) => (from(b, at[one * 3], at[one * 3 + 1]) > from(a, at[one * 3], at[one * 3 + 1]) ? b : a));
    held[one * 3] = held[one * 3 + 1] = 1;
    if (two !== one) held[two * 3 + (Math.abs(at[two * 3] - at[one * 3]) > Math.abs(at[two * 3 + 1] - at[one * 3 + 1]) ? 1 : 0)] = 1;
  }

  /** Stress at every corner in every material there, averaged over the blocks that meet at it. */
  private strains(u: Float64Array): Float64Array {
    const { corners, element, count } = this.springs;
    const kinds = this.matters.length;
    const out = new Float64Array(count * kinds * 6);
    const times = new Float32Array(count * kinds);
    const v = new Float64Array(24);
    for (let e = 0; e < element.length; e++) {
      const kind = this.blocks.matter[e];
      const stiff = this.matters[kind].stiff;
      const s = element[e].s;
      for (let c = 0; c < 8; c++) for (let k = 0; k < 3; k++) v[c * 3 + k] = u[corners[e * 8 + c] * 3 + k];
      const weight = this.blocks.full[e];
      for (let c = 0; c < 8; c++) {
        const o = corners[e * 8 + c] * kinds + kind;
        times[o] += weight;
        for (let r = 0; r < 6; r++) {
          let sum = 0;
          for (let j = 0, row = (c * 6 + r) * 24; j < 24; j++) sum += s[row + j] * v[j];
          out[o * 6 + r] += sum * stiff * weight;
        }
      }
    }
    for (let o = 0; o < times.length; o++) if (times[o]) for (let r = 0; r < 6; r++) out[o * 6 + r] /= times[o];
    return out;
  }

  /** How strained corner p is, over every material that meets there; `kind` is the one that has it worst. */
  private strained(p: number, newtons: number): { much: number; kind: number } {
    const [each, own] = this.tensor!;
    const kinds = this.matters.length;
    let [much, kind] = [0, 0];
    for (let m = 0; m < kinds; m++) {
      const o = (p * kinds + m) * 6;
      const v = strainOf(this.matters[m], own[o] + newtons * each[o], own[o + 1] + newtons * each[o + 1], own[o + 2] + newtons * each[o + 2], own[o + 3] + newtons * each[o + 3], own[o + 4] + newtons * each[o + 4], own[o + 5] + newtons * each[o + 5]);
      if (v > much) [much, kind] = [v, m];
    }
    return { much, kind };
  }

  /** What this much of the same load does. */
  at(newtons: number): Pick<Outcome, 'worst' | 'weakest' | 'weakestShape' | 'bends'> {
    const { count, at } = this.springs;
    let [worst, where, kind, bends] = [0, 0, 0, 0];
    for (let p = 0; p < count; p++) {
      bends = Math.max(bends, Math.hypot(...[0, 1, 2].map((k) => this.byItself![p * 3 + k] + newtons * this.perNewton![p * 3 + k])));
      if (this.near[p]) continue;
      const s = this.strained(p, newtons);
      if (s.much > worst) [worst, where, kind] = [s.much, p, s.kind];
    }
    return { worst, weakest: [at[where * 3], at[where * 3 + 1], at[where * 3 + 2]], weakestShape: kind, bends };
  }

  private holdsUpTo(): number {
    const self = this.at(0).worst;
    if (self >= 1) return 0;
    // How strained it is only ever curves upwards with the load, so stepping to where a straight line would get there closes in.
    let [lo, hi] = [0, 1];
    while (this.at(hi).worst < 1) { lo = hi; hi *= 8; if (hi > 1e13) return Infinity; }
    for (let i = 0; i < 40 && hi - lo > hi * 0.002; i++) {
      const mid = (lo + hi) / 2;
      if (this.at(mid).worst < 1) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Newtons of the load before it folds; null when it gives way first. */
  private async foldsUpTo(holds: number, pause: Pause): Promise<number | null> {
    if (holds <= 0) return null;
    const most = Number.isFinite(holds) ? holds : 1e13;
    let load = await foldsAt(this.springs, this.perNewton!, most, pause);
    // Its own weight squeezes it too: what part of the way to folding that alone takes it is not there for the load. Next to a
    // load a hundred times as heavy it makes no odds.
    if (this.mass * G > Math.min(load, most) * 0.01) {
      const own = await foldsAt(this.springs, this.byItself!, 50, pause);
      if (own <= 1) return 0;
      load *= 1 - 1 / own;
    }
    return load < holds ? load : null;
  }

  /** For drawing: at every corner, how strained it is (0 to 1 and on) and how far it goes, mm. */
  field(newtons: number): { strained: Float32Array; moved: Float32Array } {
    const { count } = this.springs;
    const strained = new Float32Array(count);
    const moved = new Float32Array(count * 3);
    for (let p = 0; p < count; p++) strained[p] = this.strained(p, newtons).much;
    for (let i = 0; i < moved.length; i++) moved[i] = this.byItself![i] + newtons * this.perNewton![i];
    return { strained, moved };
  }

  /** Where points of the surface are among the blocks: the eight corners round each and how much each counts. */
  places(points: ArrayLike<number>): { corners: Int32Array; share: Float32Array } {
    const { cuts, size } = this.blocks;
    const n = points.length / 3;
    const corners = new Int32Array(n * 8);
    const share = new Float32Array(n * 8);
    const which = new Int32Array(size[0] * size[1] * size[2]).fill(-1);
    this.blocks.cell.forEach((c, e) => (which[c] = e));
    for (let i = 0; i < n; i++) {
      const p = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
      const home = p.map((v, k) => Math.min(size[k] - 1, Math.max(0, after(cuts[k], v) - 1)));
      let best = -1;
      let least = Infinity;
      for (let reach = 0; reach <= 3 && best < 0; reach++) for (let x = Math.max(0, home[0] - reach); x <= Math.min(size[0] - 1, home[0] + reach); x++) for (let y = Math.max(0, home[1] - reach); y <= Math.min(size[1] - 1, home[1] + reach); y++) for (let z = Math.max(0, home[2] - reach); z <= Math.min(size[2] - 1, home[2] + reach); z++) {
        const e = which[x + size[0] * (y + size[1] * z)];
        if (e < 0) continue;
        const d = [x, y, z].reduce((sum, c, k) => sum + Math.max(0, cuts[k][c] - p[k], p[k] - cuts[k][c + 1]) ** 2, 0);
        if (d < least) [best, least] = [e, d];
      }
      if (best < 0) best = 0;
      const at = this.springs.place(best);
      const t = p.map((v, k) => Math.min(1, Math.max(0, (v - cuts[k][at[k]]) / (cuts[k][at[k] + 1] - cuts[k][at[k]]))));
      for (let c = 0; c < 8; c++) {
        corners[i * 8 + c] = this.springs.corners[best * 8 + c];
        share[i * 8 + c] = (c & 1 ? t[0] : 1 - t[0]) * (c & 2 ? t[1] : 1 - t[1]) * (c & 4 ? t[2] : 1 - t[2]);
      }
    }
    return { corners, share };
  }
}

/** The least newtons at which any of it goes wrong: it gives way, folds or tips over. Infinity when no load would do it. */
export const limitOf = (o: Pick<Outcome, 'holds' | 'buckles' | 'tips'>) => Math.min(o.holds, o.buckles ?? Infinity, o.tips ?? Infinity);

/** A test that cannot be done, in words for the person. */
export class StrengthError extends Error {}

/** How near stuff is to giving way (1 is there), from the stress in it. Metals and plastics yield; glass and stone crack. */
export function strainOf(m: Matter, xx: number, yy: number, zz: number, xy: number, yz: number, zx: number): number {
  if (m.crush === undefined) return Math.sqrt(((xx - yy) ** 2 + (yy - zz) ** 2 + (zz - xx) ** 2) / 2 + 3 * (xy * xy + yz * yz + zx * zx)) / m.strength;
  // The hardest pull and the hardest squeeze in it, whichever way they run.
  const mean = (xx + yy + zz) / 3;
  const [a, b, c] = [xx - mean, yy - mean, zz - mean];
  const p = Math.sqrt((a * a + b * b + c * c + 2 * (xy * xy + yz * yz + zx * zx)) / 6);
  if (p < 1e-12) return Math.max(mean / m.strength, -mean / m.crush);
  const det = a * (b * c - yz * yz) - xy * (xy * c - yz * zx) + zx * (xy * yz - b * zx);
  const turn = Math.acos(Math.max(-1, Math.min(1, det / (2 * p ** 3)))) / 3;
  return Math.max((mean + 2 * p * Math.cos(turn)) / m.strength, -(mean + 2 * p * Math.cos(turn + (2 * Math.PI) / 3)) / m.crush);
}

/** The outline round some points, counter-clockwise. */
function hullOf(points: number[][]): number[][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: number[][]) => {
    const out: number[][] = [];
    for (const p of list) {
      while (out.length > 1 && (out[out.length - 1][0] - out[out.length - 2][0]) * (p[1] - out[out.length - 2][1]) - (out[out.length - 1][1] - out[out.length - 2][1]) * (p[0] - out[out.length - 2][0]) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
