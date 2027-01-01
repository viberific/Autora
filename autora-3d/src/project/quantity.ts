/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Quantities with units, and the small formula language the design files use: "45 rpm", "50 deg + cadence * 12 s",
 * "pull * 2 * frame.glide * cadence / 1 rev". Everything is worked in SI (metres, kilograms, seconds; angles are plain
 * numbers in radians) with its dimensions carried along, so adding a length to a force is an error said in words and a
 * readout can be shown "as power (W)".
 */

import { ICE, K, NONE, describe, kindNamed, kindOf, sameDims, unitOf, type Quantity } from './units';
import { FormulaError, parse, workOut, type Scope } from './formula';

export { sameDims, unitOf, type Quantity } from './units';
export { FormulaError, type Scope } from './formula';

/**
 * Works a formula out. A plain number added to a quantity takes its unit (a CAD habit: "wall + 3" with wall in mm is 3 mm
 * more), which `plainIs` says when there is nothing to take it from (geometry is written in mm).
 */
export function evaluate(src: string | number, scope: Scope = () => undefined, plainIs?: Quantity): Quantity {
  if (typeof src === 'number') return plainIs ? { value: src * plainIs.value, dims: plainIs.dims } : { value: src, dims: NONE };
  if (typeof src !== 'string') throw new FormulaError(`must be a number, or text such as "12 mm" or "wall * 2", not ${JSON.stringify(src)?.slice(0, 80) ?? 'nothing'}`);
  const { value, dims, bare } = workOut(parse(src, (n) => scope(n) !== undefined), scope, src);
  return plainIs && bare && sameDims(dims, NONE) ? { value: value * plainIs.value, dims: plainIs.dims } : { value, dims };
}

export const MM: Quantity = { value: 1e-3, dims: [1, 0, 0] };
export const DEG: Quantity = { value: Math.PI / 180, dims: NONE };
export const SECOND: Quantity = { value: 1, dims: [0, 0, 1] };

/** A quantity given as a number in `unit`, or as text with its own unit, in `unit`'s numbers; it must be the right kind. */
export function amount(v: unknown, unit: string, what: string, scope?: Scope): number {
  const u = unitOf(unit)!;
  if (typeof v !== 'number' && typeof v !== 'string') throw new FormulaError(`${what} must be a number in ${unit} or a quantity such as "${unit === 'mm' ? '12 mm' : `1 ${unit}`}".`);
  if (typeof v === 'string' && !v.trim()) throw new FormulaError(`${what} is empty.`);
  const q = evaluate(v, scope, u);
  if (!Number.isFinite(q.value)) throw new FormulaError(`${what} is not a number.`);
  if (!sameDims(q.dims, u.dims)) throw new FormulaError(`${what} must be ${describe(u.dims)} (${unit}), not ${describe(q.dims)}.`);
  return q.value / u.value;
}

const tidy = (n: number) => {
  if (!Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  const s = a >= 100 ? n.toFixed(0) : a >= 10 ? n.toFixed(1) : a >= 1 ? n.toFixed(2) : Number(n.toPrecision(3)).toString();
  return s.includes('.') && !s.includes('e') ? s.replace(/\.?0+$/, '') : s;
};

/**
 * A quantity shown the way a tab asks: "as power (W)", "in rpm", or by itself in the unit its kind is usually given in.
 * Says so when it is the wrong kind ("arms is a force, not a power").
 */
export function show(q: Quantity, how?: string): string {
  let unit: string | undefined;
  let kind: string | undefined;
  if (!how && q.angle) how = 'as angle (deg)';
  if (how) {
    const as = /^\s*(?:as\s+)?([a-z ]+?)?\s*(?:\(([^)]+)\))?\s*$/i.exec(how);
    const inUnit = /^\s*in\s+(.+)$/i.exec(how);
    if (inUnit) unit = inUnit[1].trim();
    else if (as) { kind = as[1]?.trim(); unit = as[2]?.trim(); }
  }
  // A plain number (a ratio, a count of turns) is shown as one unless an angle is asked for.
  if (!unit && !kind && sameDims(q.dims, NONE)) return tidy(q.value);
  // Asked for in no unit: a figure too long or too short to read in the usual one is shown in the next.
  if (!unit && !kind && kindOf(q.dims)) { const v = Math.abs(q.value / unitOf(kindOf(q.dims)!.unit)!.value); if (v >= 1e5 || (v > 0 && v < 1e-3)) return readable(q.value, q.dims, kindOf(q.dims)!.unit); }
  if (!unit) unit = (kind ? kindNamed(kind) : kindOf(q.dims))?.unit;
  if (!unit) return `${tidy(q.value)} ${describe(q.dims)}`;
  const u = unit === 'kg' && kind === 'force' ? unitOf('force(kg)')! : unitOf(unit);
  if (!u) throw new FormulaError(`"${unit}" is not a unit.`);
  if (!sameDims(u.dims, q.dims)) throw new FormulaError(`that is ${describe(q.dims)}, not ${kind ?? describe(u.dims)}.`);
  return `${tidy(q.value / u.value)} ${unit}`;
}

/** Units of one kind, small to great: a figure too long to read in one is shown in the next. */
const LADDERS = [['nm', 'µm', 'mm', 'm', 'km'], ['mm^2', 'm^2', 'km^2'], ['mm^3', 'cc', 'l', 'm^3'], ['µN', 'mN', 'N', 'kN', 'MN'], ['Pa', 'kPa', 'MPa', 'GPa'], ['µW', 'mW', 'W', 'kW', 'MW', 'GW'], ['µJ', 'mJ', 'J', 'kJ', 'MJ', 'GJ'], ['µs', 'ms', 's', 'min', 'h', 'day', 'year'], ['mg', 'g', 'kg', 't'], ['µA', 'mA', 'A', 'kA'], ['mV', 'V', 'kV'], ['mohm', 'ohm', 'kohm'], ['pF', 'nF', 'µF', 'mF', 'F'], ['µH', 'mH', 'H'], ['Hz', 'kHz', 'MHz', 'GHz'], ['mm/s', 'm/s', 'km/s'], ['W/m^2', 'kW/m^2', 'MW/m^2']];

/** A figure in SI shown in `unit` ("C" is a thermometer), or in the next unit up or down when it would take too many noughts. */
export function readable(value: number, dims: Quantity['dims'], unit?: string): string {
  if (!Number.isFinite(value)) return Number.isNaN(value) ? 'no figure' : 'without end';
  if (unit === 'C') return `${tidy(value - ICE)} °C`;
  if (unit === '-' || (!unit && sameDims(dims, NONE))) return tidy(value);
  if (!unit && sameDims(dims, K)) return `${tidy(value)} K (${tidy(value - ICE)} °C)`;
  const u = unit ?? kindOf(dims)?.unit;
  if (!u) return `${Number(value.toPrecision(4))} ${describe(dims)}`;
  const ladder = LADDERS.find((l) => l.includes(u));
  const by = (x: string) => Math.abs(value / unitOf(x)!.value);
  if (!ladder || !value || (by(u) >= 0.1 && by(u) < 10000)) return `${tidy(value / unitOf(u)!.value)} ${u}`;
  const fits = ladder.filter((x) => by(x) >= 1);
  const pick = fits.length ? fits[fits.length - 1] : ladder[0];
  return `${tidy(value / unitOf(pick)!.value)} ${pick}`;
}

export { tidy as figure };
