/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { compiled, namesIn, parse, type Node } from '../project/formula';
import { readable } from '../project/quantity';
import type { Dims } from '../project/units';
import { CalcError } from './calc';
import { isObject, list, margin, type Condition, type SumSheet } from './sheet';
import { solveLinear, type Equation } from './solver';
import { shower, told, asks, conditions, type Ask } from './answers';

/**
 * A sheet followed through time: some of its figures change at a rate its equations give (height at the speed, speed at force
 * over mass, warmth at heat over heat to warm it). Steps are as long as the sum allows (Dormand and Prince's pair); when parts
 * of it settle far quicker than the rest, it goes over to a stiff method (Shampine and Reichelt's ode23s).
 */

const TIME: Dims = [0, 0, 1];
const USE = 'over_time: { start: { height: "0 m", speed: "0 m/s" }, rates: { height: "speed", speed: "force / mass - g" }, for: "20 s", stop: "height < 0 m", when: ["speed > 100 m/s"], show: ["height", "speed"] }. Rates may use any name of the sheet, and time.';

export function overTime(sum: SumSheet, asked: unknown, wanted: Ask[], checks: Condition[]): unknown {
  if (!isObject(asked) || !isObject(asked.start) || !isObject(asked.rates)) throw new CalcError('over_time needs what it starts at and how quickly each changes.', USE);
  const strange = Object.keys(asked).filter((k) => !['start', 'rates', 'for', 'stop', 'when', 'show', 'rows'].includes(k));
  if (strange.length) throw new CalcError(`over_time does not take ${strange.join(', ')}.`, USE);
  const [start, rates] = [asked.start as Record<string, unknown>, asked.rates as Record<string, unknown>];
  const states = Object.keys(rates);
  const unmatched = [...states.filter((s) => !(s in start)), ...Object.keys(start).filter((s) => !(s in rates))];
  if (unmatched.length) throw new CalcError(`${unmatched.join(', ')} must have both a start and a rate.`, USE);
  const known = (n: string) => n === 'time' || states.includes(n) || sum.names.has(n) || sum.fixed.has(n);
  for (const s of states) {
    const q = sum.figure(String(start[s]), sum.names.get(s)?.unit, s);
    if (!q) throw new CalcError(`${s} must start at a figure.`, USE);
    sum.fixed.set(s, q.value);
    sum.dims.set(s, q.dims);
    const unit = /^-?[\d.]+(?:e[+-]?\d+)?\s*(\S.*)$/i.exec(String(start[s]).trim())?.[1];
    if (!sum.names.get(s)?.unit) sum.names.set(s, { ...(sum.names.get(s) ?? {}), ...(unit === '°C' ? { unit: 'C' } : unit ? { unit } : {}) });
  }
  sum.fixed.set('time', 0);
  sum.dims.set('time', TIME);
  sum.names.set('time', { unit: 's' });
  const rateNodes = states.map((s): Node => sum.read(parse(String(rates[s]), known, true)));
  const stop = asked.stop === undefined ? [] : conditions(sum, list(asked.stop));
  const when = conditions(sum, list(asked.when));
  const shown: Ask[] = [...wanted, ...asks(sum, list(asked.show)).filter((a) => !wanted.some((w) => w.name === a.name))];
  if (!shown.length) shown.push(...states.map((s) => ({ name: s, label: s })));
  const read = [...rateNodes.flatMap((n) => [...namesIn(n)]), ...[...stop, ...when, ...checks].flatMap((c) => [...namesIn(c.node)])];
  sum.fillBundles(read);
  // A rate has the kind of what it changes, for each second.
  const pretend: Equation[] = states.map((s, i) => ({ src: `rate of ${s}: ${String(rates[s])}`, left: { op: 'name', name: s }, right: { op: '*', a: rateNodes[i], b: { op: 'name', name: 'time' } }, names: new Set(), from: '' }));
  sum.settleKinds(pretend);
  const span = sum.figure(String(asked.for ?? '10 s'), 's', 'for');
  if (!span || !(span.value > 0)) throw new CalcError('for must be a time, such as "20 s".', USE);

  const need = [...new Set([...read, ...shown.map((a) => a.name)])].filter((n) => n !== 'time' && !states.includes(n) && !sum.fixed.has(n));
  const whole = sum.order(need);
  const short = need.filter((n) => !whole.settled.includes(n) && !sum.fixed.has(n));
  if (short.length) throw new CalcError(sum.missing(whole, short), USE);
  // Two sheets: what the rates hang on, worked out thousands of times, and everything shown, worked out at each row.
  const quick = whole.only(rateNodes.flatMap((n) => [...namesIn(n)]));
  const seen = whole.only([...need]);
  const places = new Map(whole.place);
  for (const n of ['time', ...states, ...read, ...shown.map((a) => a.name)]) if (!places.has(n)) places.set(n, places.size);
  const at = (n: string) => places.get(n)!;
  const x = new Float64Array(places.size + 1).fill(NaN);
  for (const [n, v] of sum.fixed) if (places.has(n)) x[at(n)] = v;
  const rate = rateNodes.map((n) => compiled(n, at));
  const [slots, clock] = [states.map(at), at('time')];
  let wrong: string | null = null;
  let begun = false;
  const f = (t: number, y: number[]): number[] => {
    x[clock] = t;
    for (let i = 0; i < slots.length; i++) x[slots[i]] = y[i];
    wrong = quick.run(x, begun);
    begun = true;
    return rate.map((r) => r(x));
  };
  const y0 = states.map((s) => sum.fixed.get(s)!);
  const first = f(0, y0);
  if (wrong || first.some((v) => !Number.isFinite(v))) throw new CalcError(`It cannot start: ${wrong ?? `the rate of ${states[first.findIndex((v) => !Number.isFinite(v))]} is no figure`}.`, USE);

  /** Everything at one moment. */
  let looked = false;
  const look = (t: number, y: number[]) => { x[clock] = t; slots.forEach((s, i) => (x[s] = y[i])); seen.run(x, looked, new Map()); looked = true; return Float64Array.from(x); };
  const tests = [...stop, ...when].map((c) => ({ c, spare: margin(c.node, at)!.spare }));
  const met = new Map<Condition, number>();
  const track = shown.map((a) => ({ a, i: at(a.name), most: [-Infinity, 0], least: [Infinity, 0], all: [] as [number, number][] }));
  const note = (t: number, z: Float64Array) => { for (const k of track) { const v = z[k.i]; if (!Number.isFinite(v)) continue; if (v > k.most[0]) k.most = [v, t]; if (v < k.least[0]) k.least = [v, t]; k.all.push([t, v]); } };
  const path: { t: number; y: number[]; z: Float64Array }[] = [];
  let held = tests.map(() => false);
  let ended: string | null = null;
  const onStep = (t0: number, a: number[], t1: number, b: number[], between: (t: number) => number[]): number | null => {
    let z = look(t1, b);
    let end: number | null = null;
    const now = tests.map(({ spare }) => spare(z) >= 0);
    tests.forEach(({ c, spare }, i) => {
      if (!now[i] || held[i] || (met.has(c) && !stop.includes(c))) return;
      let [lo, hi] = [t0, t1];
      for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (spare(look(m, between(m))) >= 0) hi = m; else lo = m; }
      if (!met.has(c)) met.set(c, hi);
      if (stop.includes(c) && t0 + (t1 - t0) > 0 && (end === null || hi < end)) { end = hi; ended = c.src; }
    });
    held = now;
    if (end !== null) { const yEnd = between(end); z = look(end, yEnd); note(end, z); path.push({ t: end, y: yEnd, z }); return end; }
    note(t1, z);
    path.push({ t: t1, y: b, z });
    return null;
  };
  const z0 = look(0, y0);
  held = tests.map(({ spare }) => spare(z0) >= 0);
  tests.forEach(({ c }, i) => { if (held[i] && when.includes(c)) met.set(c, 0); });
  note(0, z0);
  path.push({ t: 0, y: y0, z: z0 });
  const reset = () => { path.length = 1; met.clear(); ended = null; begun = false; looked = false; held = tests.map(({ spare }) => spare(z0) >= 0); for (const k of track) { k.all.length = 0; k.most = [-Infinity, 0]; k.least = [Infinity, 0]; } note(0, z0); };
  let done = follow(f, y0, span.value, onStep, 60000);
  if (!done.ok) { reset(); done = followStiff(f, y0, span.value, onStep, 20000); }
  const T = path[path.length - 1].t;
  if (!done.ok && path.length < 5) throw new CalcError(`It could not be followed past ${readable(T, TIME, 's')}: ${wrong ?? 'something changes without end there'}.`, 'Look at what the rates do at that moment, or stop it before then.');

  const show = shower(sum);
  const rows = Math.max(2, Math.min(60, Number(asked.rows ?? 12)));
  const picks = [...new Set(Array.from({ length: rows }, (_, i) => { const t = (T * i) / (rows - 1); return path.reduce((best, p, k) => (Math.abs(p.t - t) < Math.abs(path[best].t - t) ? k : best), 0); }))];
  const say = (a: Ask, v: number) => show(a.name, v, a.unit);
  const last = path[path.length - 1];
  const end = last.z;
  return {
    ended: `${readable(T, TIME, 's')}${ended ? `: ${ended}` : done.ok ? '' : `: it could not be followed further (${wrong ?? 'it changes without end'})`}`,
    at_the_end: Object.fromEntries(shown.map((a) => [a.label, say(a, end[at(a.name)])])),
    most_and_least: Object.fromEntries(track.map((k) => [k.a.label, `${say(k.a, k.most[0])} at ${readable(k.most[1], TIME, 's')}; ${say(k.a, k.least[0])} at ${readable(k.least[1], TIME, 's')}${rhythm(k.all)}`])),
    ...(when.length ? { when: Object.fromEntries(when.map((c) => [c.src, met.has(c) ? `from ${readable(met.get(c)!, TIME, 's')}` : 'never'])) } : {}),
    ...(checks.length ? { checks: checks.map((c) => { const { spare } = margin(c.node, at)!; const worst = path.reduce((w, p) => (spare(p.z) < spare(w.z) ? p : w), path[0]); const s = spare(worst.z); return { line: `${c.src}: ${s >= 0 ? `always, by ${(s * 100).toPrecision(2)}% at the closest` : `not at ${readable(worst.t, TIME, 's')}, by ${(-s * 100).toPrecision(2)}%`}`, pass: s >= 0 }; }) } : {}),
    rows: picks.map((k) => ({ time: readable(path[k].t, TIME, 's'), ...Object.fromEntries(shown.map((a) => [a.label, say(a, path[k].z[at(a.name)])])) })),
    ...told(sum, seen, end),
  };
}

/** How often it comes round, when it does. */
function rhythm(all: [number, number][]): string {
  if (all.length < 12) return '';
  const later = all.slice(Math.floor(all.length / 5));
  const [lo, hi] = [Math.min(...later.map((p) => p[1])), Math.max(...later.map((p) => p[1]))];
  if (hi - lo < 1e-6 * Math.max(Math.abs(hi), Math.abs(lo))) return '';
  const mid = (lo + hi) / 2;
  const up: number[] = [];
  for (let i = 1; i < all.length; i++) if (all[i - 1][1] < mid && all[i][1] >= mid) up.push(all[i - 1][0] + ((mid - all[i - 1][1]) / (all[i][1] - all[i - 1][1])) * (all[i][0] - all[i - 1][0]));
  if (up.length < 4) return '';
  const gaps = up.slice(1).map((t, i) => t - up[i]);
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  return Math.max(...gaps.map((g) => Math.abs(g / mean - 1))) < 0.05 ? `; it comes round every ${readable(mean, TIME, 's')} (${Number((1 / mean).toPrecision(4))} Hz)` : '';
}

type Rate = (t: number, y: number[]) => number[];
type OnStep = (t0: number, a: number[], t1: number, b: number[], between: (t: number) => number[]) => number | null;
const [RTOL, ROWS] = [1e-7, 400];
const sizeOf = (e: number[], a: number[], b: number[], scale: number[]) => Math.sqrt(e.reduce((s, v, i) => s + (v / (RTOL * Math.max(Math.abs(a[i]), Math.abs(b[i]), scale[i] * 1e-3) + 1e-300)) ** 2, 0) / e.length);
/** Cubic through both ends and both slopes. */
const cubic = (t0: number, a: number[], fa: number[], t1: number, b: number[], fb: number[]) => (t: number) => {
  const h = t1 - t0;
  const s = h ? (t - t0) / h : 0;
  const [h00, h10, h01, h11] = [(1 + 2 * s) * (1 - s) ** 2, s * (1 - s) ** 2, s * s * (3 - 2 * s), s * s * (s - 1)];
  return a.map((v, i) => h00 * v + h10 * h * fa[i] + h01 * b[i] + h11 * h * fb[i]);
};

function follow(f: Rate, y0: number[], T: number, onStep: OnStep, most: number): { ok: boolean } {
  const A = [[1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9], [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729], [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656], [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]];
  const E = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40];
  const C = [1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
  let [t, y] = [0, y0];
  let k1 = f(0, y0);
  const scale = y0.map(Math.abs);
  let h = Math.min(T / ROWS, T * 1e-4);
  for (let n = 0; n < most; n++) {
    if (t >= T * (1 - 1e-12)) return { ok: true };
    h = Math.min(h, T / ROWS, T - t);
    const k = [k1];
    for (let s = 0; s < 6; s++) k.push(f(t + C[s] * h, y.map((v, i) => v + h * A[s].reduce((q, a, j) => q + a * k[j][i], 0))));
    const next = y.map((v, i) => v + h * A[5].reduce((q, a, j) => q + a * k[j][i], 0));
    const err = sizeOf(y.map((_, i) => h * E.reduce((q, e, j) => q + e * k[j][i], 0)), y, next, scale);
    if (!(err <= 1)) {
      if (h < T * 1e-13) return { ok: false };
      // At a sudden change (a stage dropped, a stop hit) it goes over in the shortest step there is.
      if (h < T * 1e-9 && Number.isFinite(err)) { /* taken */ } else { h *= Number.isFinite(err) ? Math.max(0.1, 0.9 * err ** -0.2) : 0.1; continue; }
    }
    const end = onStep(t, y, t + h, next, cubic(t, y, k1, t + h, next, k[6]));
    if (end !== null) return { ok: true };
    t += h;
    y = next;
    k1 = f(t, y);
    y.forEach((v, i) => (scale[i] = Math.max(scale[i], Math.abs(v))));
    h *= Math.min(5, 0.9 * Math.max(err, 1e-9) ** -0.2);
  }
  return { ok: false };
}

function followStiff(f: Rate, y0: number[], T: number, onStep: OnStep, most: number): { ok: boolean } {
  const d = 1 / (2 + Math.SQRT2);
  const e32 = 6 + Math.SQRT2;
  const n = y0.length;
  const loose = 1e-4;
  let [t, y] = [0, y0];
  const scale = y0.map(Math.abs);
  let h = T * 1e-7;
  let f0 = f(0, y0);
  for (let it = 0; it < most; it++) {
    if (t >= T * (1 - 1e-12)) return { ok: true };
    h = Math.min(h, T / ROWS, T - t);
    const J: number[][] = Array.from({ length: n }, () => new Array<number>(n));
    for (let j = 0; j < n; j++) { const by = 1e-7 * Math.max(Math.abs(y[j]), scale[j] * 1e-3, 1e-12); const z = [...y]; z[j] += by; const g = f(t, z); for (let i = 0; i < n; i++) J[i][j] = (g[i] - f0[i]) / by; }
    const ft = f(t + 1e-6 * h, y).map((v, i) => (v - f0[i]) / (1e-6 * h));
    let took = false;
    for (let tries = 0; tries < 30 && !took; tries++) {
      const W = J.map((r, i) => r.map((v, j) => Number(i === j) - h * d * v));
      const solve = (b: number[]) => solveLinear(W, b);
      const k1 = solve(f0.map((v, i) => v + h * d * ft[i]));
      if (!k1) { h /= 4; continue; }
      const f1 = f(t + h / 2, y.map((v, i) => v + (h / 2) * k1[i]));
      const s2 = solve(f1.map((v, i) => v - k1[i]));
      if (!s2) { h /= 4; continue; }
      const k2 = s2.map((v, i) => v + k1[i]);
      const next = y.map((v, i) => v + h * k2[i]);
      const f2 = f(t + h, next);
      const k3 = solve(f2.map((v, i) => v - e32 * (k2[i] - f1[i]) - 2 * (k1[i] - f0[i]) + h * d * ft[i]));
      const err = k3 ? Math.sqrt(y.reduce((s, v, i) => s + (((h / 6) * (k1[i] - 2 * k2[i] + k3[i])) / (loose * Math.max(Math.abs(v), Math.abs(next[i]), scale[i] * 1e-3) + 1e-300)) ** 2, 0) / n) : Infinity;
      if (!(err <= 1)) { h *= Number.isFinite(err) ? Math.max(0.1, 0.8 * err ** (-1 / 3)) : 0.1; if (h < T * 1e-14) return { ok: false }; continue; }
      const end = onStep(t, y, t + h, next, cubic(t, y, f0, t + h, next, f2));
      if (end !== null) return { ok: true };
      t += h; y = next; f0 = f(t, y);
      y.forEach((v, i) => (scale[i] = Math.max(scale[i], Math.abs(v))));
      h *= Math.min(5, 0.8 * Math.max(err, 1e-9) ** (-1 / 3));
      took = true;
    }
    if (!took) return { ok: false };
  }
  return { ok: false };
}
