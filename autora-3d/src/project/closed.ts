/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { solidOf, type V3 } from '../physics/solid';

/** Ways looked along on each of six sides, squared: fine enough to meet a spark plug's tip a hand away. */
const FINE = 36;
/** Across, up and ahead for each side of the box looked through. */
const SIDES: [V3, V3, V3, string][] = [
  [[0, 1, 0], [0, 0, 1], [1, 0, 0], '+x'], [[0, 1, 0], [0, 0, 1], [-1, 0, 0], '-x'], [[1, 0, 0], [0, 0, 1], [0, 1, 0], '+y'],
  [[1, 0, 0], [0, 0, 1], [0, -1, 0], '-y'], [[1, 0, 0], [0, 1, 0], [0, 0, 1], '+z'], [[1, 0, 0], [0, 1, 0], [0, 0, -1], '-z'],
];

/**
 * Looks out of a spot in every direction, as the model is drawn: how much of what is around it no part covers, towards which side
 * mostly, which parts can be seen from there, and how much room there is as far as can be seen (mm³). `within`: the spot is inside
 * the metal of this part. Every face is looked at once for each side it can be on, so a model of any size takes a few milliseconds.
 */
export function closedIn(doc: Doc, at: V3): { open: number; towards: string; sees: Set<string>; within: string | null; room: number } {
  const owner = new Map((doc.design?.parts ?? []).flatMap((p) => p.shapes.map((id) => [id, p.name] as const)));
  const solids = doc.bodies.flatMap((b) => { const s = solidOf(b); return s ? [{ name: owner.get(b.repeatOf ?? b.id) ?? b.name, soup: s.soup }] : []; });
  const sees = new Set<string>();
  const inside = new Map<string, number>();
  let [open, all, room, worst, towards] = [0, 0, 0, 0, ''];
  const [ox, oy, oz] = at;
  const step = 2 / FINE;
  const far = new Float64Array(FINE * FINE);
  const who = new Int16Array(FINE * FINE);
  const cell = (v: number) => Math.min(FINE - 1, Math.max(0, Math.floor((v + 1) / step)));
  for (const [A, B, C, side] of SIDES) {
    far.fill(Infinity);
    who.fill(-1);
    solids.forEach(({ soup }, n) => {
      const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i + 8 < soup.length; i += 9) {
        let ahead = 0;
        let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let k = 0; k < 9; k += 3) {
          const x = soup[i + k] - ox, y = soup[i + k + 1] - oy, z = soup[i + k + 2] - oz;
          const a = x * A[0] + y * A[1] + z * A[2], b = x * B[0] + y * B[1] + z * B[2], c = x * C[0] + y * C[1] + z * C[2];
          p[k] = a; p[k + 1] = b; p[k + 2] = c;
          if (c > 1e-6) { ahead++; const s = 1 / c; if (a * s < u0) u0 = a * s; if (a * s > u1) u1 = a * s; if (b * s < v0) v0 = b * s; if (b * s > v1) v1 = b * s; }
        }
        if (!ahead) continue;
        // One that goes past the eye may be anywhere on this side.
        if (ahead < 3) [u0, u1, v0, v1] = [-1, 1, -1, 1];
        if (u0 > 1 || u1 < -1 || v0 > 1 || v1 < -1) continue;
        const [ux, uy, uz, wx, wy, wz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2], p[6] - p[0], p[7] - p[1], p[8] - p[2]];
        // The face's own plane, and the ways through it, are the same for every cell it covers.
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        const d = nx * p[0] + ny * p[1] + nz * p[2];
        const nn = nx * nx + ny * ny + nz * nz;
        if (nn < 1e-18) continue;
        for (let r = cell(v0); r <= cell(v1); r++) for (let q = cell(u0); q <= cell(u1); q++) {
          const [a, b] = [-1 + (q + 0.5) * step, -1 + (r + 0.5) * step];
          const slope = nx * a + ny * b + nz;
          if (Math.abs(slope) < 1e-15) continue;
          const t = d / slope;
          const k = r * FINE + q;
          if (t <= 1e-6 || t >= far[k]) continue;
          const [hx, hy, hz] = [a * t - p[0], b * t - p[1], t - p[2]];
          const g = ((hy * wz - hz * wy) * nx + (hz * wx - hx * wz) * ny + (hx * wy - hy * wx) * nz) / nn;
          const h = ((uy * hz - uz * hy) * nx + (uz * hx - ux * hz) * ny + (ux * hy - uy * hx) * nz) / nn;
          if (g < -1e-7 || h < -1e-7 || g + h > 1 + 1e-7) continue;
          far[k] = t;
          // Met from behind: the eye is in the metal.
          who[k] = slope > 0 ? -2 - n : n;
        }
      }
    });
    let lost = 0;
    for (let k = 0; k < far.length; k++) {
      const [a, b] = [-1 + ((k % FINE) + 0.5) * step, -1 + (Math.floor(k / FINE) + 0.5) * step];
      const long = Math.sqrt(1 + a * a + b * b);
      const share = (step * step) / long ** 3;
      all += share;
      if (who[k] === -1) { lost += share; continue; }
      room += (share * (far[k] * long) ** 3) / 3;
      const name = solids[who[k] < -1 ? -2 - who[k] : who[k]].name;
      sees.add(name);
      if (who[k] < -1) inside.set(name, (inside.get(name) ?? 0) + share);
    }
    open += lost;
    if (lost > worst) { worst = lost; towards = side; }
  }
  return { open: open / all, towards, sees, within: [...inside].find(([, n]) => n > all * 0.9)?.[0] ?? null, room };
}
