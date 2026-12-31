/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { liftAt, liftSlope } from '../physics/gas';
import { AgentError } from '../core/errors';

export interface CamSpec { base: number; lift: number; opens: number; roller: number }
export interface CamPoint { x: number; y: number; lift: number; bends: number }

/**
 * The outline of a cam whose lobe points along +x: where its follower (a roller, or a flat foot when `roller` is 0) must touch
 * it to be lifted by the smooth curve in physics/gas.ts. Also its tightest bend, how far off its line of travel the cam pushes, and how far from
 * the middle a flat foot is touched. Refuses a shape that would cut into itself.
 */
export function camCurve({ base, lift, opens, roller }: CamSpec): { points: CamPoint[]; tightest: number; steepest: number; reach: number } {
  const bad = (what: string, hint: string): never => { throw new AgentError(what, hint); };
  if (!(base > 0 && lift > 0 && opens > 20 && opens < 340 && roller >= 0)) bad('A cam needs base and lift above 0, opens between 20 and 340 degrees, and roller 0 or more.', 'opens is in degrees of the cam: half those of the crank in a four-stroke.');
  const points: CamPoint[] = [];
  let [tightest, steepest, reach] = [Infinity, 0, 0];
  const RAD = 180 / Math.PI;
  for (let i = 0; i < 360; i += 2) {
    const off = i > 180 ? i - 360 : i;
    const [s1, s2] = liftSlope(off, opens / 2);
    const [s, v, a] = [lift * liftAt(off, opens / 2), lift * s1 * RAD, lift * s2 * RAD * RAD];
    const t = i / RAD;
    const r = base + roller + s;
    let touch: [number, number];
    let bend: number;
    if (roller) {
      const n = Math.hypot(r, v);
      bend = n ** 3 / (r * r + 2 * v * v - r * a) - roller;
      if (r * r + 2 * v * v - r * a <= 0) bend = Infinity;
      steepest = Math.max(steepest, Math.atan2(Math.abs(v), r) * RAD);
      // Off the roller's middle, square to its path.
      touch = [r - (roller * r) / n, (roller * v) / n];
    } else {
      bend = r + a;
      touch = [r, v];
      reach = Math.max(reach, Math.abs(v));
    }
    tightest = Math.min(tightest, bend);
    points.push({ x: touch[0] * Math.cos(t) - touch[1] * Math.sin(t), y: touch[0] * Math.sin(t) + touch[1] * Math.cos(t), lift: s, bends: lift * s2 });
  }
  if (tightest <= 0) bad(`This cam would cut into itself: its tightest bend is ${tightest.toFixed(1)} mm.`, 'Make base bigger, opens longer, lift smaller, or the roller smaller.');
  return { points, tightest, steepest, reach };
}
