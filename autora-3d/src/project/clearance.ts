/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Plan } from '../physics/plan';
import { solidOf, type Solid } from '../physics/solid';
import type { World } from '../physics/world';
import { meeting } from '../utils/manifoldBoolean';
import { figure } from './quantity';

/**
 * Solids in each other by less than this only touch: mm³, and mm thick. For parts of an ordinary size, 30 mm to a metre; a
 * watch's are held to less, in step with their size, and a rocket's or a bridge's to more.
 */
export function leastFor(a: Solid, b: Solid): { volume: number; thick: number } {
  const size = Math.min(...[a, b].map((s) => Math.hypot(...[0, 1, 2].map((k) => s.box.max[k] - s.box.min[k]))));
  const k = size < 30 ? Math.max(0.02, size / 30) : size > 1000 ? size / 1000 : 1;
  return { volume: k ** 3, thick: 0.05 * k };
}

/** "the piston's pin", or just "the gear" when it is all one shape. */
export const whose = (part: string, shape: string) => (part === shape ? part : `${part}'s ${shape}`);

/**
 * Whether parts run through each other while a scene plays. The physics lets parts on a joint, and gears that follow each other,
 * pass through one another, so nothing there ever stops them; this looks at the real solids, at moments all through the scene.
 */
export class Clearance {
  private pairs: { a: number; b: number; loop: string | null; last?: THREE.Matrix4; shapes: { a: Solid; b: Solid; names: string; boxA: THREE.Box3; boxB: THREE.Box3; least: { volume: number; thick: number } }[] }[];
  private worst = new Map<string, { volume: number; t: number }>();
  private looked = 0;
  private spent = 0;
  private next = 0;

  /** `poses`: at how many moments; `budget`: the most time it may take, ms, past which it says how far it looked. */
  constructor(private plan: Plan, private every: number, passing: [number, number][], poses = 48, private budget = 45_000) {
    const seen = new Set<string>();
    const box = (s: Solid) => new THREE.Box3(new THREE.Vector3(...s.box.min), new THREE.Vector3(...s.box.max));
    this.pairs = passing.flatMap(([x, y]) => {
      const [a, b] = [Math.min(x, y), Math.max(x, y)];
      if (a < 0 || a === b || seen.has(`${a},${b}`) || (plan.parts[a].fixed && plan.parts[b].fixed)) return [];
      seen.add(`${a},${b}`);
      const shapes = plan.parts[a].bodies.flatMap((p) => plan.parts[b].bodies.flatMap((q) => {
        const [s, t] = [solidOf(p), solidOf(q)];
        return s && t && !s.open && !t.open ? [{ a: s, b: t, names: `${whose(plan.named.get(p.id) ?? plan.parts[a].name, p.name)} and ${whose(plan.named.get(q.id) ?? plan.parts[b].name, q.name)}`, boxA: box(s), boxB: box(t), least: leastFor(s, t) }] : [];
      }));
      // A pin that closes a loop is held by a stiff spring, which gives a little: that much is the simulation's, not the metal's.
      const loop = plan.joints.find((j) => j.joint.close && Math.min(j.a, j.b) === a && Math.max(j.a, j.b) === b)?.joint.id ?? null;
      return [{ a, b, loop, shapes }];
    });
    this.every = every / poses;
  }

  /** Where a part's solids are now, from where they are drawn, in the model's numbers. */
  private moved(world: World, i: number): THREE.Matrix4 {
    const { at, turn } = world.pose(i);
    const c = this.plan.parts[i].centre;
    return new THREE.Matrix4().makeTranslation(...at).multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(turn[1], turn[2], turn[3], turn[0]))).multiply(new THREE.Matrix4().makeTranslation(-c[0], -c[1], -c[2]));
  }

  sample(world: World) {
    if (world.time < this.next || this.spent > this.budget) return;
    // Not quite even, so that it does not fall in step with what goes round.
    this.next = world.time + this.every * (0.8 + 0.4 * ((this.looked * 0.618) % 1));
    this.looked++;
    const began = Date.now();
    for (const pair of this.pairs) {
      const { a, b, loop, shapes } = pair;
      const slack = loop ? world.apart(loop) : 0;
      const m = this.moved(world, b).invert().multiply(this.moved(world, a));
      // Two parts that stand to each other as they did at the last look have nothing new to show.
      if (pair.last?.elements.every((v, i) => Math.abs(v - m.elements[i]) < 1e-4)) continue;
      pair.last = m;
      for (const s of shapes) {
        if (!s.boxA.clone().applyMatrix4(m).intersectsBox(s.boxB)) continue;
        const hit = meeting(s.a.soup, s.b.soup, m);
        if (hit && hit.volume > s.least.volume && hit.thick > s.least.thick + slack && hit.volume > (this.worst.get(s.names)?.volume ?? 0)) this.worst.set(s.names, { volume: hit.volume, t: world.time });
      }
    }
    this.spent += Date.now() - began;
  }

  /** What ran into what, worst first, and how much was looked at. */
  result(): { pass: boolean; got: string } {
    const found = [...this.worst].sort((x, y) => y[1].volume - x[1].volume);
    const how = `looked at ${this.looked} moments${this.spent > this.budget ? ', then ran out of time' : ''}`;
    return { pass: !found.length, got: found.length ? `${found.slice(0, 5).map(([n, w]) => `${n} are ${figure(w.volume)} mm³ into each other at ${figure(w.t)} s`).join('; ')}${found.length > 5 ? `; and ${found.length - 5} more` : ''} (${how})` : `none, ${how}` };
  }
}
