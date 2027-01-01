/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { GREY } from '../physics/body';

/**
 * What stands for a person in the scene, all of somebody or the hand that takes hold: a plain grey body, lit as the model is and a
 * little clear, so that what they sit on and hold shows through them. Both are made here, so that they look the same. Drawn first
 * for how near it is alone, so that no limb or finger shows through another.
 */
export function greyBody(g: THREE.BufferGeometry) {
  const first = new THREE.MeshBasicMaterial({ colorWrite: false });
  const grey = new THREE.MeshStandardMaterial({ color: GREY.color, roughness: 0.82, metalness: 0, envMapIntensity: 0.55, transparent: true, depthWrite: false });
  const shown = { value: 1 };
  grey.onBeforeCompile = (shader) => {
    shader.uniforms.shown = shown;
    shader.fragmentShader = `uniform float shown;\n${shader.fragmentShader.replace('#include <opaque_fragment>', `float edge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      diffuseColor.a = shown * mix(${GREY.hides.toFixed(3)}, ${GREY.edge.toFixed(3)}, smoothstep(0.35, 1.0, edge));
      outgoingLight *= 1.0 - ${GREY.darker.toFixed(3)} * smoothstep(0.6, 1.0, edge);
      #include <opaque_fragment>`)}`;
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
  return {
    group,
    /** How much of it is there, 0 to 1, as it comes or goes. */
    fade(much: number) { shown.value = much; },
    dispose() { [g, first, grey].forEach((o) => o.dispose()); },
  };
}
