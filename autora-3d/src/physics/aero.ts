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
  /** The most lift it makes, its lift at zero angle, and its drag with no lift. */
  clMax: number;
  cl0: number;
  cd0: number;
}

/** What the air does to a part: the handbook figures it is worked out with. */
export interface AeroCoefficients {
  /** kg/m³. */
  density: number;
  /** The most lift it makes (a flat plate's is about 1.2). */
  clMax: number;
  /** Lift at zero angle of attack (a flat plate's is about 0.1). */
  cl0: number;
  /** Drag with no lift (a thin plate's is about 0.04). */
  cd0: number;
  /** Drag of a blunt body that makes no lift (a box's is about 1.0). */
  bluntCd: number;
}

/** A figure a call gives for one try, over the material's and the shape's own. */
export interface AeroOverride {
  wing?: boolean;
  clMax?: number;
  cl0?: number;
  cd0?: number;
  area?: number;
  span?: number;
}

/** Still air at sea level, kg/m³. */
export const AIR = 1.225;
/** Lift and drag of a flat wing, unless the person says otherwise. */
export const CL_MAX = 1.2;
export const CL0 = 0.1;
export const CD0 = 0.04;
/** A blunt body's drag coefficient, and how flat a part must be to count as a wing by itself. */
export const BLUNT_CD = 1.0;
const WING_RATIO = 0.5;
/** How narrow an end of the longer side must be to read as a nose (a point) rather than a wing tip: a quarter of the width. */
const NOSE_RATIO = 0.25;
/** How well a wing's span makes its lift (0 to 1): a flat plate's is about 0.8. */
const SPAN_EFFICIENCY = 0.8;
/** How hard the tail weathercocks the wing to face the airflow, and how much turning it damps. */
const TAIL = 0.5;
const DAMP = 0.3;

/**
 * The area a shape covers seen from the side that faces the air, and where its middle is. From its own triangles, mm.
 * A closed solid is seen from the front and the back both, so its triangles cover the silhouette twice: halved. A sheet
 * (an open surface) is counted once.
 */
export function planform(soup: Float64Array, closed = true): Aero | null {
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
  // The span is the extent across the airflow, which is across the nose-to-tail axis -- not simply the longer side.
  // The planform alone cannot see which way the part will be thrown, so it reads the shape: a planform that comes to a
  // point at one end of its longer side is a dart or a delta, and that side runs nose to tail (179 mm on a paper dart
  // against a 146 mm span); a wing whose longer side is wide at both ends has its span along that side (a 300 x 100 wing).
  // Both ends pointed (a delta seen spanwise) is read the same way as a square wing: the longer side is the span.
  const long = size[u] >= size[v] ? u : v;
  const short = long === u ? v : u;
  // The width at each end of the longer side, against the widest it gets across: a nose is a point, a wing tip is not.
  const tip = [[Infinity, -Infinity], [Infinity, -Infinity]];
  const near = 0.02 * size[long];
  for (let i = 0; i < soup.length; i += 3) {
    const along = soup[i + long];
    const across = soup[i + short];
    const end = along - min[long] <= near ? 0 : max[long] - along <= near ? 1 : -1;
    if (end < 0) continue;
    tip[end][0] = Math.min(tip[end][0], across);
    tip[end][1] = Math.max(tip[end][1], across);
  }
  const ends = tip.map(([lo, hi]) => (Number.isFinite(lo) ? (hi - lo) / Math.max(1e-9, size[short]) : 1));
  const pointed = ends.filter((w) => w < NOSE_RATIO).length;
  const span = pointed === 1 ? size[short] : size[long];
  let area = 0;
  const centre: V3 = [0, 0, 0];
  for (let t = 0; t + 8 < soup.length; t += 9) {
    const ax = soup[t + u], ay = soup[t + v];
    const bx = soup[t + 3 + u], by = soup[t + 3 + v];
    const cx = soup[t + 6 + u], cy = soup[t + 6 + v];
    const twice = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
    if (twice < 1e-9) continue;
    // Only the faces seen face-on count: a side wall is not part of the wing's area.
    const [nx, ny, nz] = [
      (soup[t + 4] - soup[t + 1]) * (soup[t + 8] - soup[t + 2]) - (soup[t + 5] - soup[t + 2]) * (soup[t + 7] - soup[t + 1]),
      (soup[t + 5] - soup[t + 2]) * (soup[t + 6] - soup[t]) - (soup[t + 3] - soup[t]) * (soup[t + 8] - soup[t + 2]),
      (soup[t + 3] - soup[t]) * (soup[t + 7] - soup[t + 1]) - (soup[t + 4] - soup[t + 1]) * (soup[t + 6] - soup[t]),
    ];
    const n = [nx, ny, nz];
    const along = Math.abs(n[thin]);
    const whole = Math.hypot(nx, ny, nz);
    if (whole < 1e-12 || along < 0.5 * whole) continue;
    const a = twice / 2;
    area += a;
    centre[u] += a * (ax + bx + cx) / 3;
    centre[v] += a * (ay + by + cy) / 3;
    centre[thin] += a * (soup[t + thin] + soup[t + 3 + thin] + soup[t + 6 + thin]) / 3;
  }
  if (area < 1e-6) return null;
  // The centre is the area-weighted middle of every triangle counted above, before the halving.
  centre[0] /= area;
  centre[1] /= area;
  centre[2] /= area;
  // A closed solid has a face on each side: the planform is one of them.
  if (closed) area /= 2;
  const normal: V3 = [0, 0, 0];
  normal[thin] = 1;
  return { area, span, normal, centre, wing: size[thin] < WING_RATIO * Math.min(size[u], size[v]), from: 'auto', clMax: CL_MAX, cl0: CL0, cd0: CD0 };
}

/** How wide it is for its area: 1 is a square, 6 a long narrow wing, 0 a strip. */
export const aspectRatio = (a: Pick<Aero, 'area' | 'span'>) => (a.area > 0 ? (a.span * a.span) / a.area : 0);

/**
 * Lift and drag on a wing of area `area` (m²) at angle `alpha` (radians, positive when the air meets its underside), moving at
 * `speed` (m/s). `lift` is a coefficient times q·A (positive along the wing's own up), `drag` along the airflow.
 */
export function coefficients(alpha: number, ar: number, c: Pick<AeroCoefficients, 'clMax' | 'cl0' | 'cd0'>): { cl: number; cd: number } {
  // A long narrow wing lifts more per degree; a stubby one less. It stops lifting more past clMax.
  const slope = (2 * Math.PI * ar) / (ar + 2);
  const cl = Math.max(-c.clMax, Math.min(c.clMax, c.cl0 + slope * Math.sin(alpha)));
  const cd = c.cd0 + (cl * cl) / (Math.PI * Math.max(0.2, ar) * SPAN_EFFICIENCY) + 2 * Math.sin(alpha) ** 2;
  return { cl, cd };
}

/** The dynamic pressure of air at this density moving at this speed, Pa. */
export const pressure = (density: number, speed: number) => 0.5 * density * speed * speed;

/** What a part's shapes say about its air: measured from them, with any figure a shape sets for itself. */
export function aeroOf(part: Part, over: AeroOverride = {}): Aero | null {
  const set = part.bodies.map((b: Body3D) => b.physical ?? {}).find((p) => p.wing !== undefined || p.area !== undefined || p.cl !== undefined || p.cd !== undefined) ?? {};
  let base: Aero | null = null;
  for (const b of part.bodies) {
    const s = solidOf(b);
    const p = s && planform(s.soup, !s.open);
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
    base = { area: size[u] * size[v], span: Math.max(size[u], size[v]), normal, centre: part.centre, wing: false, from: 'auto', clMax: CL_MAX, cl0: CL0, cd0: CD0 };
  }
  const wing = over.wing ?? set.wing ?? base.wing;
  const area = over.area !== undefined ? over.area * 100 : set.area !== undefined ? set.area * 100 : base.area;
  const span = over.span !== undefined ? over.span * 1000 : base.span;
  // The shape's own figures win; then the figures its material gives it; then a flat plate's.
  const made = part.pieces[0]?.matter;
  const own = set.cl !== undefined || set.cl0 !== undefined || set.cd !== undefined;
  return {
    ...base,
    wing,
    area,
    span,
    clMax: over.clMax ?? set.cl ?? (wing ? made?.clMax ?? CL_MAX : 0.4),
    cl0: over.cl0 ?? set.cl0 ?? (wing ? made?.cl0 ?? CL0 : 0),
    cd0: over.cd0 ?? set.cd ?? (wing ? made?.cd0 ?? CD0 : BLUNT_CD),
    from: over.clMax !== undefined || over.cl0 !== undefined || over.cd0 !== undefined || over.area !== undefined || over.span !== undefined || set.wing !== undefined || set.area !== undefined || own ? 'set' : 'auto',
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
  /** The most of its weight lift carried at any point (1 is all of it). */
  liftShare: number;
  /** How fast it is coming down now, m/s. */
  sink: number;
}

/**
 * How this wing glides, worked out from its own figures alone: the best lift over drag it can make, the speed it flies at
 * there, the rate it comes down, and the ground it covers from the height it was let go at. An estimate from handbook
 * figures: no wind, no ground effect, no stall.
 */
export function glideOf(aero: Aero, kg: number, density: number, gravity: number, fromHeight: number) {
  const area = aero.area * 1e-6;
  const ar = aspectRatio(aero);
  const weight = kg * gravity;
  if (!(weight > 0) || !(density > 0) || !(area > 0) || !(ar > 0) || !aero.wing) return null;
  const k = 1 / (Math.PI * Math.max(0.2, ar) * SPAN_EFFICIENCY);
  // Best lift over drag: where the induced drag equals the wing's own.
  const best = 1 / (2 * Math.sqrt(Math.max(1e-9, aero.cd0 * k)));
  const cl = Math.sqrt(Math.max(0, aero.cd0 / k));
  const speed = Math.sqrt((2 * weight) / (density * area * Math.max(1e-6, cl)));
  const sink = speed / best;
  return {
    bestLiftToDrag: Number(best.toPrecision(3)),
    liftCoefficient: Number(cl.toPrecision(3)),
    speed: Number(speed.toPrecision(3)),
    sinkRate: Number(sink.toPrecision(3)),
    glideAngle: Number((Math.atan(1 / best) * (180 / Math.PI)).toPrecision(3)),
    rangeFromHeight: Number((fromHeight * best).toPrecision(3)),
    fromHeight: Number(fromHeight.toPrecision(3)),
  };
}
