/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Joint } from '../types';

/**
 * What a joint runs on. Its rubbing is the load on it times a grip, and that grip depends on how fast it slides: more to get it
 * going than to keep it going, and far less once oil is dragged in between (a Stribeck curve). Handbook figures for steel.
 */
export const BEARINGS = {
  dry: { label: 'Dry', hint: 'Metal on metal, nothing in between', still: 0.2, going: 0.15, from: 0.02 },
  greased: { label: 'Greased', hint: 'Slow pins and hinges', still: 0.12, going: 0.06, from: 0.05 },
  oiled: { label: 'Oiled', hint: 'Fed with oil: hardly rubs once it is up to speed', still: 0.1, going: 0.008, from: 0.15 },
  ball: { label: 'Ball bearing', hint: 'Rolls instead of rubbing', still: 0.003, going: 0.0015, from: 0.05 },
} as const;
export type BearingKind = keyof typeof BEARINGS;
export const BEARING_KINDS = Object.keys(BEARINGS) as BearingKind[];

/** The grip at this sliding speed, m/s. */
export const gripAt = (kind: BearingKind, speed: number): number => {
  const b = BEARINGS[kind];
  return b.going + (b.still - b.going) * Math.exp(-((speed / b.from) ** 2));
};

/** What it takes to move a joint under this load at this speed: N·m for a hinge (speed in rad/s), N for a slider (m/s). */
export function rubbing(b: NonNullable<Joint['bearing']>, slider: boolean, newtons: number, speed: number): number {
  const arm = slider ? 1 : (b.across / 2) * 0.001;
  return gripAt(b.kind, Math.abs(speed) * arm) * newtons * arm;
}
