/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, Joint, JointKind, NamedFrame } from '../types';
import { frameMatrix } from '../utils/frame';

/** Joints as they are kept with the model: checked when read, and carried along when the shape they hold is changed. */
type V3 = [number, number, number];

const triple = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n));
export const JOINT_KINDS: JointKind[] = ['hinge', 'slider', 'ball', 'fixed'];

/** Whether something read from a file is a joint. */
export function isJoint(raw: unknown): raw is Joint {
  const j = raw as Partial<Joint> | null;
  return !!j && typeof j === 'object' && typeof j.id === 'string' && typeof j.a === 'string' && (j.b === null || typeof j.b === 'string') && JOINT_KINDS.includes(j.kind as JointKind) && triple(j.at) && triple(j.axis);
}

/** How many points of the outline are remembered: enough to tell a shape that was moved from one that was redrawn. */
const SAMPLES = 8;

const wall = (r: number[]): THREE.Matrix4 | null => (r[0] ? frameMatrix({ x: r[1], y: r[2], h: r[3], angle: r[4] }) : null);

/** Where a shape stands: its wall (if any), its foot and height, how many points its outline has, and some of them. */
export function stance(b: Body3D): number[] {
  const f = b.frame;
  const n = b.points.length;
  const out = [f ? 1 : 0, f?.x ?? 0, f?.y ?? 0, f?.h ?? 0, f?.angle ?? 0, b.elevation ?? 0, b.extrusionHeight, n];
  const k = Math.min(n, SAMPLES);
  for (let i = 0; i < k; i++) {
    const p = b.points[Math.floor((i * n) / k)];
    out.push(p.x, p.y);
  }
  return out;
}

const HEAD = 8;

/** The flat map (turn, stretch, shift) that takes one set of points to the other; null when none does: it was redrawn. */
function mapOf(from: number[], to: number[]): number[] | null {
  const at = (r: number[], i: number) => [r[HEAD + i * 2], r[HEAD + i * 2 + 1]];
  const k = (from.length - HEAD) / 2;
  let best: { area: number; i: number[] } = { area: 0, i: [] };
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) for (let l = j + 1; l < k; l++) {
    const [a, b, c] = [at(from, i), at(from, j), at(from, l)];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (area > best.area) best = { area, i: [i, j, l] };
  }
  if (best.area < 1e-6) return null;
  const [a, b, c] = best.i.map((i) => at(from, i));
  const [p, q, r] = best.i.map((i) => at(to, i));
  const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const m = [0, 1].flatMap((d) => {
    const u = q[d] - p[d];
    const v = r[d] - p[d];
    return [(u * (c[1] - a[1]) - v * (b[1] - a[1])) / det, (v * (b[0] - a[0]) - u * (c[0] - a[0])) / det];
  });
  const map = [m[0], m[1], m[2], m[3], p[0] - m[0] * a[0] - m[1] * a[1], p[1] - m[2] * a[0] - m[3] * a[1]];
  const size = Math.sqrt(best.area);
  for (let i = 0; i < k; i++) {
    const [x, y] = at(from, i);
    const [u, v] = at(to, i);
    if (Math.hypot(map[0] * x + map[1] * y + map[4] - u, map[2] * x + map[3] * y + map[5] - v) > 0.05 + size * 0.002) return null;
  }
  return map;
}

const clean = (n: number) => { const r = Math.round(n * 1e4) / 1e4; return r === 0 ? 0 : r; };

/** A joint whose shape went from one stance to another: its point and axis go along. */
function carried(j: Joint, from: number[], to: number[]): Pick<Joint, 'at' | 'axis'> | null {
  if (from.length !== to.length || from[7] !== to[7]) return null;
  const map = mapOf(from, to);
  if (!map) return null;
  const old = wall(from);
  const now = wall(to);
  // Into the shape's own numbers: along its outline (u, v) and up from its foot (w).
  const p = new THREE.Vector3(j.at[0], j.at[2], -j.at[1]);
  const d = new THREE.Vector3(j.axis[0], j.axis[2], -j.axis[1]);
  if (old) {
    const back = old.clone().invert();
    p.applyMatrix4(back);
    d.transformDirection(back);
  }
  const [u, v, w] = [p.x, -p.z, p.y];
  const [lo, tall, lo2, tall2] = [from[5], from[6], to[5], to[6]];
  const up = w <= lo ? lo2 + (w - lo) : w >= lo + tall ? lo2 + tall2 + (w - lo - tall) : lo2 + ((w - lo) * tall2) / (tall || 1);
  p.set(map[0] * u + map[1] * v + map[4], up, -(map[2] * u + map[3] * v + map[5]));
  // The axis only turns: stretching a shape must not lean its hinge over.
  const turn = Math.atan2(map[2] - map[1], map[0] + map[3]);
  d.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  if (now) {
    p.applyMatrix4(now);
    d.transformDirection(now);
  }
  return { at: [clean(p.x), clean(-p.z), clean(p.y)], axis: [clean(d.x), clean(-d.z), clean(d.y)] };
}

/**
 * The joints as they are after the shapes changed: gone with a shape that is gone, moved with one that was moved, turned or
 * resized (one whose outline was redrawn leaves its joint where it was). The same list comes back when nothing changed.
 */
export function followShapes(joints: Joint[] | undefined, bodies: Body3D[]): Joint[] | undefined {
  if (!joints?.length) return joints;
  const by = new Map(bodies.map((b) => [b.id, b]));
  const kept = joints.filter((j) => by.has(j.a) && (j.b === null || by.has(j.b)) && j.a !== j.b);
  const ids = new Set(kept.map((j) => j.id));
  let changed = kept.length !== joints.length;
  const out = kept.map((j) => {
    let next = j;
    if (j.follows && !ids.has(j.follows.joint)) {
      const { follows: _gone, ...rest } = j;
      next = rest;
    }
    const now = stance(by.get(j.a)!);
    if (!j.ref || j.ref.length !== now.length || j.ref.some((n, i) => n !== now[i])) next = { ...next, ...(j.ref ? carried(j, j.ref, now) : null), ref: now };
    changed ||= next !== j;
    return next;
  });
  return changed ? out : joints;
}

/** Joints after shapes were replaced by others (a cut, a join): each end goes to what took its shape's place, or stays. */
export function reassign(joints: Joint[] | undefined, to: (id: string, at: V3) => string | undefined): Joint[] | undefined {
  if (!joints?.length) return joints;
  return joints.map((j) => {
    const a = to(j.a, j.at) ?? j.a;
    const b = j.b === null ? null : to(j.b, j.at) ?? j.b;
    if (a === j.a && b === j.b) return j;
    const { ref, ...rest } = j;
    return { ...rest, a, b, ...(a === j.a && ref ? { ref } : {}) };
  });
}

/** Whether something read from a file is a named frame. */
export function isFrame(raw: unknown): raw is NamedFrame {
  const f = raw as Partial<NamedFrame> | null;
  return !!f && typeof f === 'object' && typeof f.id === 'string' && typeof f.name === 'string' && (f.on === null || typeof f.on === 'string') && triple(f.origin) && triple(f.z) && triple(f.x);
}

/** Named frames after the shapes changed: as a joint goes with its shape, so does a frame; one on a shape that is gone goes too. */
export function followFrames(frames: NamedFrame[] | undefined, bodies: Body3D[]): NamedFrame[] | undefined {
  if (!frames?.length) return frames;
  const by = new Map(bodies.map((b) => [b.id, b]));
  const kept = frames.filter((f) => f.on === null || by.has(f.on));
  let changed = kept.length !== frames.length;
  const out = kept.map((f) => {
    if (f.on === null) return f;
    const now = stance(by.get(f.on)!);
    if (f.ref && f.ref.length === now.length && f.ref.every((n, i) => n === now[i])) return f;
    changed = true;
    if (!f.ref) return { ...f, ref: now };
    const as = (axis: V3) => ({ at: f.origin, axis } as Joint);
    const z = carried(as(f.z), f.ref, now);
    const x = carried(as(f.x), f.ref, now);
    return z && x ? { ...f, origin: z.at, z: z.axis, x: x.axis, ref: now } : { ...f, ref: now };
  });
  return changed ? out : frames;
}
