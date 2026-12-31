/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { compiled, namesIn, parseCondition } from '../project/formula';
import { readable } from '../project/quantity';
import { NONE, describe, sameDims, unitOf, type Dims } from '../project/units';
import { CalcError } from './calc';
import { margin, type Condition, type SumSheet } from './sheet';
import type { Sheet } from './solver';

/** How a sheet's answers are asked for and said: which name, in which unit, against which limit, and what was taken for granted. */

/** Something asked for: a name, or a formula given a name of its own, and the unit to show it in. */
export interface Ask { name: string; label: string; unit?: string }

/** What to show: "stress", "stress in MPa", "force / area in kPa". A formula becomes one more equation. */
export function asks(sum: SumSheet, wanted: string[]): Ask[] {
  return wanted.map((text) => {
    const m = /^(.*?)\s+in\s+(\S+)$/.exec(text.trim());
    const unit = m && (unitOf(m[2]) || /^°?C$/.test(m[2])) ? m[2].replace(/^°?C$/, 'C') : undefined;
    const label = (unit ? m![1] : text).trim();
    if (/^[A-Za-z_][\w.]*$/.test(label)) { const n = sum.read({ op: 'name', name: label }); return { name: n.op === 'name' ? n.name : label, label, unit }; }
    const name = `_${sum.equations.length}`;
    sum.addEquation(`${name} = ${label}`, 'asked');
    return { name, label, unit };
  });
}

export function conditions(sum: SumSheet, wanted: string[], from = 'asked'): Condition[] {
  return wanted.map((src) => {
    const node = sum.read(parseCondition(src, (n) => sum.names.has(n) || sum.fixed.has(n), true));
    if (!('b' in node) || !['<', '>', '<=', '>='].includes(node.op)) throw new CalcError(`"${src}" is not a condition: write one thing < or > another.`);
    return { src, node, from };
  });
}

/** A figure shown the way its law or its asker says it. */
export const shower = (sum: SumSheet) => (n: string, v: number, unit?: string): string => {
  const u = unit ?? sum.names.get(n)?.unit;
  const dims = sum.dims.get(n) ?? NONE;
  if (u && u !== '-' && u !== 'C' && !sameDims(unitOf(u)!.dims, dims)) throw new CalcError(`${n} is ${describe(dims)}, which is not in ${u}.`);
  if (unit && unit !== 'C') return `${Number((v / unitOf(unit)!.value).toPrecision(5))} ${unit}`;
  return readable(v, dims, u);
};

/** One condition worked out, in words. */
export function judged(c: Condition, sheet: Sheet, x: Float64Array, dims: Dims, unit?: string) {
  const m = margin(c.node, (n) => sheet.place.get(n) ?? x.length - 1)!;
  const [a, b, spare] = [m.left(x), m.right(x), m.spare(x)];
  return { spare, line: `${c.src}: ${readable(a, dims, unit)} against ${readable(b, dims, unit)}` };
}

/** What kind of thing a side of a condition is, for showing it. */
export function sideOf(sum: SumSheet, c: Condition): { dims: Dims; unit?: string } {
  const n = c.node;
  if (!('b' in n)) return { dims: NONE };
  for (const side of [n.a, n.b]) if (side.op === 'name' && sum.dims.has(side.name)) return { dims: sum.dims.get(side.name)!, unit: sum.names.get(side.name)?.unit };
  const e = { src: c.src, left: { op: 'name' as const, name: ' side' }, right: n.a, names: new Set([' side', ...namesIn(n.a)]), from: '' };
  sum.settleKinds([e]);
  const dims = sum.dims.get(' side') ?? NONE;
  return { dims };
}

/** What the reader has to know of a sheet that was worked out: what was taken for granted, what lies outside its laws, what disagrees. */
export function told(sum: SumSheet, sheet: Sheet, x: Float64Array): Record<string, unknown> {
  const used = new Set(sheet.steps.flatMap((s) => s.from.map((e) => e.from)));
  const has = (n: string) => sheet.place.has(n) && Number.isFinite(x[sheet.place.get(n)!]);
  const outside = sum.good.filter((c) => used.has(c.from!) || [...used].some((u) => u.startsWith(`${c.from}`) || u.includes(`(${c.from})`))).filter((c) => [...namesIn(c.node)].every(has)).flatMap((c) => {
    const { dims, unit } = sideOf(sum, c);
    const j = judged(c, sheet, x, dims, unit);
    return j.spare < -1e-9 ? [`${c.from}: ${c.say} (${j.line})`] : [];
  });
  for (const [n, v] of sum.names) if (v.range && has(n)) { const y = x[sheet.place.get(n)!]; if (y < v.range.lo! - 1e-9 || y > v.range.hi! + 1e-9) outside.push(`${n} is ${readable(y, NONE)}: its law holds from ${v.range.lo} to ${v.range.hi}`); }
  const clash = sheet.spare.filter((e) => [...e.names].every(has)).flatMap((e) => {
    const at = (n: string) => sheet.place.get(n)!;
    const [a, b] = [compiled(e.left, at)(x), compiled(e.right, at)(x)];
    return Math.abs(a - b) > 0.005 * Math.max(Math.abs(a), Math.abs(b)) ? [`"${e.src}" (${e.from}) does not agree with the rest: one side is ${Number(a.toPrecision(4))}, the other ${Number(b.toPrecision(4))} in SI`] : [];
  });
  const read = new Set(sheet.steps.flatMap((s) => s.from.flatMap((e) => [...e.names])));
  const took = [...sum.notes, ...[...sum.took].filter(([n]) => read.has(n)).map(([n, v]) => `${n} = ${v} (${sum.names.get(n)!.what})`)];
  const shared = sum.shared.filter((n) => read.has(n));
  const assumes = sum.assumes.filter((a) => [...used].some((u) => u.split(' ')[0] === a.split(':')[0]));
  return {
    ...(outside.length ? { OUTSIDE: [...new Set(outside)] } : {}), ...(clash.length ? { DISAGREES: clash } : {}),
    ...(took.length ? { took: took } : {}), ...(shared.length ? { one_name_for: Object.fromEntries(shared.map((n) => [n, sum.names.get(n)!.what])) } : {}),
    ...(assumes.length ? { assumes } : {}),
  };
}
