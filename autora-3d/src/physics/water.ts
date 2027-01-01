/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Plan } from './plan';
import { solidOf, type V3 } from './solid';

/**
 * Water under a boat: what holds it up, and what it takes to push it through. The hull is seen as columns from its skin up to its rim, so
 * a hollow one floats by the water it pushes away and not by what it is made of. Handbook figures: good for whether it floats, how deep
 * it lies and which way it goes, no more.
 */
export const WATER = 1000;

export interface Hull {
  part: number;
  /** Where each column of it stands and how low its skin is there, mm as drawn, and how high the rim is. */
  columns: { x: number; y: number; low: number }[];
  rim: number;
  /** One column's width and depth, mm. */
  cell: [number, number];
  /** How long and how wide it is, mm. */
  long: number;
  wide: number;
  /** Which way it goes, degrees round from x: along its length, its narrower end first. */
  heading: number;
  /** How much more it holds up than it was drawn to: 1, or what it would as a hollow hull, when nobody said what a solid block of one is made of. */
  lift: number;
}

/** The hull a part is: its widest shape from below, and everything under that one's rim. */
export function hullOf(plan: Plan, part: number, fine = 16): Hull | null {
  const solids = plan.parts[part]?.bodies.flatMap((b) => solidOf(b) ?? []) ?? [];
  if (!solids.length) return null;
  const area = (s: (typeof solids)[number]) => (s.box.max[0] - s.box.min[0]) * (s.box.max[1] - s.box.min[1]);
  const shell = solids.reduce((a, b) => (area(b) > area(a) ? b : a));
  const { min, max } = shell.box;
  const size = [max[0] - min[0], max[1] - min[1]];
  const [nx, ny] = size[0] >= size[1] ? [fine, Math.max(4, Math.round((fine * size[1]) / size[0]))] : [Math.max(4, Math.round((fine * size[0]) / size[1])), fine];
  const cell: [number, number] = [size[0] / nx, size[1] / ny];
  const low = new Float64Array(nx * ny).fill(Infinity);
  const p = shell.soup;
  for (let t = 0; t + 8 < p.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(t, t + 9);
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const span = (a: number, b: number, c: number, from: number, step: number, n: number) => [Math.max(0, Math.ceil((Math.min(a, b, c) - from) / step - 0.5)), Math.min(n - 1, Math.floor((Math.max(a, b, c) - from) / step - 0.5))];
    const [i0, i1] = span(ax, bx, cx, min[0], cell[0], nx);
    const [j0, j1] = span(ay, by, cy, min[1], cell[1], ny);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const [x, y] = [min[0] + (i + 0.5) * cell[0], min[1] + (j + 0.5) * cell[1]];
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      low[i * ny + j] = Math.min(low[i * ny + j], u * az + v * bz + (1 - u - v) * cz);
    }
  }
  const columns = Array.from(low, (z, k) => ({ x: min[0] + (Math.floor(k / ny) + 0.5) * cell[0], y: min[1] + ((k % ny) + 0.5) * cell[1], low: z })).filter((c) => Number.isFinite(c.low));
  if (!columns.length) return null;
  const [k, end, long] = size[0] >= size[1] ? ['x' as const, 0, size[0]] : ['y' as const, 1, size[1]];
  const middle = (min[end] + max[end]) / 2;
  const many = (s: number) => columns.filter((c) => (c[k] - middle) * s > long * 0.3).length;
  const heading = end * 90 + (many(1) > many(-1) ? 180 : 0);
  const hull = { part, columns, rim: max[2], cell, long: Math.max(...size), wide: Math.min(...size), heading, lift: 1 };
  const said = shell.pieces.length > 0 && plan.parts[part].bodies.some((b) => b.physical?.madeOf || b.physical?.density);
  const kg = weightWith(plan, part) + 80;
  const most = holds(hull, hull.rim);
  if (!said && most > 0 && kg > most * 0.6) hull.lift = kg / (most * 0.45);
  return hull;
}

/** What it holds up with the water this high on it, kg. */
const holds = (hull: Hull, level: number) => hull.columns.reduce((sum, c) => sum + Math.max(0, level - c.low), 0) * hull.cell[0] * hull.cell[1] * 1e-9 * WATER * hull.lift;

/** How high the water stands on it as it is drawn, mm, when it carries `kg`. At its rim it is going down. */
export function waterline(hull: Hull, kg: number): number {
  let [lo, hi] = [Math.min(...hull.columns.map((c) => c.low)), hull.rim];
  if (holds(hull, hi) <= kg) return hi;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (holds(hull, mid) < kg) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** Everything that hangs together with a part, kg. */
export function weightWith(plan: Plan, part: number): number {
  const all = new Set([part]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { a, b } of plan.joints) if (a >= 0 && b >= 0 && all.has(a) !== all.has(b)) { all.add(a); all.add(b); grew = true; }
  }
  return [...all].reduce((sum, i) => sum + plan.parts[i].mass, 0);
}

/** What the water does to a hull now: a force at its middle and a turn, from where it is and how it goes (m, kg, s; z up). */
export function onHull(h: Hull, centre: V3, level: number, at: THREE.Vector3, turn: THREE.Quaternion, speed: THREE.Vector3, spin: THREE.Vector3, kg: number, out: { force: THREE.Vector3; torque: THREE.Vector3 }): void {
  const MM = 0.001;
  const { force, torque } = out;
  force.set(0, 0, 0);
  torque.set(0, 0, 0);
  const each = h.cell[0] * h.cell[1] * MM * MM * h.lift;
  const [arm, up] = [new THREE.Vector3(), new THREE.Vector3()];
  let [deep, wet] = [0, 0];
  for (const c of h.columns) {
    arm.set(c.x - centre[0], c.y - centre[1], c.low - centre[2]).multiplyScalar(MM).applyQuaternion(turn);
    const under = Math.min((h.rim - c.low) * MM, level * MM - (at.z + arm.z));
    if (under <= 0) continue;
    wet++;
    deep = Math.max(deep, under);
    up.set(0, 0, WATER * 9.81 * each * under);
    force.add(up);
    arm.z += under / 2;
    torque.add(arm.cross(up));
  }
  if (!wet) return;
  // It bobs a little and comes to rest; it slips through the water along its length, and hardly at all across it.
  const stiff = WATER * 9.81 * each * wet;
  force.z -= speed.z * Math.sqrt(stiff * kg);
  const xs = h.columns.map((c) => c.x);
  const along = new THREE.Vector3(Math.max(...xs) - Math.min(...xs) >= h.long * 0.9 ? 1 : 0, 0, 0);
  if (!along.x) along.y = 1;
  along.applyQuaternion(turn).setZ(0).normalize();
  const side = new THREE.Vector3(-along.y, along.x, 0);
  const [ahead, off] = [speed.dot(along), speed.dot(side)];
  const drag = (v: number, area: number, cd: number) => -0.5 * WATER * cd * area * v * Math.abs(v) - v * kg * 0.02;
  force.addScaledVector(along, drag(ahead, h.wide * MM * deep, 0.08)).addScaledVector(side, drag(off, h.long * MM * deep, 1.1));
  torque.addScaledVector(spin, -kg * (h.long * MM) ** 2 * 0.35);
}
