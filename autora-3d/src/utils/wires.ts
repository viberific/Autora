/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D, CircuitPart } from '../types';
import { solidOf, type V3 } from '../physics/solid';

/** A wire as it is drawn, from one shape to another, mm (x right, y away, z up). It is only drawn: it weighs and holds nothing. */
export interface Wire { net: string; color: string; radius: number; from: { shape: string; at: V3 }; to: { shape: string; at: V3 } }

const INKS = ['#c8352b', '#22252b', '#2f6fd0', '#d8a21b', '#2f9357', '#8451b8', '#d06a2f', '#8a8f98'];

/** The wires of a circuit: for each net the shapes on it, joined along the shortest way round. Red leaves the battery and black comes back. */
export function wiresOf(circuit: CircuitPart[] | undefined, bodies: Body3D[]): Wire[] {
  if (!circuit?.length) return [];
  const boxes = new Map(bodies.filter((b) => b.visible).flatMap((b) => { const s = solidOf(b); return s ? [[b.id, s.box] as const] : []; }));
  if (!boxes.size) return [];
  const all = [...boxes.values()];
  const size = Math.hypot(...[0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k])) - Math.min(...all.map((b) => b.min[k]))));
  const first = circuit.find((p) => p.kind === 'battery' || p.kind === 'supply' || p.kind === 'pulses');
  const nets = new Map<string, { shape: string; at: V3 }[]>();
  for (const p of circuit) {
    const box = p.shape && boxes.get(p.shape);
    if (!box) continue;
    const long = box.max[0] - box.min[0] >= box.max[1] - box.min[1] ? 0 : 1;
    p.nets.forEach((net, k) => {
      // Its ends stand side by side along its longer way, on top.
      const share = 0.2 + (0.6 * k) / Math.max(1, p.nets.length - 1);
      const at: V3 = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.max[2]];
      at[long] = box.min[long] + share * (box.max[long] - box.min[long]);
      nets.set(net, [...(nets.get(net) ?? []), { shape: p.shape!, at }]);
    });
  }
  const out: Wire[] = [];
  let next = 2;
  for (const [net, ends] of nets) {
    if (ends.length < 2) continue;
    const color = net === first?.nets[0] ? INKS[0] : net === first?.nets[1] ? INKS[1] : INKS[2 + (next++ - 2) % (INKS.length - 2)];
    const [on, left] = [[ends[0]], ends.slice(1)];
    while (left.length) {
      let best = { d: Infinity, a: on[0], i: 0 };
      left.forEach((e, i) => on.forEach((a) => { const d = Math.hypot(...a.at.map((v, k) => v - e.at[k])); if (d < best.d) best = { d, a, i }; }));
      const [e] = left.splice(best.i, 1);
      if (e.shape !== best.a.shape) out.push({ net, color, radius: Math.max(0.15, size * 0.0035), from: best.a, to: e });
      on.push(e);
    }
  }
  return out;
}

/** The way a wire hangs between two points: up out of each end, and a little slack between. */
export function hang(a: V3, b: V3, steps = 14): V3[] {
  const far = Math.hypot(...a.map((v, k) => v - b[k]));
  const up = Math.max(a[2], b[2]) + 0.22 * far;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, s = 1 - t;
    const [p, q, r, w] = [s ** 3, 3 * s * s * t, 3 * s * t * t, t ** 3];
    return [0, 1, 2].map((k) => p * a[k] + q * (k === 2 ? up : a[k] + 0.12 * (b[k] - a[k])) + r * (k === 2 ? up : b[k] - 0.12 * (b[k] - a[k])) + w * b[k]) as V3;
  });
}

/** A round wire along points, as triangles: nine numbers each. */
export function tubeOf(path: V3[], radius: number, sides = 6, out = new Float32Array((path.length - 1) * sides * 18)): Float32Array {
  const rings = path.map((p, i) => {
    const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
    const d = b.map((v, k) => v - a[k]);
    const l = Math.hypot(...d) || 1;
    const t = d.map((v) => v / l);
    const e = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const cross = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const n0 = cross(t, e);
    const n1 = n0.map((v) => v / (Math.hypot(...n0) || 1));
    const n2 = cross(t, n1);
    return Array.from({ length: sides }, (_, s) => { const [c, q] = [Math.cos((s * 2 * Math.PI) / sides) * radius, Math.sin((s * 2 * Math.PI) / sides) * radius]; return p.map((v, k) => v + c * n1[k] + q * n2[k]); });
  });
  let n = 0;
  for (let i = 0; i + 1 < rings.length; i++) for (let s = 0; s < sides; s++) {
    const [a, b, c, d] = [rings[i][s], rings[i][(s + 1) % sides], rings[i + 1][(s + 1) % sides], rings[i + 1][s]];
    for (const p of [a, c, b, a, d, c]) { out[n++] = p[0]; out[n++] = p[1]; out[n++] = p[2]; }
  }
  return out;
}
