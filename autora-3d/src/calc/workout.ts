/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { namesIn } from '../project/formula';
import { readable } from '../project/quantity';
import { NONE, unitOf, type Quantity } from '../project/units';
import { asks, conditions, judged, shower, sideOf, told, type Ask } from './answers';
import { bestOf } from './best';
import { CalcError } from './calc';
import { overTime } from './overtime';
import { SumSheet, isObject, list, margin, sayWhy, type Asked, type Condition } from './sheet';
import type { Sheet } from './solver';

/**
 * `work_out`: any sum at all. What is known, the laws it goes by (and equations of its own), what to find; the rest follows,
 * whichever way round. Then the same sheet over a table, over time, over how far each size may be off, or searched for the best.
 */

export interface Wanted extends Asked { find?: unknown; check?: unknown; table?: unknown; over_time?: unknown; best?: unknown; matters?: unknown }
const TAKES = ['given', 'laws', 'equations', 'find', 'check', 'guess', 'table', 'over_time', 'best', 'matters'];

export function workOut(asked: unknown): unknown {
  if (!isObject(asked)) throw new CalcError('work_out takes an object.', USE);
  const strange = Object.keys(asked).filter((k) => !TAKES.includes(k));
  if (strange.length) throw new CalcError(`work_out does not take ${strange.join(', ')}.`, USE);
  return sayWhy(() => run(asked as Wanted));
}

/** The same, for whoever goes on working with it: the answers as quantities, and each check with how much it has to spare (a share of it; below 0 it fails). */
export interface RawSum { found: Record<string, string>; values: Map<string, Quantity>; checks: { src: string; line: string; spare: number }[]; outside: string[] }
export function workOutRaw(asked: unknown): RawSum {
  if (isObject(asked)) for (const k of ['table', 'over_time', 'best']) if (asked[k] !== undefined) throw new CalcError(`A plan's sum gives figures to hold against its checks, so it takes no ${k}.`, 'Use design_calculate for that, and put the size it gives into the design.');
  const out: RawSum = { found: {}, values: new Map(), checks: [], outside: [] };
  const seen = sayWhy(() => { const strange = isObject(asked) ? Object.keys(asked).filter((k) => !TAKES.includes(k)) : ['that']; if (strange.length) throw new CalcError(`A sum does not take ${strange.join(', ')}.`, USE); return run(asked as Wanted, out); }) as { found: Record<string, string>; checks?: { line: string }[]; OUTSIDE?: string[]; DISAGREES?: string[] };
  out.found = seen.found;
  out.checks.forEach((c, i) => { c.line = seen.checks![i].line; });
  out.outside = [...(seen.OUTSIDE ?? []), ...(seen.DISAGREES ?? [])];
  return out;
}

function run(asked: Wanted, raw?: RawSum): unknown {
  const sum = new SumSheet(asked);
  const wanted = asks(sum, list(asked.find));
  const checks = conditions(sum, list(asked.check));
  if (!sum.equations.length && !checks.length && !asked.over_time) throw new CalcError('There is nothing to work out: no laws and no equations.', USE);
  sum.fillBundles(checks.flatMap((c) => [...namesIn(c.node)]));
  if (asked.over_time !== undefined) return overTime(sum, asked.over_time, wanted, checks);
  if (asked.best !== undefined) return bestOf(sum, asked.best, wanted, checks);
  sum.settleKinds();
  const inChecks = checks.flatMap((c) => [...namesIn(c.node)]);
  const names = wanted.map((w) => w.name);
  const full = sum.order(names, []);
  if (asked.table !== undefined) return table(sum, full, asked.table, wanted, checks);
  if (names.length && names.some((n) => !full.settled.includes(n) && !sum.fixed.has(n))) throw new CalcError(sum.missing(full, names.filter((n) => !full.settled.includes(n) && !sum.fixed.has(n))), USE);
  const sheet = names.length ? full.only([...names, ...inChecks]) : full;
  const x = sum.start(sheet);
  const bad = new Map<string, string>();
  sheet.run(x, false, bad);
  const show = shower(sum);
  for (const n of names) if (!Number.isFinite(x[sheet.place.get(n)!])) throw new CalcError(`${[...new Set(bad.values())].join('; ') || `${n} comes out as no figure`}.`, 'Look at the figures given, or say about where it lies: guess: { name: "5 mm" } or "1 mm..50 mm".');
  const answers: Ask[] = wanted.length ? wanted : sheet.settled.map((n) => ({ name: n, label: n }));
  const spread = sum.off.size ? spreads(sum, sheet, x, answers.map((a) => a.name)) : null;
  const found = Object.fromEntries(answers.map((a) => {
    const v = x[sheet.place.get(a.name) ?? 0];
    const off = spread?.get(a.name);
    return [a.label, `${show(a.name, v, a.unit)}${off ? ` (± ${off.map((o) => readable(o, sum.dims.get(a.name) ?? NONE, a.unit ?? plainUnit(sum.names.get(a.name)?.unit))).join(' likely, ± ')} at worst)` : ''}`];
  }));
  if (raw) {
    for (const a of answers) raw.values.set(a.label, { value: x[sheet.place.get(a.name) ?? 0], dims: sum.dims.get(a.name) ?? NONE });
    for (const c of checks) raw.checks.push({ src: c.src, line: c.src, spare: margin(c.node, (n) => sheet.place.get(n) ?? x.length - 1)!.spare(x) });
  }
  const others = Object.fromEntries([...sheet.others].filter(([n, v]) => v.length && answers.some((a) => a.name === n)).map(([n, v]) => [n, v.map((y) => show(n, y))]));
  const open = names.length ? [] : full.open;
  return {
    found,
    ...(checks.length ? { checks: checks.map((c) => { const { dims, unit } = sideOf(sum, c); const j = judged(c, sheet, x, dims, unit); return { line: `${j.line}${Number.isFinite(j.spare) ? `, ${Math.abs(j.spare * 100).toPrecision(2)}% ${j.spare >= 0 ? 'to spare' : 'over'}` : ' (not known)'}`, pass: j.spare >= 0 }; }) } : {}),
    ...told(sum, sheet, x),
    ...(Object.keys(others).length ? { also: others } : {}),
    ...(asked.matters ? { matters: matters(sum, sheet, x, answers) } : {}),
    ...(open.length ? { still_open: open.map((n) => sum.tell(n)) } : {}),
    ...(bad.size ? { could_not: [...new Set(bad.values())] } : {}),
  };
}


const plainUnit = (u?: string) => (u === 'C' ? 'K' : u);

/** How far each answer may be off, likely and at worst, when each figure is off by what it says. */
function spreads(sum: SumSheet, sheet: Sheet, x: Float64Array, names: string[]): Map<string, [number, number]> {
  const sums = new Map(names.map((n) => [n, [0, 0] as [number, number]]));
  for (const [g, by] of sum.off) {
    const i = sheet.place.get(g);
    if (i === undefined) continue;
    const move = new Map(names.map((n) => [n, 0]));
    for (const k of [-1, 1]) {
      const y = Float64Array.from(x);
      y[i] += k * by;
      if (!sheet.run(y, true)) for (const n of names) { const j = sheet.place.get(n)!; move.set(n, Math.max(move.get(n)!, Math.abs(y[j] - x[j]))); }
    }
    for (const n of names) { const s = sums.get(n)!; s[0] = Math.hypot(s[0], move.get(n)!); s[1] += move.get(n)!; }
  }
  return new Map([...sums].filter(([, s]) => s[1] > 0));
}

/** For each answer, what it hangs on most: by how many per cent it moves for one per cent more of each figure. */
function matters(sum: SumSheet, sheet: Sheet, x: Float64Array, answers: Ask[]): Record<string, string> {
  const by = new Map(answers.map((a) => [a, [] as [string, number][]]));
  for (const g of sum.fixed.keys()) {
    const i = sheet.place.get(g);
    if (i === undefined || !x[i]) continue;
    const y = Float64Array.from(x);
    y[i] *= 1.001;
    if (sheet.run(y, true)) continue;
    for (const [a, l] of by) { const j = sheet.place.get(a.name)!; const s = (y[j] / x[j] - 1) / 0.001; if (Math.abs(s) > 0.05) l.push([g, s]); }
  }
  return Object.fromEntries([...by].filter(([, l]) => l.length).map(([a, l]) => [a.label, l.sort((p, q) => Math.abs(q[1]) - Math.abs(p[1])).slice(0, 6).map(([n, s]) => `${n} ${s > 0 ? '+' : ''}${Number(s.toPrecision(2))}%`).join(', ')]));
}

/** The same sheet for several values of one figure, or several materials. */
function table(sum: SumSheet, first: Sheet, asked: unknown, wanted: Ask[], checks: Condition[]): unknown {
  if (!isObject(asked) || Object.keys(asked).some((k) => k !== 'steps' && k in asked && !isVary(asked[k]))) throw new CalcError('table takes the figure to change and its values: { bore: "20 mm..60 mm", steps: 9 } or { steel: ["4140", "6061-T6"] }.');
  const steps = Math.max(2, Math.min(60, Number(asked.steps ?? 9)));
  const vary = Object.entries(asked).filter(([k]) => k !== 'steps');
  if (vary.length !== 1) throw new CalcError('table changes one figure at a time.');
  const [name, what] = vary[0];
  const values = Array.isArray(what) ? what : spanOf(sum, name, String(what), steps);
  const bundle = sum.bundles.get(name) ?? (Object.hasOwn({ material: 1, gas: 1, liquid: 1 }, name) ? sum.bundles.get('') : undefined);
  const show = shower(sum);
  const names = wanted.map((w) => w.name);
  const was = bundle?.name;
  const rows = values.map((v) => {
    if (bundle) {
      bundle.name = String(v);
      const own = name === (sum.bundles.get('') === bundle ? '' : name) ? `${name}.` : '';
      for (const [n, k] of sum.names) if (k.from === was || values.includes(k.from)) if (own ? n.startsWith(own) : true) sum.fixed.delete(n);
      sum.fillBundles(checks.flatMap((c) => [...namesIn(c.node)]));
    } else {
      const q = typeof v === 'number' && !sum.names.get(name)?.unit ? { value: v, dims: sum.dims.get(name) ?? NONE } : sum.figure(String(v), sum.names.get(name)?.unit, name);
      if (!q) throw new CalcError(`${name}: "${String(v)}" is not a figure.`);
      sum.fixed.set(name, q.value);
    }
    const sheet = sum.order(names);
    const short = names.filter((n) => !sheet.settled.includes(n) && !sum.fixed.has(n));
    if (short.length) throw new CalcError(sum.missing(sheet, short), USE);
    const need = names.length ? sheet.only([...names, ...checks.flatMap((c) => [...namesIn(c.node)])]) : sheet;
    const x = sum.start(need);
    const bad = new Map<string, string>();
    need.run(x, false, bad);
    const cells = (wanted.length ? wanted : need.settled.slice(0, 8).map((n) => ({ name: n, label: n } as Ask))).map((a) => [a.label, show(a.name, x[need.place.get(a.name)!], a.unit)]);
    const lines = checks.map((c) => margin(c.node, (n) => need.place.get(n) ?? x.length - 1)!.spare(x) >= 0);
    const out = told(sum, need, x).OUTSIDE;
    return { [name]: typeof v === 'string' ? v : show(name, sum.fixed.get(name)!), ...Object.fromEntries(cells), ...(checks.length ? { holds: lines.every(Boolean) ? 'all' : `not ${checks.filter((_, i) => !lines[i]).map((c) => c.src).join(', ')}` } : {}), ...(out ? { OUTSIDE: out } : {}) };
  });
  const { took, assumes } = told(sum, first, sum.start(first)) as { took?: string[]; assumes?: string[] };
  return { table: rows, ...(took ? { took } : {}), ...(assumes ? { assumes } : {}) };
}
const isVary = (v: unknown) => typeof v === 'string' || Array.isArray(v);
/** "20 mm..60 mm" in so many steps, even, or by equal shares when the ends are far apart. */
function spanOf(sum: SumSheet, name: string, text: string, steps: number): number[] {
  const ends = text.split('..').map((t) => sum.figure(t.trim(), sum.names.get(name)?.unit, name)?.value);
  if (ends.length !== 2 || ends.some((e) => e === undefined)) throw new CalcError(`${name}: write its values as a list, or "from..to".`);
  const [a, b] = ends as number[];
  const u = sum.names.get(name)?.unit;
  const far = a > 0 && b / a >= 50;
  return Array.from({ length: steps }, (_, i) => { const v = far ? a * (b / a) ** (i / (steps - 1)) : a + ((b - a) * i) / (steps - 1); return u === 'C' ? v - 273.15 : u && u !== '-' ? v / unitOf(u)!.value : v; });
}

export const USE = 'work_out { given: { bore: "90 mm", steel: { material: "4140", at: "200 °C" }, air: { gas: "air", at: "20 °C", pressure: "1 bar" } }, laws: ["thin_tank", { law: "bending", as: "arm", with: { force: "push" } }], equations: ["push = pressure * pi / 4 * bore^2"], find: ["push", "arm.stress in MPa"], check: ["arm.stress < steel.strength / 2"] }; and table, over_time, best, matters. design_calculate what "work_out" says it all.';
