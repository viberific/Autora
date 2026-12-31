/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { matterOf } from '../physics/matter';
import { filmOf, usualThickness } from '../physics/seeThrough';
import type { Body3D } from '../types';
import { XRAY_INKS, xrayOf } from '../utils/ramp';

export interface XrayView {
  W: number; H: number;
  /** How many spots across each dot of the picture. */
  side: number;
  pixels: Uint8Array;
  /** 1 over how far off the eye is; 0 when it looks square on. */
  away: number;
  scale: number; cx: number; cy: number;
  /** Half of how big the model is, mm. */
  reach: number;
  /** Each shape's corners as they are seen: across, up, and how near (see picture.ts). */
  sheets: { at: Float32Array; body?: Body3D }[];
}

/** The model as X-ray film with no graphics chip: for every dot, how many mm of what is behind it (the window's own: scanView.ts). */
export function* xrayPixels(v: XrayView, how: { inks?: 'film' | 'kinds'; exposure?: number }): Generator<number> {
  const { W, H, side, pixels, away, scale, cx, cy } = v;
  const kinds = [0, 1, 2].map(() => new Float32Array(W * H));
  const all = v.sheets.flatMap((s) => (s.body ? [s.body] : []));
  for (let n = 0; n < v.sheets.length; n++) {
    const { at: p, body } = v.sheets[n];
    if (!body) continue;
    const { dims, kind } = xrayOf(matterOf(body));
    const into = kinds[kind];
    if (n % 16 === 15) yield 0.05 + (0.7 * n) / v.sheets.length;
    for (let t = 0; t < p.length; t += 9) {
      const ax = (p[t] - cx) * scale + W / 2, ay = H / 2 - (p[t + 1] - cy) * scale;
      const bx = (p[t + 3] - cx) * scale + W / 2, by = H / 2 - (p[t + 4] - cy) * scale;
      const gx = (p[t + 6] - cx) * scale + W / 2, gy = H / 2 - (p[t + 7] - cy) * scale;
      const area = (bx - ax) * (gy - ay) - (gx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      // Facing the eye it is where the ray goes in, else where it comes out.
      const way = area < 0 ? 1 : -1;
      const j0 = Math.max(0, Math.ceil(Math.min(ay, by, gy) - 0.5)), j1 = Math.min(H - 1, Math.floor(Math.max(ay, by, gy) - 0.5));
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, gx) - 0.5)), i1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, gx) - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [fx, fy] = [i + 0.5, j + 0.5];
        const u = ((bx - fx) * (gy - fy) - (gx - fx) * (by - fy)) / area;
        const w = ((gx - fx) * (ay - fy) - (ax - fx) * (gy - fy)) / area;
        // A spot on the line between two triangles belongs to one of them, or it would count twice.
        const last = 1 - u - w;
        if (u < 0 || w < 0 || last < 0 || (u === 0 && way > 0) || (w === 0 && way > 0)) continue;
        const near = u * p[t + 2] + w * p[t + 5] + last * p[t + 8];
        into[j * W + i] += way * dims * (away ? (1 - 1 / near) / away : near);
      }
    }
  }
  const much = (how.exposure ?? 1) / Math.max(1e-9, usualThickness(all));
  const [paper, ink] = [new THREE.Color('#0b1220'), new THREE.Color('#dfeaff')];
  const own = XRAY_INKS.map((c) => new THREE.Color(c));
  const [spot, sum] = [new THREE.Color(), new THREE.Color()];
  for (let y = 0; y < H / side; y++) for (let x = 0; x < W / side; x++) {
    sum.setRGB(0, 0, 0);
    for (let k = 0; k < side * side; k++) {
      const at = (y * side + Math.floor(k / side)) * W + x * side + (k % side);
      const [a, b, c] = kinds.map((q) => Math.max(0, q[at]) * much);
      const total = a + b + c;
      const dense = filmOf(total);
      if (how.inks === 'kinds' && total > 1e-5) {
        spot.setRGB(0, 0, 0);
        [a, b, c].forEach((q, i) => spot.add(own[i].clone().multiplyScalar(q / total)));
        spot.r += 0.25 * dense; spot.g += 0.25 * dense; spot.b += 0.25 * dense;
      } else spot.copy(ink);
      sum.add(spot.lerp(paper, 1 - dense));
    }
    sum.multiplyScalar(1 / (side * side)).convertLinearToSRGB();
    pixels.set([sum.r, sum.g, sum.b].map((q) => Math.round(255 * Math.min(1, q))), (y * (W / side) + x) * 4);
    pixels[(y * (W / side) + x) * 4 + 3] = 255;
  }
}
