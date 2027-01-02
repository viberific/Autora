/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Plan } from './plan';
import { solidOf, type V3 } from './solid';

/**
 * A spring that is drawn round a joint that springs: a part of one side of it, which as a stiff thing would go through the other. Where
 * it is drawn while the model is tried, its coils close up and open out with the joint. Only how it looks: the push is the joint's own.
 */
export interface DrawnSpring {
  shape: string;
  /** The part it belongs to, and the joint it goes with. */
  part: number;
  joint: string;
  /** Along this, from the end that stays with its part, and this long as it is drawn (mm). */
  from: V3;
  along: V3;
  length: number;
  /** How much longer it gets for each mm the joint reads. */
  way: 1 | -1;
}

const SPRING = /\bsprings?\b|\bcoils?\b|(^|_)(spring|coil)(_|$)/i;

export function springsOf(plan: Pick<Plan, 'parts' | 'joints' | 'named'>): DrawnSpring[] {
  const out: DrawnSpring[] = [];
  for (const { joint: j, a, b } of plan.joints) {
    if (j.kind !== 'slider' || !j.spring) continue;
    const axis = new THREE.Vector3(...j.axis).normalize();
    const on = new THREE.Vector3(...j.at);
    for (const part of [a, b]) {
      if (part < 0) continue;
      for (const body of plan.parts[part].bodies) {
        if (!SPRING.test(body.name) && !SPRING.test(plan.named.get(body.id) ?? '')) continue;
        const { min, max } = solidOf(body)!.box;
        const corners = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]));
        const along = corners.map((c) => c.sub(on).dot(axis));
        const [lo, hi] = [Math.min(...along), Math.max(...along)];
        const middle = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2).sub(on);
        const reach = Math.max(...[0, 1, 2].map((k) => (Math.abs(axis.getComponent(k)) > 0.9 ? 0 : max[k] - min[k])));
        // One beside the line the joint runs on belongs to something else.
        if (hi - lo < 1 || middle.clone().addScaledVector(axis, -middle.dot(axis)).length() > 0.6 * reach) continue;
        const centre = (i: number, but?: string): number | null => {
          const others = i < 0 ? [] : plan.parts[i].bodies.filter((x) => x.id !== but);
          if (!others.length) return null;
          return others.reduce((sum, x) => sum + new THREE.Vector3(...solidOf(x)!.centre).sub(on).dot(axis), 0) / others.length;
        };
        const other = part === a ? b : a;
        const [mine, theirs] = [centre(part, body.id), centre(other)];
        // The end on its own part's side stays there; the other goes with what the joint moves.
        const low = (mine ?? 0) === (theirs ?? 0) ? (mine ?? 0) < (lo + hi) / 2 : mine === null ? theirs! > (lo + hi) / 2 : theirs === null ? mine < (lo + hi) / 2 : mine < theirs;
        const moves = part === b ? 1 : -1;
        out.push({ shape: body.id, part, joint: j.id, from: on.clone().addScaledVector(axis, low ? lo : hi).toArray(), along: axis.toArray(), length: hi - lo, way: ((low ? 1 : -1) * moves) as 1 | -1 });
      }
    }
  }
  return out;
}

/** How a spring is drawn when its joint reads `mm`: squeezed or drawn out along itself, from the end that stays. In the scene (y up). */
export function stretched(s: DrawnSpring, mm: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const k = Math.min(4, Math.max(0.08, (s.length + s.way * mm) / s.length)) - 1;
  const [x, y, z] = [s.along[0], s.along[2], -s.along[1]];
  const [px, py, pz] = [s.from[0], s.from[2], -s.from[1]];
  const t = -k * (px * x + py * y + pz * z);
  return out.set(1 + k * x * x, k * x * y, k * x * z, t * x, k * y * x, 1 + k * y * y, k * y * z, t * y, k * z * x, k * z * y, 1 + k * z * z, t * z, 0, 0, 0, 1);
}
