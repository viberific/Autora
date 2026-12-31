/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Matter } from './matter';

type V3 = [number, number, number];
export interface Drum { at: V3; axis: V3; radius: number; half: number }

/** One bar, in N/mm². */
const BAR = 0.1;

/**
 * How stiffly a tyre stands on the road, N/mm: its pressure pushes back over the patch it is pressed flat on, and the patch grows
 * as it goes down. Radius and width in mm. A quarter is taken off for the casing pulling the edges of the patch up; ordinary car and
 * bicycle tyres come out within about a third of what is measured. What is left at no pressure is the casing alone.
 */
export const tyreStiffness = (bar: number, radius: number, width: number): number => Math.max(0.02, bar) * BAR * Math.PI * 0.75 * Math.sqrt(2 * radius * width);

/** What one tyre does under a load in N. */
export function tyreUnder(bar: number, radius: number, width: number, load: number) {
  const sag = load / tyreStiffness(bar, radius, width);
  return { sag, patch: load / (Math.max(0.02, bar) * BAR), long: 2 * Math.sqrt(Math.max(0, 2 * radius * sag - sag * sag)), share: sag / width };
}

/**
 * The rounds a wheel or a tyre rolls on, stacked along its axle: null when the triangles are not one round body that only gets
 * narrower towards its edges. A true round rolls and leans smoothly, where a many-sided one bumps from flat to flat.
 */
export function drumsOf(soup: ArrayLike<number>, min: V3, max: V3): Drum[] | null {
  const mid = min.map((v, k) => (v + max[k]) / 2) as V3;
  const wide = min.map((v, k) => max[k] - v);
  for (const k of [0, 1, 2]) {
    const [i, j] = [0, 1, 2].filter((x) => x !== k);
    if (Math.abs(wide[i] - wide[j]) > 0.01 * wide[i] || wide[k] > 2 * wide[i]) continue;
    // The widest it is at each place along the axle, and that it is as wide all the way round there.
    const rings = new Map<number, Map<number, number>>();
    for (let n = 0; n < soup.length; n += 3) {
      const [along, a, b] = [soup[n + k] - mid[k], soup[n + i] - mid[i], soup[n + j] - mid[j]];
      const place = Math.round(along * 100) / 100;
      const ring = rings.get(place) ?? new Map<number, number>();
      if (!rings.has(place)) rings.set(place, ring);
      const spot = Math.floor(((Math.atan2(b, a) / Math.PI + 1) / 2) * 11.999);
      ring.set(spot, Math.max(ring.get(spot) ?? 0, Math.hypot(a, b)));
    }
    const line: [number, number][] = [];
    let round = rings.size >= 2 && rings.size < 400;
    for (const [place, ring] of [...rings].sort((x, y) => x[0] - y[0])) {
      const r = [...ring.values()];
      const most = Math.max(...r);
      if (most < wide[i] * 0.02) continue;
      if (ring.size < 12 || Math.min(...r) < most * 0.97) { round = false; break; }
      line.push([place, most]);
    }
    if (!round || line.length < 2) continue;
    // Outwards it may only shrink either side of its widest.
    const top = line.reduce((best, p, n) => (p[1] > line[best][1] ? n : best), 0);
    const slack = line[top][1] * 0.003;
    if (line.some((p, n) => n > 0 && (n <= top ? p[1] < line[n - 1][1] - slack : p[1] > line[n - 1][1] + slack))) continue;
    const crown = line[top][1];
    const edge = Math.max(line[0][1], line[line.length - 1][1]);
    /** From where to where it is at least this wide. */
    const span = (r: number): [number, number] => {
      const reach = (from: [number, number][]) => {
        for (let n = 1; n < from.length; n++) {
          const [[p, rp], [q, rq]] = [from[n - 1], from[n]];
          if (rq >= r) return rp >= r ? p : p + ((q - p) * (r - rp)) / Math.max(1e-9, rq - rp);
        }
        return from[from.length - 1][0];
      };
      return [reach(line.slice(0, top + 1)), reach(line.slice(top).reverse())];
    };
    const steps = crown - edge < crown * 0.002 ? 1 : 7;
    const least = Math.max(0.2, wide[k] * 0.02);
    return Array.from({ length: steps }, (_, n): Drum => {
      // Closer together near the crown, where it stands.
      const r = steps === 1 ? crown : crown - (crown - Math.min(line[0][1], line[line.length - 1][1])) * (n / (steps - 1)) ** 2;
      const [from, to] = span(r - 1e-6);
      const at = [...mid] as V3;
      at[k] += (from + to) / 2;
      return { at, axis: [0, 1, 2].map((x) => (x === k ? 1 : 0)) as V3, radius: r, half: Math.max(least, to - from) / 2 };
    });
  }
  return null;
}

/** Whether a shape is blown up, or could be: what is made of rubber and round. */
export const couldBeTyre = (matter: Matter, bar: number | undefined): boolean => bar !== undefined || matter.id === 'rubber' || /rubber|silicone|epdm|tpu/i.test(matter.name);
