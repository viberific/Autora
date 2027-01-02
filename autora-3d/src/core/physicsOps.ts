/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SWATCHES, type Body3D, type Joint, type JointKind, type NamedFrame, type Physical } from '../types';
import { finishOfMatter } from '../utils/made';
import { JOINT_KINDS, stance } from '../physics/joints';
import { MATTER, matterNamed, matterOf } from '../physics/matter';
import { COOLING } from '../physics/warm';
import { planOf, spotFor } from '../physics/plan';
import { BEARING_KINDS } from '../physics/bearing';
import { aeroOf } from '../physics/aero';
import { softOf } from '../physics/soft';
import { solidOf } from '../physics/solid';
import { drumsOf } from '../physics/tyre';
import { amount, figure } from '../project/quantity';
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
      madeOf: [...new Set(p.bodies.map((b) => matterOf(b).id))].join(', '),
      kg: Number(p.mass.toPrecision(3)),
      balance: point(p.centre),
      ...(p.fixed ? {} : (() => { const a = aeroOf(p); return a ? { wing: a.wing, area: Number((a.area / 100).toPrecision(3)), span: Number(a.span.toPrecision(3)), cl: a.clMax, cd: a.cd0, aeroFrom: a.from } : {}; })()),
      ...(p.fixed ? { fixed: true } : {}),
    })),
    joints: (doc.joints ?? []).map((j) => jointView(doc, j)),
    ...(plan.stuck.length ? { takenAsOnePiece: plan.stuck.map((s) => `${s.a} and ${s.b} overlap`) } : {}),
    ...(plan.notes.length ? { notes: plan.notes } : {}),
    materials: `${MATTER.map((m) => m.id).join(', ')}. Everything known of one: design_calculate what "material".`,
  };
}

export interface PhysicsArgs extends Omit<Physical, 'madeOf' | 'pressure' | 'heat' | 'heldC'> {
  heat?: number | null;
  heldC?: number | null;
  /** A tyre's: bar, or with its unit ("80 psi"); 0 takes the air out of it. */
  pressure?: number | string;
  ids: string[];
  madeOf?: string;
  reset?: boolean;
}

export function setPhysics(doc: Doc, a: PhysicsArgs): OpResult<{ ids: string[]; madeOf: string; density: number; friction: number; bounce: number; fixed: boolean; soft?: boolean; pressure?: string; wing?: boolean; area?: number; cl?: number; cd?: number }> {
  if (!Array.isArray(a.ids) || !a.ids.length) return fail('ids must be a non-empty list of shape ids.');
  const members = a.ids.flatMap((id) => doc.groups.find((g) => g.id === id)?.bodyIds ?? [id]);
  const bodies = [...new Set(members)].map((id) => editable(doc, id));
  const change: Physical = {};
  if (a.madeOf !== undefined) change.madeOf = matterNamed(String(a.madeOf))?.id ?? fail(`No material "${a.madeOf}".`, `Materials: ${MATTER.map((m) => m.id).join(', ')}`);
  if (a.density !== undefined) change.density = num(a.density, 'density (kg/m³)', 1, 25000);
  if (a.friction !== undefined) change.friction = num(a.friction, 'friction', 0, 1.5);
  if (a.bounce !== undefined) change.bounce = num(a.bounce, 'bounce', 0, 0.95);
  if (a.pressure !== undefined) {
    let bar: number;
    try { bar = amount(a.pressure, 'bar', 'pressure'); } catch (e) { return fail(e instanceof Error ? e.message : String(e), 'Such as "80 psi" or "5.5 bar".'); }
    change.pressure = num(bar, 'pressure (bar)', 0, 25);
    for (const b of bodies) { const s = solidOf(b); if (!s || !drumsOf(s.soup, s.box.min, s.box.max)) return fail(`${b.name} is not a round tyre, so it takes no pressure.`, 'Give it to the tyre alone: one round shape lined up with x, y or z. For a tank or a pipe, see design_calculate pressure_wall.'); }
  }
  if (a.heat) change.heat = num(a.heat, 'heat (W)', -1e6, 1e7);
  if (typeof a.heldC === 'number') change.heldC = num(a.heldC, 'heldC (°C)', -270, 4000);
  if (a.cooling !== undefined) change.cooling = a.cooling in COOLING ? a.cooling : fail(`cooling must be one of ${Object.keys(COOLING).join(', ')}.`);
  const cleared = (a.heat !== undefined && !a.heat) || a.heldC === null;
  if (a.fixed !== undefined) change.fixed = a.fixed === true;
  if (a.soft !== undefined) {
    change.soft = a.soft === true;
    if (change.soft) for (const b of bodies) { const solid = solidOf(b); const form = solid && softOf(b, solid); if (typeof form === 'string') return fail(form, 'Cloth is one flat thin sheet; a rope, a cable or a strap is one shape with two ends (the maker pipe draws one along any line).'); }
  }
  if (a.wing !== undefined) change.wing = a.wing === true;
  if (a.area !== undefined) change.area = num(a.area, 'area (cm²)', 0.001, 1e7);
  if (a.cl !== undefined) change.cl = num(a.cl, 'cl (most lift coefficient)', 0, 3);
  if (a.cl0 !== undefined) change.cl0 = num(a.cl0, 'cl0 (lift coefficient at zero angle)', -1, 1);
  if (a.cd !== undefined) change.cd = num(a.cd, 'cd (drag coefficient)', 0, 5);
  if (!a.reset && !cleared && !Object.keys(change).length) return fail('Say what to change: madeOf, density, friction, bounce, pressure, heat, heldC, cooling, fixed, soft, wing, area, cl, cl0 or cd.');
  const picked = new Set(bodies.map((b) => b.id));
  const apply = (b: Body3D): Body3D => {
    // A new material brings its own figures; the ones set by hand belonged to the old one.
    const { density: _d, friction: _f, bounce: _b, cl: _cl, cl0: _cl0, cd: _cd, ...kept } = b.physical ?? {};
    const next: Physical = { ...(a.reset ? {} : change.madeOf ? kept : b.physical), ...change };
    if (a.heat !== undefined && !a.heat) delete next.heat;
    if (a.heldC === null) delete next.heldC;
    if (next.cooling === 'still') delete next.cooling;
    if (!next.fixed) delete next.fixed;
    if (!next.soft) delete next.soft;
    if (!next.pressure) delete next.pressure;
    if (next.wing === undefined) delete next.wing;
    const { physical: _old, ...plain } = b;
    // Said to be of a material, it looks like it too, unless a finish was chosen for it. A colour nobody picked goes with it.
    if (change.madeOf && (plain.materialType === 'matte' || plain.materialType === 'made')) {
      const given = SWATCHES.some((s) => s.value === plain.color) || (plain.materialType === 'made' && plain.color === finishOfMatter(b.physical?.madeOf).color);
      Object.assign(plain, { materialType: 'made', ...(given && !plain.mesh?.colors ? { color: finishOfMatter(change.madeOf).color } : {}) });
    }
    return Object.keys(next).length ? { ...plain, physical: next } : plain;
  };
  const next: Doc = { ...doc, bodies: doc.bodies.map((b) => (picked.has(b.id) ? apply(b) : b)) };
  const first = next.bodies.find((b) => b.id === bodies[0].id)!;
  const m = matterOf(first);
  return { doc: next, result: { ids: [...picked], madeOf: m.id, density: m.density, friction: m.friction, bounce: m.bounce, fixed: !!first.physical?.fixed, ...(first.physical?.soft ? { soft: true } : {}), ...(first.physical?.pressure ? { pressure: `${figure(first.physical.pressure)} bar (${Math.round(first.physical.pressure * 14.5038)} psi)` } : {}), ...(first.physical?.wing !== undefined ? { wing: first.physical.wing } : {}), ...(first.physical?.area !== undefined ? { area: first.physical.area } : {}), ...(first.physical?.cl !== undefined ? { cl: first.physical.cl } : {}), ...(first.physical?.cl0 !== undefined ? { cl0: first.physical.cl0 } : {}), ...(first.physical?.cd !== undefined ? { cd: first.physical.cd } : {}) } };
}

export interface JointArgs {
  id?: string;
  name?: string;
  kind?: JointKind | 'revolute' | 'prismatic';
  a?: string;
  b?: string | null;
  /** A point, or the name of a frame (frame_set): its origin is the point and its z the axis. */
  at?: { x?: number; y?: number; z?: number } | string;
  axis?: 'x' | 'y' | 'z' | { x?: number; y?: number; z?: number };
  min?: number | null;
  max?: number | null;
  motor?: { speed?: number; strength?: number } | null;
  spring?: number | null;
  resist?: number | null;
  /** What it runs on; across: its pin or shaft, mm. */
  bearing?: { kind?: string; across?: number } | null;
  follows?: { joint?: string; ratio?: number } | null;
  /** Closes a loop of joints: held by a constraint rather than hung in the tree. */
  close?: boolean | null;
  /** What it reads as drawn (degrees or mm): min, max and rest are then in the same numbers. */
  start?: number | null;
  /** Where a spring pulls it back to (in its reading). */
  rest?: number | null;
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
  const kind: JointKind = a.kind === 'revolute' ? 'hinge' : a.kind === 'prismatic' ? 'slider' : a.kind ?? old?.kind ?? 'hinge';
  if (!JOINT_KINDS.includes(kind)) return fail(`kind must be one of ${JOINT_KINDS.join(', ')}.`);
  if (!old && a.a === undefined) return fail('A new joint needs a: the shape that moves (and b: the shape it is held by, or null for the ground).');
  const from = a.a === undefined ? old!.a : endOf(doc, a.a, 'a');
  const to = a.b === undefined ? old?.b ?? null : a.b === null || (a.b as string) === 'ground' ? null : endOf(doc, a.b, 'b');
  if (from === to) return fail('A joint holds two different shapes together.');
  const body = need(doc, from);
  const moved = !old || old.a !== from || old.b !== to || old.kind !== kind;
  const spot = moved && (!old || a.a !== undefined || a.b !== undefined) ? spotFor(kind, body, to === null ? null : need(doc, to)) : null;
  if (!old && !spot) return fail(`"${body.name}" has nothing solid to hold.`);
  const frame = typeof a.at === 'string' ? frameByName(doc, a.at) : null;
  const begin: V3 = spot?.at ?? old!.at;
  const place = typeof a.at === 'object' && a.at ? a.at : null;
  const at: V3 = frame ? (frame.origin.map((v) => round(v)) as V3) : place ? ([place.x ?? begin[0], place.y ?? begin[1], place.z ?? begin[2]].map((v, k) => round(num(v, `at.${'xyz'[k]}`, -1e6, 1e6))) as V3) : (begin.map((v) => round(v)) as V3);
  const axis = a.axis !== undefined ? wayOf(a.axis) : frame ? frame.z : (spot?.axis ?? old!.axis);

  const next: Joint = { id: old?.id ?? ids('joint'), name: a.name?.trim() || old?.name || named(doc, kind), kind, a: from, b: to, at, axis, ref: stance(body) };
  // What the person or agent left out stays as it was, as long as it still means the same: degrees are not mm.
  const kept = old && old.kind === kind ? old : undefined;
  const turns = kind === 'hinge';
  const pick = <T,>(given: T | null | undefined, was: T | undefined): T | undefined => (given === null ? undefined : given === undefined ? was : given);
  const straight = kind === 'hinge' || kind === 'slider';
  // Limits and a spring's rest are said in what the joint reads; it is stored from where it is drawn.
  const start = pick(a.start, kept?.start);
  if (start !== undefined) {
    if (kind === 'ball' || kind === 'fixed') return fail('start is for a hinge or a slider: what it reads as drawn.');
    next.start = num(start, 'start', -36000, 36000);
  }
  const s0 = next.start ?? 0;
  const given = (v: number | null | undefined) => (v === undefined || v === null ? v : num(v, 'min/max', -1e6, 1e6) - s0);
  const max = pick(a.max === undefined ? undefined : given(a.max), kept?.max);
  const min = pick(a.min === undefined ? undefined : given(a.min), kept?.min);
  // Only when a joint says what it reads as drawn can a limit be outside the old sign rule: without one, min/max are checked below as they always were.
  if (next.start !== undefined && kind !== 'ball' && kind !== 'fixed' && ((min !== undefined && min > 1e-9) || (max !== undefined && max < -1e-9))) return fail(`It is drawn at ${s0}, outside its limits${min !== undefined ? ` from ${round(min + s0)}` : ''}${max !== undefined ? ` to ${round(max + s0)}` : ''}.`, 'Draw it inside its limits, or say what it reads as drawn with start.');
  const close = pick(a.close, kept?.close);
  if (close) next.close = true;
  const rest = pick(a.rest, kept?.rest);
  if (rest !== undefined) {
    if (kind === 'ball' || kind === 'fixed') return fail('rest is for a hinge or a slider with a spring.');
    next.rest = num(rest, 'rest', -36000, 36000);
  }
  if (kind === 'ball') {
    if (max !== undefined) next.max = num(max, 'max (how far it leans, degrees)', 0, 180);
  } else if (straight) {
    const far = turns ? 36000 : 1e5;
    if (min !== undefined) next.min = round(num(min, 'min', -far, 0));
    if (max !== undefined) next.max = round(num(max, 'max', 0, far));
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
    const bearing = pick(a.bearing, kept?.bearing);
    if (bearing) {
      const runsOn = bearing.kind ?? kept?.bearing?.kind ?? 'greased';
      const box = solidOf(body)?.box;
      // Nobody said how wide its pin is: a tenth of what turns on it.
      const guess = box ? Math.max(...box.max.map((v, k) => v - box.min[k])) / 10 : 10;
      next.bearing = {
        kind: BEARING_KINDS.find((k) => k === runsOn) ?? fail(`bearing.kind must be one of ${BEARING_KINDS.join(', ')}.`),
        across: num(bearing.across ?? kept?.bearing?.across ?? Math.max(0.1, Number(guess.toPrecision(2))), 'bearing.across (mm across its pin)', 0.05, 10000),
      };
    }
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

/** A named frame, by its name ("frame.steer") or id. */
export function frameByName(doc: Doc, name: string): NamedFrame {
  const all = doc.frames ?? [];
  return all.find((f) => f.name === name || f.id === name) ?? fail(`No frame "${name}".`, `Frames: ${all.map((f) => f.name).join(', ') || 'none (frame_set makes one)'}`);
}

export interface FrameArgs {
  name: string;
  on?: string | null;
  origin: { x?: number; y?: number; z?: number };
  z?: 'x' | 'y' | 'z' | { x?: number; y?: number; z?: number };
  x?: 'x' | 'y' | 'z' | { x?: number; y?: number; z?: number };
}

/** Names a place and a direction on a shape (`place(origin, z, x)`). It goes along when the shape is moved, turned or resized. */
export function setFrame(doc: Doc, ids: IdGen, a: FrameArgs): OpResult<{ frame: NamedFrame }> {
  const name = String(a.name ?? '').trim();
  if (!name) return fail('A frame needs a name ("frame.steer").');
  const on = a.on === undefined || a.on === null || a.on === 'world' ? null : endOf(doc, a.on, 'on');
  const o = a.origin ?? fail('origin {x, y, z} is needed, mm.');
  const origin = [o.x ?? 0, o.y ?? 0, o.z ?? 0].map((v, k) => round(num(v, `origin.${'xyz'[k]}`, -1e6, 1e6))) as V3;
  const z = a.z === undefined ? ([0, 0, 1] as V3) : wayOf(a.z);
  let x = a.x === undefined ? (Math.abs(z[0]) > 0.9 ? ([0, 1, 0] as V3) : ([1, 0, 0] as V3)) : wayOf(a.x);
  // x is kept square to z.
  const d = x[0] * z[0] + x[1] * z[1] + x[2] * z[2];
  const sq = x.map((v, k) => v - d * z[k]);
  const len = Math.hypot(...sq);
  if (len < 1e-6) return fail('x must not point along z.');
  x = sq.map((v) => round(v / len, 1e6)) as V3;
  const all = doc.frames ?? [];
  const old = all.find((f) => f.name === name);
  const frame: NamedFrame = { id: old?.id ?? ids('frame'), name, on, origin, z, x, ...(on ? { ref: stance(need(doc, on)) } : {}) };
  return { doc: { ...doc, frames: old ? all.map((f) => (f === old ? frame : f)) : [...all, frame] }, result: { frame } };
}

export function removeFrame(doc: Doc, a: { name: string }): OpResult<{ removed: string }> {
  const f = frameByName(doc, String(a.name));
  return { doc: { ...doc, frames: (doc.frames ?? []).filter((x) => x !== f) }, result: { removed: f.name } };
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
