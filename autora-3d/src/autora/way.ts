/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';

/**
 * One tool, two ways in. Form is for what is shaped by hand and eye (clay, hair, a skeleton); Machine is for what is made to size
 * and has to work (what it is made of, joints, strength, checks). Which one a model is worked on follows what is picked, or what the
 * model is; the person can say so themselves, and that then holds. It only chooses what the menu offers: a model may be both.
 */
export type Way = 'form' | 'machine';

export interface WayFrom {
  bodies: Body3D[];
  /** What is picked; when that says nothing (a plain box) the whole model speaks. */
  selected: Body3D[];
  /** Shapes a design's files made, or a joint holds. */
  built: Set<string>;
  chosen?: Way;
}

const made = (b: Body3D, built: Set<string>) => built.has(b.id) || Object.keys(b.physical ?? {}).length > 0;
/** Shaped by hand: a free surface nobody has said is a part, or anything with hair. */
const shaped = (b: Body3D, built: Set<string>) => !!b.hair || (!!b.mesh && !b.frame && !made(b, built));

/** Null: nothing says yet which it is, so nothing is put away. */
export function wayOf({ bodies, selected, built, chosen }: WayFrom): Way | null {
  const says = (of: Body3D[]): Way | null => {
    const [forms, parts] = [of.filter((b) => shaped(b, built)).length, of.filter((b) => made(b, built)).length];
    return forms === parts ? null : forms > parts ? 'form' : 'machine';
  };
  return chosen ?? says(selected) ?? says(bodies);
}
