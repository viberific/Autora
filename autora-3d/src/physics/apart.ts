/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Plan } from './plan';
import { solidOf, type V3 } from './solid';

/** Taken apart into what moves as one piece, or into every shape there is. */
export type ApartInto = 'parts' | 'shapes';

interface Box { min: V3; max: V3 }
interface Item {
  box: Box;
  /** What it comes off: it goes along with that first. -1 for what stays where it is. */
  from: number;
  /** The way it comes off when a joint says: along an axle, up out of a slide. */
  way?: V3;
}

const mid = (b: Box, k: number) => (b.min[k] + b.max[k]) / 2;
const long = (b: Box) => Math.max(...b.max.map((v, k) => v - b.min[k]));

/**
 * How far each thing goes to be clear of everything put down before it. It leaves what it comes off outwards, by the shortest
 * way, or along its joint: so a wheel comes off its axle, a lid goes up and a drawer comes out.
 */
function spread(items: Item[], gap: number): V3[] {
  const out: V3[] = items.map(() => [0, 0, 0]);
  const placed: number[] = [];
  const at = (i: number, off: V3): Box => ({ min: items[i].box.min.map((v, k) => v + off[k]) as V3, max: items[i].box.max.map((v, k) => v + off[k]) as V3 });
  /** How far along `way` from `start` until it is clear. */
  const clear = (i: number, start: V3, way: V3): number => {
    let far = 0;
    for (let round = 0; round < 60; round++) {
      const me = at(i, start.map((v, k) => v + way[k] * far) as V3);
      let push = 0;
      for (const p of placed) {
        const o = at(p, out[p]);
        if ([0, 1, 2].some((k) => me.min[k] >= o.max[k] + gap * 0.999 || me.max[k] <= o.min[k] - gap * 0.999)) continue;
        // Out of this one along the way: the first of the three directions to come clear.
        const need = Math.min(...[0, 1, 2].map((k) => (Math.abs(way[k]) < 1e-3 ? Infinity : (way[k] > 0 ? o.max[k] + gap - me.min[k] : me.max[k] - o.min[k] + gap) / Math.abs(way[k]))));
        push = Math.max(push, need);
      }
      if (push <= 1e-6) return far;
      far += push + 1e-6;
    }
    return far;
  };
  const visit = (i: number) => {
    placed.push(i);
    const mine = items.flatMap((it, k) => (it.from === i && k !== i ? [k] : []));
    const off = (k: number) => [0, 1, 2].map((d) => mid(items[k].box, d) - mid(items[i].box, d));
    // The nearest first, so that things on one axle stay in their order.
    for (const k of mine.sort((a, b) => Math.hypot(...off(a)) - Math.hypot(...off(b)))) {
      const d = off(k);
      const own = long(items[k].box);
      const ways: { way: V3; cost: number }[] = [];
      const { way } = items[k];
      if (way) {
        const n = Math.hypot(...way);
        const lies = way.reduce((s, v, a) => s + (v / n) * d[a], 0);
        // In the middle of its axle there is no telling which end it comes off: then it leaves sideways, as a wheel leaves a fork.
        if (Math.abs(lies) > 0.02 * long(items[i].box)) ways.push({ way: way.map((v) => (v / n) * Math.sign(lies)) as V3, cost: 0.4 });
      }
      if (!ways.length) {
        for (const a of [0, 1, 2]) for (const s of [1, -1]) {
          if (d[a] * s < -0.02 * own) continue;
          const lined = way && Math.abs(way[a]) / Math.hypot(...way) > 0.7;
          ways.push({ way: [0, 0, 0].map((_, b) => (b === a ? s : 0)) as V3, cost: (a === 2 && s < 0 ? 1.4 : 1) * (lined ? 1.5 : 1) * (Math.abs(d[a]) < 0.02 * own ? 1.6 : 1) });
        }
      }
      const best = ways.map((w) => ({ w, far: clear(k, out[i], w.way) })).sort((a, b) => a.far * a.w.cost - b.far * b.w.cost)[0];
      out[k] = out[i].map((v, a) => v + best.w.way[a] * best.far) as V3;
      visit(k);
    }
  };
  items.forEach((it, i) => it.from < 0 && visit(i));
  return out;
}

/** Everything hung from the biggest thing: `next` says what each is joined to, and which way it comes off. */
function tree(boxes: Box[], weight: number[], next: { a: number; b: number; way?: V3 }[]): Item[] {
  const items: Item[] = boxes.map((box) => ({ box, from: -1 }));
  const seen = new Set<number>();
  const base = weight.indexOf(Math.max(...weight));
  let queue = [base];
  seen.add(base);
  while (queue.length) {
    const later: number[] = [];
    for (const i of queue) for (const l of next) {
      const k = l.a === i ? l.b : l.b === i ? l.a : -1;
      if (k < 0 || seen.has(k)) continue;
      seen.add(k);
      items[k] = { box: boxes[k], from: i, way: l.way };
      later.push(k);
    }
    queue = later;
  }
  boxes.forEach((_, i) => !seen.has(i) && (items[i] = { box: boxes[i], from: base }));
  return items;
}

export interface Apart {
  /** How far every shape goes, mm. */
  far: Map<string, V3>;
  /** How far the part it is in goes, by the part's place in the plan: what is over is the shape coming off its part. */
  parts: V3[];
}

/** Where everything is when the model is wholly taken apart. Nothing of it ends up under the ground. */
export function apartOf(plan: Plan, into: ApartInto): Apart {
  const { parts } = plan;
  const size = Math.max(...[0, 1, 2].map((k) => Math.max(...parts.map((p) => p.box.max[k])) - Math.min(...parts.map((p) => p.box.min[k]))));
  const out = new Map<string, V3>();
  const boxes: Box[] = parts.map((p) => {
    const own = p.bodies.map((b) => solidOf(b)!.box);
    if (into === 'parts' || own.length < 2) {
      p.bodies.forEach((b) => out.set(b.id, [0, 0, 0]));
      return p.box;
    }
    const far = spread(tree(own, own.map((b) => b.max.reduce((v, m, k) => v * Math.max(1, m - b.min[k]), 1)), []), Math.max(1, size * 0.022));
    p.bodies.forEach((b, i) => out.set(b.id, far[i]));
    return { min: [0, 1, 2].map((k) => Math.min(...own.map((b, i) => b.min[k] + far[i][k]))) as V3, max: [0, 1, 2].map((k) => Math.max(...own.map((b, i) => b.max[k] + far[i][k]))) as V3 };
  });
  const joined = plan.joints.filter((j) => j.b >= 0).map((j) => ({ a: j.a, b: j.b, way: j.joint.kind === 'ball' ? undefined : (j.joint.axis as V3) }));
  const far = spread(tree(boxes, parts.map((p) => (p.fixed ? 1e9 : 0) + p.mass), joined), size * 0.05);
  const low = Math.min(...boxes.map((b, i) => b.min[2] + far[i][2]));
  const lift = Math.max(0, Math.min(0, ...parts.map((p) => p.box.min[2])) - low);
  const gone = far.map((f) => [f[0], f[1], f[2] + lift] as V3);
  parts.forEach((p, i) => p.bodies.forEach((b) => out.set(b.id, out.get(b.id)!.map((v, k) => v + gone[i][k]) as V3)));
  return { far: out, parts: gone };
}
