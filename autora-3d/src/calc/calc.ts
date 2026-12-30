/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AgentError } from '../core/errors';
import { ROOM_C, matterNamed, strengthLeft, type Matter } from '../physics/matter';
import { FormulaError, amount, figure } from '../project/quantity';

/**
 * The engineer's sums, worked out once and used by everyone: give what is known, get the figures, whether each limit holds,
 * and what the sum takes for granted. Every one reads its materials from the one library (physics/materials.ts). They are
 * handbook estimates to size a part by, before it is drawn; the drawn part is then checked by its own test.
 */

export class CalcError extends AgentError {}

/** What a sum asks for: a quantity in `unit` ("C" for a temperature, "" for a plain number), a material, or one of some words. */
export interface Need { what: string; unit?: string; material?: true; pick?: string[]; or?: number | string; may?: true }
export interface Given {
  /** A number in the unit the need names. */
  n: (key: string) => number;
  /** The same, or null when it was left out. */
  maybe: (key: string) => number | null;
  m: (key: string) => Matter;
  s: (key: string) => string;
}
export interface Found {
  gives: [name: string, value: number | string, unit?: string][];
  checks?: { line: string; pass: boolean }[];
  assumes: string[];
}
export interface Calc { about: string; needs: Record<string, Need>; work: (g: Given) => Found }

const TEMP = /^\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*C|deg\s*C|C)?\s*$/i;

function read(id: string, calc: Calc, given: Record<string, unknown>): Given {
  const unknown = Object.keys(given).filter((k) => !(k in calc.needs));
  if (unknown.length) throw new CalcError(`${id} does not take ${unknown.join(', ')}.`, needsText(id, calc));
  const raw = (key: string) => given[key] ?? calc.needs[key].or;
  const missing = Object.entries(calc.needs).filter(([k, n]) => raw(k) === undefined && !n.may).map(([k]) => k);
  if (missing.length) throw new CalcError(`${id} needs ${missing.join(', ')}.`, needsText(id, calc));
  const maybe = (key: string): number | null => {
    const v = raw(key);
    const need = calc.needs[key];
    if (v === undefined) return null;
    if (need.unit === 'C') {
      const t = typeof v === 'number' ? v : Number(TEMP.exec(String(v))?.[1] ?? NaN);
      if (!Number.isFinite(t) || t < -273) throw new CalcError(`${key} must be a temperature in °C, such as 180.`);
      return t;
    }
    try {
      if (need.unit) return amount(v, need.unit, key);
      const q = amount(v, 'rad', key);
      return q;
    } catch (e) {
      throw new CalcError(`${id}: ${e instanceof FormulaError ? e.message : String(e)}`, needsText(id, calc));
    }
  };
  return {
    maybe,
    n: (key) => {
      const v = maybe(key);
      if (v === null) throw new CalcError(`${id} needs ${key}.`, needsText(id, calc));
      return v;
    },
    m: (key) => matterNamed(String(raw(key))) ?? (() => { throw new CalcError(`No material like "${String(raw(key))}" here.`, 'design_calculate what "materials" lists them all.'); })(),
    s: (key) => {
      const v = String(raw(key));
      const { pick } = calc.needs[key];
      if (pick && !pick.includes(v)) throw new CalcError(`${key} must be one of ${pick.join(', ')}.`);
      return v;
    },
  };
}

const needText = (k: string, n: Need) => `${k}${n.unit === 'C' ? ' (°C)' : n.unit ? ` (${n.unit})` : n.material ? ' (a material)' : n.pick ? ` (${n.pick.join(' | ')})` : ''}: ${n.what}${n.or !== undefined ? `, ${n.or} unless said` : n.may ? ', may be left out' : ''}`;
export const needsText = (id: string, calc: Calc) => `${id} takes ${Object.entries(calc.needs).map(([k, n]) => needText(k, n)).join('; ')}.`;

/** One sum, worked out, as the agent reads it. */
export function answerTo(id: string, calc: Calc, given: Record<string, unknown>) {
  const found = calc.work(read(id, calc, given));
  const bad = found.gives.find(([, v]) => typeof v === 'number' && Number.isNaN(v));
  if (bad) throw new CalcError(`${id}: ${bad[0]} cannot be worked out from these figures.`, needsText(id, calc));
  const checks = found.checks ?? [];
  return {
    what: id,
    gives: Object.fromEntries(found.gives.map(([name, v, unit]) => [name, typeof v === 'string' ? v : `${figure(v)}${unit ? ` ${unit}` : ''}`])),
    ...(checks.length ? { holds: checks.every((c) => c.pass), checks: checks.map((c) => `${c.pass ? 'ok' : 'FAILS'}: ${c.line}`) } : {}),
    assumes: found.assumes,
  };
}

// ---------------------------------------------------------------------------------------- shared by the sums --

/** What a material stands at a temperature, MPa, and its limits written out. */
export function hotStrength(m: Matter, atC: number): number {
  const s = m.strength * strengthLeft(m, atC);
  if (s <= 0) throw new CalcError(`${m.name} has nothing left at ${figure(atC)} °C: it softens at ${m.softenC} °C.`, 'Pick a material that works hotter (design_calculate what "choose_material").');
  return s;
}
export const shearStiff = (m: Matter) => m.stiff / (2 * (1 + m.narrows));
export const warmLimit = (m: Matter, atC: number) => (atC <= ROOM_C || m.hotC === undefined ? [] : [{ line: `${m.name} at ${figure(atC)} °C (it works up to ${m.hotC} °C)`, pass: atC <= m.hotC }]);
export const safe = (what: string, factor: number, want: number) => ({ line: `${what}: safety factor ${figure(factor)} against ${figure(want)} wanted`, pass: factor >= want * (1 - 1e-6) });
export const under = (what: string, v: number, most: number, unit = '') => ({ line: `${what} ${figure(v)}${unit} (at most ${figure(most)}${unit})`, pass: v <= most });
export const over = (what: string, v: number, least: number, unit = '') => ({ line: `${what} ${figure(v)}${unit} (at least ${figure(least)}${unit})`, pass: v >= least });
export const YIELD = 'Handbook strength of sound bar; castings, welds and prints are weaker.';
