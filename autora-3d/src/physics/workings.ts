/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import type { Doc, IdGen } from '../core/doc';
import { setJoint } from '../core/physicsOps';
import { aboutOf } from './about';
import { list, planOf, type Plan } from './plan';
import { personFor, riderOf } from './person';
import { axleOf, solidOf, type Solid, type V3 } from './solid';
import { useOf } from './use';
import { World, initPhysics } from './world';

/**
 * Whether what was built works, as far as can be known from the thing itself: what ought to turn is not stuck to what carries it, what
 * ought to stay on is held by something, a vehicle is not bolted to the ground, and nothing that should be there between two parts is
 * left out. `faultsOf` reads the model as it is drawn, at once; `checkWorks` then moves every joint and puts somebody on it.
 */
export interface Fault {
  text: string;
  fix: string;
  /** Puts it right, where there is only one way it can be meant. */
  repair?: (doc: Doc, ids: IdGen) => Doc;
}

const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.\d]+/g, ' ').toLowerCase().trim();
const WHEELS = /\b(wheel|tyre|tire|caster|castor|roller)s?\b/;
/** What is called after a wheel and is none. */
const NO_WHEEL = /\b(arch|well|nut|bolt|cover|guard|steering|hand|house|barrow|chair|base|cap|axle|stop|chock|holder|mount|truck|bearing|spoke|rim|hub|fork|frame|bracket|water|screw|pin)(es|s)?\b/;
const TURNS = /\b(propeller|prop|rotor|fan|turntable|pulley|gear|cog|flywheel|crank|door|lid|hatch|gate|lever|oar|paddle ?wheel)s?\b/;
const SLIDES = /\b(drawer|piston|plunger)s?\b/;
const NO_MOVER = /\b(landing|box|case|housing|frame|handle|knob|hinge|pin|shaft|mount|bracket|guard|cover|ring|head|seal|panel|sill|post|stop|hub|arm|rail|rod|slot|hole|mat|bell|base|stand|shelf|plate)(es|s)?\b/;

const bulk = (s: Solid) => s.box.max.reduce((v, x, k) => v * Math.max(0.01, x - s.box.min[k]), 1);
const gap = (a: Solid, b: Solid) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, Math.max(a.box.min[k], b.box.min[k]) - Math.min(a.box.max[k], b.box.max[k]))));

interface Wheel { body: Body3D; solid: Solid; at: V3; axis: V3; radius: number; half: number }

/** The wheels of it: what is called one and is round, and round things lying on their side on the ground, two alike or more, with something on them. */
function wheelsOf(bodies: { body: Body3D; solid: Solid }[], floor: number): Wheel[] {
  const round = bodies.flatMap(({ body, solid }): Wheel[] => {
    const pin = axleOf(body);
    if (pin) return Math.abs(pin.axis[2]) < 0.3 ? [{ body, solid, ...pin }] : [];
    // A surface that is as wide as it is high, and thinner the third way.
    const size = solid.box.max.map((v, k) => v - solid.box.min[k]);
    const k = size[0] <= size[1] ? 0 : 1;
    const across = size[1 - k];
    return body.mesh && WHEELS.test(words(body.name)) && Math.abs(across - size[2]) < across * 0.08 && size[k] < across * 0.9 ? [{ body, solid, at: solid.box.max.map((v, i) => (v + solid.box.min[i]) / 2) as V3, axis: k ? [0, 1, 0] : [1, 0, 0], radius: across / 2, half: size[k] / 2 }] : [];
  });
  const rests = (w: Wheel) => w.solid.box.min[2] < floor + w.radius * 0.1;
  const high = Math.max(...bodies.map(({ solid }) => solid.box.max[2]));
  const found = round.filter((w) => {
    const name = words(w.body.name);
    if (NO_WHEEL.test(name)) return false;
    if (WHEELS.test(name)) return true;
    return rests(w) && w.half < w.radius && high > floor + w.radius * 2.05 && round.some((o) => o !== w && rests(o) && Math.abs(o.radius - w.radius) < w.radius * 0.02 && Math.abs(o.half - w.half) < w.half * 0.02);
  });
  // A tyre and the wheel in it are one: the outermost counts.
  return found.filter((w) => !found.some((o) => o !== w && o.radius > w.radius * 1.001 && sits(w, o)));
}

/** Whether one round thing sits in or on another's axle, within its width. */
function sits(a: { at: V3; axis: V3; radius: number; half: number }, wheel: Wheel): boolean {
  const axis = new THREE.Vector3(...wheel.axis);
  const d = new THREE.Vector3(...a.at).sub(new THREE.Vector3(...wheel.at));
  const along = d.dot(axis);
  return Math.abs(axis.dot(new THREE.Vector3(...a.axis))) > 0.98 && d.addScaledVector(axis, -along).length() < wheel.radius * 0.08 && Math.abs(along) + a.half < wheel.half * 1.6 && a.radius <= wheel.radius * 1.05;
}

export function faultsOf(doc: Doc, plan: Plan = planOf(doc)): Fault[] {
  const out: Fault[] = [];
  const bodies = plan.parts.flatMap((p) => p.bodies).flatMap((body) => { const solid = solidOf(body); return solid ? [{ body, solid }] : []; });
  if (bodies.length < 2) return out;
  const floor = Math.min(0, ...plan.parts.map((p) => p.box.min[2]));
  const wheels = wheelsOf(bodies, floor);
  const partOf = (b: Body3D) => plan.partOf.get(b.id) ?? -1;
  const on = (part: number) => plan.joints.filter((j) => j.a === part || j.b === part);
  const ofWheel = (b: Body3D) => wheels.find((w) => w.body.id === b.id || (() => { const pin = axleOf(b); return !!pin && sits(pin, w); })());
  /** What carries a part: the nearest thing that is no wheel, the biggest of those that are as near. */
  const carrier = (of: Solid, mine: (b: Body3D) => boolean) => bodies
    .filter((x) => !mine(x.body) && !ofWheel(x.body))
    .map((x) => ({ ...x, far: gap(of, x.solid) }))
    .sort((a, b) => (Math.abs(a.far - b.far) > 0.5 ? a.far - b.far : bulk(b.solid) - bulk(a.solid)))[0];

  const stuck: Wheel[] = [];
  const loose: Wheel[] = [];
  for (const w of wheels) {
    const part = partOf(w.body);
    if (part < 0) continue;
    const mine = plan.parts[part];
    const own = on(part);
    const turns = own.filter((j) => j.joint.kind === 'hinge' || j.joint.kind === 'ball');
    if (!turns.length) {
      if (own.length) out.push({ text: `${w.body.name} is on a joint that does not let it turn.`, fix: `joint_set id "${own[0].joint.id}", kind "hinge".` });
      else if (mine.bodies.some((b) => !ofWheel(b))) stuck.push(w);
      else loose.push(w);
      continue;
    }
    const axis = new THREE.Vector3(...w.axis);
    const good = turns.some(({ joint: j }) => {
      const d = new THREE.Vector3(...j.at).sub(new THREE.Vector3(...w.at));
      return j.kind === 'ball' || (Math.abs(axis.dot(new THREE.Vector3(...j.axis).normalize())) > 0.97 && d.addScaledVector(axis, -d.dot(axis)).length() < w.radius * 0.06);
    });
    if (!good) out.push({ text: `${w.body.name} does not turn about its own middle: ${turns[0].joint.name} is beside its axle or points another way.`, fix: `joint_set id "${turns[0].joint.id}" with at {x: ${Math.round(w.at[0])}, y: ${Math.round(w.at[1])}, z: ${Math.round(w.at[2])}} and axis {x: ${w.axis[0].toFixed(2)}, y: ${w.axis[1].toFixed(2)}, z: ${w.axis[2].toFixed(2)}}.`,
      repair: turns.length === 1 ? (d, ids) => setJoint(d, ids, { id: turns[0].joint.id, at: { x: w.at[0], y: w.at[1], z: w.at[2] }, axis: { x: w.axis[0], y: w.axis[1], z: w.axis[2] } }).doc : undefined });
  }
  for (const [some, how] of [[stuck, 'stuck to what carries'], [loose, 'held by nothing, so they fall off']] as const) {
    if (!some.length) continue;
    const names = list([...new Set(some.map((w) => w.body.name))]);
    const first = some[0];
    const c = carrier(first.solid, (b) => b.id === first.body.id);
    out.push({
      text: how.startsWith('stuck') ? `${names}: welded to the rest of it, so ${some.length > 1 ? 'they cannot' : 'it cannot'} turn.` : `${names}: ${some.length > 1 ? how : 'held by nothing, so it falls off'}.`,
      fix: `A hinge for each, about its own axle: joint_set kind "hinge", a "${first.body.id}", b ${c ? `"${c.body.id}"` : 'the part that carries it'}.`,
      repair: (d, ids) => some.reduce((was, w) => {
        const b = carrier(w.solid, (x) => x.id === w.body.id);
        if (!b) return was;
        let next = setJoint(was, ids, { name: `${w.body.name} axle`, kind: 'hinge', a: w.body.id, b: b.body.id, at: { x: w.at[0], y: w.at[1], z: w.at[2] }, axis: { x: w.axis[0], y: w.axis[1], z: w.axis[2] } }).doc;
        // What is on the same axle within it (a rim, a hub, a cap) turns with it.
        for (const { body: x } of bodies) { const pin = axleOf(x); if (x.id !== w.body.id && pin && sits(pin, w) && !next.groups.some((g) => g.bodyIds.length <= 8 && g.bodyIds.includes(x.id) && g.bodyIds.includes(w.body.id))) next = setJoint(next, ids, { name: `${x.name} on ${w.body.name}`, kind: 'fixed', a: x.id, b: w.body.id }).doc; }
        return next;
      }, d),
    });
  }

  if (wheels.length) {
    // Nothing joins them: an axle, a truck or a fork was left out.
    const bare = wheels.filter((w) => { const c = carrier(w.solid, (b) => b.id === w.body.id); return c && c.far > Math.max(4, w.radius * 0.25); });
    if (bare.length) out.push({ text: `${list([...new Set(bare.map((w) => w.body.name))])}: nothing reaches from ${bare.length > 1 ? 'them' : 'it'} to the rest. An axle, a truck or a fork is missing.`, fix: 'Draw what carries it, through its middle.' });
    const down = wheels.filter((w) => w.solid.box.min[2] < floor + w.radius * 0.1);
    const bolted = plan.parts.filter((p) => p.fixed && down.some((w) => p.bodies.includes(w.body) || on(partOf(w.body)).some((j) => plan.parts[j.a] === p || (j.b >= 0 && plan.parts[j.b] === p))));
    if (bolted.length) out.push({
      text: `${list(bolted.map((p) => p.name))} is bolted to the ground, and it is on wheels: it cannot go anywhere.`, fix: `physics_set ids [${bolted.flatMap((p) => p.bodies.filter((b) => b.physical?.fixed).map((b) => `"${b.id}"`)).join(', ')}], fixed false.`,
      repair: (d) => ({ ...d, bodies: d.bodies.map((b) => { if (!b.physical?.fixed || !bolted.some((p) => p.bodies.some((x) => x.id === b.id))) return b; const { fixed: _, ...rest } = b.physical; return { ...b, physical: rest }; }) }),
    });
    const drags = down.length ? plan.parts.filter((p) => !p.fixed && p.box.min[2] < floor + 0.5 && !p.bodies.some((b) => ofWheel(b)) && p.bodies.some((b) => { const s = solidOf(b); return !!s && Math.max(s.box.max[0] - s.box.min[0], s.box.max[1] - s.box.min[1]) > down[0].radius * 3; })) : [];
    if (drags.length) out.push({ text: `${list(drags.map((p) => p.name))} lies on the ground beside the wheels, so it drags.`, fix: 'Raise it clear of the ground.' });
    const up = wheels.filter((w) => !down.includes(w) && down.length && w.radius > down[0].radius * 0.7 && w.solid.box.min[2] < floor + w.radius && !/\bspare\b/.test(words(w.body.name)));
    if (up.length) out.push({ text: `${list(up.map((w) => w.body.name))} ${up.length > 1 ? 'do' : 'does'} not reach the ground the others stand on.`, fix: 'Put every wheel at the same height.' });
  }

  for (const [pattern, kind] of [[TURNS, 'hinge'], [SLIDES, 'slider']] as const) for (const { body, solid } of bodies) {
    const name = words(body.name);
    if (!pattern.test(name) || NO_MOVER.test(name) || ofWheel(body)) continue;
    const part = partOf(body);
    // Another shape of the same thing, or one that turns with what it is on, is moved already.
    if (part < 0 || on(part).some((j) => j.joint.kind !== 'fixed')) continue;
    if (bodies.some((x) => x.body.id !== body.id && words(x.body.name) === name && out.some((f) => f.text.startsWith(`${x.body.name} `)))) continue;
    const c = carrier(solid, (b) => b.id === body.id);
    const welded = plan.parts[part].bodies.length > 1;
    out.push({ text: `${body.name} ${welded ? 'is welded to the rest of it' : plan.parts[part].fixed ? 'is bolted in place' : 'is held by nothing'}, so it cannot ${kind === 'hinge' ? 'turn' : 'slide'} as one does.`, fix: `joint_set kind "${kind}", a "${body.id}", b ${c ? `"${c.body.id}"` : 'what it is on'}, with its at and axis where it ${kind === 'hinge' ? 'turns' : 'runs'}${/\b(door|lid|hatch|gate|lever)\b/.test(name) ? ', and min and max' : ''}.` });
  }

  for (const note of plan.notes) if (/does nothing|cannot move/.test(note)) out.push({ text: note, fix: 'Name the two shapes that move apart, and see that neither is bolted down or joined to the other some other way.' });
  // In the air, with nothing under it and nothing holding it: it drops as soon as it is let go of.
  const hanging = plan.parts.filter((p, i) => !p.fixed && !on(i).length && p.box.min[2] > floor + 1 && !loose.some((w) => p.bodies.includes(w.body))
    && !plan.parts.some((q, k) => k !== i && q.box.max[2] > p.box.min[2] - 1 && q.box.min[2] < p.box.min[2] && q.box.min[0] < p.box.max[0] && q.box.max[0] > p.box.min[0] && q.box.min[1] < p.box.max[1] && q.box.max[1] > p.box.min[1]));
  if (hanging.length && !out.some((f) => hanging.some((p) => f.text.startsWith(p.name)))) out.push({ text: `${list(hanging.slice(0, 6).map((p) => p.name))}${hanging.length > 6 ? ` and ${hanging.length - 6} more` : ''}: in the air with nothing holding ${hanging.length > 1 ? 'them' : 'it'}.`, fix: 'Draw what it is fastened to, touching it, and group them (one piece) or give it a joint. What floats on purpose: physics_set fixed true.' });
  return out;
}

/** The faults in a line each, for whoever built it. */
export const faultLines = (faults: Fault[]) => faults.slice(0, 12).map((f) => `${f.text} ${f.fix}`);

/** Every fault with one answer put right, in turn: each repair can show the next. */
export function mended(doc: Doc, ids: IdGen): { doc: Doc; mended: string[] } {
  const did: string[] = [];
  for (let n = 0; n < 6; n++) {
    const next = faultsOf(doc).find((f) => f.repair && !did.includes(f.text));
    if (!next) break;
    doc = next.repair!(doc, ids);
    did.push(next.text);
  }
  return { doc, mended: did };
}

/** The most joints that are each moved to see whether they can. */
const JOINTS = 24;

/** Lets it work: every joint is moved both ways, and somebody uses it. */
export async function checkWorks(doc: Doc) {
  const plan = planOf(doc);
  if (!plan.parts.length) return { works: false, wrong: ['There is nothing there yet.'] };
  const wrong = faultLines(faultsOf(doc, plan));
  const right: string[] = [];
  await initPhysics();
  const free = plan.joints.filter(({ joint: j }) => !j.close && !j.follows && (j.kind === 'hinge' || j.kind === 'slider'));
  if (free.length) {
    const jammed: string[] = [];
    for (const { joint: j, a } of free.slice(0, JOINTS)) {
      const world = new World(plan, { gravity: 0, motors: false });
      const size = Math.max(...plan.parts[a].box.max.map((v, k) => v - plan.parts[a].box.min[k]));
      const quick = j.kind === 'hinge' ? 90 : size * 0.5;
      let far = 0;
      let need = quick * 0.25 * 0.3;
      for (const way of [1, -1]) {
        const room = way > 0 ? j.max ?? Infinity : -(j.min ?? -Infinity);
        if (room <= 1e-6) continue;
        need = Math.min(need, room * 0.5);
        const from = world.joint(j.id) ?? 0;
        world.spin(j.id, quick * way);
        world.advance(0.25);
        far = Math.max(far, Math.abs((world.joint(j.id) ?? 0) - from));
        if (far >= need || world.broke) break;
      }
      if (world.broke || far < need) jammed.push(j.name);
      world.dispose();
    }
    if (jammed.length) wrong.push(`${list(jammed)}: jammed. Turned by hand ${jammed.length > 1 ? 'they do' : 'it does'} not move. Something is drawn into what moves, or its axis is wrong: look at what is round it and give it room.`);
    else right.push(`${free.length > 1 ? `All ${Math.min(JOINTS, free.length)} joints move` : `${free[0].joint.name} moves`} freely.`);
  }
  const about = aboutOf(plan, doc.groups);
  const who = personFor(plan, null, 'adult', () => null, about);
  const uses = useOf(plan, about, who);
  if (uses && about.body >= 0) {
    const rider = riderOf(who);
    const world = new World(plan, { riders: rider ? [rider] : [], ...(about.floats ? { water: about.floats } : {}) });
    world.before = (dt) => uses.step(world, dt);
    if (uses.level) world.setUpright(about.body);
    const turned = new Map(plan.joints.map(({ joint: j }) => [j.id, world.joint(j.id) ?? 0]));
    const most = new Map<string, number>();
    for (let t = 0; t < 4 && !world.broke; t += 0.1) { world.advance(0.1); for (const [id, was] of turned) most.set(id, Math.max(most.get(id) ?? 0, Math.abs((world.joint(id) ?? 0) - was))); }
    const went = Math.hypot(...world.pose(about.body).at.slice(0, 2).map((v, k) => v - plan.parts[about.body].centre[k]));
    const goes = about.wheels.length > 0 || !!about.floats;
    const moved = Math.max(0, ...most.values());
    if (world.broke) wrong.push('Used for a moment it flies apart: two parts are forced into the same place.');
    else if (goes && went < about.size * 0.15) wrong.push(`${uses.says} It hardly goes: ${Math.round(went)} mm in 4 seconds. Something drags, jams, or is not joined to what drives it.`);
    else if (!goes && moved < 3) wrong.push(`${uses.says} Nothing moves.`);
    else right.push(`${uses.says}${goes ? ` It goes ${went >= 1000 ? `${(went / 1000).toFixed(1)} m` : `${Math.round(went)} mm`} in 4 seconds.` : ''}`);
    world.dispose();
  } else if (about.wheels.length) right.push('Nobody can get on it or behind it as it is: push it in physics_try to see it roll.');
  return { works: !wrong.length, ...(wrong.length ? { wrong } : {}), ...(right.length ? { right } : {}) };
}
