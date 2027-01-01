/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BUNDLES } from '../physics/nature';
import { CalcError, type Calc } from './calc';
import { FUNCTION_HELP } from './functions';
import { FAMILIES, LAWS, lawNamed, type Law } from './laws';
import { isObject } from './sheet';
import { workOut } from './workout';

/** Looking a law up by what it is about, and what each one is, for whoever has to pick. */

const unit = (u: string) => (u === '-' ? 'plain' : u === 'C' ? '°C' : u);
/** A law written out: what it says, and every name in it. */
export const lawText = (l: Law) => ({
  law: l.id, about: l.about, says: l.says,
  names: Object.fromEntries(Object.entries(l.vars).map(([n, v]) => [n, `${unit(v.unit)}: ${v.what}${v.lo !== undefined ? ` (${v.lo} to ${v.hi})` : ''}${v.or !== undefined ? ` = ${v.or} unless said` : ''}`])),
  ...(l.good.length ? { holds_while: l.good.map(([w, say]) => `${w}, else ${say}`) } : {}),
  ...(l.assumes ? { assumes: l.assumes } : {}),
});

const stem = (w: string) => w.toLowerCase().replace(/(ing|ed|es|s|e|y)$/, '');
const words = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).map(stem);
const LITTLE = new Set(['the', 'of', 'and', 'or', 'in', 'on', 'to', 'for', 'how', 'its', 'it', 'is', 'by', 'at', 'with', 'from', 'what', 'much', 'an', 'that', 'be'].map(stem));
let index: { law: Law; strong: Set<string>; weak: Set<string> }[] | null = null;

export function find(given: unknown, sums: Record<string, Calc>): unknown {
  const text = isObject(given) ? String(given.words ?? '') : typeof given === 'string' ? given : '';
  if (!text.trim()) return { laws: Object.fromEntries(Object.entries(FAMILIES).map(([k, l]) => [k, l.map((x) => x.id).join(', ')])), use: 'find { words: "belt pulling a pulley" } says each one that fits in full; what "<law>" says that one.' };
  index ??= LAWS.map((law) => ({ law, strong: new Set([...words(law.id), ...words(law.words), ...words(law.about)]), weak: new Set(Object.entries(law.vars).flatMap(([n, v]) => [...words(n), ...words(v.what)])) }));
  const asked = [...new Set(words(text))].filter((w) => !LITTLE.has(w));
  // A word that few laws have says more than one that most do.
  const weight = new Map(asked.map((w) => [w, Math.log(1 + LAWS.length / (1 + index!.filter((x) => x.strong.has(w) || x.weak.has(w)).length))]));
  const like = (set: Set<string>, w: string) => set.has(w) || (w.length > 4 && [...set].some((s) => s.length > 4 && (s.startsWith(w) || w.startsWith(s))));
  const scored = index.map((x) => ({ law: x.law, s: asked.reduce((s, w) => s + weight.get(w)! * (like(x.strong, w) ? 3 : like(x.weak, w) ? 1 : 0), 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const top = scored.filter((x) => x.s >= scored[0].s * 0.45).slice(0, 6);
  const near = Object.entries(sums).filter(([id, c]) => asked.some((w) => like(new Set([...words(id), ...words(c.about)]), w))).slice(0, 5).map(([id, c]) => [id, c.about]);
  if (!top.length && !near.length) throw new CalcError(`No law here is about "${text}".`, 'Write the equations yourself: work_out takes any, checks their units and solves them; say in the notes where they come from. find with no words lists every law.');
  return {
    laws: top.map((x) => lawText(x.law)),
    ...(scored.length > top.length ? { also: scored.slice(top.length, top.length + 8).map((x) => `${x.law.id}: ${x.law.about}`) } : {}),
    ...(near.length ? { ready_sums: Object.fromEntries(near) } : {}),
  };
}

/** A law asked for by its own name: what it is, or with figures, everything they settle. */
export function oneLaw(id: string, given: unknown): unknown | null {
  const law = lawNamed(id);
  if (!law) return null;
  if (given === undefined || (isObject(given) && !Object.keys(given).length)) return lawText(law);
  if (!isObject(given)) throw new CalcError('with must be an object of figures.', `${law.id} has ${Object.keys(law.vars).join(', ')}`);
  const { find: wanted, check, ...figures } = given;
  const strange = Object.entries(figures).filter(([k, v]) => !(k in law.vars) && !isObject(v) && !Object.hasOwn(BUNDLES, k) && k !== 'at').map(([k]) => k);
  if (strange.length) throw new CalcError(`${law.id} has no ${strange.join(', ')}.`, `It has ${Object.entries(law.vars).map(([n, v]) => `${n} (${unit(v.unit)})`).join(', ')}`);
  return workOut({ laws: [id], given: figures, ...(wanted === undefined ? {} : { find: wanted }), ...(check === undefined ? {} : { check }) });
}

/** All of `work_out`, for whoever has not used it yet. */
export const WORK_OUT_HELP = {
  about: 'Any sum: what is known, the laws it goes by, what to find. Every name in a law can be the one that is asked for; units are checked; what a law does not cover is said under OUTSIDE.',
  given: 'names and their figures: "90 mm", "12 kN", "180 °C", 1.4, a formula of other names, or "90 mm ± 0.1 mm" to have the answers say how far off they may be. A bundle holds many: { steel: { material: "4140", at: "200 °C" } } is then read steel.strength, steel.stiff; on its own (material: "4140") its names need no front.',
  bundles: Object.fromEntries(Object.entries(BUNDLES).map(([k, b]) => [k, `${b.is}: ${b.gives}`])),
  laws: 'ids from find. A plain id shares its names with the rest (pressure is one pressure). { law, as: "arm", with: { force: "push" } } gives it names of its own: arm.stress; with ties them to others; of: "water" has it read what it can from that bundle.',
  equations: 'any of your own, "one side = the other", with the functions ' + FUNCTION_HELP,
  find: '"thickness", "arm.stress in MPa", "force / area". Left out: everything that can be found.',
  check: '["arm.stress < steel.strength / 2"]: each side, and by how much it holds.',
  guess: '{ thickness: "1 mm..50 mm" } or "5 mm": where to look, when there are several answers or none is found.',
  table: '{ bore: "20 mm..60 mm", steps: 9 }, or { steel: ["4140", "6061-T6"] }: the same for each.',
  over_time: '{ start: { height: "0 m", speed: "0 m/s" }, rates: { height: "speed", speed: "thrust / mass - g" }, for: "60 s", stop: "height < 0 m", when: ["speed > 340 m/s"], show: [...] }. A swing is two of them: angle at spin, spin at torque / inertia.',
  best: '{ least: "mass" (or most), by: { wall: "1 mm..20 mm", teeth: "10..60 whole", steel: ["4140", "titanium"] }, keep: ["stress < steel.strength / 2"] }: the best that keeps them all.',
  matters: 'true: what each answer hangs on most.',
};
