/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { namesIn } from '../project/formula';
import { CalcError } from './calc';
import { isObject, list, margin, type Condition, type SumSheet } from './sheet';
import type { Sheet } from './solver';
import { asks, conditions, shower, told, type Ask } from './answers';

/**
 * The best a sheet can do: some of its figures free within a range (or out of a list of materials), one figure to be as small
 * or as great as it can, and conditions that must hold. It looks everywhere first (differential evolution, the same way every
 * time), then goes in on the best (Nelder and Mead), so a hollow, a wall and a material can all be settled at once.
 */

const USE = 'best: { least: "mass" (or most: "power"), by: { wall: "1 mm..20 mm", teeth: "10..60 whole", steel: ["4140", "6061-T6", "titanium"] }, keep: ["stress < steel.strength / 2", "bends < 2 mm"] }';

interface Free { name: string; lo: number; hi: number; log: boolean; whole: boolean }

export function bestOf(sum: SumSheet, asked: unknown, wanted: Ask[], checks: Condition[]): unknown {
  if (!isObject(asked) || !isObject(asked.by) || (asked.least === undefined) === (asked.most === undefined)) throw new CalcError('best needs least or most, and by: what may change.', USE);
  const strange = Object.keys(asked).filter((k) => !['least', 'most', 'by', 'keep'].includes(k));
  if (strange.length) throw new CalcError(`best does not take ${strange.join(', ')}.`, USE);
  const by = Object.entries(asked.by);
  const [goal] = asks(sum, [String(asked.least ?? asked.most)]);
  const sign = asked.least !== undefined ? 1 : -1;
  const free: Free[] = [];
  const picks: { name: string; of: string[] }[] = [];
  for (const [name, v] of by) {
    if (Array.isArray(v) && (sum.bundles.has(name) || (name === 'material' && sum.bundles.has('')))) { picks.push({ name: name === 'material' && !sum.bundles.has(name) ? '' : name, of: v.map(String) }); continue; }
    const m = /^(.*?)\.\.(.*?)(\s+whole)?$/.exec(String(v));
    const ends = m ? [m[1], m[2]].map((t) => sum.figure(t.trim(), sum.names.get(name)?.unit, name)) : [];
    if (ends.length !== 2 || ends.some((e) => !e) || !(ends[1]!.value > ends[0]!.value)) throw new CalcError(`by ${name}: write "from..to" (add "whole" for whole numbers), or a list for a material.`, USE);
    const [lo, hi] = ends.map((e) => e!.value);
    free.push({ name, lo, hi, log: lo > 0 && hi / lo > 8 && !m![3], whole: !!m![3] });
    sum.fixed.set(name, lo);
    sum.dims.set(name, ends[0]!.dims);
    const unit = /[\d.]\s*([^\d\s.][^\s]*)\s*$/.exec(m![2])?.[1];
    if (!sum.names.get(name)?.unit) sum.names.set(name, { ...(sum.names.get(name) ?? {}), ...(unit ? { unit } : {}) });
  }
  const keep = [...conditions(sum, list(asked.keep)), ...checks];
  sum.fillBundles(keep.flatMap((c) => [...namesIn(c.node)]));
  sum.settleKinds();
  const show = shower(sum);
  const combos = picks.reduce<Record<string, string>[]>((all, p) => all.flatMap((c) => p.of.map((v) => ({ ...c, [p.name]: v }))), [{}]);
  if (combos.length > 200) throw new CalcError(`That is ${combos.length} ways to choose materials: 200 at most.`);
  const need = [goal.name, ...wanted.map((w) => w.name), ...keep.flatMap((c) => [...namesIn(c.node)])];
  let best: { score: Score; combo: Record<string, string>; x: Float64Array; sheet: Sheet } | null = null;
  const others: { combo: Record<string, string>; score: Score }[] = [];
  for (const combo of combos) {
    for (const [name, v] of Object.entries(combo)) {
      const b = sum.bundles.get(name)!;
      const was = b.name;
      for (const [n, k] of sum.names) if (k.from === was && (!name || n.startsWith(`${name}.`))) sum.fixed.delete(n);
      b.name = v;
    }
    sum.fillBundles(keep.flatMap((c) => [...namesIn(c.node)]));
    const whole = sum.order([...new Set(need)]);
    const short = [...new Set(need)].filter((n) => !whole.settled.includes(n) && !sum.fixed.has(n));
    if (short.length) throw new CalcError(sum.missing(whole, short), USE);
    const sheet = whole.only(need);
    const x = sum.start(sheet);
    const slots = free.map((v) => sheet.place.get(v.name));
    if (slots.some((s) => s === undefined)) throw new CalcError(`${free.filter((_, i) => slots[i] === undefined).map((v) => v.name).join(', ')} changes nothing here: no equation reads it.`);
    const at = (n: string) => sheet.place.get(n) ?? x.length - 1;
    const good = sum.good.filter((c) => [...namesIn(c.node)].every((n) => sheet.settled.includes(n) || sum.fixed.has(n)));
    const tests = [...keep, ...good].map((c) => margin(c.node, at)).filter((m) => m !== null);
    const g = at(goal.name);
    const score = (u: number[]): Score => {
      free.forEach((v, i) => { const w = v.log ? v.lo * (v.hi / v.lo) ** u[i] : v.lo + (v.hi - v.lo) * u[i]; x[slots[i]!] = v.whole ? Math.round(w) : w; });
      const bad = sheet.run(x, false);
      if (bad) return { over: 1e6, goal: Infinity };
      let over = 0;
      for (const t of tests) { const s = t.spare(x); over += Number.isFinite(s) ? Math.max(0, -s - 1e-9) : 10; }
      return { over, goal: Number.isFinite(x[g]) ? sign * x[g] : Infinity };
    };
    const u = search(score, free.length);
    const s = score(u);
    others.push({ combo, score: s });
    if (!best || better(s, best.score)) best = { score: s, combo, x: Float64Array.from(x), sheet };
  }
  const { score, combo, x, sheet } = best!;
  for (const [name, v] of Object.entries(combo)) sum.bundles.get(name)!.name = v;
  const at = (n: string) => x[sheet.place.get(n)!];
  const near = keep.map((c) => ({ c, s: margin(c.node, (n) => sheet.place.get(n) ?? x.length - 1)!.spare(x) }));
  const settings = Object.fromEntries([...Object.entries(combo).map(([n, v]) => [n || 'material', v]), ...free.map((v) => [v.name, show(v.name, at(v.name))])]);
  const ends = free.filter((v) => Math.abs(at(v.name) - v.lo) < 0.005 * (v.hi - v.lo) || Math.abs(at(v.name) - v.hi) < 0.005 * (v.hi - v.lo)).map((v) => v.name);
  const name = (c: Record<string, string>) => Object.values(c).join(', ');
  const line = { ...(asked.least !== undefined ? { least: goal.label } : { most: goal.label }), [goal.label]: show(goal.name, at(goal.name), goal.unit) };
  return {
    ...(score.over > 1e-6 ? { NONE_WILL_DO: `Nothing in that range keeps ${near.filter((n) => n.s < -1e-6).map((n) => n.c.src).join(' and ') || 'every law inside its bounds'}. The closest:` } : {}),
    best: line,
    with: settings,
    ...(wanted.length ? { found: Object.fromEntries(wanted.map((a) => [a.label, show(a.name, at(a.name), a.unit)])) } : {}),
    held_by: near.filter((n) => Math.abs(n.s) < 0.01).map((n) => n.c.src),
    ...(ends.length ? { at_the_end_of_its_range: ends } : {}),
    ...(combos.length > 1 ? { ranked: others.sort((a, b) => (better(a.score, b.score) ? -1 : 1)).slice(0, 12).map((o) => `${name(o.combo)}: ${o.score.over > 1e-6 ? 'none will do' : show(goal.name, sign * o.score.goal, goal.unit)}`) } : {}),
    ...told(sum, sheet, x),
  };
}

interface Score { over: number; goal: number }
const better = (a: Score, b: Score) => (a.over > 1e-9 || b.over > 1e-9 ? a.over < b.over : a.goal < b.goal);

/** The best point of a box from 0 to 1 each way, looked for the same way every time. */
function search(score: (u: number[]) => Score, n: number): number[] {
  if (!n) return [];
  let seed = 12345;
  const rand = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const count = Math.max(20, Math.min(60, 12 * n));
  const crowd = Array.from({ length: count }, (_, k) => Array.from({ length: n }, (__, i) => (n === 1 ? k / (count - 1) : k < 2 ** Math.min(n, 4) ? (k >> i) & 1 : rand())));
  const scores = crowd.map(score);
  const rounds = n === 1 ? 25 : 60 + 25 * n;
  for (let r = 0; r < rounds; r++) {
    let top = 0;
    for (let k = 1; k < count; k++) if (better(scores[k], scores[top])) top = k;
    for (let k = 0; k < count; k++) {
      const [a, b] = [crowd[Math.floor(rand() * count)], crowd[Math.floor(rand() * count)]];
      const must = Math.floor(rand() * n);
      const F = 0.5 + 0.4 * rand();
      const from = r % 3 ? crowd[top] : crowd[Math.floor(rand() * count)];
      const u = crowd[k].map((v, i) => (i === must || rand() < 0.85 ? clamp(v + F * (from[i] - v) + F * (a[i] - b[i])) : v));
      const s = score(u);
      if (!better(scores[k], s)) { crowd[k] = u; scores[k] = s; }
    }
  }
  let top = 0;
  for (let k = 1; k < count; k++) if (better(scores[k], scores[top])) top = k;
  return tighten(score, crowd[top], scores[top], n);
}

/** Closer and closer steps from a good point, one figure and then two at a time: slow, but it never goes over an edge. */
function tighten(score: (u: number[]) => Score, u0: number[], s0: Score, n: number): number[] {
  let [u, s] = [u0, s0];
  for (let step = 0.05; step > 1e-7; step *= 0.5) {
    for (let moved = true, tries = 0; moved && tries < 40; tries++) {
      moved = false;
      for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
        for (let j = i; j < n; j++) for (const l of j === i ? [0] : [-1, 1]) {
          const v = u.map((x, q) => Math.max(0, Math.min(1, x + (q === i ? k * step : 0) + (q === j ? l * step : 0))));
          const t = score(v);
          if (better(t, s)) { [u, s] = [v, t]; moved = true; }
        }
      }
    }
  }
  return u;
}
