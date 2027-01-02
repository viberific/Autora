/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, Joint, ShapeGroup } from '../types';
import { groupChain } from '../utils/groups';
import { gapBetween } from '../utils/manifoldBoolean';
import { Matter, matterOf } from './matter';
import { springsOf } from './coils';
import { softOf, within, type Soft } from './soft';
import { axleOf, near, overlapOf, solidOf, type Piece, type Solid, type V3 } from './solid';

/**
 * What moves as one piece when a model is tried out, and what holds the pieces together. A group is one part, however many
 * shapes it has, until a joint works between two of its shapes: then it comes apart there, and what the joint does not name
 * stays with the shape beside it.
 */
export interface Part {
  bodies: Body3D[];
  name: string;
  /** Bolted to the world. */
  fixed: boolean;
  /** kg. */
  mass: number;
  /** Centre of mass, mm. */
  centre: V3;
  /** Inertia about its centre, kg·mm²: xx, yy, zz, xy, xz, yz. */
  inertia: [number, number, number, number, number, number];
  /** `pressure`: of the tyre this is, bar. */
  pieces: { piece: Piece; matter: Matter; pressure?: number }[];
  box: { min: V3; max: V3 };
}

export interface PlannedJoint {
  joint: Joint;
  /** Which part each end is on; -1 is the ground. */
  a: number;
  b: number;
}

export interface Plan {
  parts: Part[];
  /** Which part each visible shape is in. */
  partOf: Map<string, number>;
  /** The name a shape's own part has in the design it was written in, where there is one. */
  named: Map<string, string>;
  joints: PlannedJoint[];
  /** Parts that pass through each other rather than touch. -1 is the floor. */
  passing: [number, number][];
  /** Shapes that overlap and so were taken as one piece. */
  stuck: { a: string; b: string }[];
  /** What bends, and what holds it. Empty unless it was asked for: weighed, drawn or printed, a cloth is a shape like any other. */
  soft: Soft[];
  notes: string[];
}

/** Two shapes this much inside each other (of the smaller one) are one piece, not two that touch. */
const STUCK = 0.01;

interface Doc { bodies: Body3D[]; groups: ShapeGroup[]; joints?: Joint[]; design?: { parts: { name: string; shapes: string[] }[] } }

/** `bends`: cloth and rope are worked out as what they are, apart from the parts, rather than as stiff ones. */
export function planOf(doc: Doc, { bends = false }: { bends?: boolean } = {}): Plan {
  const notes: string[] = [];
  const named = new Map((doc.design?.parts ?? []).flatMap((p) => p.shapes.map((id) => [id, p.name] as const)));
  const solids = new Map<string, Solid>();
  const open: string[] = [];
  const liquids: Body3D[] = [];
  for (const b of doc.bodies) {
    if (!b.visible) continue;
    const s = solidOf(b);
    if (!s) continue;
    solids.set(b.id, s);
    // A liquid is only the weight of it, in what it is grouped with: it does not flow, and nothing touches it.
    if (matterOf(b).family === 'liquid') { liquids.push(b); continue; }
    if (s.open) open.push(b.name);
  }
  if (open.length) notes.push(`${list(open)} ${open.length > 1 ? 'are not closed solids, so they are' : 'is not a closed solid, so it is'} taken as filled in.`);
  const forms = new Map<string, Soft['form']>();
  if (bends) for (const b of doc.bodies) {
    if (!b.physical?.soft || !solids.has(b.id) || liquids.includes(b)) continue;
    const form = b.physical.fixed ? `${b.name} is bolted down, so it does not bend.` : softOf(b, solids.get(b.id)!);
    if (typeof form === 'string') notes.push(form);
    else forms.set(b.id, form);
  }
  const bodies = doc.bodies.filter((b) => solids.has(b.id) && !liquids.includes(b) && !forms.has(b.id));
  const ties: Joint[] = [];
  const joints = (doc.joints ?? []).filter((j) => {
    if (forms.has(j.a) || (j.b !== null && forms.has(j.b))) { ties.push(j); return false; }
    const missing = [j.a, j.b].find((id) => id !== null && !bodies.some((b) => b.id === id));
    if (missing) notes.push(liquids.some((b) => b.id === missing) ? `${j.name} does nothing: a liquid is held by what it is in, not by joints.` : `${j.name} is left out: ${doc.bodies.find((b) => b.id === missing)?.name ?? missing} is hidden.`);
    return !missing;
  });

  // 1. Units: the shapes that go together because they are grouped.
  const units = unitsOf(bodies, doc.groups, joints, solids);
  const unitOf = new Map<string, number>();
  units.forEach((u, n) => u.forEach((b) => unitOf.set(b.id, n)));

  // 2. Parts: units that are fixed to each other, or sit inside each other, are one.
  const parent = units.map((_, n) => n);
  const find = (n: number): number => (parent[n] === n ? n : (parent[n] = find(parent[n])));
  const moving = joints.filter((j) => j.kind !== 'fixed' && j.b !== null);
  /** Two units may become one unless a joint has to move between them. */
  const unite = (x: number, y: number): boolean => {
    const [p, q] = [find(x), find(y)];
    if (p === q) return true;
    if (moving.some((j) => { const [m, n] = [find(unitOf.get(j.a)!), find(unitOf.get(j.b!)!)]; return (m === p && n === q) || (m === q && n === p); })) return false;
    parent[p] = q;
    return true;
  };
  /** Two units geared together: one's joint follows the other's. Drawn into each other they are gears set wrong, never one piece. */
  const geared = (x: number, y: number): boolean => joints.some((j) => {
    const lead = j.follows && joints.find((k) => k.id === j.follows!.joint);
    if (!lead) return false;
    const [m, n] = [find(unitOf.get(j.a)!), find(unitOf.get(lead.a)!)];
    return (m === find(x) && n === find(y)) || (m === find(y) && n === find(x));
  });
  const bolted = new Set<number>();
  for (const b of bodies) if (b.physical?.fixed) bolted.add(unitOf.get(b.id)!);
  for (const j of joints) {
    if (j.kind !== 'fixed') continue;
    if (j.b === null) bolted.add(unitOf.get(j.a)!);
    else if (!unite(unitOf.get(j.a)!, unitOf.get(j.b)!)) notes.push(`${j.name} holds together two shapes that another joint moves apart, so it does nothing.`);
  }
  const meets: { a: Body3D; b: Body3D; share: number }[] = [];
  for (let i = 0; i < bodies.length; i++) for (let k = i + 1; k < bodies.length; k++) {
    const [a, b] = [bodies[i], bodies[k]];
    if (find(unitOf.get(a.id)!) === find(unitOf.get(b.id)!)) continue;
    const share = overlapOf(solids.get(a.id)!, solids.get(b.id)!);
    if (share > STUCK) meets.push({ a, b, share });
  }
  const stuck: Plan['stuck'] = [];
  const through: [string, string][] = [];
  for (const m of meets.sort((x, y) => y.share - x.share)) {
    const [x, y] = [unitOf.get(m.a.id)!, unitOf.get(m.b.id)!];
    if (find(x) === find(y)) continue;
    if (!geared(x, y) && unite(x, y)) stuck.push({ a: m.a.name, b: m.b.name });
    else through.push([m.a.id, m.b.id]);
  }

  const numbers = new Map<number, number>();
  const members: Body3D[][] = [];
  const partOf = new Map<string, number>();
  for (const b of bodies) {
    const root = find(unitOf.get(b.id)!);
    if (!numbers.has(root)) {
      numbers.set(root, members.length);
      members.push([]);
    }
    const n = numbers.get(root)!;
    members[n].push(b);
    partOf.set(b.id, n);
  }
  for (const b of liquids) {
    const mates = bodies.filter((x) => x.id !== b.id && doc.groups.some((g) => g.bodyIds.includes(b.id) && g.bodyIds.includes(x.id)));
    // The closest round it: a bottle, not the crate it stands in.
    const room = (x: Body3D) => { const { min, max } = solids.get(x.id)!.box; return (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]); };
    const round = mates.filter((x) => { const o = solids.get(x.id)!.box; return solids.get(b.id)!.centre.every((v, k) => v > o.min[k] && v < o.max[k]); });
    const vessel = (round.length ? round : mates).sort((x, y) => room(x) - room(y))[0];
    if (!vessel) { notes.push(`${b.name} is left out: a liquid needs a vessel (physics_fill), or to be grouped with what holds it.`); continue; }
    const n = partOf.get(vessel.id)!;
    members[n].push(b);
    partOf.set(b.id, n);
  }
  const held = new Set([...bolted].map((u) => numbers.get(find(u))!));
  /** Whether a round shape is a housing and not a wheel: it is bolted down, or something of another part sits in it off its axle (a watch's case, a ring gear). */
  const holds = (b: Body3D, pin: { at: V3; axis: V3; radius: number; half: number }) => {
    const n = partOf.get(b.id)!;
    if (held.has(n) || members[n].some((x) => x.physical?.fixed)) return true;
    const axis = new THREE.Vector3(...pin.axis);
    return bodies.some((x) => {
      if (partOf.get(x.id) === n) return false;
      const { min, max } = solids.get(x.id)!.box;
      const d = new THREE.Vector3(...min).add(new THREE.Vector3(...max)).multiplyScalar(0.5).sub(new THREE.Vector3(...pin.at));
      const along = d.dot(axis);
      const off = d.addScaledVector(axis, -along).length();
      return Math.abs(along) < pin.half && off < pin.radius && off > pin.radius * 0.05;
    });
  };
  // A wheel on its own axle rolls as a plain disc: the hole in it is taken up by what it turns on.
  const discs = new Map<string, Piece>();
  for (const j of joints) if (j.kind === 'hinge') for (const id of [j.a, j.b]) {
    const b = id && bodies.find((x) => x.id === id);
    const pin = b && b.holes?.length ? axleOf(b) : null;
    if (b && pin && turnsOn(j, pin) && !holds(b, pin)) discs.set(b.id, { kind: 'cylinder', ...pin });
  }
  /** Shapes nothing touches: a spring gives way to what closes it up. */
  const giving = new Set<string>();
  const parts = members.map((m, n) => partFrom(m, solids, held.has(n), doc.groups, discs, named, giving));

  // 3. The joints, between parts.
  const planned: PlannedJoint[] = [];
  for (const joint of joints) {
    if (joint.kind === 'fixed') continue;
    const a = partOf.get(joint.a)!;
    const b = joint.b === null ? -1 : partOf.get(joint.b)!;
    if (a === b) notes.push(`${joint.name} does nothing: both its shapes are in the same piece.`);
    else if (parts[a].fixed && (b < 0 || parts[b].fixed)) notes.push(`${joint.name} cannot move: what it joins is held in place.`);
    else planned.push({ joint, a, b });
  }
  if (bends) springsOf({ parts, joints: planned, named }).forEach((s) => giving.add(s.shape));
  for (const [id, disc] of discs) for (const b of bodies) {
    const { min, max } = solids.get(b.id)!.box;
    if (b.id !== id && disc.kind === 'cylinder' && disc.at.every((v, k) => v >= min[k] && v <= max[k])) through.push([id, b.id]);
  }
  const passing = passingPairs(planned, parts, solids, through.map(([x, y]) => [partOf.get(x)!, partOf.get(y)!]));
  const soft = [...forms].map(([id, form]) => softFrom(doc.bodies.find((b) => b.id === id)!, form, solids, bodies, partOf, ties, notes));
  return { parts, partOf, named, joints: planned, passing, stuck, soft, notes };
}

/** What a soft shape is held by: whatever of it is inside something solid (a hem round a rail, a knot in its hole), and where a joint ties it. */
function softFrom(body: Body3D, form: Soft['form'], solids: Map<string, Solid>, bodies: Body3D[], partOf: Map<string, number>, ties: Joint[], notes: string[]): Soft {
  const solid = solids.get(body.id)!;
  const matter = matterOf(body);
  const near = bodies.filter((b) => [0, 1, 2].every((k) => solids.get(b.id)!.box.min[k] <= solid.box.max[k] && solids.get(b.id)!.box.max[k] >= solid.box.min[k]));
  const held: Soft['held'] = form.points.map((p) => {
    const in_ = near.find((b) => within(solids.get(b.id)!, p));
    return in_ ? partOf.get(in_.id)! : null;
  });
  for (const j of ties) {
    if (j.a !== body.id && j.b !== body.id) continue;
    const other = j.a === body.id ? j.b : j.a;
    const part = other === null ? -1 : partOf.get(other);
    if (part === undefined) { notes.push(`${j.name} ties two things that both bend, which cannot be worked out yet; it is left loose.`); continue; }
    if (j.kind !== 'fixed') notes.push(`${j.name} holds ${body.name} at a spot: what bends has no hinge or slider of its own.`);
    const far = form.points.map((p) => Math.hypot(...p.map((v, k) => v - j.at[k])));
    held[far.indexOf(Math.min(...far))] = part;
  }
  return { body, form, mass: solid.volume * matter.density * 1e-9, friction: matter.friction, held };
}

/** Whether a hinge turns about a round shape's own middle. */
function turnsOn(j: Joint, pin: { at: V3; axis: V3; radius: number }): boolean {
  const [d, u] = [new THREE.Vector3(...j.at).sub(new THREE.Vector3(...pin.at)), new THREE.Vector3(...pin.axis)];
  const off = d.sub(u.clone().multiplyScalar(d.dot(u))).length();
  return off < pin.radius * 0.05 && Math.abs(u.dot(new THREE.Vector3(...j.axis).normalize())) > 0.999;
}

export const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The shapes in bunches that move together: a group is one, unless a joint works inside it. */
function unitsOf(bodies: Body3D[], groups: ShapeGroup[], joints: Joint[], solids: Map<string, Solid>): Body3D[][] {
  const jointed = new Set(joints.flatMap((j) => (j.b === null ? [j.a] : [j.a, j.b])));
  const inside = (g: ShapeGroup) => bodies.filter((b) => g.bodyIds.includes(b.id));
  const split = (g: ShapeGroup) => !g.joined && joints.some((j) => j.kind !== 'fixed' && j.b !== null && g.bodyIds.includes(j.a) && g.bodyIds.includes(j.b));
  const at = (group: ShapeGroup | undefined): Body3D[][] => {
    const inner = groups.filter((g) => g.parentId === group?.id);
    const lone = bodies.filter((b) => (group ? b.groupId === group.id : !groupChain(groups, b.groupId).length));
    const units = [...lone.map((b) => [b]), ...inner.flatMap((g) => (split(g) ? at(g) : [inside(g)]))].filter((u) => u.length);
    if (!group) return units;
    // Inside a group that comes apart, what no joint names goes with what it sits against.
    const named = units.filter((u) => u.some((b) => jointed.has(b.id)));
    for (const loose of units.filter((u) => !named.includes(u))) {
      const best = named.map((u) => ({ u, d: distance(loose, u, solids) })).sort((x, y) => x.d - y.d)[0];
      best.u.push(...loose);
    }
    return named;
  };
  return at(undefined);
}

/** How far one bunch of shapes is from another: under 0 when their boxes share space, by how much. */
function distance(a: Body3D[], b: Body3D[], solids: Map<string, Solid>): number {
  let best = Infinity;
  for (const x of a) for (const y of b) {
    const [p, q] = [solids.get(x.id)!.box, solids.get(y.id)!.box];
    const gaps = [0, 1, 2].map((k) => Math.max(p.min[k], q.min[k]) - Math.min(p.max[k], q.max[k]));
    const apart = Math.hypot(...gaps.map((g) => Math.max(0, g)));
    const shared = gaps.reduce((v, g) => v * Math.max(0, 0.5 - g), 1);
    best = Math.min(best, apart > 0.5 ? apart : -shared);
  }
  return best;
}

function partFrom(bodies: Body3D[], solids: Map<string, Solid>, fixed: boolean, groups: ShapeGroup[], discs: Map<string, Piece>, named: Map<string, string>, giving: Set<string>): Part {
  let mass = 0;
  const centre: V3 = [0, 0, 0];
  const box = { min: [Infinity, Infinity, Infinity] as V3, max: [-Infinity, -Infinity, -Infinity] as V3 };
  const each = bodies.map((b) => {
    const s = solids.get(b.id)!;
    const matter = matterOf(b);
    const kg = s.volume * matter.density * 1e-9;
    mass += kg;
    for (let k = 0; k < 3; k++) {
      centre[k] += kg * s.centre[k];
      box.min[k] = Math.min(box.min[k], s.box.min[k]);
      box.max[k] = Math.max(box.max[k], s.box.max[k]);
    }
    return { s, matter, kg, pressure: b.physical?.pressure, touch: () => (matter.family === 'liquid' || giving.has(b.id) ? [] : discs.has(b.id) ? [discs.get(b.id)!] : s.pieces) };
  });
  for (let k = 0; k < 3; k++) centre[k] /= mass;
  const inertia: Part['inertia'] = [0, 0, 0, 0, 0, 0];
  for (const { s, matter, kg } of each) {
    const [x, y, z] = s.centre.map((v, k) => v - centre[k]);
    const own = s.inertia.map((v) => v * matter.density * 1e-9);
    [y * y + z * z, x * x + z * z, x * x + y * y, -x * y, -x * z, -y * z].forEach((v, i) => (inertia[i] += own[i] + kg * v));
  }
  // Named after the group it is, or its biggest shape: what that is called in the design, where there is one.
  const same = groups.find((g) => g.bodyIds.length === bodies.length && bodies.every((b) => g.bodyIds.includes(b.id)));
  const biggest = bodies.filter((b) => matterOf(b).family !== 'liquid').reduce((a, b) => (solids.get(b.id)!.volume > solids.get(a.id)!.volume ? b : a));
  // In pieces only when something has to touch it.
  let pieces: Part['pieces'] | null = null;
  return { bodies, name: same?.name ?? named.get(biggest.id) ?? biggest.name, fixed, mass, centre, inertia, box, get pieces() { return (pieces ??= each.flatMap(({ touch, matter, pressure }) => touch().map((piece) => ({ piece, matter, ...(pressure !== undefined ? { pressure } : {}) })))); } };
}

/**
 * Parts that must not feel each other. Two parts on a hinge are usually in each other's way at the hinge itself (a pin in a
 * snug hole, a lid's knuckles), which would jam it; but a lid that rests on its box has to feel it. So the joint is tried a
 * little each way: blocked one way only, or clear of each other, they touch; otherwise they pass.
 */
function passingPairs(joints: PlannedJoint[], parts: Part[], solids: Map<string, Solid>, through: [number, number][]): [number, number][] {
  const out: [number, number][] = [...through];
  const floor = Math.min(0, ...parts.map((p) => p.box.min[2]));
  const turning = new Map<string, PlannedJoint>();
  for (const p of joints) {
    if (p.b < 0 || parts[p.b].fixed) {
      // Held by the ground, or by what is bolted to it, and sliding or turning flat on it: the floor must not drag on it.
      const flat = p.joint.kind === 'hinge' ? Math.abs(p.joint.axis[2]) > 0.9 : p.joint.kind === 'slider' && Math.abs(p.joint.axis[2]) < 0.1;
      if (flat || parts[p.a].box.min[2] < floor + 0.01 && p.joint.kind === 'ball') out.push([p.a, -1]);
      if (p.b < 0) continue;
    }
    turning.set(`${p.a},${p.b}`, p);
    if (!feels(p, parts, solids)) out.push([p.a, p.b]);
  }
  // Gears that drive each other are kept in step by the joint itself; their teeth would only fight it.
  const on = new Map(joints.map((p) => [p.joint.id, p]));
  for (const p of joints) {
    const lead = p.joint.follows && on.get(p.joint.follows.joint);
    if (lead && lead.a !== p.a) out.push([p.a, lead.a]);
  }
  return out;
}

function feels(p: PlannedJoint, parts: Part[], solids: Map<string, Solid>): boolean {
  const pairs: [Solid, Solid][] = [];
  for (const x of parts[p.a].bodies) for (const y of parts[p.b].bodies) {
    const [s, t] = [solids.get(x.id)!, solids.get(y.id)!];
    if (near(s.box, t.box, 1)) pairs.push([s, t]);
  }
  if (!pairs.length) return true;
  if (pairs.some(([s, t]) => overlapOf(s, t) > 0.0005)) return false;
  // The pieces a mesh touches with only roughly follow it: close to a joint that would catch.
  if (pairs.some(([s, t]) => s.pieces.length > 1 && s.pieces[0].kind === 'hull' && isMesh(parts[p.a], s, solids) || isMesh(parts[p.b], t, solids) && t.pieces.length > 1)) return false;
  if (pairs.every(([s, t]) => gapBetween(s.soup, t.soup, 0.2) > 0.1)) return true;
  if (p.joint.kind === 'ball') return false;
  const blocked = [1, -1].map((way) => {
    const m = nudge(p.joint, way);
    return pairs.some(([s, t]) => overlapOf(s, t, m) > 0.002);
  });
  return blocked[0] !== blocked[1];
}

const isMesh = (part: Part, solid: Solid, solids: Map<string, Solid>) => part.bodies.some((b) => !!b.mesh && solids.get(b.id) === solid);

/** The joint moved a little: three degrees, or a millimetre and a half. */
function nudge(j: Pick<Joint, 'kind' | 'at' | 'axis'>, way: number): THREE.Matrix4 {
  const axis = new THREE.Vector3(...j.axis).normalize();
  if (j.kind === 'slider') return new THREE.Matrix4().makeTranslation(axis.multiplyScalar(1.5 * way));
  const at = new THREE.Vector3(...j.at);
  return new THREE.Matrix4().makeTranslation(at).multiply(new THREE.Matrix4().makeRotationAxis(axis, (3 * way * Math.PI) / 180)).multiply(new THREE.Matrix4().makeTranslation(at.clone().negate()));
}

/**
 * Where a joint between two shapes goes when nobody says: on a round one's own axis, else where the two meet. It points so
 * that a lid opens, and a drawer comes out, the positive way.
 */
export function spotFor(kind: Joint['kind'], a: Body3D, b: Body3D | null): { at: V3; axis: V3 } | null {
  const spot = meeting(kind, a, b);
  const [s, t] = [solidOf(a), b && solidOf(b)];
  if (!spot || !s || !t || (kind !== 'hinge' && kind !== 'slider')) return spot;
  const into = [1, -1].map((way) => overlapOf(s, t, nudge({ kind, ...spot }, way)));
  return into[0] > into[1] + 0.002 ? { at: spot.at, axis: spot.axis.map((v) => (v === 0 ? 0 : -v)) as V3 } : spot;
}

function meeting(kind: Joint['kind'], a: Body3D, b: Body3D | null): { at: V3; axis: V3 } | null {
  const s = solidOf(a);
  if (!s) return null;
  const t = b && solidOf(b);
  const mid = (box: Solid['box']) => box.min.map((v, k) => (v + box.max[k]) / 2) as V3;
  if (kind === 'ball') {
    for (const x of [s, t]) if (x && x.pieces.length === 1 && x.pieces[0].kind === 'ball') return { at: x.pieces[0].at, axis: [0, 0, 1] };
  }
  if (kind === 'hinge') {
    // The smaller round one is the pin; without one, the wheel turns about its own middle.
    const pins = [{ body: a, s }, ...(b && t ? [{ body: b, s: t }] : [])].map((x) => ({ x, pin: axleOf(x.body) })).filter((x) => x.pin).sort((x, y) => x.pin!.radius - y.pin!.radius);
    if (pins.length) return { at: pins[0].pin!.at, axis: pins[0].pin!.axis };
  }
  if (!t) {
    // Held by the ground: a hinge stands upright under it, a slider runs along it.
    const at = mid(s.box);
    if (kind === 'hinge') return { at: [at[0], at[1], s.box.min[2]], axis: along(2) };
    const size = [0, 1, 2].map((k) => s.box.max[k] - s.box.min[k]);
    return { at, axis: along(size.indexOf(Math.max(...size))) };
  }
  // Where their boxes meet, or the middle of what is between them.
  const lo = [0, 1, 2].map((k) => Math.max(s.box.min[k], t.box.min[k]));
  const hi = [0, 1, 2].map((k) => Math.min(s.box.max[k], t.box.max[k]));
  const at = lo.map((v, k) => (v + hi[k]) / 2) as V3;
  const size = lo.map((v, k) => hi[k] - v);
  const run = size.indexOf(Math.max(...size));
  if (kind === 'hinge') {
    // A lid turns about the far edge of the face it rests on, a door about the narrow strip where it meets its post.
    const wide = [0, 1, 2].find((k) => k !== run && k !== size.indexOf(Math.min(...size)));
    if (wide !== undefined && size[wide] > 0.3 * size[run]) at[wide] = hi[wide];
  }
  return { at, axis: along(run) };
}

/** A straight direction of the model: 0 is x, 1 is y, 2 is up. */
const along = (k: number): V3 => [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
