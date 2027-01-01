/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { About } from './about';
import type { Plan } from './plan';
import { GRIP, BACK, LIMB, frameAlong, type Frames } from './body';
import { solidOf } from './solid';

/**
 * Somebody using the model, to see whether it fits them: where they sit or stand, what their hands and feet go to, and how far short they
 * come. Everything here is in the scene (y up, mm), as the model is drawn; `poseOf` puts them where its parts have got to.
 * Measures are of an average adult, 1750 mm tall.
 */
export interface Anchor { part: number; at: THREE.Vector3; name: string; /** The ankle is this far over it, mm, however it tips. */ over?: number; /** What a hand closes round is about this thick: its radius, mm. */ thick?: number }
export interface Person {
  posture: 'sits' | 'stands';
  /** Of a grown-up at full size: a child is smaller, and so is everybody on a scale model. */
  scale: number;
  /** The model is a small copy of the real thing, and they are drawn to it. */
  copy: boolean;
  seat: Anchor;
  facing: THREE.Vector3;
  /** Standing: how high their hips are over what they stand on, mm of a grown-up. */
  hip?: number;
  /** Left, right. Null: resting on a knee, or by their side. */
  hands: [Anchor | null, Anchor | null];
  feet: [Anchor, Anchor];
  /** Which way what they are on goes, where that is not the way they face (a skater stands across the board). */
  along?: THREE.Vector3;
  /** How high the ground under it all is, in the scene. */
  floor?: number;
  /** They walk behind it with their hands on it: none of their weight is on it. */
  pushes?: boolean;
  /** What they are doing just now (physics/use.ts): ankles and hands that are somewhere else, in the scene as it is now, how far their hips are down, mm, and how far they are turned towards where they go, radians. */
  act?: { feet?: (THREE.Vector3 | null)[]; hands?: (THREE.Vector3 | null)[]; sink?: number; turn?: number };
}
/** Their weight on it, or null when they stand beside it or behind it. */
export const riderOf = (p: Person) => (p.seat.part >= 0 && !p.pushes ? weightOn(p) : null);
/** What they weigh, kg, and where the middle of them is as they sit or stand (mm in the model, as drawn). */
export const weightOn = (p: Person): { part: number; at: [number, number, number]; kg: number } => ({ part: p.seat.part, at: [p.seat.at.x, -p.seat.at.z, p.seat.at.y + (p.posture === 'sits' ? 230 : 950) * p.scale], kg: 75 * p.scale ** 3 });

export interface Pose {
  frames: Frames;
  /** Top of the head. */
  top: THREE.Vector3;
  ankles: [THREE.Vector3, THREE.Vector3];
  eyes: THREE.Vector3;
  look: THREE.Vector3;
  /** What they would be looking at: ahead, and down to what they hold. */
  gaze: THREE.Vector3;
  /** How thick what each hand is closed round is, mm of a grown-up's; null for an open hand. */
  held: [number | null, number | null];
  /** How far each misses what it is meant to hold or stand on, mm. */
  short: { hands: number; feet: number };
}
export type PersonSize = 'adult' | 'child';

const { hip: HIP, torso: TORSO, shoulder: SHOULDER, pelvis: PELVIS, arm: ARM, forearm: FOREARM, thigh: THIGH, shin: SHIN, ankle: ANKLE } = LIMB;
const UP = new THREE.Vector3(0, 1, 0);

const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-\d.]+/g, ' ').toLowerCase();
const SEATS = /\b(thwart|hammock|seat|saddle|chair|stool|armchair|sofa|couch|bench|cockpit|cabin|driver|pilot|rider|throne|swing)s?\b/;
const HOLLOW = /\b(cockpit|cabin|boat|hull|canoe|kayak|dinghy|rowboat|raft)s?\b/;
const HULLS = /\b(boat|hull|canoe|kayak|dinghy|rowboat|raft)s?\b/;
/** What is turned or pulled by hand to work a thing that is stood at. */
const WORKED = /\b(crank|handle|lever|winch|windlass|hand ?wheel|pump|pull ?cord|starter|wheel)s?\b/;
const HOLDS = /\b(handle ?bars?|bars|grips?|hand ?grips?|steering( wheel| bar)?|yoke|control (stick|column)|joy ?stick|stick|tiller|reins)\b/;
const NOT_HELD = /\b(rod|shaft|column housing|stem|bolt|rack|knuckle|arm|link|tie)\b/;
const STEPS = /\b(pedals?|foot ?(rest|peg|board)s?|pegs?|stirrups?|rudder bar)\b/;
const NOT_STOOD_ON = /\b(crank|arm|spindle|shaft|pin|axle|bolt)\b/;
const DECKS = /\b(deck|(foot|running|step|skate|long|snow|surf|paddle|kick)[ -]?(board|plate)|stand(ing)? (plate|board|platform))s?\b/;
/** A plain board is one to stand on when it rolls; otherwise it may be one to cut bread on. */
const BOARDS = /\b(board|platform)s?\b/;
const ROLLS = /\b(wheel|tyre|tire|truck|roller|castor|caster)s?\b/;
const NOT_A_DECK = /\b(circuit|control|dash|skirting|battery|head|side|back|key|chip|arduino|esp|pi|bread|motor|mother|bolt|screw|rail|grip|strap|stay|bearing)\b/;
/** About how thick a thing is to hold: its least way across, halved, and no more than a hand goes round. */
const thickOf = (t: Thing | undefined): number => { const s = t?.box.getSize(new THREE.Vector3()); return Math.min(26, Math.max(6, s ? Math.min(s.x, s.y, s.z) / 2 : 16)); };
const BACKS = /\b(back|back ?rest|seat ?back)\b/;

interface Thing { id: string; part: number; name: string; box: THREE.Box3 }
const thingsOf = (plan: Plan): Thing[] => plan.parts.flatMap((p, part) => p.bodies.flatMap((b) => {
  const s = solidOf(b);
  if (!s) return [];
  const [lo, hi] = [s.box.min, s.box.max];
  return [{ id: b.id, part, name: `${words(b.name)}`, box: new THREE.Box3(new THREE.Vector3(lo[0], lo[2], -hi[1]), new THREE.Vector3(hi[0], hi[2], -lo[1])) }];
}));
const middle = (t: Thing) => t.box.getCenter(new THREE.Vector3());

/** What is called one of these (and none of those): shapes by their own name, else whole parts by theirs, each as one thing. */
function called(plan: Plan, things: Thing[], yes: RegExp, no?: RegExp): Thing[] {
  const fits = (name: string) => yes.test(name) && !no?.test(name);
  const own = things.filter((t) => fits(t.name));
  if (own.length) return own;
  return plan.parts.flatMap((p, part) => {
    const mine = things.filter((t) => t.part === part);
    return mine.length && fits(words(p.name)) ? [{ id: mine[0].id, part, name: words(p.name), box: mine.reduce((box, t) => box.union(t.box), new THREE.Box3()) }] : [];
  });
}
const seatsOf = (plan: Plan, things: Thing[]) => called(plan, things, SEATS, /\bback( ?rest)?\b|\b(post|tube|stay|clamp|rail|bolt|leg|valve|spring|head|bearing|ball|nut|ring|insert|intake|exhaust)\b/);

/** What somebody could stand on: big enough for two feet, flat, and not up in the air. */
const decksOf = (plan: Plan, things: Thing[], low: number) => [DECKS, ...(things.some((t) => ROLLS.test(t.name)) || plan.parts.some((p) => ROLLS.test(words(p.name))) ? [BOARDS] : [])].flatMap((yes) => called(plan, things, yes, NOT_A_DECK)).filter((t) => {
  const s = t.box.getSize(new THREE.Vector3());
  return Math.min(s.x, s.z) >= 90 && Math.max(s.x, s.z) >= 240 && s.y < 0.5 * Math.max(s.x, s.z) && t.box.max.y - low < 900;
});

/** The shape somebody would stand on, when there is no seat: the one asked for, else the first the model has. */
export function deckOf(plan: Plan, shape: string | null): string | null {
  const things = thingsOf(plan);
  if (seatsOf(plan, things).length) return null;
  const decks = decksOf(plan, things, Math.min(0, ...things.map((t) => t.box.min.y)));
  return (decks.find((t) => t.id === shape) ?? decks.find((t) => shape && t.part === plan.partOf.get(shape)) ?? decks[0])?.id ?? null;
}

/** The shape somebody would sit on: the one asked for if it is a seat, else the first the model has. */
export function seatOf(plan: Plan, shape: string | null): string | null {
  const seats = seatsOf(plan, thingsOf(plan));
  return (seats.find((t) => t.id === shape) ?? seats.find((t) => shape && t.part === plan.partOf.get(shape)) ?? seats[0])?.id ?? null;
}

/** The spot of a part that comes nearest to a place. */
function nearestOf(plan: Plan, part: number, to: THREE.Vector3): THREE.Vector3 | null {
  let [best, near]: [THREE.Vector3 | null, number] = [null, Infinity];
  for (const b of plan.parts[part].bodies) {
    const soup = solidOf(b)?.soup ?? [];
    for (let i = 0; i < soup.length; i += 9) {
      const p = new THREE.Vector3(soup[i] + soup[i + 3] + soup[i + 6], soup[i + 2] + soup[i + 5] + soup[i + 8], -(soup[i + 1] + soup[i + 4] + soup[i + 7])).divideScalar(3);
      const d = p.distanceToSquared(to);
      if (d < near) [best, near] = [p, d];
    }
  }
  return best;
}
/** What can be worked by hand: it turns or slides on something, with no motor, and is no wheel it rolls on. */
const workable = (plan: Plan, part: number) => !plan.parts[part].fixed && plan.joints.some(({ joint: j, a, b }) => !j.close && !j.motor && !j.follows && (j.kind === 'hinge' || j.kind === 'slider') && (a === part || b === part));

/** With nothing named to hold, hands go to whatever there is within reach that can be worked: an oar, a lever, a rope. One for each, where there is one on each side. */
function inReach(plan: Plan, seat: number, at: THREE.Vector3, facing: THREE.Vector3, right: THREE.Vector3, scale: number): [Anchor | null, Anchor | null] {
  const chest = at.clone().addScaledVector(UP, 430 * scale);
  const comfy = (s: number) => chest.clone().addScaledVector(facing, 380 * scale).addScaledVector(right, s * 200 * scale).addScaledVector(UP, -120 * scale);
  const taken = new Set<number>();
  return [-1, 1].map((s): Anchor | null => {
    let [best, near]: [Anchor | null, number] = [null, 480 * scale];
    plan.parts.forEach((p, part) => {
      if (part === seat || taken.has(part) || !workable(plan, part) || ROLLS.test(words(p.name))) return;
      const spot = nearestOf(plan, part, comfy(s));
      if (!spot || spot.distanceTo(chest) > 620 * scale || spot.clone().sub(at).dot(right) * s < -60 * scale) return;
      const d = spot.distanceTo(comfy(s));
      if (d < near) [best, near] = [{ part, at: spot, name: words(p.name).trim() || 'handle', thick: 16 * scale }, d];
    });
    if (best) taken.add((best as Anchor).part);
    return best;
  }) as [Anchor | null, Anchor | null];
}

/** Behind something on wheels that is not ridden: a cart, a pram, a barrow. Too low to push, it is left alone. */
function pusher(plan: Plan, things: Thing[], all: THREE.Box3, heading: number, scale: number): Person | null {
  const mm = (v: number) => v * scale;
  if (all.max.y < mm(550) || all.max.y > mm(2600)) return null;
  const way = new THREE.Vector3(Math.cos((heading * Math.PI) / 180), 0, -Math.sin((heading * Math.PI) / 180));
  const c = all.getCenter(new THREE.Vector3());
  const grips = called(plan, things, /\b(handle|handle ?bar|grip|push ?bar|bar)s?\b/, /\b(door|drawer)\b/).filter((t) => middle(t).y > mm(500) && !plan.parts[t.part].fixed);
  const mean = grips.length ? grips.reduce((s, t) => s.add(middle(t)), new THREE.Vector3()).divideScalar(grips.length) : null;
  // The handle is at the back of it.
  const along = mean && mean.clone().sub(c).dot(way) > 0 ? way.clone().negate() : way;
  const right = new THREE.Vector3().crossVectors(along, UP).normalize();
  const body = mean ? grips[0].part : plan.partOf.get(things.filter((t) => !ROLLS.test(t.name)).sort((a, b) => b.box.getSize(new THREE.Vector3()).length() - a.box.getSize(new THREE.Vector3()).length())[0]?.id ?? '') ?? -1;
  if (body < 0 || plan.parts[body].fixed) return null;
  const half = (b: THREE.Box3, d: THREE.Vector3) => { const s = b.getSize(new THREE.Vector3()); return (Math.abs(s.x * d.x) + Math.abs(s.z * d.z)) / 2; };
  const back = mean ?? c.clone().addScaledVector(along, -half(all, along)).setY(Math.min(all.max.y - mm(30), mm(1000)));
  const apart = Math.min(mm(210), (mean ? Math.max(half(grips[0].box, right), ...grips.map((t) => Math.abs(middle(t).sub(mean).dot(right)))) : half(all, right)) * 0.85);
  const name = grips[0]?.name.trim() ?? 'back of it';
  const hand = (s: number): Anchor => ({ part: body, at: back.clone().addScaledVector(right, s * apart), name, thick: grips[0] ? thickOf(grips[0]) : mm(16) });
  const floor = Math.min(0, all.min.y);
  const at = back.clone().addScaledVector(along, -mm(430)).setY(floor);
  const foot = (s: number): Anchor => ({ part: body, at: at.clone().addScaledVector(right, s * mm(PELVIS)).setY(floor + mm(ANKLE)), name: 'the ground' });
  return { posture: 'stands', scale, copy: false, seat: { part: body, at, name: 'the ground' }, hip: ANKLE + (THIGH + SHIN) * 0.93, facing: along.clone(), along, pushes: true, hands: [hand(-1), hand(1)], feet: [foot(-1), foot(1)] };
}

/** At a machine that stands still, in front of what it is worked by: a crank, a lever, a pump handle. */
function standing(plan: Plan, things: Thing[], all: THREE.Box3, scale: number): Person | null {
  const mm = (v: number) => v * scale;
  const floor = Math.min(0, all.min.y);
  const still = (i: number) => i < 0 || plan.parts[i].fixed || plan.parts[i].box.min[2] < floor + mm(20);
  for (const t of called(plan, things, WORKED)) {
    const turned = plan.joints.find(({ joint: j, a, b }) => !j.close && !j.motor && !j.follows && j.kind !== 'ball' && ((a === t.part && still(b)) || (b === t.part && still(a))));
    if (!turned || plan.parts[t.part].fixed) continue;
    const pin = new THREE.Vector3(turned.joint.at[0], turned.joint.at[2], -turned.joint.at[1]);
    const axis = new THREE.Vector3(turned.joint.axis[0], turned.joint.axis[2], -turned.joint.axis[1]).normalize();
    // The grip of it: what is called one, else what is furthest from its pin.
    const mine = things.filter((x) => x.part === t.part);
    const knob = mine.find((x) => /\b(knob|grip|handle)\b/.test(x.name) && middle(x).sub(pin).cross(axis).length() > mm(40));
    let [grip, far] = [knob ? middle(knob) : pin.clone(), 0];
    if (!knob) for (const b of plan.parts[t.part].bodies) { const soup = solidOf(b)?.soup ?? []; for (let i = 0; i < soup.length; i += 3) { const p = new THREE.Vector3(soup[i], soup[i + 2], -soup[i + 1]); const d = p.clone().sub(pin).cross(axis).length(); if (d > far) [grip, far] = [p, d]; } }
    if (grip.y < floor + mm(600) || grip.y > floor + mm(1800)) continue;
    const c = all.getCenter(new THREE.Vector3());
    const out = (Math.abs(axis.y) < 0.5 ? axis.clone().multiplyScalar(Math.sign(grip.clone().sub(c).dot(axis)) || 1) : grip.clone().sub(c)).setY(0);
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    out.normalize();
    const facing = out.clone().negate();
    const right = new THREE.Vector3().crossVectors(facing, UP).normalize();
    const at = grip.clone().addScaledVector(out, mm(420)).addScaledVector(right, -mm(SHOULDER)).setY(floor);
    const foot = (s: number): Anchor => ({ part: -1, at: at.clone().addScaledVector(right, s * mm(PELVIS)).setY(floor + mm(ANKLE)), name: 'the ground' });
    return { posture: 'stands', scale, copy: false, seat: { part: -1, at, name: 'the ground' }, facing, hands: [null, { part: t.part, at: grip, name: (knob?.name ?? t.name).trim(), thick: knob ? thickOf(knob) : mm(14) }], feet: [foot(-1), foot(1)] };
  }
  return null;
}

/**
 * Finds them their place. `under` says how high what is under a spot is (one shape's own top, with `only`), null when nothing is.
 * With nowhere to sit they stand beside the model, so its size can be seen.
 */
export function personFor(plan: Plan, shape: string | null, size: PersonSize, under: (from: THREE.Vector3, only?: string) => number | null, about: Partial<About> = {}): Person {
  const wheels = { count: about.wheels?.length ?? 0, heading: about.heading ?? 0, balances: !!about.balances };
  return { ...placed(plan, shape, size, under, wheels, about.floats ? about.body ?? -1 : -1), floor: Math.min(0, ...plan.parts.map((p) => p.box.min[2])) };
}

function placed(plan: Plan, shape: string | null, size: PersonSize, under: (from: THREE.Vector3, only?: string) => number | null, wheels: { count: number; heading: number; balances: boolean }, hull: number): Person {
  const things = thingsOf(plan);
  const all = things.reduce((box, t) => box.union(t.box), new THREE.Box3());
  const long = Math.max(...all.getSize(new THREE.Vector3()).toArray());
  const seatId = seatOf(plan, shape);
  // In a boat with nothing to sit on they sit in its bottom; on a board, they stand.
  const seat = seatsOf(plan, things).find((t) => t.id === seatId) ?? (hull >= 0 && !decksOf(plan, things, Math.min(0, all.min.y)).length ? things.filter((t) => t.part === hull && HULLS.test(t.name)).sort((a, b) => b.box.getSize(new THREE.Vector3()).lengthSq() - a.box.getSize(new THREE.Vector3()).lengthSq())[0] : null) ?? null;
  const wide = seat ? Math.min(seat.box.max.x - seat.box.min.x, seat.box.max.z - seat.box.min.z) : 0;
  // A bicycle is about 1.7 m long, a car 4 m; a seat under 11 cm is nobody's.
  const real = wheels.balances ? 1700 : wheels.count > 2 ? 4000 : 0;
  const copy = real ? long < real * 0.4 : seat ? wide < 110 : false;
  const scale = (size === 'child' ? 0.72 : 1) * (copy ? (real ? long / real : wide / 400) : 1);
  const mm = (v: number) => v * scale;

  const deck = seat ? null : decksOf(plan, things, Math.min(0, all.min.y)).find((t) => t.id === deckOf(plan, shape));
  if (deck) {
    const span = deck.box.getSize(new THREE.Vector3());
    const long = span.x >= span.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const c = middle(deck);
    const held = called(plan, things, HOLDS, NOT_HELD).filter((t) => middle(t).distanceTo(c) < 1500);
    const mean = held.reduce((s, t) => s.add(middle(t)), new THREE.Vector3()).divideScalar(Math.max(1, held.length));
    const ahead = held.length ? mean.clone().sub(c).setY(0) : new THREE.Vector3();
    // Behind a handlebar they face it, one foot before the other; on a long board they stand across it, as a skater does.
    const bars = ahead.length() > 200;
    const along = bars ? (ahead.dot(long) > 0 ? long.clone() : long.clone().negate()) : Math.cos((wheels.heading * Math.PI) / 180) * long.x - Math.sin((wheels.heading * Math.PI) / 180) * long.z < 0 ? long.clone().negate() : long.clone();
    const facing = bars ? along.clone() : new THREE.Vector3().crossVectors(along, UP).negate().normalize();
    const right = new THREE.Vector3().crossVectors(facing, UP).normalize();
    // Over the lowest clear place of it, near the middle: not on the engine.
    const half = Math.min(0.3 * Math.max(span.x, span.z), 210);
    const top = (x: number) => under(c.clone().addScaledVector(along, x).setY(deck.box.max.y + 2000));
    const room = Math.max(span.x, span.z) / 2 - half - 60;
    let [from, best] = [0, Infinity];
    for (let x = -Math.max(0, room); x <= Math.max(0, room) + 1; x += 20) {
      const over = [x - half, x + half, x].map((v) => Math.max(0, (top(v) ?? deck.box.max.y) - deck.box.max.y));
      const cost = over.reduce((s, v) => s + v, 0) + Math.abs(x) * 0.05;
      if (cost < best - 1e-6) [from, best] = [x, cost];
    }
    const at = c.clone().addScaledVector(along, from).setY(deck.box.max.y);
    const name = deck.name.trim();
    const foot = (s: number): Anchor => ({ part: deck.part, at: at.clone().addScaledVector(along, (bars ? -s : s * (right.dot(along) > 0 ? 1 : -1)) * half).addScaledVector(right, bars ? s * 45 : 0), name, over: ANKLE });
    const reachable = held.filter((t) => middle(t).distanceTo(at.clone().setY(at.y + 1100)) < 900).sort((a, b) => middle(a).sub(at).dot(right) - middle(b).sub(at).dot(right));
    const grip = (t: Thing | undefined, by = 0): Anchor | null => (t ? { part: t.part, at: middle(t).addScaledVector(right, by), name: t.name.trim(), thick: thickOf(t) } : null);
    const [l, r] = [reachable[0], reachable[reachable.length - 1]];
    const wide = l ? (() => { const s = l.box.getSize(new THREE.Vector3()); return Math.abs(s.x * right.x) + Math.abs(s.z * right.z); })() : 0;
    const hands: [Anchor | null, Anchor | null] = reachable.length > 1 ? [grip(l), grip(r)] : bars && wide > 200 ? [grip(l, -wide * 0.42), grip(l, wide * 0.42)] : [null, grip(r)];
    return { posture: 'stands', scale: size === 'child' ? 0.72 : 1, copy: false, seat: { part: deck.part, at, name }, hip: ANKLE + Math.sqrt((0.975 * (THIGH + SHIN)) ** 2 - half ** 2), facing, along, hands, feet: [foot(-1), foot(1)] };
  }
  if (!seat) {
    const own = size === 'child' ? 0.72 : 1;
    const behind = wheels.count ? pusher(plan, things, all, wheels.heading, own) : null;
    if (behind) return behind;
    const beside = standing(plan, things, all, own);
    if (beside) return beside;
    const facing = new THREE.Vector3(0, 0, 1);
    const at = new THREE.Vector3(all.max.x + mm(420), Math.min(0, all.min.y), (all.min.z + all.max.z) / 2);
    const foot = (s: number): Anchor => ({ part: -1, at: at.clone().add(new THREE.Vector3(-s * mm(PELVIS), mm(ANKLE), 0)), name: 'the ground' });
    return { posture: 'stands', scale, copy, seat: { part: -1, at, name: 'the ground' }, facing, hands: [null, null], feet: [foot(-1), foot(1)] };
  }

  const c = middle(seat);
  const top = HOLLOW.test(seat.name) ? seat.box.min.y + (seat.box.max.y - seat.box.min.y) * 0.1 : under(new THREE.Vector3(c.x, seat.box.max.y + 1, c.z), seat.id) ?? seat.box.max.y;
  const at = new THREE.Vector3(c.x, top, c.z);

  // Which way they face: to what they hold, away from the back of the seat, or the way it rolls.
  const reach = mm(1500);
  const near = (t: Thing) => middle(t).distanceTo(at) < reach && t.id !== seat.id;
  const holds = called(plan, things, HOLDS, NOT_HELD).filter(near);
  const steps = called(plan, things, STEPS, NOT_STOOD_ON).filter((t) => middle(t).distanceTo(at) < mm(1300));
  const level = (v: THREE.Vector3) => v.setY(0);
  const mean = (ts: Thing[]) => ts.reduce((s, t) => s.add(middle(t)), new THREE.Vector3()).divideScalar(ts.length);
  let facing = new THREE.Vector3();
  if (holds.length) facing = level(mean(holds).sub(at));
  if (facing.length() < mm(60)) {
    const back = called(plan, things, BACKS).filter(near);
    if (back.length) facing = level(at.clone().sub(mean(back)));
  }
  if (facing.length() < mm(20) && steps.length) facing = level(mean(steps).sub(at));
  if (facing.length() < 1e-3) facing = wheels.count ? new THREE.Vector3(Math.cos((wheels.heading * Math.PI) / 180), 0, -Math.sin((wheels.heading * Math.PI) / 180)) : new THREE.Vector3(0, 0, 1);
  // In a boat they look where it goes; with oars, to the oars, and so to where they came from, as rowers do.
  const oars = hull >= 0 ? things.filter((t) => /\b(oar|scull)s?\b/.test(t.name)) : [];
  const ends = oars.length ? level(mean(oars).sub(at)) : new THREE.Vector3();
  let bow = hull >= 0 ? new THREE.Vector3(Math.cos((wheels.heading * Math.PI) / 180), 0, -Math.sin((wheels.heading * Math.PI) / 180)) : null;
  if (bow && ends.dot(bow) > mm(100)) bow = bow.negate();
  if (bow) facing = bow.clone().multiplyScalar(oars.length ? -1 : 1);
  // Along an axis when it is nearly that: a single grip off to one side does not turn them.
  const straight = Math.abs(facing.x) > Math.abs(facing.z) ? new THREE.Vector3(Math.sign(facing.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(facing.z));
  facing.normalize();
  if (facing.dot(straight) > 0.9) facing = straight;
  const right = new THREE.Vector3().crossVectors(facing, UP).normalize();

  const across = (t: Thing) => middle(t).sub(at).dot(right);
  const half = (t: Thing) => { const s = t.box.getSize(new THREE.Vector3()); return (Math.abs(s.x * right.x) + Math.abs(s.z * right.z)) / 2; };
  /** One each side: two things, or the two ends of one wide enough; one narrow thing is the right hand's. */
  const pair = (ts: Thing[], most: number, on: (t: Thing) => THREE.Vector3): [Anchor | null, Anchor | null] => {
    if (!ts.length) return [null, null];
    const sorted = [...ts].sort((a, b) => across(a) - across(b));
    const [l, r] = [sorted[0], sorted[sorted.length - 1]];
    const spot = (t: Thing, by = 0): Anchor => ({ part: t.part, at: on(t).addScaledVector(right, by), name: t.name.trim(), thick: thickOf(t) });
    if (across(r) - across(l) > mm(60)) return [spot(l), spot(r)];
    const widest = ts.reduce((a, b) => (half(b) > half(a) ? b : a));
    const by = Math.min(half(widest) * 0.92, most);
    return by > mm(70) ? [spot(widest, -by), spot(widest, by)] : [null, spot(widest)];
  };
  const hands = holds.length ? pair(holds, mm(300), middle) : inReach(plan, seat.part, at, facing, right, scale);
  const tread = pair(steps, mm(170), (t) => middle(t).setY(t.box.max.y)).map((a) => a && { ...a, over: mm(ANKLE) });
  const hip = at.y + mm(HIP);
  const foot = (s: number, on: Anchor | null, other: Anchor | null): Anchor => {
    if (on) return on;
    if (other) return { ...other, at: other.at.clone().addScaledVector(right, s * mm(120)) };
    // On the floor in front of them: knees bent if it is low enough, legs out if it is not. Hanging when it is too far down.
    const place = (forward: number) => at.clone().addScaledVector(facing, forward).addScaledVector(right, s * mm(PELVIS + 25));
    const from = place(mm(THIGH * 0.95)).setY(hip);
    const floor = Math.max(under(from) ?? -Infinity, hip - mm(SHIN + ANKLE + 130), Math.min(0, all.min.y));
    const down = hip - floor - mm(ANKLE);
    const out = Math.min(0.95 * Math.sqrt(Math.max(0, mm(THIGH + SHIN) ** 2 - down ** 2)), mm(THIGH * 0.9) + 0.8 * Math.sqrt(Math.max(0, mm(SHIN) ** 2 - down ** 2)));
    return { part: seat.part, at: place(out).setY(floor + mm(ANKLE)), name: 'the floor' };
  };
  return { posture: 'sits', scale, copy, seat: { part: seat.part, at, name: seat.name.trim() }, facing, ...(bow ? { along: bow } : {}), hands, feet: [foot(-1, tread[0], tread[1]), foot(1, tread[1], tread[0])] };
}

/** The knee or elbow between two ends, bending towards `out`, and where the far end gets to when it cannot reach. */
export function bend(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, out: THREE.Vector3): { joint: THREE.Vector3; end: THREE.Vector3; short: number } {
  const way = c.clone().sub(a);
  const far = way.length();
  if (far < 1e-6) way.copy(out); else way.divideScalar(far);
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, far));
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const side = out.clone().addScaledVector(way, -out.dot(way));
  if (side.lengthSq() < 1e-9) side.set(way.y, way.z, way.x).addScaledVector(way, -(way.y * way.x + way.z * way.y + way.x * way.z));
  side.normalize();
  return { joint: a.clone().addScaledVector(way, along).addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - along * along))), end: a.clone().addScaledVector(way, d), short: Math.max(0, far - l1 - l2) };
}

/** How they sit now. `moved`: how far a part is from where it is drawn (-1: the ground, not at all). */
export function poseOf(p: Person, moved: (part: number) => THREE.Matrix4): Pose {
  const mm = (v: number) => v * p.scale;
  const turn = new THREE.Matrix4().extractRotation(moved(p.seat.part));
  const up = UP.clone().applyMatrix4(turn);
  const at = (a: Anchor) => a.at.clone().applyMatrix4(moved(a.part)).addScaledVector(up, a.over ?? 0);
  const face = p.facing.clone().applyMatrix4(turn);
  if (p.act?.turn) {
    const to = (p.along ?? p.facing).clone().applyMatrix4(turn);
    face.applyAxisAngle(up, p.act.turn * (Math.sign(new THREE.Vector3().crossVectors(face, to).dot(up)) || 1));
  }
  const right = new THREE.Vector3().crossVectors(face, up);
  const hip = at(p.seat).addScaledVector(up, mm(p.posture === 'sits' ? HIP : p.hip ?? THIGH + SHIN + ANKLE) - (p.act?.sink ?? 0));
  const hands = p.hands.map((h, i) => p.act?.hands?.[i] ?? (h ? at(h) : null));
  // They lean forward only as far as it takes to reach.
  const shoulder = (spine: THREE.Vector3, s: number) => hip.clone().addScaledVector(spine, mm(TORSO - 55)).addScaledVector(right, s * mm(SHOULDER)).addScaledVector(face, -mm(BACK));
  let spine = up;
  for (let deg = p.posture === 'sits' ? -5 : 0; deg <= 60; deg += 2.5) {
    const a = (deg * Math.PI) / 180;
    spine = up.clone().multiplyScalar(Math.cos(a)).addScaledVector(face, Math.sin(a));
    if (hands.every((h, i) => !h || shoulder(spine, i * 2 - 1).distanceTo(h) <= mm(ARM + FOREARM) * 0.95)) break;
  }
  const neck = hip.clone().addScaledVector(spine, mm(TORSO));
  // The head stays nearly upright, whatever the back does.
  const tall = spine.clone().add(up).normalize();
  const frame = (from: THREE.Vector3, way: THREE.Vector3, side = right) => frameAlong(from, way, side, p.scale);
  const short = { hands: 0, feet: 0 };
  const held: [number | null, number | null] = [null, null];
  const knees: THREE.Vector3[] = [];
  const [legs, ankles, arms]: [THREE.Matrix4[][], THREE.Vector3[], THREE.Matrix4[][]] = [[], [], []];
  p.feet.forEach((f, i) => {
    const s = i * 2 - 1;
    const from = hip.clone().addScaledVector(right, s * mm(PELVIS));
    const leg = bend(from, p.act?.feet?.[i] ?? at(f), mm(THIGH), mm(SHIN), face.clone().addScaledVector(up, 0.8).addScaledVector(right, s * 0.12));
    knees.push(leg.joint);
    ankles.push(leg.end);
    short.feet = Math.max(short.feet, leg.short);
    legs.push([frame(from, leg.joint.clone().sub(from)), frame(leg.joint, leg.end.clone().sub(leg.joint)), frame(leg.end, face)]);
  });
  hands.forEach((h, i) => {
    const s = i * 2 - 1;
    const from = shoulder(spine, s);
    const rest = p.posture === 'sits' ? knees[i].clone().lerp(hip, 0.25).addScaledVector(up, mm(105)) : from.clone().addScaledVector(up, -mm(ARM + FOREARM) * 0.97).addScaledVector(right, s * mm(70)).addScaledVector(face, mm(60));
    const elbow = up.clone().negate().addScaledVector(right, s * 0.6).addScaledVector(face, -0.4);
    let arm = bend(from, h ?? rest, mm(ARM), mm(FOREARM), elbow);
    if (h && arm.short === 0) {
      // It is the palm that goes to what is held, and the wrist is short of it: found by trying, as the hand turns with the forearm.
      const [wrist, grip] = [h.clone(), new THREE.Vector3()];
      held[i] = p.act?.hands?.[i] ? 30 : (p.hands[i]?.thick ?? 16) / p.scale;
      for (let k = 0; k < 6; k++) {
        const hand = frame(arm.joint, arm.end.clone().sub(arm.joint), right.clone().addScaledVector(up, s * 2));
        wrist.add(h).sub(grip.set(-s * GRIP.off(held[i]!), GRIP.along, 0).applyMatrix4(hand));
        arm = bend(from, wrist, mm(ARM), mm(FOREARM), elbow);
      }
    }
    if (h) short.hands = Math.max(short.hands, arm.short);
    // What is held is held from above: the forearm turns the palm down, and the upper arm some of the way with it.
    const turned = (much: number) => (h || p.posture === 'sits' ? right.clone().addScaledVector(up, s * much) : right);
    arms.push([frame(from, arm.joint.clone().sub(from), turned(0.5)), frame(arm.joint, arm.end.clone().sub(arm.joint), turned(2))]);
  });
  const [[thighL, shinL, footL], [thighR, shinR, footR], [armL, foreL], [armR, foreR]] = [...legs, ...arms];
  const frames: Frames = { pelvis: frame(hip, up.clone().lerp(spine, 0.35)), torso: frame(hip, spine), head: frame(neck, tall), thighL, shinL, footL, thighR, shinR, footR, armL, foreL, armR, foreR };
  const eyes = neck.clone().addScaledVector(tall, mm(200)).addScaledVector(face, mm(90));
  const seen = hands.filter((h) => h !== null);
  const gaze = face.clone();
  if (seen.length) gaze.add(seen.reduce((sum, h) => sum.add(h), new THREE.Vector3()).divideScalar(seen.length).sub(eyes).normalize().multiplyScalar(1.4)).normalize();
  return { frames, top: neck.clone().addScaledVector(tall, mm(304)), ankles: [ankles[0], ankles[1]], eyes, look: face, gaze, held, short };
}

/** How it fits them, in a sentence. */
export function fitText(p: Person, short: Pose['short']): string {
  const mm = (v: number) => `${Math.round(v / 5) * 5} mm`;
  if (p.posture === 'stands' && p.seat.part < 0) return 'There is nothing in it to sit or stand on (a shape named seat, saddle, cockpit, deck or footboard), so they stand beside it to show its size.';
  const holds = p.hands.find((h) => h)?.name;
  if (p.pushes) return `They stand behind it with their hands on the ${holds}.`;
  if (p.posture === 'stands' && p.seat.part < 0 && holds) return `They stand at it with a hand on the ${holds}.`;
  const sided = /\b(left|right)\b\s*/i;
  const feet = p.feet[0].name === 'the floor' || p.posture === 'stands' ? null : sided.test(p.feet[0].name) && p.feet[0].name !== p.feet[1].name ? `${p.feet[0].name.replace(sided, '').trim()}s` : p.feet[0].name;
  const said = [
    ...(p.posture === 'stands' ? [`they stand on the ${p.seat.name}`] : []),
    holds ? (short.hands > 5 * p.scale ? `their arms are ${mm(short.hands)} short of the ${holds}` : `their hands reach the ${holds}`) : 'there is nothing named to hold on to',
    ...(feet ? [short.feet > 5 * p.scale ? `their legs are ${mm(short.feet)} short of the ${feet}` : `their feet reach the ${feet}`] : []),
  ].filter((x, i) => !(p.posture === 'stands' && i && !holds)).join(', and ');
  return `${said[0].toUpperCase()}${said.slice(1)}.${p.copy ? ' The model is smaller than life, so they are drawn to its size.' : ''} An average ${p.scale < 1 && !p.copy ? 'child' : 'person'}: people differ.`;
}
