/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { HAND_GREY, HAND_LONG, handShape, openHand, takeHold, type Curl, type Held } from '../physics/hand';

/** How long the fingers take to close, and to open again, ms. */
const CLOSE_MS = 170;
const OPEN_MS = 130;
/** The hand is as big as a real one, unless that would be a speck or fill the view: then its length is held to this, px. */
const LEAST_PX = 110;

/**
 * The grey hand that holds what the person holds: it closes round the part where it was taken, goes with it, and opens when it is
 * let go of.
 */
export function createHandView(scene: THREE.Scene) {
  const shape = handShape(openHand());
  const g = new THREE.BufferGeometry();
  const [spots, ways] = [shape.at, shape.facing].map((a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('position', spots);
  g.setAttribute('normal', ways);
  g.setIndex(new THREE.BufferAttribute(shape.order, 1));
  const grey = new THREE.MeshStandardMaterial({ color: HAND_GREY, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 });
  const mesh = new THREE.Mesh(g, grey);
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  mesh.name = 'hand';
  scene.add(mesh);

  let held: Held | null = null;
  let [since, closing] = [0, true];
  let last: Curl | null = null;
  const quick = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pose = (much: number) => {
    const open = openHand();
    const curl = held!.curl.map((f, i) => f.map((v, k) => open[i][k] + (v - open[i][k]) * much));
    if (last && curl.every((f, i) => f.every((v, k) => Math.abs(v - last![i][k]) < 1e-3))) return;
    last = curl;
    const now = handShape(curl);
    (spots.array as Float32Array).set(now.at);
    (ways.array as Float32Array).set(now.facing);
    spots.needsUpdate = true;
    ways.needsUpdate = true;
  };

  return {
    /**
     * Takes hold. All in the part's own place, as it is drawn: its triangles, where it was pressed and which way the skin faces there,
     * and the viewer's up and right. `px`: mm to a dot of the screen there; `room`: the view's shorter side, dots.
     */
    take(soups: Float32Array[], at: THREE.Vector3, out: THREE.Vector3, view: { up: THREE.Vector3; right: THREE.Vector3 }, px: number, room: number) {
      const size = Math.min(Math.max(1, (LEAST_PX * px) / HAND_LONG), (Math.max(LEAST_PX, 0.42 * room) * px) / HAND_LONG);
      held = takeHold(soups, at, out, view, size);
      closing = true;
      since = performance.now();
      last = null;
      mesh.visible = true;
      grey.transparent = false;
      grey.opacity = 1;
    },
    /** Opens, and goes. */
    drop() {
      if (!held || !closing) return;
      closing = false;
      since = performance.now();
      grey.transparent = true;
    },
    /** Where its part is now. True while it still has to be drawn on. */
    follow(part: THREE.Matrix4 | null): boolean {
      if (!held) return false;
      const t = quick() ? 1 : Math.min(1, (performance.now() - since) / (closing ? CLOSE_MS : OPEN_MS));
      const ease = 1 - (1 - t) ** 2;
      pose(closing ? ease : 1 - 0.8 * ease);
      if (part) mesh.matrix.multiplyMatrices(part, held.place);
      mesh.matrixWorldNeedsUpdate = true;
      if (closing) return t < 1;
      grey.opacity = 1 - t;
      if (t < 1) return true;
      held = null;
      mesh.visible = false;
      return false;
    },
    get shown() { return !!held; },
    /** Where the hand is, for a test: its middle, in the scene. */
    at: () => (held ? new THREE.Vector3().setFromMatrixPosition(mesh.matrix) : null),
    dispose() {
      scene.remove(mesh);
      g.dispose();
      grey.dispose();
    },
  };
}
