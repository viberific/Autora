/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';
import { xrayOf } from '../utils/ramp';
import { matterOf } from './matter';
import { solidOf } from './solid';

/** How much stuff (mm times how dense it is) an X-ray goes through on its way, on the whole, where the model is: what its exposure is set by. */
export function usualThickness(bodies: Body3D[]): number {
  const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  let stuff = 0;
  for (const b of bodies) {
    const solid = solidOf(b);
    if (!solid) continue;
    stuff += solid.volume * xrayOf(matterOf(b)).dims;
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], solid.box.min[k]); hi[k] = Math.max(hi[k], solid.box.max[k]); }
  }
  const [, b, a] = hi.map((v, k) => v - lo[k]).sort((x, y) => x - y);
  // Seen from somewhere it covers about half of the box round it.
  return stuff > 0 ? stuff / Math.max(1e-9, a * b * 0.5) : 1;
}

/** Film: how dark it gets, 0 to 1, behind `x` times the usual. It goes up by shares, so that thin and thick are both told apart. */
export const FILM = { gain: 6, most: 3.4 };
export const filmOf = (x: number) => Math.min(1, Math.log1p(FILM.gain * Math.max(0, x)) / FILM.most);
