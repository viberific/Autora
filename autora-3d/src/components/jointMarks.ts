/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, Joint } from '../types';
import { selectionBounds } from '../utils/transform';

/**
 * How the picked shapes are joined, drawn over them: a hinge is its pin with an arc as wide as it can turn, a slider its track
 * with an arrow at each end that is open, a ball joint a ringed dot, a fixed one a bolt's square head. Only looked at: nothing
 * here can be pressed, so it never gets in the way of a shape's own handles.
 */
export function jointMarks(joints: Joint[], bodies: Body3D[], color: string): THREE.Object3D[] {
  return joints.flatMap((j) => {
    const held = bodies.filter((b) => b.visible && (b.id === j.a || b.id === j.b));
    if (!held.length) return [];
    // As big as the smaller of the two asks for, so a hinge on a big box is still a hinge's size.
    const sizes = held.map((b) => { const q = selectionBounds([b])!; return Math.max(q.maxX - q.minX, q.maxY - q.minY, b.extrusionHeight); });
    const long = Math.max(6, Math.min(...sizes) * 0.62);
    const a = held.find((b) => b.id === j.a);
    const q = a && !a.frame ? selectionBounds([a])! : null;
    return [mark(j, long, color, q ? [q.centerX, q.centerY, q.minElevation + a!.extrusionHeight / 2] : null)];
  });
}

const scene = (v: [number, number, number]) => new THREE.Vector3(v[0], v[2], -v[1]);

function mark(j: Joint, long: number, color: string, towards: [number, number, number] | null): THREE.Object3D {
  const out = new THREE.Group();
  const line = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  const solid = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  const thin = Math.max(0.35, long * 0.012);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
    const o = material === line ? new THREE.Line(geometry, line) : new THREE.Mesh(geometry, solid);
    o.position.y = y;
    o.renderOrder = 34;
    o.raycast = () => {};
    out.add(o);
    return o;
  };
  const rod = (length: number) => add(new THREE.CylinderGeometry(thin, thin, length, 10), solid);
  out.position.copy(scene(j.at));
  // Built standing up, then turned the way the joint points.
  out.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), scene(j.axis).normalize());

  if (j.kind === 'hinge') {
    rod(long * 1.3);
    for (const end of [-1, 1]) add(new THREE.SphereGeometry(thin * 2.2, 14, 10), solid, end * long * 0.65);
    const [from, to] = j.min === undefined && j.max === undefined ? [-180, 180] : [j.min ?? 0, j.max ?? 0];
    const r = long * 0.3;
    // The arc starts towards the shape that moves, so it shows where that will go.
    const up = new THREE.Vector3(0, 1, 0);
    const u = (towards ? scene(towards).sub(out.position).applyQuaternion(out.quaternion.clone().invert()) : new THREE.Vector3(1, 0, 0)).setY(0);
    if (u.length() < long * 0.02) u.set(1, 0, 0);
    u.setLength(r);
    const at = (deg: number) => u.clone().applyAxisAngle(up, (deg * Math.PI) / 180);
    const n = Math.max(8, Math.round(Math.abs(to - from) / 6));
    add(new THREE.BufferGeometry().setFromPoints(Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n))), line);
    if (to - from < 360) add(new THREE.BufferGeometry().setFromPoints([at(from), new THREE.Vector3(), at(to)]), line);
  } else if (j.kind === 'slider') {
    const [from, to] = [j.min ?? (j.max === undefined ? -long * 0.7 : 0), j.max ?? (j.min === undefined ? long * 0.7 : 0)];
    rod(Math.max(1, to - from)).position.y = (from + to) / 2;
    const tip = (y: number, way: number) => {
      const o = add(new THREE.ConeGeometry(thin * 4, thin * 10, 16), solid, y);
      if (way < 0) o.rotation.x = Math.PI;
    };
    if (to > 0) tip(to, 1);
    if (from < 0) tip(from, -1);
  } else if (j.kind === 'ball') {
    add(new THREE.SphereGeometry(thin * 4, 18, 12), solid);
    for (const [x, z] of [[0, 0], [Math.PI / 2, 0], [0, Math.PI / 2]]) add(new THREE.TorusGeometry(long * 0.2, thin * 0.7, 8, 40), solid).rotation.set(x, 0, z);
  } else {
    add(new THREE.CylinderGeometry(thin * 6, thin * 6, thin * 4, 6), solid);
  }
  return out;
}
