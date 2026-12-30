/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalcError, answerTo, needsText, type Calc } from './calc';
import { HEAT } from './heat';
import { MATERIAL_CALCS } from './materials';
import { MECHANICS } from './mechanics';
import { PRACTICE } from './practice';

/** Every sum there is, by name. */
export const CALCS: Record<string, Calc> = { ...MATERIAL_CALCS, ...MECHANICS, ...HEAT, ...PRACTICE };

/** The design_calculate tool: the list, what one takes, or one worked out. */
export function calculate(what: unknown, given: unknown): unknown {
  if (what === undefined || what === '') return { sums: Object.fromEntries(Object.entries(CALCS).map(([id, c]) => [id, c.about])), use: 'design_calculate { what, with: { ... } }. With only what: what it takes.' };
  const calc = Object.hasOwn(CALCS, String(what)) ? CALCS[String(what)] : null;
  if (!calc) throw new CalcError(`There is no sum called "${String(what)}".`, `Sums: ${Object.keys(CALCS).join(', ')}`);
  if (given === undefined && Object.values(calc.needs).some((n) => n.or === undefined && !n.may)) return { what, about: calc.about, takes: needsText(String(what), calc) };
  if (given !== undefined && (typeof given !== 'object' || given === null || Array.isArray(given))) throw new CalcError('with must be an object of figures.', needsText(String(what), calc));
  if (given !== undefined) return answerTo(String(what), calc, given as Record<string, unknown>);
  // Nothing given, though nothing has to be: worked out if that is enough (the list of materials), else what it takes.
  try {
    return answerTo(String(what), calc, {});
  } catch (e) {
    if (e instanceof CalcError) return { what, about: calc.about, takes: needsText(String(what), calc) };
    throw e;
  }
}
