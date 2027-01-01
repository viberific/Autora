/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalcError, answerTo, needsText, type Calc } from './calc';
import { WORK_OUT_HELP, find, oneLaw } from './find';
import { guide } from './guides';
import { HEAT } from './heat';
import { MATERIAL_CALCS } from './materials';
import { mechanism } from './mechanisms';
import { MECHANICS } from './mechanics';
import { planFor } from './plans';
import { PRACTICE } from './practice';
import { workOut } from './workout';

/** Every sum there is, by name. */
export const CALCS: Record<string, Calc> = { ...MATERIAL_CALCS, ...MECHANICS, ...HEAT, ...PRACTICE };

/** The design_calculate tool: the list, what one takes, or one worked out. */
export function calculate(what: unknown, given: unknown): unknown {
  if (what === undefined || what === '') return {
    start: { plan: 'a plan to fill in for anything, new or known: with { for: "a gas skateboard" }', mechanism: 'the ways from one motion or power to another: with { from: "rocking", to: "one_way" }', guide: 'how to go about any machine: with { for: "what it is or does" }', find: 'the laws about something: with { words: "belt pulling a pulley" }', work_out: 'any sum: what is known, the laws, what to find; also over time, over a table of sizes or materials, and the best design' },
    sums: Object.fromEntries(Object.entries(CALCS).map(([id, c]) => [id, c.about])), use: 'design_calculate { what, with: { ... } }. With only what: what it takes. A law\'s own name works too.',
  };
  if (what === 'work_out') return given === undefined ? WORK_OUT_HELP : workOut(given);
  if (what === 'find') return find(given, CALCS);
  if (what === 'guide') return guide(given);
  if (what === 'plan') return planFor(given);
  if (what === 'mechanism') return mechanism(given);
  const calc = Object.hasOwn(CALCS, String(what)) ? CALCS[String(what)] : null;
  if (!calc) { const law = oneLaw(String(what), given); if (law) return law; }
  if (!calc) throw new CalcError(`There is no sum called "${String(what)}".`, `design_calculate { what: "find", with: { words: "..." } } looks for a law; { what: "work_out" } takes equations of your own. Sums: ${Object.keys(CALCS).join(', ')}`);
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
