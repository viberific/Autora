/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One thing that is always so, as equations between named figures. A law is no machine and no part: it is the maths that comes
 * back in every machine with other sizes and other materials. Its equations are plain text in the formula language, so their
 * units are checked like anyone's, and any of its names can be the one that is asked for.
 *
 * `vars` is one name a line: "stress MPa: the pull over the area [0..1] = 5" (a range it lies in, and what it is taken to be when
 * nobody says, both left out as a rule). The unit is what it is shown in; "-" is a plain number and "C" a temperature.
 */
export interface LawVar { what: string; unit: string; lo?: string; hi?: string; or?: string }
export interface Law {
  id: string;
  about: string;
  says: string[];
  vars: Record<string, LawVar>;
  /** Where it holds: a condition, and what to say when it does not. */
  good: [when: string, say: string][];
  assumes: string;
  /** Other words somebody might look for it by. */
  words: string;
}

const LINE = /^([A-Za-z]\w*) (\S+): (.*?)(?: \[(\S+)\.\.(\S+)\])?(?: = (.+))?$/;

export function law(id: string, about: string, says: string | string[], vars: string, more: { good?: [string, string][]; assumes?: string; words?: string } = {}): Law {
  const read = Object.fromEntries(vars.split(/;\s*(?=[A-Za-z]\w* \S+: )/).map((line) => {
    const m = LINE.exec(line.trim());
    if (!m) throw new Error(`law ${id}: cannot read "${line.trim()}"`);
    const [, name, unit, what, lo, hi, or] = m;
    return [name, { what, unit, ...(lo ? { lo, hi } : {}), ...(or ? { or } : {}) }];
  }));
  return { id, about, says: Array.isArray(says) ? says : [says], vars: read, good: more.good ?? [], assumes: more.assumes ?? '', words: more.words ?? '' };
}
export const GRAVITY = 'gravity m/s^2: the pull of the ground = 9.80665';
