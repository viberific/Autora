/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D, Joint, JointKind, Physical } from '../types';
import { JOINT_KINDS, stance } from '../physics/joints';
import { MATTER, matterById, matterOf } from '../physics/matter';
import { planOf, spotFor } from '../physics/plan';
import type { Doc, IdGen } from './doc';
import { fail } from './errors';
import { editable, need, type OpResult } from './ops';

/** What shapes are made of, and the joints between them: the part of a model that Try it brings to life. */
type V3 = [number, number, number];
const round = (n: number, k = 1000) => { const r = Math.round(n * k) / k; return r === 0 ? 0 : r; };
const point = (p: V3) => ({ x: round(p[0]), y: round(p[1]), z: round(p[2]) });

const num = (v: unknown, what: string, lo: number, hi: number): number => {
  const n = Number(v);
  return typeof v !== 'boolean' && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : fail(`${what} must be a number from ${lo} to ${hi}.`);
};

const jointView = (doc: Doc, j: Joint) => {
  const name = (id: string) => doc.bodies.find((b) => b.id === id)?.name ?? id;
  const { ref: _ref, at, axis, ...rest } = j;
  return { ...rest, holds: `${name(j.a)} to ${j.b === null ? 'the ground' : name(j.b)}`, at: point(at), axis: point(axis) };
};

/** What a try would start from: the pieces that move, what they weigh, and the joints. */
export function physicsGet(doc: Doc) {
  const plan = planOf(doc);
  return {
    parts: plan.parts.map((p) => ({
      name: p.name,
      shapes: p.bodies.map((b) => b.id),
      madeOf: [...new Set(p.pieces.map((x) => x.matter.id))].join(', '),
      kg: Number(p.mass.toPrecision(3)),
      balance: point(p.centre),
      ...(p.fixed ? { fixed: true } : {}),
    })),
    joints: (doc.joints ?? []).map((j) => jointView(doc, j)),
    ...(plan.stuck.length ? { takenAsOnePiece: plan.stuck.map((s) => `${s.a} and ${s.b} overlap`) } : {}),
    ...(plan.notes.length ? { notes: plan.notes } : {}),
    materials: MATTER.map((m) => `${m.id} (${m.density} kg/m³, grip ${m.friction}, bounce ${m.bounce})`).join('; '),
  };
}

export interface PhysicsArgs extends Omit<Physical, 'madeOf'> {
  ids: string[];
  madeOf?: string;
  reset?: boolean;
}

export function setPhysics(doc: Doc, a: PhysicsArgs): OpResult<{ ids: string[]; madeOf: string; density: number; friction: number; bounce: number; fixed: boolean }> {
  if (!Array.isArray(a.ids) || !a.ids.length) return fail('ids must be a non-empty list of shape ids.');
  const members = a.ids.flatMap((id) => doc.groups.find((g) => g.id === id)?.bodyIds ?? [id]);
  const bodies = [...new Set(members)].map((id) => editable(doc, id));
  const change: Physical = {};
  if (a.madeOf !== undefined) change.madeOf = matterById(a.madeOf)?.id ?? fail(`No material "${a.madeOf}".`, `Materials: ${MATTER.map((m) => m.id).join(', ')}`);
  if (a.density !== undefined) change.density = num(a.density, 'density (kg/m³)', 1, 25000);
  if (a.friction !== undefined) change.friction = num(a.friction, 'friction', 0, 1.5);
  if (a.bounce !== undefined) change.bounce = num(a.bounce, 'bounce', 0, 0.95);
  if (a.fixed !== undefined) change.fixed = a.fixed === true;
  if (!a.reset && !Object.keys(change).length) return fail('Say what to change: madeOf, density, friction, bounce or fixed.');
  const picked = new Set(bodies.map((b) => b.id));
  const apply = (b: Body3D): Body3D => {
    // A new material brings its own figures; the ones set by hand belonged to the old one.
    const { density: _d, friction: _f, bounce: _b, ...kept } = b.physical ?? {};
    const next: Physical = { ...(a.reset ? {} : change.madeOf ? kept : b.physical), ...change };
    if (!next.fixed) delete next.fixed;
    const { physical: _old, ...plain } = b;
    return Object.keys(next).length ? { ...plain, physical: next } : plain;
  };
  const next: Doc = { ...doc, bodies: doc.bodies.map((b) => (picked.has(b.id) ? apply(b) : b)) };
  const first = next.bodies.find((b) => b.id === bodies[0].id)!;
  const m = matterOf(first);
  return { doc: next, result: { ids: [...picked], madeOf: m.id, density: m.density, friction: m.friction, bounce: m.bounce, fixed: !!first.physical?.fixed } };
}

export interface JointArgs {
  id?: string;
  name?: string;
  kind?: JointKind;
  a?: string;
  b?: string | null;
  at?: { x?: number; y?: number; z?: number };
  axis?: 'x' | 'y' | 'z' | { x?: number; y?: number; z?: number };
  min?: number | null;
  max?: number | null;
  motor?: { speed?: number; strength?: number } | null;
  spring?: number | null;
  resist?: number | null;
  follows?: { joint?: string; ratio?: number } | null;
}

const KIND_NAMES: Record<JointKind, string> = { hinge: 'Hinge', slider: 'Slider', ball: 'Ball joint', fixed: 'Fixing' };

const wayOf = (axis: JointArgs['axis']): V3 => {
  if (axis === 'x') return [1, 0, 0];
  if (axis === 'y') return [0, 1, 0];
  if (axis === 'z') return [0, 0, 1];
  const v = axis && typeof axis === 'object' ? [axis.x ?? 0, axis.y ?? 0, axis.z ?? 0].map(Number) : [];
  const len = Math.hypot(...v);
  return v.length === 3 && Number.isFinite(len) && len > 1e-6 ? (v.map((n) => round(n / len, 1e6)) as V3) : fail('axis must be "x", "y", "z" or a direction {x, y, z}.');
};

/** One end of a joint: a shape, or the biggest shape of a group. */
function endOf(doc: Doc, id: unknown, what: string): string {
  const g = doc.groups.find((x) => x.id === id);
  if (!g) return need(doc, id).id;
  const members = doc.bodies.filter((b) => g.bodyIds.includes(b.id));
  if (!members.length) return fail(`${what}: the group is empty.`);
  const room = (b: Body3D) => {
    const [xs, ys] = [b.points.map((p) => p.x), b.points.map((p) => p.y)];
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * b.extrusionHeight;
  };
  return members.reduce((a, b) => (room(b) > room(a) ? b : a)).id;
}

/** Makes a joint, or changes one (with its id). What is not said is worked out: where the two meet, and which way it turns. */
export function setJoint(doc: Doc, ids: IdGen, a: JointArgs): OpResult<{ joint: ReturnType<typeof jointView>; note?: string }> {
  const all = doc.joints ?? [];
  const old = a.id === undefined ? undefined : all.find((j) => j.id === a.id) ?? fail(`No joint "${a.id}".`, `Joints: ${all.map((j) => `${j.id} (${j.name})`).join(', ') || 'none'}`);
  const kind = a.kind ?? old?.kind ?? 'hinge';
  if (!JOINT_KINDS.includes(kind)) return fail(`kind must be one of ${JOINT_KINDS.join(', ')}.`);
  if (!old && a.a === undefined) return fail('A new joint needs a: the shape that moves (and b: the shape it is held by, or null for the ground).');
  const from = a.a === undefined ? old!.a : endOf(doc, a.a, 'a');
  const to = a.b === undefined ? old?.b ?? null : a.b === null || (a.b as string) === 'ground' ? null : endOf(doc, a.b, 'b');
  if (from === to) return fail('A joint holds two different shapes together.');
  const body = need(doc, from);
  const moved = !old || old.a !== from || old.b !== to || old.kind !== kind;
  const spot = moved && (!old || a.a !== undefined || a.b !== undefined) ? spotFor(kind, body, to === null ? null : need(doc, to)) : null;
  if (!old && !spot) return fail(`"${body.name}" has nothing solid to hold.`);
  const start: V3 = spot?.at ?? old!.at;
  const at: V3 = a.at ? ([a.at.x ?? start[0], a.at.y ?? start[1], a.at.z ?? start[2]].map((v, k) => round(num(v, `at.${'xyz'[k]}`, -1e6, 1e6))) as V3) : (start.map((v) => round(v)) as V3);
  const axis = a.axis !== undefined ? wayOf(a.axis) : (spot?.axis ?? old!.axis);

  const next: Joint = { id: old?.id ?? ids('joint'), name: a.name?.trim() || old?.name || named(doc, kind), kind, a: from, b: to, at, axis, ref: stance(body) };
  // What the person or agent left out stays as it was, as long as it still means the same: degrees are not mm.
  const kept = old && old.kind === kind ? old : undefined;
  const turns = kind === 'hinge';
  const pick = <T,>(given: T | null | undefined, was: T | undefined): T | undefined => (given === null ? undefined : given === undefined ? was : given);
  const straight = kind === 'hinge' || kind === 'slider';
  const max = pick(a.max, kept?.max);
  const min = pick(a.min, kept?.min);
  if (kind === 'ball') {
    if (max !== undefined) next.max = num(max, 'max (how far it leans, degrees)', 0, 180);
  } else if (straight) {
    const far = turns ? 36000 : 1e5;
    if (min !== undefined) next.min = num(min, 'min', -far, 0);
    if (max !== undefined) next.max = num(max, 'max', 0, far);
    const motor = pick(a.motor, kept?.motor);
    if (motor) {
      next.motor = {
        speed: num(motor.speed ?? kept?.motor?.speed ?? (turns ? 30 : 20), 'motor.speed', turns ? -20000 : -10000, turns ? 20000 : 10000),
        strength: num(motor.strength ?? kept?.motor?.strength ?? (turns ? 0.5 : 20), 'motor.strength', 0.00001, 1e6),
      };
    }
    const spring = pick(a.spring, kept?.spring);
    if (spring) next.spring = num(spring, 'spring', 0, 1e6);
    const resist = pick(a.resist, kept?.resist);
    if (resist) next.resist = num(resist, 'resist', 0, 1e6);
    const follows = pick(a.follows, kept?.follows);
    if (follows) {
      const lead = all.find((j) => j.id === follows.joint && j.id !== next.id) ?? fail(`follows: no other joint "${String(follows.joint)}".`, `Joints: ${all.filter((j) => j.id !== next.id).map((j) => `${j.id} (${j.name})`).join(', ') || 'none'}`);
      if (lead.kind !== 'hinge' && lead.kind !== 'slider') return fail('Only a hinge or a slider can be followed.');
      for (let j: Joint | undefined = lead; j?.follows; j = all.find((x) => x.id === j!.follows!.joint)) if (j.follows.joint === next.id) return fail('Those two would follow each other round in a circle.');
      next.follows = { joint: lead.id, ratio: num(follows.ratio ?? -1, 'follows.ratio', -1000, 1000) };
    }
  } else if (kind === 'fixed' && [a.motor, a.spring, a.min, a.max].some((v) => v !== undefined && v !== null)) return fail('A fixed joint does not move, so it has no motor, spring or stops.');
  if (kind === 'ball' && (a.motor || a.follows)) return fail('A ball joint cannot be driven.', 'Use a hinge, or two hinges across each other.');

  const doc2: Doc = { ...doc, joints: old ? all.map((j) => (j.id === old.id ? next : j)) : [...all, next] };
  const plan = planOf(doc2);
  const why = plan.notes.find((n) => n.startsWith(`${next.name} `));
  return { doc: doc2, result: { joint: jointView(doc2, next), ...(why ? { note: why } : {}) } };
}

function named(doc: Doc, kind: JointKind): string {
  const base = KIND_NAMES[kind];
  const taken = new Set((doc.joints ?? []).map((j) => j.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export function removeJoint(doc: Doc, a: { id: string }): OpResult<{ removed: string }> {
  const all = doc.joints ?? [];
  const j = all.find((x) => x.id === a.id) ?? fail(`No joint "${String(a.id)}".`, `Joints: ${all.map((x) => `${x.id} (${x.name})`).join(', ') || 'none'}`);
  return { doc: { ...doc, joints: all.filter((x) => x !== j) }, result: { removed: j.name } };
}
