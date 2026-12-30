/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ROOM_C, type Matter } from '../physics/matter';
import { hotStrength } from './calc';

export const FINISHES = { polished: 1, machined: 0.8, rough: 0.55, printed: 0.4 } as const;

/** How a load that comes and goes tells on a material: MPa, and how many times before it cracks (Goodman, then Basquin). Null when it has no figure. */
export function wearOf(m: Matter, most: number, least = 0, o: { notch?: number; finish?: keyof typeof FINISHES; at?: number } = {}) {
  if (!m.fatigue || !m.ultimate || !m.strength) return null;
  const hot = hotStrength(m, o.at ?? ROOM_C) / m.strength;
  const Se = m.fatigue * hot * 0.85 * FINISHES[o.finish ?? 'machined'];
  const Su = m.ultimate * hot;
  const [back, mid] = [((most - least) / 2) * (o.notch ?? 1), Math.max(0, (most + least) / 2)];
  const factor = 1 / (back / Se + mid / Su);
  const full = mid < Su ? back / (1 - mid / Su) : Infinity;
  const b = -Math.log10((0.9 * Su) / Se) / 3;
  const times = full <= Se ? Infinity : full >= 0.9 * Su ? 1000 : (full / ((0.9 * Su) ** 2 / Se)) ** (1 / b);
  return { back, endures: Se, factor, times };
}

/** How many times a load that strains it this much (1 gives way) may come and go, in words. Null when it has no figure. */
export function lastsText(m: Matter, worst: number, at = ROOM_C): string | null {
  const w = wearOf(m, worst * (hotStrength(m, at) || 0), 0, { at });
  if (!w) return null;
  if (!Number.isFinite(w.times)) return 'Put on and taken off again and again, it should last for good (over 10 million times).';
  const n = Number(w.times.toPrecision(1));
  return n <= 1000 ? 'Put on and taken off again and again, it cracks after no more than about a thousand times.' : `Put on and taken off again and again, it cracks after about ${n.toLocaleString('en')} times.`;
}
