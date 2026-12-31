/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import { resolveSurface } from '../utils/surface';
import { dressed } from './quality';
import { glowing, type createGlowLights } from './glowLights';

/** How brightly a lamp at its full power glows here: as the Glow slider's 5. */
const FULL = 5;

/** Lamps in a running circuit: their shapes glow as brightly as their current makes them, and light what is round them. Null puts the looks back. */
export function lightUp(entries: Map<string, { body: Body3D; group: THREE.Group }>, lights: ReturnType<typeof createGlowLights>, lit: Map<string, number> | null) {
  const bodies = [...entries.values()].map((e) => e.body);
  for (const { body, group } of entries.values()) {
    const material = (group.children[0] as THREE.Mesh).userData.solid as THREE.MeshPhysicalMaterial | undefined;
    if (!material?.emissive) continue;
    const share = lit?.get(body.id);
    if (share === undefined) {
      const was = material.userData.unlit as { color: THREE.Color; by: number } | undefined;
      if (was) { material.emissive.copy(was.color); material.emissiveIntensity = was.by; delete material.userData.unlit; dressed(material); }
      continue;
    }
    material.userData.unlit ??= { color: material.emissive.clone(), by: material.emissiveIntensity };
    const s = resolveSurface(body);
    material.emissive.set(s.glowColor || s.color);
    material.emissiveIntensity = Math.min(2, share) * FULL;
    // What stands in for it at a lower step glows with it.
    dressed(material);
  }
  const all = glowing(bodies, lit ? new Map([...lit].map(([id, v]) => [id, Math.min(2, v) * FULL])) : undefined);
  // While a lamp may come on, the lights stay in the scene, dark: putting them in and out would make every shape's shader again.
  if (all.length || lit?.size) lights.set(all.length ? all : [{ id: '', at: new THREE.Vector3(), color: '#ffffff', power: 0 }]);
  else lights.clear();
}
