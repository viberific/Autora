/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import { solidOf } from '../physics/solid';
import { resolveSurface } from '../utils/surface';

/** A lamp as the scene sees it: where it is (three's axes), its colour, and how strong (scene light × mm², over a full turn). */
export interface Glowing { id: string; at: THREE.Vector3; color: string; power: number }

/** Lights cost every shape a sum for every dot, so only the strongest few shine on others. */
const MOST = 3;

const skinOf = (soup: ArrayLike<number>) => {
  let area = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t + 8 < soup.length; t += 9) {
    a.set(soup[t], soup[t + 1], soup[t + 2]);
    b.set(soup[t + 3], soup[t + 4], soup[t + 5]).sub(a);
    c.set(soup[t + 6], soup[t + 7], soup[t + 8]).sub(a);
    area += b.cross(c).length() / 2;
  }
  return area;
};

/** The shapes that glow, brightest first. `lit`: how brightly some of them do now, instead of what their surface says (a lamp in a circuit). */
export function glowing(bodies: Body3D[], lit?: Map<string, number>): Glowing[] {
  const out: Glowing[] = [];
  for (const b of bodies) {
    if (!b.visible) continue;
    if (!lit?.has(b.id) && !(b.surface?.glow ?? 0) && b.materialType !== 'neon') continue;
    const s = resolveSurface(b);
    const glow = lit?.get(b.id) ?? s.glow;
    const solid = glow > 0.05 ? solidOf(b) : null;
    if (!solid) continue;
    const [lo, hi] = [solid.box.min, solid.box.max];
    // What shines off a surface all round is, a long way off, a quarter of its area seen square on.
    out.push({ id: b.id, at: new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, -(lo[1] + hi[1]) / 2), color: s.glowColor || s.color, power: (glow * skinOf(solid.soup)) / 4 });
  }
  return out.sort((x, y) => y.power - x.power).slice(0, MOST);
}

export function createGlowLights(scene: THREE.Scene) {
  const pool: THREE.PointLight[] = [];
  return {
    /** True when something about them changed. */
    set(all: Glowing[]): boolean {
      // All or none: the number of lights is part of every shape's shader, and is not changed for each lamp switched.
      if (!all.length && !pool.some((l) => l.intensity > 0)) return false;
      if (all.length && !pool.length) for (let i = 0; i < MOST; i++) { const l = new THREE.PointLight('#ffffff', 0, 0, 2); pool.push(l); scene.add(l); }
      pool.forEach((l, i) => {
        const g = all[i];
        l.intensity = g ? g.power : 0;
        if (g) { l.position.copy(g.at); l.color.set(g.color); }
      });
      return true;
    },
    /** Nothing glows any more: the shapes are drawn as cheaply as before. */
    clear() {
      pool.forEach((l) => { scene.remove(l); l.dispose(); });
      pool.length = 0;
    },
  };
}
