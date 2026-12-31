/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Joint } from '../types';
import type { Plan, PlannedJoint } from './plan';

/** How fast something with no motor of its own is turned over: degrees a second (one turn). */
export const TURN_OVER = 360;

const free = (j: Joint) => j.kind === 'hinge' && !j.close && j.min === undefined && j.max === undefined;

/**
 * What to run when this part is asked to: its own motor, or the nearest one it is joined to; with none, the nearest shaft that turns
 * all the way round in something that stands still, so tapping a piston turns its crank. Null when it has nothing to run.
 */
export function whatRuns(plan: Plan, part: number): PlannedJoint | null {
  if (part < 0) return null;
  const still = (i: number) => i < 0 || plan.parts[i].fixed;
  let shaft: PlannedJoint | null = null;
  let wheel: PlannedJoint | null = null;
  const seen = new Set([part]);
  for (let edge = [part]; edge.length; ) {
    const next: number[] = [];
    for (const i of edge) {
      // Through what stands still everything is joined to everything: no further that way.
      if (i !== part && still(i)) continue;
      for (const p of plan.joints) {
        if (p.a !== i && p.b !== i) continue;
        if (p.joint.motor && !p.joint.close) return p;
        if (free(p.joint)) {
          if (still(p.a) || still(p.b)) shaft ??= p;
          else if (i === part) wheel ??= p;
        }
        const other = p.a === i ? p.b : p.a;
        if (other >= 0 && !seen.has(other)) { seen.add(other); next.push(other); }
      }
      // Gears are joined by going as one another, not by a joint.
      for (const p of plan.joints) {
        const to = p.joint.follows && plan.joints.find((q) => q.joint.id === p.joint.follows!.joint);
        if (!to) continue;
        const [mine, theirs] = [[p.a, p.b], [to.a, to.b]];
        for (const [here, there] of [[mine, theirs], [theirs, mine]]) if (here.includes(i)) for (const o of there) if (o >= 0 && !seen.has(o)) { seen.add(o); next.push(o); }
      }
    }
    edge = next;
  }
  return shaft ?? wheel;
}
