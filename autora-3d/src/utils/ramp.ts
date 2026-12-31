/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Cold to hot as a thermal camera shows it. Each step is lighter than the last, so it reads without telling the colours apart. */
export const WARM_RAMP: [at: number, color: string][] = [[0, '#1b1f4b'], [0.2, '#5a2a83'], [0.4, '#b0366e'], [0.6, '#e8643c'], [0.8, '#f8b13b'], [1, '#fdf5c9']];
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const STEPS = WARM_RAMP.map(([at, c]) => ({ at, c: rgb(c) }));
/** The colour of a share of the way from cold to hot, as the screen has it (0 to 1 each). */
export function rampAt(v: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  const i = Math.max(1, STEPS.findIndex((s) => s.at >= t));
  const [a, b] = [STEPS[i - 1], STEPS[i]];
  const f = (t - a.at) / (b.at - a.at);
  return [0, 1, 2].map((k) => a.c[k] + (b.c[k] - a.c[k]) * f) as [number, number, number];
}

/** The two ends of a scale of temperatures: never less than a few degrees apart, so that nothing at all does not look like a lot. */
export function scaleOf(coolest: number, hottest: number, ambient: number): [number, number] {
  const lo = Math.min(coolest, ambient);
  const hi = Math.max(hottest, ambient);
  return hi - lo < 5 ? [lo, lo + 5] : [lo, hi];
}

/**
 * How an X-ray sees a material: what it takes from the rays in each mm, and which kind it is (airports colour them so): light things
 * that once lived or are made from oil, light metals and minerals, and heavy metals.
 */
export function xrayOf(m: { density: number; family?: string }): { dims: number; kind: 0 | 1 | 2 } {
  const kind = m.density >= 5000 ? 2 : m.family === 'metal' || m.family === 'ceramic' || m.density > 2150 ? 1 : 0;
  return { dims: (m.density / 1000) ** 1.25, kind };
}
export const XRAY_INKS: [string, string, string] = ['#e8842c', '#3d9a5f', '#2f63c9'];
