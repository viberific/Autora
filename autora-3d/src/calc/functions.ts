/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { airAt, boilingPoint, boilingPressure } from '../physics/nature';
import { teach, type Func } from '../project/formula';
import { NONE, sameDims, describe, type Dims } from '../project/units';
import { FormulaError } from '../project/formula';

/**
 * What a formula may call besides arithmetic: the air at a height, a pipe's friction, the drag of plain bodies, and the few
 * curves engineering keeps coming back to that no short formula gives.
 */

const LENGTH: Dims = [1, 0, 0];
const TEMP: Dims = [0, 0, 0, 1];
const PRESSURE: Dims = [-1, 1, -2];

/** A function that takes exactly these kinds of figure and gives this one. */
const of = (name: string, takes: Dims[], gives: Dims, work: (...a: number[]) => number): Func => ({
  least: takes.length, takes, work: (a) => work(...a),
  dims: (d) => { d.forEach((x, i) => { if (!sameDims(x, takes[i])) throw new FormulaError(`${name}() takes ${describe(takes[i])} there, not ${describe(x)}.`); }); return gives; },
});

/** Darcy's friction factor in a pipe, smooth flow and stirred up alike (Churchill, 1977). */
export function friction(Re: number, rough: number): number {
  const A = (2.457 * Math.log(1 / ((7 / Re) ** 0.9 + 0.27 * rough))) ** 16;
  const B = (37530 / Re) ** 16;
  return 8 * ((8 / Re) ** 12 + 1 / (A + B) ** 1.5) ** (1 / 12);
}

/** The share of the normal curve within x·√2 spreads of its middle (Abramowitz and Stegun 7.1.26, to 1e-7). */
export function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

/** Drag of a ball and of a long round bar across the flow, by Reynolds number: the whole measured curve, the drop where the skin of air is stirred included. */
const ball = (Re: number) => (Re < 0.01 ? 24 / Re : Re > 2e5 ? curve(Re, [[2e5, 0.44], [3e5, 0.2], [4e5, 0.09], [1e6, 0.13], [5e6, 0.19]]) : 24 / Re + (2.6 * (Re / 5)) / (1 + (Re / 5) ** 1.52) + (0.411 * (Re / 263000) ** -7.94) / (1 + (Re / 263000) ** -8) + (0.25 * (Re / 1e6)) / (1 + Re / 1e6));
const bar = (Re: number) => curve(Re, [[0.1, 60], [1, 10.5], [10, 2.9], [40, 1.7], [100, 1.45], [300, 1.22], [1000, 0.98], [3000, 0.94], [1e4, 1.1], [2e5, 1.15], [3e5, 0.9], [5e5, 0.32], [1e6, 0.38], [5e6, 0.7], [1e8, 0.75]]);
function curve(x: number, p: [number, number][]): number {
  if (x <= p[0][0]) return (p[0][1] * p[0][0]) / Math.max(1e-12, x);
  const i = p.findIndex(([a]) => a >= x);
  if (i < 0) return p[p.length - 1][1];
  const [[x0, y0], [x1, y1]] = [p[i - 1], p[i]];
  return y0 * (y1 / y0) ** (Math.log(x / x0) / Math.log(x1 / x0));
}

/**
 * How far open something is that opens and shuts once in every so much turning (a port, a valve, a commutator): 0 shut, 1 open,
 * easing from one to the other over `eases` after it begins to open and before it is shut.
 */
export function openBetween(x: number, opens: number, shuts: number, eases: number, every: number): number {
  const wrap = (v: number) => v - every * Math.floor(v / every);
  const [into, wide] = [wrap(x - opens), wrap(shuts - opens) || every];
  if (into >= wide) return 0;
  const near = Math.min(into, wide - into) / Math.max(1e-12, Math.min(eases, wide / 2));
  return near >= 1 ? 1 : near * near * (3 - 2 * near);
}

teach({
  open_between: { least: 5, work: ([x, a, b, c, d]) => openBetween(x, a, b, c, d), dims: (d) => { if (d.some((v) => !sameDims(v, d[0]))) throw new FormulaError('open_between(where, opens, shuts, eases, every) takes five of one kind: five angles, or five times.'); return NONE; } },
  air_density: of('air_density', [LENGTH], [-3, 1, 0], (h) => airAt(h).density),
  air_pressure: of('air_pressure', [LENGTH], PRESSURE, (h) => airAt(h).pressure),
  air_temperature: of('air_temperature', [LENGTH], TEMP, (h) => airAt(h).temperature),
  air_sound: of('air_sound', [LENGTH], [1, 0, -1], (h) => airAt(h).sound),
  gravity_at: of('gravity_at', [LENGTH], [1, 0, -2], (h) => 9.80665 * (6356766 / (6356766 + h)) ** 2),
  boiling_pressure: of('boiling_pressure', [TEMP], PRESSURE, boilingPressure),
  boiling_point: of('boiling_point', [PRESSURE], TEMP, boilingPoint),
  friction: of('friction', [NONE, NONE], NONE, friction),
  drag_ball: of('drag_ball', [NONE], NONE, ball),
  drag_bar: of('drag_bar', [NONE], NONE, bar),
  erf: of('erf', [NONE], NONE, erf),
  erfc: of('erfc', [NONE], NONE, (x) => 1 - erf(x)),
  /** Chance that something spread in the normal way falls below z spreads over its middle. */
  chance: of('chance', [NONE], NONE, (z) => (1 + erf(z / Math.SQRT2)) / 2),
  /** What a body with this pressure peak feels nearing the speed of sound: a plain rocket shape's drag, times this. */
  drag_mach: of('drag_mach', [NONE], NONE, (M) => curve(Math.max(0.01, M), [[0.01, 1], [0.6, 1], [0.85, 1.15], [1, 1.75], [1.15, 1.95], [1.5, 1.7], [2, 1.4], [3, 1.1], [5, 0.85], [10, 0.7]])),
});

export const FUNCTION_HELP = 'sqrt cbrt abs min max clamp sin cos tan asin acos atan atan2 sinh cosh tanh exp ln log10 hypot mod floor if(condition, a, b) and or not interp(x, x1, y1, x2, y2, ...); air_density(height) air_pressure air_temperature air_sound gravity_at (of the Earth); open_between(angle, opens, shuts, eases, every): 0 shut to 1 open, for a port or a valve; boiling_pressure(temperature) boiling_point(pressure); friction(reynolds, roughness / bore); drag_ball(reynolds) drag_bar; drag_mach(mach); erf erfc chance(z); pi, g';
