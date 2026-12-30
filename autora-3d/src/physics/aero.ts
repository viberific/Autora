/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import type { Part } from './plan';
import { solidOf, type V3 } from './solid';

/**
 * Air, for Try it: lift and drag on a part moving through still air. A flat wing is worked out from its own shape (the area
 * its outline covers seen face-on, and how wide it is), so a model that looks like a paper dart glides without being told
 * anything; a shape can also say what its wing is. Everything here is an estimate from handbook figures, not a wind tunnel:
 * a flat plate's lift and drag, with a stall, and no wing's own twist, camber or flutter.
 */
export interface Aero {
  /** mm²: the area its outline covers, seen from the side that faces the air (its planform). */
  area: number;
  /** mm: how wide it is across. */
  span: number;
  /** Which way is "up" for the wing, a unit direction in the model's own numbers (x right, y away, z up). */
  normal: V3;
  /** The middle of the wing's area, mm in the model. */
  centre: V3;
  /** Whether it makes lift, or only drag. */
  wing: boolean;
  /** Whether the figures are the shape's own (set) or measured from it (auto). */
  from: 'auto' | 'set';
  /** The most lift it makes, and its drag with no lift. */
  clMax: number;
  cd0: number;
}

/** What the air does to a part: the handbook figures it is worked out with. */
export interface AeroCoefficients {
  /** kg/m³. */
  density: number;
  /** The most lift it makes (a flat plate's is about 1.2). */
  clMax: number;
  /** Drag with no lift (a thin plate's is about 0.04). */
  cd0: number;
}

/** Still air at sea level, kg/m³. */
export const AIR = 1.225;
/** Lift and drag of a flat wing, unless the person says otherwise. */
export const CL_MAX = 1.2;
export const CD0 = 0.04;
/** A blunt body's drag coefficient, and how flat a part must be to count as a wing by itself. */
export const BLUNT_CD = 1.0;
const WING_RATIO = 0.5;
/** How well a wing's span makes its lift (0 to 1): a flat plate's is about 0.8. */
const SPAN_EFFICIENCY = 0.8;
/** How hard the tail weathercocks the wing to face the airflow, and how much turning it damps. */
const TAIL = 0.5;
const DAMP = 0.3;

/** The area a shape covers seen from the side that faces the air, and where its middle is. From its own triangles, mm. */
export function planform(soup: Float64Array): Aero | null {
  if (soup.length < 9) return null;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], soup[i + k]);
    max[k] = Math.max(max[k], soup[i + k]);
  }
  const size = [0, 1, 2].map((k) => max[k] - min[k]);
  // The thinnest way it is: that is the way the air sees it face on.
  const thin = size.indexOf(Math.min(...size));
  const [u, v] = [0, 1, 2].filter((k) => k !== thin);
  let area = 0;
  const centre: V3 = [0, 0, 0];
  for (let t = 0; t + 8 < soup.length; t += 9) {
    const ax = soup[t + u], ay = soup[t + v];
    const bx = soup[t + 3 + u], by = soup[t + 3 + v];
    const cx = soup[t + 6 + u], cy = soup[t + 6 + v];
    const twice = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
    if (twice < 1e-9) continue;
    const a = twice / 2;
    area += a;
    centre[u] += a * (ax + bx + cx) / 3;
    centre[v] += a * (ay + by + cy) / 3;
    centre[thin] += a * (soup[t + thin] + soup[t + 3 + thin] + soup[t + 6 + thin]) / 3;
  }
  if (area < 1e-6) return null;
  centre[0] /= area;
  centre[1] /= area;
  centre[2] /= area;
  const normal: V3 = [0, 0, 0];
  normal[thin] = 1;
  return { area, span: Math.max(size[u], size[v]), normal, centre, wing: size[thin] < WING_RATIO * Math.min(size[u], size[v]), from: 'auto', clMax: CL_MAX, cd0: CD0 };
}

/** How wide it is for its area: 1 is a square, 6 a long narrow wing, 0 a strip. */
export const aspectRatio = (a: Pick<Aero, 'area' | 'span'>) => (a.area > 0 ? (a.span * a.span) / a.area : 0);

/**
 * Lift and drag on a wing of area `area` (m²) at angle `alpha` (radians, positive when the air meets its underside), moving at
 * `speed` (m/s). `lift` is a coefficient times q·A (positive along the wing's own up), `drag` along the airflow.
 */
export function coefficients(alpha: number, ar: number, c: Pick<AeroCoefficients, 'clMax' | 'cd0'>): { cl: number; cd: number } {
  // A long narrow wing lifts more per degree; a stubby one less. It stops lifting more past clMax.
  const slope = (2 * Math.PI * ar) / (ar + 2);
  const cl = Math.max(-c.clMax, Math.min(c.clMax, slope * Math.sin(alpha)));
  const cd = c.cd0 + (cl * cl) / (Math.PI * Math.max(0.2, ar) * SPAN_EFFICIENCY) + 2 * Math.sin(alpha) ** 2;
  return { cl, cd };
}

/** The dynamic pressure of air at this density moving at this speed, Pa. */
export const pressure = (density: number, speed: number) => 0.5 * density * speed * speed;

/** What a part's shapes say about its air: measured from them, with any figure a shape sets for itself. */
export function aeroOf(part: Part): Aero | null {
  const set = part.bodies.map((b: Body3D) => b.physical ?? {}).find((p) => p.wing !== undefined || p.area !== undefined || p.cl !== undefined || p.cd !== undefined) ?? {};
  let base: Aero | null = null;
  for (const b of part.bodies) {
    const s = solidOf(b);
    const p = s && planform(s.soup);
    if (!p) continue;
    if (!base) base = p;
    else {
      // A part of several shapes: the biggest face is the wing, and its span the whole part's.
      if (p.area > base.area) base = { ...p, span: Math.max(base.span, p.span) };
      else base.span = Math.max(base.span, p.span);
    }
  }
  if (!base) {
    const size = [0, 1, 2].map((k) => part.box.max[k] - part.box.min[k]);
    const thin = size.indexOf(Math.min(...size));
    const [u, v] = [0, 1, 2].filter((k) => k !== thin);
    const normal: V3 = [0, 0, 0];
    normal[thin] = 1;
    base = { area: size[u] * size[v], span: Math.max(size[u], size[v]), normal, centre: part.centre, wing: false, from: 'auto', clMax: CL_MAX, cd0: CD0 };
  }
  const wing = set.wing ?? base.wing;
  return {
    ...base,
    wing,
    area: set.area !== undefined ? set.area * 100 : base.area,
    clMax: set.cl ?? (wing ? CL_MAX : 0.4),
    cd0: set.cd ?? (wing ? CD0 : BLUNT_CD),
    from: set.wing !== undefined || set.area !== undefined || set.cl !== undefined || set.cd !== undefined ? 'set' : 'auto',
  };
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _lift = new THREE.Vector3();
const _axis = new THREE.Vector3();

/** The air's force (N) and torque (N·m) about the part's middle, in the world's numbers (metres, kg, seconds). */
export function airOn(aero: Aero, vel: THREE.Vector3, spin: THREE.Vector3, quat: THREE.Quaternion, density: number, out: { force: THREE.Vector3; torque: THREE.Vector3 }): void {
  out.force.set(0, 0, 0);
  out.torque.set(0, 0, 0);
  const speed = vel.length();
  const area = aero.area * 1e-6;
  if (speed < 1e-4 || !(area > 0)) return;
  _v.copy(vel).multiplyScalar(1 / speed);
  _n.set(aero.normal[0], aero.normal[1], aero.normal[2]).applyQuaternion(quat);
  // Angle of attack: how far the air comes at its underside (positive) or its back (negative).
  const alpha = Math.asin(Math.max(-1, Math.min(1, -_v.dot(_n))));
  const q = pressure(density, speed) * area;
  const ar = aspectRatio(aero);
  const { cl, cd } = coefficients(alpha, ar, aero);
  // Drag is straight against the motion.
  out.force.addScaledVector(_v, -q * cd);
  if (!aero.wing) return;
  // Lift is square to the motion, in the plane the wing's normal and the airflow share.
  _lift.copy(_n).addScaledVector(_v, -_n.dot(_v));
  if (_lift.lengthSq() > 1e-12) {
    _lift.normalize().multiplyScalar(q * cl);
    out.force.add(_lift);
  }
  // A tail's weathercock: turn the wing to face the airflow, and damp the turning.
  _axis.crossVectors(_v, _n);
  if (_axis.lengthSq() > 1e-12) {
    _axis.normalize();
    const arm = aero.span * 1e-3;
    out.torque.addScaledVector(_axis, -q * aero.clMax * arm * TAIL * alpha);
    out.torque.addScaledVector(spin, -q * aero.clMax * arm * arm * DAMP);
  }
}

/** One part in the air: what it is, and how it has done so far. */
export interface Flying {
  part: number;
  aero: Aero;
  /** Where it started (mm), its highest point, and how far it has been. */
  from: V3;
  top: number;
  distance: number;
  drop: number;
  peakSpeed: number;
  /** Its weight has been carried by lift at some point. */
  lifted: boolean;
  /** How fast it is coming down now, m/s. */
  sink: number;
}
