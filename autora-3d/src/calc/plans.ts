/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { kindsFor } from './guides';
import { NEEDS, jobsOf } from './needs';
import { isObject, list } from './sheet';

/** A plan to fill in, for something said in words: its kinds, the jobs those bring, and what to size it by. */
export function planFor(given: unknown): unknown {
  const text = isObject(given) ? String(given.for ?? given.what ?? '') : typeof given === 'string' ? given : '';
  const named = isObject(given) ? list(given.kinds).filter((k) => Object.hasOwn(NEEDS, k)) : [];
  const kinds = named.length ? named : kindsFor(text).filter((k) => Object.hasOwn(NEEDS, k));
  if (!kinds.length) return { kinds: Object.fromEntries(Object.entries(NEEDS).map(([k, n]) => [k, Object.keys(n.jobs).join(', ')])), use: 'plan { for: "what it is", kinds: ["roll_along", "push_with_gas"] }: pick those that say what it does; a new thing is usually two to four of them.' };
  return {
    'plan.json': { what: text, kinds, targets: {}, jobs: Object.fromEntries(Object.entries(jobsOf(kinds)).map(([k, v]) => [k, `TO DO: ${v}`])), sums: [] },
    targets: Object.fromEntries(kinds.map((k) => [k, NEEDS[k].targets])),
    sums: Object.fromEntries(kinds.map((k) => [k, NEEDS[k].sums])),
    how: [
      'Kinds are read off the words: take out one that does not fit, add one that is missing, and ask again.',
      'If it is a thing that exists (a make, a model, a well-known type), look it up first: "real" with its name, "facts" with sizes, weight, power and systems, each with where it is from. Only a family named? Pick the commonest model and say which. Plain things (a bracket, a box, a shelf) need no looking up.',
      'If it does not exist yet, go from what drives it to what it has to do: mechanism { from, to } gives the ways for each step. Choose one for each job and say why in "how".',
      'Then targets in figures, a sum for each kind with "check", and jobs with the parts you will draw. A sum may use the targets, the design\'s params, mass_all, mass_<part>, size_x/y/z and <sum>_<answer> of the sums before it (a target that has the name of an answer is target_<name>), and is worked out again at every change.',
      ...(kinds.includes('run_on_electricity') ? ['Anything that senses, decides or is steered from afar goes in electronics.json: read example "control" first. Say what it must do; its circuit is worked out for you.'] : []),
      'Send plan.json with design.json and main.asm.json (naming every part), then the parts one job at a time. Every reply says what is still missing.',
    ],
  };
}
