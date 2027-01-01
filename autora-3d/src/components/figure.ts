/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { bent, bodySkin } from '../physics/body';
import type { Pose } from '../physics/person';
import { greyBody } from './greyBody';

/** Somebody using the model, sitting, standing or at work (greyBody.ts has how they look). */
export function createFigure(scene: THREE.Scene) {
  const skin = bodySkin();
  const [at, facing] = [new Float32Array(skin.at.length), new Float32Array(skin.at.length)];
  const g = new THREE.BufferGeometry();
  const [spots, ways] = [at, facing].map((a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('position', spots);
  g.setAttribute('normal', ways);
  g.setIndex(new THREE.BufferAttribute(skin.order, 1));
  const { group, dispose } = greyBody(g);
  scene.add(group);

  return {
    /** `inside`: seen from inside their own head, of which nothing is drawn. */
    show(pose: Pose, inside = false) {
      bent(inside ? { ...pose.frames, head: new THREE.Matrix4().makeScale(0, 0, 0).setPosition(pose.eyes.clone().addScaledVector(pose.look, -400)) } : pose.frames, at, facing, pose.held);
      spots.needsUpdate = true;
      ways.needsUpdate = true;
    },
    /** The room they take up. */
    box: () => new THREE.Box3().setFromArray(at),
    dispose() {
      scene.remove(group);
      dispose();
    },
  };
}
