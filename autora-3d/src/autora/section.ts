/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { boundsOf } from '../core/inspect';
import type { Body3D } from '../types';
import { fine } from '../utils/fine';

/** The model cut open: across x (right), y (away) or z (up), so many mm along it. */
export interface Section { axis: 'x' | 'y' | 'z'; at: number }

/** From one end of the model to the other along an axis, in steps that suit its size. */
export function sectionRange(bodies: Body3D[], axis: Section['axis']): { min: number; max: number; step: number } {
  const b = boundsOf(bodies.filter((x) => x.visible));
  if (!b) return { min: 0, max: 1, step: 0.1 };
  const size = Math.max(0.1, b.max[axis] - b.min[axis]);
  const step = [0.01, 0.1, 0.5, 1, 5].find((s) => size / s <= 400) ?? 10;
  return { min: fine(Math.floor(b.min[axis] / step) * step), max: fine(Math.ceil(b.max[axis] / step) * step), step };
}

/** Where a cut starts: through the middle. */
export function sectionStart(bodies: Body3D[], axis: Section['axis'] = 'x'): Section {
  const { min, max } = sectionRange(bodies, axis);
  return { axis, at: fine((min + max) / 2) };
}

/** What takes the right, the near or the upper side away, in the view's own axes (y up, z towards the person). */
export function sectionPlanes(s: Section | null | undefined): THREE.Plane[] {
  if (!s) return [];
  if (s.axis === 'x') return [new THREE.Plane(new THREE.Vector3(-1, 0, 0), s.at)];
  if (s.axis === 'y') return [new THREE.Plane(new THREE.Vector3(0, 0, -1), -s.at)];
  return [new THREE.Plane(new THREE.Vector3(0, -1, 0), s.at)];
}

/** Whether a point is on the side that is left. */
export const isLeft = (s: Section | null | undefined, at: THREE.Vector3) => sectionPlanes(s).every((p) => p.distanceToPoint(at) >= -1e-3);

/**
 * Cuts what is drawn, just before it is drawn, so that it holds for whatever a graphics step or an edit made meanwhile. A solid part shows a
 * filled face where it is cut (in its own colour, or all dark over a heat map): behind the plane the eye meets the inside of its far wall first, and that is painted flat.
 */
export function createCutter() {
  let was = false;
  return (bodies: THREE.Object3D, also: THREE.Object3D[], s: Section | null | undefined, filled: 'own' | 'dark' | null) => {
    if (!s && !was) return;
    was = !!s;
    const planes = s ? sectionPlanes(s) : null;
    const solids: THREE.Mesh[] = [];
    for (const root of [bodies, ...also]) root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      for (const m of [mesh.material ?? []].flat()) { m.clippingPlanes = planes; m.clipShadows = true; }
      if (mesh.userData.solid) solids.push(mesh);
    });
    for (const mesh of solids) {
      const solid = mesh.userData.solid as THREE.MeshStandardMaterial;
      let face = mesh.userData.cutFace as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | undefined;
      if (!s) {
        if (face) { mesh.remove(face); face.material.dispose(); delete mesh.userData.cutFace; }
        continue;
      }
      if (!face) {
        face = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.BackSide, clippingPlanes: planes, polygonOffset: true, polygonOffsetUnits: -2 }));
        face.raycast = () => undefined;
        // After every part, and a hair nearer: the underside of one that stands on another is just as deep as what it stands on.
        face.renderOrder = 1;
        mesh.userData.cutFace = face;
        mesh.add(face);
      }
      face.geometry = mesh.geometry;
      face.visible = !!filled && !solid.transparent && !((solid as THREE.MeshPhysicalMaterial).transmission > 0);
      // The shape's own colour, whatever picture its surface wears.
      const own = (mesh.userData.ghost as THREE.MeshStandardMaterial).color;
      if (filled === 'dark') face.material.color.set('#262a4d');
      else face.material.color.copy(own).lerp(new THREE.Color(own.getHSL({ h: 0, s: 0, l: 0 }).l > 0.25 ? '#000000' : '#ffffff'), 0.3);
    }
  };
}
