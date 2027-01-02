/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import { fine, tieSkin, type Skin } from '../physics/soft';
import type { World } from '../physics/world';

/**
 * Cloth and rope as they are drawn while a model is tried: the shape's own surface, in its own material, cut finely enough to follow its
 * net and laid on it each frame. The shape itself is put out of sight meanwhile and comes back as it was.
 */
export function createSoftSkins(entries: () => Map<string, { body: Body3D; root: THREE.Object3D }>, scene: THREE.Object3D) {
  interface Drawn { root: THREE.Object3D; seen: boolean; pieces: { mesh: THREE.Mesh; skin: Skin; at: Float32Array; normal: Float32Array }[] }
  const drawn = new Map<string, Drawn>();
  /** The model's axes (z up) and the scene's (y up), one triple at a time. */
  const toModel = (list: ArrayLike<number>) => { const out = new Float32Array(list.length); for (let i = 0; i < out.length; i += 3) { out[i] = list[i]; out[i + 1] = -list[i + 2]; out[i + 2] = list[i + 1]; } return out; };

  const make = (world: World, index: number, root: THREE.Object3D): Drawn => {
    const { form, body } = world.plan.soft[index];
    const pieces: Drawn['pieces'] = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const from = o as THREE.Mesh;
      if (!from.isMesh || !from.visible) return;
      const own = from.geometry.index ? from.geometry.toNonIndexed() : from.geometry.clone();
      own.applyMatrix4(from.matrixWorld);
      for (const name of Object.keys(own.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) own.deleteAttribute(name);
      if (!own.getAttribute('normal')) own.computeVertexNormals();
      const geometry = fine(own, form.kind === 'cloth' ? form.spacing * 0.9 : Math.max(form.spacing * 0.7, form.radius));
      if (own.groups.length) geometry.clearGroups();
      const skin = tieSkin(form, toModel(geometry.getAttribute('position').array), toModel(geometry.getAttribute('normal').array));
      const mesh = new THREE.Mesh(geometry, Array.isArray(from.material) ? from.material[0] : from.material);
      mesh.castShadow = from.castShadow;
      mesh.receiveShadow = from.receiveShadow;
      mesh.frustumCulled = false;
      mesh.userData.soft = index;
      mesh.userData.bodyId = body.id;
      scene.add(mesh);
      pieces.push({ mesh, skin, at: new Float32Array(skin.count * 3), normal: new Float32Array(skin.count * 3) });
    });
    return { root, seen: root.visible, pieces };
  };
  const remove = (d: Drawn) => {
    d.root.visible = d.seen;
    d.pieces.forEach(({ mesh }) => { scene.remove(mesh); mesh.geometry.dispose(); });
  };

  return {
    /** The meshes there are, to be taken hold of. */
    get meshes(): THREE.Mesh[] { return [...drawn.values()].flatMap((d) => d.pieces.map((p) => p.mesh)); },
    show(world: World) {
      world.plan.soft.forEach(({ body }, i) => {
        const root = entries().get(body.id)?.root;
        let d = drawn.get(body.id);
        // Drawn anew meanwhile (another colour, say): its skin is, too.
        if (d && d.root !== root) { remove(d); drawn.delete(body.id); d = undefined; }
        if (!root) return;
        if (!d) drawn.set(body.id, (d = make(world, i, root)));
        root.visible = false;
        const net = world.bent(i);
        for (const { mesh, skin, at, normal } of d.pieces) {
          skin.place(net, at, normal);
          const [p, n] = [mesh.geometry.getAttribute('position'), mesh.geometry.getAttribute('normal')];
          for (let k = 0; k < at.length; k += 3) {
            p.setXYZ(k / 3, at[k], at[k + 2], -at[k + 1]);
            n.setXYZ(k / 3, normal[k], normal[k + 2], -normal[k + 1]);
          }
          p.needsUpdate = n.needsUpdate = true;
        }
      });
    },
    dispose() {
      drawn.forEach(remove);
      drawn.clear();
    },
  };
}
