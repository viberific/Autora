/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Person } from './person';
import type { Plan } from './plan';
import type { World } from './world';

/**
 * Somebody works what they are on: legs press the pedals round, arms push and pull a bar that rocks or slides. As hard as an
 * ordinary person does for an hour, easing off as it gets to the pace they like, and only what a body does to the thing: what
 * comes of it is the machine's own doing. What only steers, or stands still, is held and not pushed.
 */
const FOOT = 130;
const HAND = 45;
/** Turns a second past which legs add nothing, and strokes of the arms, in rad/s of their lever. */
const LEGS_PACE = 1.5 * 2 * Math.PI;
const ARMS_PACE = 6;

interface Limb { id: string; kind: 'hinge' | 'slider'; on: THREE.Vector3; axis: THREE.Vector3; at: THREE.Vector3[]; part: number }

const scene = (v: [number, number, number]) => new THREE.Vector3(v[0], v[2], -v[1]);

/** The joint a part is worked by: its own to what stands still, or that of what it turns on (a pedal on its crank). */
export function workedBy(plan: Plan, part: number, base: number): { joint: Plan['joints'][number]; part: number } | null {
  const still = (i: number) => i < 0 || i === base || plan.parts[i].fixed;
  const own = (i: number) => plan.joints.find((j) => !j.joint.close && (j.joint.kind === 'hinge' || j.joint.kind === 'slider') && ((j.a === i && still(j.b)) || (j.b === i && still(j.a))));
  const direct = own(part);
  if (direct) return { joint: direct, part };
  for (const j of plan.joints) {
    const next = j.a === part ? j.b : j.b === part ? j.a : -1;
    const at = next >= 0 && !still(next) ? own(next) : undefined;
    if (at) return { joint: at, part: next };
  }
  return null;
}

/** What they work, or null when there is nothing for them to. Called at every step, it pushes. */
export function worker(plan: Plan, who: Person): (((world: World, dt: number) => void) & { legs: boolean }) | null {
  const base = who.seat.part;
  const limb = (anchors: (Person['feet'][number] | null)[]): Limb | null => {
    const held = anchors.filter((a) => a && a.part >= 0 && a.part !== base) as Person['feet'][number][];
    if (!held.length) return null;
    const by = workedBy(plan, held[0].part, base);
    if (!by || by.joint.joint.follows || by.joint.joint.motor) return null;
    const j = by.joint.joint;
    const axis = scene(j.axis as [number, number, number]).normalize();
    return { id: j.id, kind: j.kind as 'hinge' | 'slider', on: scene(j.at), axis, at: held.map((a) => a.at.clone()), part: by.part };
  };
  const [legs, arms] = [limb(who.feet), limb(who.hands)];
  const up = new THREE.Vector3(0, 1, 0);
  const turns = legs && legs.kind === 'hinge' && Math.abs(legs.axis.y) < 0.5 ? legs : null;
  // A handlebar that turns about a near upright pin steers; it is not rowed.
  const rocks = arms && arms.id !== turns?.id && (arms.kind === 'slider' || Math.abs(arms.axis.y) < 0.7) ? arms : null;
  if (!turns && !rocks) return null;
  const k = who.scale ** 2;
  const mm = 0.001;
  let [way, stuck, begun] = [1, 0, !turns];
  /** Which way round of its joint is forward, for legs: the top of the turn goes the way they face. */
  const ahead = turns ? Math.sign(turns.axis.dot(up.clone().cross(who.facing))) || 1 : 1;
  /** A joint counts its `a` turning in its `b`. */
  const sense = turns && plan.joints.find((p) => p.joint.id === turns.id)!.a !== turns.part ? -1 : 1;
  return Object.assign((world: World, dt: number) => {
    if (turns) {
      const moved = world.moved(base).invert().multiply(world.moved(turns.part));
      const rate = (world.rate(turns.id) ?? 0) * ahead * sense;
      const ease = Math.max(0, Math.min(1, (1 - rate / LEGS_PACE) * 1.6));
      let effort = 0;
      const pedals = turns.at.length > 1 || turns.at[0].distanceTo(turns.on) < 1 ? turns.at : [turns.at[0], turns.on.clone().multiplyScalar(2).sub(turns.at[0])];
      for (const p of pedals) {
        // Each foot presses down while its pedal is ahead of the axle: how far ahead is the arm it works at. Over the top it
        // pushes on, and under it draws back, which takes the other through where it could not press.
        const from = p.clone().applyMatrix4(moved).sub(turns.on);
        const arm = from.dot(who.facing);
        effort += FOOT * k * (Math.max(0, arm) + 0.12 * from.addScaledVector(turns.axis, -from.dot(turns.axis)).length()) * mm;
      }
      world.effortOn(turns.id, effort * ease * ahead * sense);
    }
    if (rocks) {
      const rate = world.rate(rocks.id) ?? 0;
      // Arms go with what the legs have started; what those do not move they start themselves, and turn about at each end of it.
      if (Math.abs(rate) > 0.05) { way = Math.sign(rate); stuck = 0; begun = true; } else if ((stuck += dt) > (begun ? 0.25 : 0.8)) { way = -way; stuck = 0; begun = true; }
      const arm = rocks.kind === 'slider' ? 1 : rocks.at.reduce((s, p) => s + p.clone().sub(rocks.on).addScaledVector(rocks.axis, -p.clone().sub(rocks.on).dot(rocks.axis)).length(), 0) / rocks.at.length * mm;
      const ease = Math.max(0, Math.min(1, (1 - Math.abs(rate) / (rocks.kind === 'slider' ? 1.5 : ARMS_PACE)) * 1.6));
      world.effortOn(rocks.id, (begun ? way : 0) * HAND * k * rocks.at.length * arm * ease);
    }
  }, { legs: !!turns });
}
