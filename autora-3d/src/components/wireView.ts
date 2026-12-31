/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { V3 } from '../physics/solid';
import type { Body3D, CircuitPart } from '../types';
import { hang, tubeOf, wiresOf, type Wire } from '../utils/wires';

/** The wires of the model's circuit in the window. They go along with what they are joined to, and are drawn in one go. */
export function createWireView(scene: THREE.Scene, stands: (shape: string) => THREE.Matrix4 | null) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.castShadow = true;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  scene.add(mesh);
  let wires: Wire[] = [];
  let flat = new Float32Array(0);
  let was = '';
  let shown = true;
  const p = new THREE.Vector3();
  const place = (e: Wire['from'], m: THREE.Matrix4 | null): V3 => {
    p.set(e.at[0], e.at[2], -e.at[1]);
    if (m) p.applyMatrix4(m);
    return [p.x, -p.z, p.y];
  };
  const api = {
    mesh,
    set(circuit: CircuitPart[] | undefined, bodies: Body3D[]) {
      wires = wiresOf(circuit, bodies);
      mesh.visible = shown && wires.length > 0;
      was = '';
      mesh.geometry.dispose();
      mesh.geometry = new THREE.BufferGeometry();
      if (!wires.length) return;
      const each = 14 * 6 * 18;
      flat = new Float32Array(each * wires.length);
      const inks = new Float32Array(flat.length);
      const c = new THREE.Color();
      wires.forEach((w, i) => { c.set(w.color); for (let k = 0; k < each; k += 3) inks.set([c.r, c.g, c.b], i * each + k); });
      mesh.geometry.setAttribute('position', new THREE.BufferAttribute(flat, 3));
      mesh.geometry.setAttribute('color', new THREE.BufferAttribute(inks, 3));
      api.follow();
    },
    /** Not over an X-ray or a heat map. */
    show(on: boolean) { shown = on; mesh.visible = on && wires.length > 0; },
    /** Puts every wire where its ends have got to. True when one moved. */
    follow(): boolean {
      if (!wires.length) return false;
      const ends = wires.map((w) => [place(w.from, stands(w.from.shape)), place(w.to, stands(w.to.shape))] as const);
      const now = ends.flat(2).map((v) => v.toFixed(2)).join();
      if (now === was) return false;
      was = now;
      const each = flat.length / wires.length;
      wires.forEach((w, i) => {
        const t = tubeOf(hang(...ends[i]), w.radius);
        for (let k = 0; k < each; k += 3) { flat[i * each + k] = t[k]; flat[i * each + k + 1] = t[k + 2]; flat[i * each + k + 2] = -t[k + 1]; }
      });
      mesh.geometry.getAttribute('position').needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      return true;
    },
    dispose() { scene.remove(mesh); mesh.geometry.dispose(); material.dispose(); },
  };
  return api;
}
