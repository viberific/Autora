/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { bent, bodySkin } from '../physics/body';
import type { Pose } from '../physics/person';

/**
 * Somebody using the model: a plain grey body, lit as the model is and a little clear, so that what they sit on and hold shows
 * through them. Drawn first for how near it is alone, so that no limb shows through another.
 */
export function createFigure(scene: THREE.Scene) {
  const skin = bodySkin();
  const [at, facing] = [new Float32Array(skin.at.length), new Float32Array(skin.at.length)];
  const g = new THREE.BufferGeometry();
  const [spots, ways] = [at, facing].map((a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('position', spots);
  g.setAttribute('normal', ways);
  g.setIndex(new THREE.BufferAttribute(skin.order, 1));
  const first = new THREE.MeshBasicMaterial({ colorWrite: false });
  const grey = new THREE.MeshStandardMaterial({ color: '#8a919c', roughness: 0.82, metalness: 0, envMapIntensity: 0.55, transparent: true, opacity: 0.6, depthWrite: false });
  // Denser where the body turns away from the eye, which draws its outline.
  grey.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `float edge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      diffuseColor.a = mix(opacity * 0.84, 0.92, smoothstep(0.35, 1.0, edge));
      outgoingLight *= 1.0 - 0.4 * smoothstep(0.6, 1.0, edge);
      #include <opaque_fragment>`);
  };
  const group = new THREE.Group();
  [first, grey].forEach((m, i) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 40 + i;
    mesh.frustumCulled = false;
    mesh.castShadow = i === 0;
    mesh.raycast = () => {};
    group.add(mesh);
  });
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
      [g, first, grey].forEach((o) => o.dispose());
    },
  };
}
