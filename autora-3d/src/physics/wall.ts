/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { V3 } from './solid';

/** About how many spots of the surface are looked at. */
const SPOTS = 6000;
/** How squarely the far side must face away for the two to be the sides of a wall: an edge or a point is not one. */
const SQUARE = -0.7;

/**
 * The thinnest wall of a closed solid, and where: from spots all over its surface, straight in to where it comes out again. Null
 * when it has no two sides facing away from each other.
 */
export function thinnestWall(positions: ArrayLike<number>, indices?: ArrayLike<number>): { mm: number; at: V3 } | null {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(positions), 3));
  g.setIndex(new THREE.BufferAttribute(indices ? Uint32Array.from(indices) : Uint32Array.from({ length: positions.length / 3 }, (_, i) => i), 1));
  const index = Uint32Array.from(g.getIndex()!.array);
  const corner = (i: number) => new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
  const sides: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; area: number }[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    const [a, b, c] = [corner(index[t]), corner(index[t + 1]), corner(index[t + 2])];
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const area = n.length() / 2;
    if (area > 1e-9) sides.push({ a, b, c, n: n.normalize(), area });
  }
  const total = sides.reduce((sum, s) => sum + s.area, 0);
  const each = Math.max(1, SPOTS);
  g.computeBoundingSphere();
  const nudge = Math.max(1e-4, (g.boundingSphere?.radius ?? 1) * 1e-6);
  const tree = new MeshBVH(g);
  const ray = new THREE.Ray();
  let best: { mm: number; at: V3 } | null = null;
  // Past so many triangles a spot on every few of them is as good as one on each.
  const every = Math.max(1, Math.floor(sides.length / (SPOTS * 3)));
  for (let i = 0; i < sides.length; i += every) {
    const s = sides[i];
    const rows = Math.min(24, Math.max(1, Math.round(Math.sqrt((s.area / total) * each))));
    // The middles of the small triangles the side is cut into.
    for (let u = 0; u < rows; u++) for (let v = 0; v < rows - u; v++) for (const half of v < rows - u - 1 ? [1 / 3, 2 / 3] : [1 / 3]) {
      const [p, q] = [(u + half) / rows, (v + half) / rows];
      const at = s.a.clone().multiplyScalar(1 - p - q).addScaledVector(s.b, p).addScaledVector(s.c, q);
      ray.origin.copy(at).addScaledVector(s.n, -nudge);
      ray.direction.copy(s.n).negate();
      const hit = tree.raycastFirst(ray, THREE.DoubleSide);
      if (!hit?.face || hit.face.normal.dot(s.n) > SQUARE) continue;
      const mm = hit.distance + nudge;
      if (!best || mm < best.mm) best = { mm, at: at.addScaledVector(s.n, -mm / 2).toArray() as V3 };
    }
  }
  g.dispose();
  return best;
}
