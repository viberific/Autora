/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import '../calc/functions';
import { compiled, parse, teach, workOut } from './formula';
import { FormulaError, amount, sameDims, type Quantity, type Scope } from './quantity';
import { NONE, describe } from './units';

/**
 * Lines written as formulas instead of points: `{ x: "e * cos(3 * t) + R * cos(t)", y: "...", t: ["0 deg", "360 deg"] }`. A
 * rotor's case, a spiral, a cam, a nozzle's bell, a wing's section: the formula is what an engineer knows, and how many points it
 * takes to look and fit like that is worked out here. Also what follows from such lines: a strip along one, a shape that fits
 * another through all of a motion, and a skin drawn over changing sections.
 */

export type P2 = [number, number];
export type V3 = [number, number, number];
export type Surface = { vertices: V3[]; triangles: V3[] };
export interface CurveSpec { x: unknown; y: unknown; z?: unknown; t: [unknown, unknown]; steps?: unknown }
export const isCurve = (v: unknown): v is CurveSpec => typeof v === 'object' && v !== null && !Array.isArray(v) && 't' in v;

/** Half the sections of a wing or a blade: how far back and how far up, for a turn round it from the tail over the top. */
const foilX = (t: number) => (1 + Math.cos(t)) / 2;
/** The usual four-figure sections (Jacobs, 1933), closed at the tail: thickness and arch as shares of the length, the arch 0.4 back. */
function foilY(t: number, thick: number, arch: number): number {
  const x = foilX(t);
  const half = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const line = x < 0.4 ? (arch / 0.16) * (0.8 * x - x * x) : (arch / 0.36) * (0.2 + 0.8 * x - x * x);
  return line + (Math.sin(t) >= 0 ? half : -half);
}
const share = (n: string, count: number, f: (...a: number[]) => number) => ({ least: count, work: (a: number[]) => f(...a), dims: (d: (typeof NONE)[]) => { if (d.some((x) => !sameDims(x, NONE))) throw new FormulaError(`${n}() takes angles and plain shares.`); return NONE; } });
teach({ foil_x: share('foil_x', 1, foilX), foil_y: share('foil_y', 3, foilY) });

/** A formula of some letters, as a function in SI, checked to be a length (or an angle, `unit` rad). A plain number is mm. */
export function along(text: unknown, letters: Record<string, Quantity>, scope: Scope, what: string, angle = false): (...at: number[]) => number {
  const names = Object.keys(letters);
  if (typeof text === 'number') { const v = angle ? (text * Math.PI) / 180 : text / 1000; return () => v; }
  if (typeof text !== 'string') throw new FormulaError(`${what} must be a formula of ${names.join(' and ')}.`);
  const own = new Map<string, Quantity | number>();
  const look = (n: string) => { if (names.includes(n)) return letters[n]; const v = scope(n); if (v !== undefined) own.set(n, v); return v; };
  const node = parse(text, (n) => look(n) !== undefined);
  const got = workOut(node, look, text);
  const want = angle ? NONE : ([1, 0, 0] as typeof NONE);
  const plain = !angle && got.bare;
  if (!sameDims(got.dims, want) && !(plain || got.value === 0)) throw new FormulaError(`${what}: "${text}" is ${describe(got.dims)}, not ${angle ? 'an angle' : 'a length'}`);
  const places = new Map<string, number>(names.map((n, i) => [n, i]));
  const x: number[] = names.map(() => 0);
  const f = compiled(node, (n) => { let i = places.get(n); if (i === undefined) { i = x.length; places.set(n, i); const v = own.get(n)!; x.push(typeof v === 'number' ? v : v.value); } return i; });
  const k = plain && !sameDims(got.dims, want) ? 1e-3 : 1;
  return (...at) => { for (let i = 0; i < names.length; i++) x[i] = at[i]; return f(x) * k; };
}

/** From one figure to another, both of a kind. */
export function rangeOf(v: unknown, scope: Scope, what: string): { from: Quantity; to: Quantity } {
  if (!Array.isArray(v) || v.length !== 2) throw new FormulaError(`${what} must be [from, to], such as ["0 deg", "360 deg"].`);
  const one = (t: unknown): Quantity => {
    if (typeof t === 'number') return { value: t, dims: NONE };
    if (typeof t !== 'string') throw new FormulaError(`${what} must be [from, to], such as ["0 deg", "360 deg"], not ${JSON.stringify(t)?.slice(0, 80) ?? 'nothing'}`);
    const { value, dims } = workOut(parse(t, (n) => scope(n) !== undefined), scope, t);
    return { value, dims };
  };
  const [from, to] = [one(v[0]), one(v[1])];
  if (!sameDims(from.dims, to.dims)) { if (from.value === 0) from.dims = to.dims; else if (to.value === 0) to.dims = from.dims; else throw new FormulaError(`${what}: its ends are not the same kind.`); }
  if (from.value === to.value) throw new FormulaError(`${what}: it starts where it ends.`);
  return { from, to };
}

/** The points of a line, mm, as many as it takes to be true to a five-thousandth of its size. A line that comes back to its start is not closed twice. */
export function drawn(spec: CurveSpec, scope: Scope, what: string): number[][] {
  const { from, to } = rangeOf(spec.t, scope, `${what} t`);
  const axes = [spec.x, spec.y, ...(spec.z === undefined ? [] : [spec.z])].map((f, i) => along(f, { t: from }, scope, `${what} ${'xyz'[i]}`));
  const at = (t: number) => axes.map((f) => { const v = f(t) * 1000; if (!Number.isFinite(v)) throw new FormulaError(`${what}: it is no figure at t = ${t.toPrecision(4)}`); return v; });
  const asked = spec.steps === undefined ? 0 : amount(spec.steps, 'rad', `${what} steps`, scope);
  const [a, b] = [from.value, to.value];
  const first = asked || 48;
  const ts = Array.from({ length: first + 1 }, (_, i) => a + ((b - a) * i) / first);
  let line = ts.map((t) => ({ t, p: at(t) }));
  if (!asked) {
    const size = Math.max(...axes.map((_, k) => Math.max(...line.map((q) => q.p[k])) - Math.min(...line.map((q) => q.p[k]))));
    const near = size / 5000;
    for (let pass = 0; pass < 6 && line.length < 900; pass++) {
      let grew = false;
      line = line.flatMap((q, i) => {
        const next = line[i + 1];
        if (!next) return [q];
        const t = (q.t + next.t) / 2;
        const m = at(t);
        const off = Math.hypot(...m.map((v, k) => v - (q.p[k] + next.p[k]) / 2));
        if (off <= near) return [q];
        grew = true;
        return [q, { t, p: m }];
      });
      if (!grew) break;
    }
  }
  const out = line.map((q) => q.p);
  const size = Math.max(...out.flat().map(Math.abs), 1e-9);
  return out.length > 3 && Math.hypot(...out[0].map((v, k) => v - out[out.length - 1][k])) < 1e-7 * size ? out.slice(0, -1) : out;
}

/** A strip of one thickness along an open line: a spiral spring, a leaf, a rib. */
export function strip(line: P2[], thick: number): P2[] {
  const way = line.map((_, i): P2 => { const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  const side = (k: number) => line.map(([x, y], i): P2 => [x - (k * thick * way[i][1]) / 2, y + (k * thick * way[i][0]) / 2]);
  return [...side(-1), ...side(1).reverse()];
}

const kept = new Map<string, P2[]>();
/**
 * The biggest shape that never cuts another as it goes through a motion: from its own middle, each way out, as far as the other
 * shape ever comes nearest. `moves`: where its middle is and how it is turned, seen from the other, all through `s`. A rotor inside
 * its case, a lobe or a tooth beside its mate: the same sum.
 */
export function fitted(other: P2[], moves: (s: number) => [x: number, y: number, turn: number], s: [number, number], gap: number, most: number): P2[] {
  const steps = 360;
  const poses = Array.from({ length: steps }, (_, i) => moves(s[0] + ((s[1] - s[0]) * i) / steps));
  const key = JSON.stringify([other, poses[0], poses[7], poses[101], poses[251], gap, most]);
  const had = kept.get(key);
  if (had) return had;
  const rays = 360;
  const far = new Float64Array(rays).fill(most);
  const n = other.length;
  const [ax, ay] = [new Float64Array(n + 1), new Float64Array(n + 1)];
  for (const [mx, my, turn] of poses) {
    const [c, d] = [Math.cos(turn), Math.sin(turn)];
    for (let i = 0; i <= n; i++) { const [x, y] = other[i % n]; const [u, v] = [x - mx, y - my]; ax[i] = u * c + v * d; ay[i] = -u * d + v * c; }
    // Each side of the other shape is met by the few rays that lie between its ends.
    for (let i = 0; i < n; i++) {
      const [x0, y0, x1, y1] = [ax[i], ay[i], ax[i + 1], ay[i + 1]];
      const a0 = Math.atan2(y0, x0);
      let turnBy = Math.atan2(y1, x1) - a0;
      if (turnBy > Math.PI) turnBy -= 2 * Math.PI; else if (turnBy < -Math.PI) turnBy += 2 * Math.PI;
      const [lo, hi] = turnBy > 0 ? [a0, a0 + turnBy] : [a0 + turnBy, a0];
      const area = x0 * y1 - x1 * y0;
      for (let k = Math.ceil((lo * rays) / (2 * Math.PI)); k <= (hi * rays) / (2 * Math.PI); k++) {
        const a = (2 * Math.PI * k) / rays;
        const across = Math.cos(a) * (y1 - y0) - Math.sin(a) * (x1 - x0);
        if (Math.abs(across) < 1e-12) continue;
        const r = area / across;
        const at = ((k % rays) + rays) % rays;
        if (r > 0 && r < far[at]) far[at] = r;
      }
    }
  }
  if (far.some((r) => !Number.isFinite(r) || r <= gap)) throw new FormulaError(far.some((r) => !Number.isFinite(r)) ? 'fitted: some way out from its middle the other shape is never met: say most, the radius it is cut from' : 'fitted: the other shape comes over its middle, so nothing fits there');
  const out = Array.from(far, (r, k): P2 => { const [before, after] = [far[(k + rays - 1) % rays], far[(k + 1) % rays]]; const lean = Math.atan2(((after - before) * rays) / (4 * Math.PI), r); const q = r - gap / Math.max(0.3, Math.cos(lean)); const a = (2 * Math.PI * k) / rays; return [q * Math.cos(a), q * Math.sin(a)]; });
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  kept.set(key, out);
  return out;
}

/** A skin over sections that change along the axis, shut at both ends: rings of the same number of points, one after another. */
export function skin(rings: V3[][], cap: (ring: P2[]) => [number, number, number][]): Surface {
  const n = rings[0].length;
  const area = rings[Math.floor(rings.length / 2)].reduce((s, [x, y], i, r) => { const [u, v] = r[(i + 1) % n]; return s + x * v - u * y; }, 0);
  const up = rings[rings.length - 1][0][2] > rings[0][0][2];
  const all = area > 0 === up ? rings : rings.map((r) => [...r].reverse());
  const vertices = all.flat();
  const triangles: V3[] = [];
  for (let i = 0; i + 1 < all.length; i++) for (let j = 0; j < n; j++) { const [a, b] = [i * n + j, i * n + ((j + 1) % n)]; triangles.push([a, b, b + n], [a, b + n, a + n]); }
  const last = (all.length - 1) * n;
  // Capped with the winding each end asks for, whatever way the triangles come.
  const lid = (ring: V3[], from: number, out: boolean) => { for (const [a, b, c] of cap(ring.map(([x, y]): P2 => [x, y]))) { const [p, q, r] = [ring[a], ring[b], ring[c]]; const turns = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0; triangles.push(turns === (out === up) ? [from + a, from + b, from + c] : [from + a, from + c, from + b]); } };
  lid(all[0], 0, false);
  lid(all[all.length - 1], last, true);
  return { vertices, triangles };
}
