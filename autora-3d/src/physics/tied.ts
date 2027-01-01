/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Plan, PlannedJoint } from './plan';

/**
 * Parts whose every position against each other is settled by one turn of one thing: a rotor on its crank with its gear, a rod
 * and the case, the wheels of a train. Nothing that touches can change how they go, so feeling for touches between them only
 * takes time, and with shapes made of flat facets it jams what fits. They are left to pass, and their real solids are looked at
 * instead (project/clearance.ts). A part that is moved by being touched (a cam's follower, a ratchet, a Geneva wheel) has a joint
 * nothing settles, so it is never in here, nor is a part on one joint, which may be meant to come up against a stop.
 */
export function tied(plan: Plan): [number, number][] {
  const node = (i: number) => (i < 0 || plan.parts[i].fixed ? -1 : i);
  const moving = plan.joints.filter((p) => p.joint.kind !== 'fixed' && node(p.a) !== node(p.b));
  // One family for each figure that says how joints stand; those that follow one another share it.
  const lead = moving.map((_, i) => i);
  const find = (i: number): number => (lead[i] === i ? i : (lead[i] = find(lead[i])));
  const at = new Map(moving.map((p, i) => [p.joint.id, i]));
  moving.forEach((p, i) => { const l = p.joint.follows && at.get(p.joint.follows.joint); if (l !== undefined) lead[find(i)] = find(l); });

  const links = new Map<number, { to: number; joint: number }[]>();
  const [root, rings] = [new Map<number, number>(), [] as number[]];
  const top = (i: number): number => { const r = root.get(i) ?? i; return r === i ? i : top(r); };
  const add = (a: number, b: number, joint: number) => { for (const [x, y] of [[a, b], [b, a]]) links.set(x, [...(links.get(x) ?? []), { to: y, joint }]); };
  moving.map((_, i) => i).sort((x, y) => Number(!!moving[x].joint.close) - Number(!!moving[y].joint.close)).forEach((i) => {
    const [a, b] = [node(moving[i].a), node(moving[i].b)];
    if (top(a) === top(b)) rings.push(i); else { root.set(top(a), top(b)); add(a, b, i); }
  });
  const path = (from: number, to: number): number[] | null => {
    const came = new Map<number, { from: number; joint: number }>();
    const next = [from];
    for (let k = 0; k < next.length; k++) {
      if (next[k] === to) { const out: number[] = []; for (let x = to; x !== from;) { const c = came.get(x)!; out.push(c.joint); x = c.from; } return out; }
      for (const l of links.get(next[k]) ?? []) if (l.to !== from && !came.has(l.to)) { came.set(l.to, { from: next[k], joint: l.joint }); next.push(l.to); }
    }
    return null;
  };
  // A flat ring of joints leaves as many figures free as it has, less three: with one, it settles all of them.
  const flat = (ring: PlannedJoint[]) => {
    const up = ring.find((p) => p.joint.kind === 'hinge');
    if (!up || ring.some((p) => p.joint.kind === 'ball')) return false;
    const axis = new THREE.Vector3(...up.joint.axis).normalize();
    return ring.every((p) => { const c = Math.abs(new THREE.Vector3(...p.joint.axis).normalize().dot(axis)); return p.joint.kind === 'hinge' ? c > 0.999 : c < 0.03; });
  };
  const loops = rings.flatMap((i) => { const way = path(node(moving[i].a), node(moving[i].b)); return way ? [[i, ...way]] : []; }).filter((r) => flat(r.map((i) => moving[i])));
  for (let grew = true; grew;) {
    grew = false;
    for (const r of loops) {
      const families = [...new Set(r.map(find))];
      if (families.length < 2 || r.length - (r.length - families.length) - 3 > 1) continue;
      for (const f of families.slice(1)) lead[find(f)] = find(families[0]);
      grew = true;
    }
  }

  const direct = new Set(moving.flatMap((p) => { const [a, b] = [node(p.a), node(p.b)]; return [`${a},${b}`, `${b},${a}`]; }));
  const nodes = [...new Set(moving.flatMap((p) => [node(p.a), node(p.b)]))];
  const pairs = new Set<string>();
  nodes.forEach((a, k) => nodes.slice(k + 1).forEach((b) => {
    if (direct.has(`${a},${b}`)) return;
    const way = path(a, b);
    if (way && way.length > 1 && way.every((i) => moving[i].joint.kind !== 'ball' && find(i) === find(way[0]))) pairs.add(`${a},${b}`).add(`${b},${a}`);
  }));
  const out: [number, number][] = [];
  plan.parts.forEach((_, a) => plan.parts.forEach((__, b) => { if (a < b && pairs.has(`${node(a)},${node(b)}`)) out.push([a, b]); }));
  return out;
}
