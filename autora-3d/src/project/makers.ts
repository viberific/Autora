/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { camCurve } from '../calc/cam';
import type { Point2D } from '../types';
import { DesignError } from './fault';
import { FormulaError, amount, type Scope } from './quantity';

/**
 * Ready-made machine shapes for a part file: `{ "make": "gear", "teeth": 24, ... }`. Each is worked out exactly (involute
 * teeth, a cam its follower can really ride, a turned profile) and set down along any axis, so nobody has to write out points.
 * Lengths are mm, and may be formulas of the params.
 */

type V3 = [number, number, number];
type P2 = [number, number];
/** A flat outline pushed along an axis, or a closed surface written out (x and y across the axis, z along it). */
type Solid = { points: P2[]; holes: P2[][]; from: number; length: number } | { vertices: V3[]; triangles: V3[] };
export type Made = { name: string } & (
  | { flat: { points: Point2D[]; holes: Point2D[][]; extrusionHeight: number; elevation: number; frame?: { x: number; y: number; h: number; angle: number } } }
  | { mesh: { vertices: V3[]; triangles: V3[] } }
);

interface In {
  /** A length in mm, or whatever `unit` says. */
  n: (key: string, or?: number, unit?: string) => number;
  has: (key: string) => boolean;
  raw: (key: string) => unknown;
  scope: Scope;
  fail: (what: string, hint?: string) => never;
}
interface Maker { takes: string; work: (g: In) => Solid[]; hold?: (g: In, basis: Basis) => number }
interface Basis { at: V3; n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }

const { PI } = Math;
const RAD = PI / 180;
const r3 = (v: number) => { const k = Math.round(v * 1000) / 1000; return k === 0 ? 0 : k; };
const facets = (r: number) => (r > 30 ? 72 : r > 9 ? 48 : r > 3 ? 32 : 20);
const round = (r: number, x = 0, y = 0, n = facets(r)): P2[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * PI * i) / n), y + r * Math.sin((2 * PI * i) / n)]);
const flat = (points: P2[], length: number, holes: P2[][] = [], from = 0): Solid => ({ points, holes, from, length });
const bore = (g: In, within: number, key = 'bore'): P2[][] => {
  const d = g.n(key, 0);
  if (d >= within) g.fail(`${key} ${d} mm does not fit in ${r3(within)} mm.`);
  return d > 0 ? [round(d / 2)] : [];
};

/** The outline of an involute gear, a tooth pointing along +x. `more` widens each tooth; `tip` and `root` are how far they go past the pitch circle. */
export function gearOutline(teeth: number, module: number, more: number, tip = module, root = 1.25 * module): P2[] {
  const inv = (a: number) => Math.tan(a) - a;
  const r = (module * teeth) / 2;
  const base = r * Math.cos(20 * RAD);
  const [ra, rf] = [r + tip, Math.max(0.2 * module, r - root)];
  const half = PI / 2 / teeth + more / 2 / r;
  const at = (q: number) => half + inv(20 * RAD) - inv(Math.acos(Math.min(1, base / q)));
  const low = Math.max(base, rf);
  const side: P2[] = [...(rf < base ? [[rf, at(low)] as P2] : []), ...Array.from({ length: 6 }, (_, i): P2 => { const q = low + ((ra - low) * i) / 5; return [q, Math.max(0.01 / ra, at(q))]; })];
  const out: P2[] = [];
  for (let k = 0; k < teeth; k++) {
    const c = (k * 2 * PI) / teeth;
    for (const [q, a] of side) out.push([q * Math.cos(c - a), q * Math.sin(c - a)]);
    for (const [q, a] of [...side].reverse()) out.push([q * Math.cos(c + a), q * Math.sin(c + a)]);
  }
  return out;
}

/** A closed surface turned about the axis: the outline [out from the axis, along it]. */
function turned(line: P2[], n = 72): Solid {
  const area = line.reduce((s, [r, z], i) => { const [q, y] = line[(i + 1) % line.length]; return s + r * y - q * z; }, 0);
  const p = area > 0 ? line : [...line].reverse();
  const vertices: V3[] = [];
  const triangles: V3[] = [];
  // A point on the axis is one point, not a ring of them.
  const index = p.map(([r, z]) => {
    const from = vertices.length;
    const ring = r > 1e-6;
    for (let i = 0; i < (ring ? n : 1); i++) vertices.push([r * Math.cos((2 * PI * i) / n), r * Math.sin((2 * PI * i) / n), z]);
    return (i: number) => (ring ? from + (i % n) : from);
  });
  p.forEach((_, j) => {
    const [a, b] = [index[j], index[(j + 1) % p.length]];
    for (let i = 0; i < n; i++) {
      const q: V3[] = [[a(i), a(i + 1), b(i + 1)], [a(i), b(i + 1), b(i)]];
      for (const t of q) if (new Set(t).size === 3) triangles.push(t);
    }
  });
  return { vertices, triangles };
}

/** A round wire along a coil. */
function coil(wire: number, across: number, turns: number, length: number): Solid {
  const [round_, step] = [12, 24];
  const n = Math.round(turns * step);
  const rise = length - wire;
  const vertices: V3[] = [];
  const triangles: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (2 * PI * i) / step;
    // The end turns lie flat, as a spring that is ground does.
    const k = Math.max(0, Math.min(1, (i - step) / Math.max(1, n - 2 * step)));
    const z = wire / 2 + (turns > 3 ? wire * Math.min(1, i / step) + wire * Math.max(0, (i - n + step) / step) + (rise - 2 * wire) * k : (rise * i) / n);
    for (let j = 0; j < round_; j++) {
      const a = (2 * PI * j) / round_;
      const r = across / 2 + (wire / 2) * Math.cos(a);
      vertices.push([r * Math.cos(t), r * Math.sin(t), z + (wire / 2) * Math.sin(a)]);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < round_; j++) {
    const [a, b, c, d] = [i * round_ + j, i * round_ + ((j + 1) % round_), (i + 1) * round_ + ((j + 1) % round_), (i + 1) * round_ + j];
    triangles.push([a, c, b], [a, d, c]);
  }
  const end = n * round_;
  for (let j = 1; j < round_ - 1; j++) triangles.push([0, j, j + 1], [end, end + j + 1, end + j]);
  return { vertices, triangles };
}

/** The middle line of a bent pipe: straight legs, and at each corner an arc of radius `bend`, in steps too fine to see. */
function bentLine(path: V3[], bend: number, r: number, closed: boolean, g: In): THREE.Vector3[] {
  const p = path.map((q) => new THREE.Vector3(...q));
  const count = p.length;
  const legs = p.map((q, i) => p[(i + 1) % count].clone().sub(q));
  const used = new Array<number>(count).fill(0);
  const out: THREE.Vector3[] = [];
  p.forEach((q, i) => {
    if (!closed && (i === 0 || i === count - 1)) return void out.push(q);
    const before = (i + count - 1) % count;
    if (legs[before].length() < 1e-6 || legs[i].length() < 1e-6) g.fail('path: two of its points are the same.');
    const [a, b] = [legs[before].clone().normalize(), legs[i].clone().normalize()];
    const angle = Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
    if (angle < 1e-3) return;
    if (angle > 175 * RAD) g.fail('path: it doubles back on itself.', 'Put two corners where it turns round.');
    const reach = bend * Math.tan(angle / 2);
    used[before] += reach;
    used[i] += reach;
    // From the middle of the arc: out along the way in, and round towards the way out.
    const start = q.clone().addScaledVector(a, -reach);
    const inward = b.clone().addScaledVector(a, -a.dot(b)).normalize();
    const middle = start.clone().addScaledVector(inward, bend);
    const steps = Math.max(2, Math.ceil(angle / (2 * Math.acos(1 - Math.min(0.02, Math.max(0.05, r * 0.005) / (bend + r))))));
    for (let k = 0; k <= steps; k++) {
      const t = (angle * k) / steps;
      out.push(middle.clone().addScaledVector(inward, -bend * Math.cos(t)).addScaledVector(a, bend * Math.sin(t)));
    }
  });
  legs.forEach((leg, i) => { if (used[i] > leg.length() + 1e-6) g.fail(`a bend of ${r3(bend)} mm does not fit the ${r3(leg.length())} mm leg after point ${i + 1}: at most ${r3((bend * leg.length()) / used[i])} mm.`); });
  return out.filter((q, i) => i === 0 || q.distanceTo(out[i - 1]) > 1e-4).filter((q, i, all) => !closed || i < all.length - 1 || q.distanceTo(all[0]) > 1e-4);
}

/** A round pipe along a line, hollow if it has a bore, with no twist in it. */
function pipe(line: THREE.Vector3[], r: number, inner: number, closed: boolean): Solid {
  const [n, sides] = [line.length, Math.min(40, facets(r))];
  const way = line.map((_, i) => line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)].clone().sub(line[closed ? (i + n - 1) % n : Math.max(0, i - 1)]).normalize());
  let u = basisOf(way[0])[0];
  const first = u.clone();
  const across = way.map((w) => (u = u.clone().addScaledVector(w, -u.dot(w)).normalize()));
  // Carried all the way round it may come back turned: that is shared out along it.
  const back = closed ? across[n - 1].clone().addScaledVector(way[0], -across[n - 1].dot(way[0])).normalize() : first;
  const twist = Math.atan2(new THREE.Vector3().crossVectors(back, first).dot(way[0]), back.dot(first));
  const vertices: V3[] = [];
  const triangles: V3[] = [];
  const skin = (q: number, out: boolean) => {
    const from = vertices.length;
    line.forEach((c, i) => {
      const up = new THREE.Vector3().crossVectors(way[i], across[i]);
      for (let j = 0; j < sides; j++) { const a = (2 * PI * j) / sides + (twist * i) / n; vertices.push(c.clone().addScaledVector(across[i], q * Math.cos(a)).addScaledVector(up, q * Math.sin(a)).toArray() as V3); }
    });
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < sides; j++) {
      const [a, b] = [from + i * sides + j, from + i * sides + ((j + 1) % sides)];
      const [d, c] = [from + ((i + 1) % n) * sides + j, from + ((i + 1) % n) * sides + ((j + 1) % sides)];
      triangles.push(...(out ? [[a, b, c], [a, c, d]] : [[a, c, b], [a, d, c]]) as V3[]);
    }
    return from;
  };
  const wall = skin(r, true);
  const hole = inner > 0 ? skin(inner, false) : -1;
  if (!closed) for (const [at, end] of [[0, false], [(n - 1) * sides, true]] as [number, boolean][]) {
    for (let j = hole < 0 ? 1 : 0; j < (hole < 0 ? sides - 1 : sides); j++) {
      const k = (j + 1) % sides;
      const t: V3[] = hole < 0 ? [[wall + at, wall + at + j, wall + at + k]] : [[wall + at + j, wall + at + k, hole + at + k], [wall + at + j, hole + at + k, hole + at + j]];
      for (const [a, b, c] of t) triangles.push(end ? [a, b, c] : [a, c, b]);
    }
  }
  return { vertices, triangles };
}

/** Across the flats and head height of a metric bolt, by its thread. */
const HEX: Record<string, [number, number]> = { M3: [5.5, 2], M4: [7, 2.8], M5: [8, 3.5], M6: [10, 4], M8: [13, 5.3], M10: [16, 6.4], M12: [18, 7.5], M16: [24, 10], M20: [30, 12.5], M24: [36, 15] };
const hex = (flats: number): P2[] => Array.from({ length: 6 }, (_, i) => [(flats / Math.sqrt(3)) * Math.cos((i * PI) / 3), (flats / Math.sqrt(3)) * Math.sin((i * PI) / 3)]);
const threadOf = (g: In): [number, number, number] => {
  const size = String(g.raw('size') ?? '');
  const h = HEX[size] ?? g.fail(`size must be one of ${Object.keys(HEX).join(', ')}.`);
  return [Number(size.slice(1)), ...h];
};
const points = (v: unknown, g: In, what: string): P2[] => (Array.isArray(v) && v.length >= 3 ? v : g.fail(`${what} must be three or more points [a, b].`)).map((p: unknown) => {
  if (!Array.isArray(p) || p.length !== 2) return g.fail(`${what}: each point is [a, b], mm.`);
  return p.map((c) => amount(c, 'mm', what, g.scope)) as P2;
});

/** Round holes that lighten a big gear, between its hub and its rim. */
function windows(g: In, m: number, z: number): P2[][] {
  const n = g.has('windows') ? g.n('windows', undefined, 'rad') : 0;
  if (!n) return [];
  const [hub, rim] = [g.n('bore', 0) / 2 + Math.max(4 * m, g.n('bore', 0) / 4), (m * (z - 2.5)) / 2 - 2.5 * m];
  const middle = (hub + rim) / 2;
  const r = Math.min((rim - hub) / 2, middle * Math.sin(PI / n) - m);
  if (!Number.isInteger(n) || n < 3 || r < m) g.fail('windows: this gear has no room for that many; 3 or more, on a big gear.');
  return Array.from({ length: n }, (_, i) => round(r, middle * Math.cos((2 * PI * i) / n), middle * Math.sin((2 * PI * i) / n), 24));
}

/** The turn, in degrees, that sets a gear's teeth into its mate's; a mate that itself meshes with another is worked out first. */
function phase(me: { teeth: number; ring: boolean; at: V3 }, given: unknown, g: In, b: Basis): number {
  const mate = given as Record<string, unknown> | null;
  if (!mate || typeof mate !== 'object' || !Array.isArray(mate.at) || mate.at.length !== 3) return g.fail('meshes is { teeth, at: [x, y, z], turn, ring } (or meshes, in place of turn, when the mate is set by a gear of its own).');
  const other = { teeth: amount(mate.teeth, 'rad', 'meshes.teeth', g.scope), ring: isRing(mate.ring), at: mate.at.map((v) => amount(v, 'mm', 'meshes.at', g.scope)) as V3 };
  const [m, z, z2] = [g.n('module'), me.teeth, other.teeth];
  const to = new THREE.Vector3(...other.at).sub(new THREE.Vector3(...me.at));
  const [x, y] = [to.dot(b.u), to.dot(b.v)];
  const apart = Math.hypot(x, y);
  const want = (m * (me.ring || other.ring ? Math.abs(z2 - z) : z + z2)) / 2;
  if (Math.abs(apart - want) > 0.03 * m) g.fail(`gears of ${z} and ${z2} teeth, module ${m}, must be ${r3(want)} mm apart; these are ${r3(apart)} mm.`, `Move one by ${r3(want - apart)} mm along the line between them.`);
  const turn = (mate.meshes !== undefined ? phase(other, mate.meshes, g, b) : amount(mate.turn ?? 0, 'deg', 'meshes.turn', g.scope)) * RAD;
  const way = Math.atan2(y, x);
  // Where they touch, a tooth of one meets a gap of the other. A ring's outline is its gaps, so there a tooth meets it straight on.
  if (!me.ring && !other.ring) return (way + (PI - (turn - way - PI) * z2) / z) / RAD;
  const spot = me.ring ? way : way + PI;
  return (spot + ((turn - spot) * z2) / z) / RAD;
}

export const MAKERS: Record<string, Maker> = {
  gear: {
    takes: 'teeth, module, width, bore, backlash, windows (how many round holes lighten it); ring: "yes" with rim (outside across) for teeth on the inside; meshes: { teeth, at: [x, y, z] its middle, turn, ring } lines its teeth up with its mate\'s (turn, or meshes again when the mate is set by another)',
    work: (g) => {
      const [z, m, w] = [g.n('teeth', undefined, 'rad'), g.n('module'), g.n('width')];
      if (!Number.isInteger(z) || z < 6) g.fail('teeth must be a whole number, 6 or more.');
      const slack = g.n('backlash', 0.05 * m);
      if (!isRing(g.raw('ring'))) return [flat(gearOutline(z, m, -slack), w, [...bore(g, m * (z - 2.5)), ...windows(g, m, z)])];
      const rim = g.n('rim', m * (z + 6));
      if (rim <= m * (z + 2.5)) g.fail(`rim must be over ${r3(m * (z + 2.5))} mm to go round the teeth.`);
      return [flat(round(rim / 2), w, [gearOutline(z, m, slack, 1.25 * m, m)])];
    },
    hold: (g, b) => (g.raw('meshes') === undefined ? 0 : phase({ teeth: g.n('teeth', undefined, 'rad'), ring: isRing(g.raw('ring')), at: b.at }, g.raw('meshes'), g, b)),
  },
  cam: {
    takes: 'base (radius when shut), lift, opens (degrees of cam from shut to shut), roller (follower\'s radius, 0 for a flat foot), width, bore; its lobe points along turn',
    work: (g) => {
      const c = camCurve({ base: g.n('base'), lift: g.n('lift'), opens: g.n('opens', undefined, 'deg'), roller: g.n('roller', 0) });
      return [flat(c.points.map((p) => [p.x, p.y]), g.n('width'), bore(g, 2 * g.n('base')))];
    },
  },
  rod: { takes: 'diameter, length', work: (g) => [flat(round(g.n('diameter') / 2), g.n('length'))] },
  tube: { takes: 'diameter, bore, length', work: (g) => [flat(round(g.n('diameter') / 2), g.n('length'), bore(g, g.n('diameter')))] },
  bar: { takes: 'width (across), height (up, or away when upright), length', work: (g) => { const [w, h] = [g.n('width') / 2, g.n('height') / 2]; return [flat([[-w, -h], [w, -h], [w, h], [-w, h]], g.n('length'))]; } },
  link: {
    takes: 'apart (between its eyes), big, small (eyes, across), big_bore, small_bore, waist (width between; left out: straight sides), width (thickness along the axis); it points along turn from its big eye',
    work: (g) => {
      const [L, a, b, w] = [g.n('apart'), g.n('big') / 2, g.n('small') / 2, g.n('waist', 0) / 2];
      if (L <= Math.abs(a - b)) g.fail('apart is too short: one eye would be inside the other.');
      if (w >= Math.min(a, b)) g.fail('waist must be less than both eyes.');
      const [p, q] = w ? [Math.asin(w / a), PI - Math.asin(w / b)] : [Math.acos((a - b) / L), Math.acos((a - b) / L)];
      const arc = (r: number, x: number, from: number, to: number): P2[] => Array.from({ length: 33 }, (_, i) => { const t = from + ((to - from) * i) / 32; return [x + r * Math.cos(t), r * Math.sin(t)]; });
      const eye = (key: string, x: number, r: number): P2[][] => bore(g, 2 * r, key).map((h) => h.map(([px, py]) => [px + x, py]));
      return [flat([...arc(a, 0, p, 2 * PI - p), ...arc(b, L, -q, q)], g.n('width'), [...eye('big_bore', 0, a), ...eye('small_bore', L, b)])];
    },
  },
  sector: {
    takes: 'diameter, sweep (degrees, a counterweight is about 140), inner (radius left open in the middle), width; its middle points along turn',
    work: (g) => {
      const [r, s, i] = [g.n('diameter') / 2, (g.n('sweep', undefined, 'deg') * RAD) / 2, g.n('inner', 0)];
      if (s <= 0 || s >= PI || i >= r) g.fail('sweep is 0 to 360 degrees, and inner less than half the diameter.');
      const arc = (q: number, from: number, to: number): P2[] => Array.from({ length: 33 }, (_, k) => { const t = from + ((to - from) * k) / 32; return [q * Math.cos(t), q * Math.sin(t)]; });
      return [flat([...arc(r, -s, s), ...(i > 0 ? arc(i, s, -s) : [[0, 0] as P2])], g.n('width'))];
    },
  },
  turned: {
    takes: 'profile: [[out from the axis, along it], ...] once round the section, as on a lathe',
    work: (g) => {
      const line = points(g.raw('profile'), g, 'profile');
      if (line.some(([r]) => r < 0)) g.fail('profile: nothing can be on the far side of the axis (the first number is 0 or more).');
      return [turned(line)];
    },
  },
  pipe: {
    takes: 'diameter, bore, path: [[x, y, z], ...] (its corners, from at, z along the axis), bend (radius of its middle line at each corner; left out: 1.5 diameters), closed: yes (back to its start); or loop (radius of its middle line) for a whole ring round the axis. As smooth as it needs to be by itself',
    work: (g) => {
      const r = g.n('diameter') / 2;
      const inner = g.n('bore', 0) / 2;
      if (inner >= r) g.fail('bore must be less than the diameter.');
      if (g.has('loop')) {
        const R = g.n('loop');
        if (R <= r) g.fail(`loop must be over ${r3(r)} mm, or the ring closes on itself.`);
        return [pipe(bentLine([[R, -R, 0], [R, R, 0], [-R, R, 0], [-R, -R, 0]], R, r, true, g), r, inner, true)];
      }
      const path = g.raw('path');
      const closed = isRing(g.raw('closed'));
      if (!Array.isArray(path) || path.length < (closed ? 3 : 2)) return g.fail(`path must be ${closed ? 'three' : 'two'} or more points [x, y, z].`);
      const line = path.map((q: unknown) => (Array.isArray(q) && q.length === 3 ? (q.map((c) => amount(c, 'mm', 'path', g.scope)) as V3) : g.fail('path: each point is [x, y, z], mm.')));
      const bend = g.n('bend', 3 * r);
      if (bend < r) g.fail(`bend must be at least ${r3(r)} mm, half the diameter, or the inside of the bend folds.`);
      return [pipe(bentLine(line, bend, r, closed, g), r, inner, closed)];
    },
  },
  spring: {
    takes: 'wire, coil (across, middle of the wire), turns (all told), length (as drawn)',
    work: (g) => {
      const [d, D, n, L] = [g.n('wire'), g.n('coil'), g.n('turns', undefined, 'rad'), g.n('length')];
      if (D <= 2 * d || n < 1) g.fail('coil must be over twice the wire, with a turn or more.');
      if (L < (n + 0.5) * d) g.fail(`closed up it is ${r3((n + 1) * d)} mm long: length cannot be ${L} mm.`);
      return [coil(d, D, n, L)];
    },
  },
  outline: {
    takes: 'points: [[across, up], ...], holes: [{ at: [across, up], diameter } or [[across, up], ...]], length',
    work: (g) => {
      const holes = ((g.raw('holes') as unknown[] | undefined) ?? []).map((h): P2[] => {
        if (Array.isArray(h)) return points(h, g, 'holes');
        const o = h as { at?: unknown[]; diameter?: unknown };
        if (!Array.isArray(o?.at) || o.at.length !== 2) return g.fail('holes: a round one is { at: [across, up], diameter }.');
        return round(amount(o.diameter, 'mm', 'diameter', g.scope) / 2, amount(o.at[0], 'mm', 'at', g.scope), amount(o.at[1], 'mm', 'at', g.scope));
      });
      return [flat(points(g.raw('points'), g, 'points'), g.n('length'), holes)];
    },
  },
  bolt: { takes: `size (${Object.keys(HEX).join(', ')}), length (under the head, which stands behind the start)`, work: (g) => { const [d, flats, head] = threadOf(g); return [flat(hex(flats), head, [], -head), flat(round(d / 2), g.n('length'))]; } },
  nut: { takes: `size (${Object.keys(HEX).join(', ')})`, work: (g) => { const [d, flats] = threadOf(g); return [flat(hex(flats), 0.8 * d, [round(d / 2)])]; } },
};

const isRing = (v: unknown) => v === true || v === 'yes';
const COMMON = ['make', 'name', 'color', 'material', 'at', 'axis', 'from', 'to', 'middle', 'turn', 'around', 'along'];
export const PLACING = 'Every one: at [x, y, z] (the middle of its start face; middle: true, of itself) with axis [x, y, z] (default up), or from and to; turn (degrees, anticlockwise with the axis pointing at you; 0 is +x upright, and level to the right when it lies); around { count, centre, axis, step } copies it in a circle, along { count, step } in a row down its axis';

const basisOf = (n: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
  const u = Math.hypot(n.x, n.y) < 1e-9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-n.y, n.x, 0).normalize();
  return [u, new THREE.Vector3().crossVectors(n, u)];
};

/** Makes the shapes one entry of a part file asks for, in the part's own numbers. */
export function makeShapes(spec: Record<string, unknown>, name: string, what: string, scope: Scope): Made[] {
  const fail = (text: string, hint?: string): never => { throw new DesignError(`${what}: ${text}`, hint); };
  const kind = String(spec.make);
  const maker = Object.hasOwn(MAKERS, kind) ? MAKERS[kind] : fail(`nothing makes a "${kind}".`, `make is one of ${Object.keys(MAKERS).join(', ')}.`);
  const hint = `${kind} takes ${maker.takes}. ${PLACING}.`;
  const strange = Object.keys(spec).filter((k) => !COMMON.includes(k) && !new RegExp(`\\b${k}\\b`).test(maker.takes));
  if (strange.length) fail(`${kind} does not take ${strange.join(', ')}.`, hint);
  const work = (v: unknown, unit: string, key: string) => {
    try {
      return amount(v, unit, key, scope);
    } catch (e) {
      return fail(e instanceof FormulaError ? e.message : String(e), hint);
    }
  };
  const vec = (key: string, v: unknown): V3 => (Array.isArray(v) && v.length === 3 ? (v.map((c) => work(c, 'mm', key)) as V3) : fail(`${key} must be [x, y, z].`, hint));
  let [at, n, length] = [vec('at', spec.at ?? [0, 0, 0]), new THREE.Vector3(0, 0, 1), null as number | null];
  if (spec.from !== undefined || spec.to !== undefined) {
    if (spec.at !== undefined || spec.axis !== undefined || spec.length !== undefined) fail('give from and to, or at with axis and length, not both.', hint);
    at = vec('from', spec.from);
    n = new THREE.Vector3(...vec('to', spec.to)).sub(new THREE.Vector3(...at));
    length = n.length();
    if (length < 1e-6) fail('from and to are the same point.');
  } else if (spec.axis !== undefined) n = new THREE.Vector3(...vec('axis', spec.axis));
  if (n.length() < 1e-9) fail('axis must point somewhere.');
  n.normalize();
  const g: In = {
    has: (key) => spec[key] !== undefined,
    raw: (key) => spec[key],
    scope,
    fail: (text, more) => fail(text, more ?? hint),
    n: (key, or, unit = 'mm') => {
      const v = key === 'length' && length !== null ? length : spec[key] === undefined ? or ?? fail(`${kind} needs ${key}.`, hint) : work(spec[key], unit, key);
      if (v <= 0 && !(or !== undefined && v === or) && !['backlash', 'roller', 'bore', 'inner'].includes(key)) fail(`${key} must be more than nothing.`);
      return v;
    },
  };
  const [u, v] = basisOf(n);
  let solids: Solid[];
  let turn: number;
  try {
    solids = maker.work(g);
    if (spec.turn !== undefined && spec.meshes !== undefined) fail('meshes works its turn out: leave turn away.');
    turn = maker.hold ? maker.hold(g, { at, n, u, v }) || (spec.turn === undefined ? 0 : work(spec.turn, 'deg', 'turn')) : spec.turn === undefined ? 0 : work(spec.turn, 'deg', 'turn');
  } catch (e) {
    if (e instanceof DesignError) throw e;
    return fail(e instanceof Error ? e.message : String(e), (e as { hint?: string }).hint ?? hint);
  }
  const ends = solids.flatMap((s) => ('points' in s ? [s.from, s.from + s.length] : s.vertices.map((p) => p[2])));
  if (spec.middle) at = new THREE.Vector3(...at).addScaledVector(n, -(ends.reduce((a, b) => Math.min(a, b)) + ends.reduce((a, b) => Math.max(a, b))) / 2).toArray() as V3;

  const row = (spec.along ?? null) as { count?: unknown; step?: unknown } | null;
  const ring = (spec.around ?? null) as { count?: unknown; centre?: unknown; axis?: unknown; step?: unknown } | null;
  const many = (o: { count?: unknown } | null, key: string) => { const c = o ? work(o.count, 'rad', `${key}.count`) : 1; return Number.isInteger(c) && c >= 1 && c <= 200 ? c : fail(`${key}.count must be a whole number, 1 to 200.`); };
  const [rows, rings] = [many(row, 'along'), many(ring, 'around')];
  const hub = new THREE.Vector3(...vec('around.centre', ring?.centre ?? [0, 0, 0]));
  const pole = new THREE.Vector3(...vec('around.axis', ring?.axis ?? [0, 0, 1])).normalize();
  const step = ring?.step === undefined ? 360 / rings : work(ring.step, 'deg', 'around.step');
  const out: Made[] = [];
  for (let i = 0; i < rings; i++) for (let k = 0; k < rows; k++) {
    const spin = new THREE.Quaternion().setFromAxisAngle(pole, i * step * RAD);
    const put = new THREE.Vector3(...at).addScaledVector(n, k * (row ? work(row.step, 'mm', 'along.step') : 0)).sub(hub).applyQuaternion(spin).add(hub);
    const [axis, across] = [n.clone().applyQuaternion(spin), u.clone().applyQuaternion(spin)];
    for (const [j, s] of solids.entries()) {
      const copy = i * rows + k;
      out.push({ name: `${name}${solids.length > 1 ? `_${['head', 'shank'][j] ?? j + 1}` : ''}${copy ? `_${copy + 1}` : ''}`, ...set(s, put, axis, across, turn * RAD) });
    }
  }
  return out;
}

/** One solid, set down: upright and level ones stay outlines that can be edited; a slanting or turned one is a mesh. */
function set(s: Solid, at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, turn: number): { flat: Extract<Made, { flat: unknown }>['flat'] } | { mesh: { vertices: V3[]; triangles: V3[] } } {
  const level = Math.abs(n.z) < 1e-7;
  const upright = Math.abs(n.z) > 1 - 1e-12;
  const [c, d] = [Math.cos(turn), Math.sin(turn)];
  const up = new THREE.Vector3().crossVectors(n, across);
  if ('points' in s && (level || upright)) {
    // Down is up from the other end, seen from behind.
    const down = upright && n.z < 0;
    const axis = down ? n.clone().negate() : n;
    const [u, v] = upright ? [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)] : basisOf(axis);
    const start = at.clone().addScaledVector(n, down ? s.from + s.length : s.from);
    const [ou, ov] = [upright ? at.x : 0, upright ? at.y : at.z];
    const put = (line: P2[]): Point2D[] => {
      const to = line.map(([x, y]) => {
        const w = across.clone().multiplyScalar(x * c - y * d).addScaledVector(up, x * d + y * c);
        return { x: r3(ou + w.dot(u)), y: r3(ov + w.dot(v)) };
      });
      return down ? to.reverse() : to;
    };
    return { flat: { points: put(s.points), holes: s.holes.map(put), extrusionHeight: r3(s.length), elevation: upright ? r3(start.z) : 0, ...(upright ? {} : { frame: { x: r3(start.x), y: r3(start.y), h: 0, angle: Math.atan2(axis.y, axis.x) } }) } };
  }
  const raw = 'points' in s ? pushed(s) : s;
  const vertices = raw.vertices.map(([x, y, z]) => at.clone().addScaledVector(across, x * c - y * d).addScaledVector(up, x * d + y * c).addScaledVector(n, z).toArray().map(r3) as V3);
  return { mesh: { vertices, triangles: raw.triangles } };
}

/** An outline pushed along its axis, as a closed surface. */
function pushed(s: Extract<Solid, { points: unknown }>): { vertices: V3[]; triangles: V3[] } {
  const turnTo = (line: P2[], ccw: boolean) => (THREE.ShapeUtils.isClockWise(line.map(([x, y]) => new THREE.Vector2(x, y))) === ccw ? [...line].reverse() : line);
  const loops = [turnTo(s.points, true), ...s.holes.map((h) => turnTo(h, false))];
  const all = loops.flat();
  const N = all.length;
  const vertices = [...all.map(([x, y]): V3 => [x, y, s.from]), ...all.map(([x, y]): V3 => [x, y, s.from + s.length])];
  const as2 = (l: P2[]) => l.map(([x, y]) => new THREE.Vector2(x, y));
  const triangles: V3[] = THREE.ShapeUtils.triangulateShape(as2(loops[0]), loops.slice(1).map(as2)).flatMap(([a, b, c]): V3[] => [[a, c, b], [a + N, b + N, c + N]]);
  let from = 0;
  for (const l of loops) {
    l.forEach((_, i) => { const [a, b] = [from + i, from + ((i + 1) % l.length)]; triangles.push([a, b, b + N], [a, b + N, a + N]); });
    from += l.length;
  }
  return { vertices, triangles };
}
