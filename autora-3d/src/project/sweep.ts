/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Joint } from '../types';
import type { Plan, PlannedJoint } from '../physics/plan';
import { World, initPhysics } from '../physics/world';
import { list } from '../physics/plan';
import { DesignError } from './design';

/** One place a part is in, next to another, as a joint is worked through its range. */
export interface Stop { joint: Joint; reading: number; moved: THREE.Matrix4 }

const GROUND = -1;
/** How far apart two places of a sweep are: degrees round a hinge, and parts of a slide. */
const TURN = 3;
const SLIDES = 60;
/** Places a train of gears is looked at in one turn of its slowest wheel: no number of teeth goes into it evenly, so each is met at another point of its mesh. */
const MESHES = 397;
const unit = (j: Joint) => (j.kind === 'slider' ? ' mm' : '°');
export const reads = (j: Joint, v: number) => `${Number(((j.start ?? 0) + v).toFixed(1))}${unit(j)}`;

/**
 * Every place part `mover` takes next to part `other` as each joint between them goes through its whole range, the others staying
 * as they are drawn. A model with a loop of joints, or joints that follow each other, is worked by the physics engine, with nothing
 * touching anything, so that what is linked goes along.
 */
export async function sweepOf(plan: Plan, mover: number, other: number): Promise<{ stops: Stop[]; said: string }> {
  // What no joint holds stays where it stands, as what is bolted down does.
  const node = (i: number) => (i < 0 || plan.parts[i].fixed || !plan.joints.some((p) => p.a === i || p.b === i) ? GROUND : i);
  const [from, to] = [node(mover), node(other)];
  const names = `${plan.parts[mover].name} and ${plan.parts[other].name}`;
  /** The joints from one part to another, going round `without`; null when they do not hang together. */
  const way = (start: number, end: number, without?: PlannedJoint): PlannedJoint[] | null => {
    const came = new Map<number, { by: PlannedJoint; from: number } | null>([[start, null]]);
    const queue = [start];
    while (queue.length && !came.has(end)) {
      const at = queue.shift()!;
      for (const j of plan.joints) {
        if (j === without) continue;
        const [a, b] = [node(j.a), node(j.b)];
        const next = a === at ? b : b === at ? a : null;
        if (next === null || came.has(next)) continue;
        came.set(next, { by: j, from: at });
        queue.push(next);
      }
    }
    if (!came.has(end)) return null;
    const out: PlannedJoint[] = [];
    for (let at = came.get(end); at; at = came.get(at.from)) out.unshift(at.by);
    return out;
  };
  const between = from === to ? [] : way(from, to);
  const moving = (between ?? []).filter((p) => p.joint.kind !== 'fixed');
  if (!moving.length) throw new DesignError(`no joint moves ${names} next to each other, so there is nothing to sweep`);
  // Where joints close a loop, what is linked says how far a slider can go; by itself, only its limits can.
  const closed = plan.joints.some((p) => p.joint.close) || moving.some((p) => way(node(p.a), node(p.b), p) !== null);
  for (const { joint: j } of moving) {
    if (!closed && j.kind === 'slider' && (j.min === undefined || j.max === undefined)) throw new DesignError(`${j.name} slides with no end: give it limits to sweep between`);
    if (j.kind === 'ball' && j.max === undefined) throw new DesignError(`${j.name} is a ball joint with no limit: give it one to sweep to`);
  }
  const range = (j: Joint): [number, number] => (j.kind === 'hinge' ? [j.min ?? -180, j.max ?? 180] : [j.min ?? 0, j.max ?? 0]);
  const looped = moving.some((p) => way(node(p.a), node(p.b), p) !== null) || plan.joints.some((p) => p.joint.close);
  if (!looped && moving.some((p) => p.joint.follows) && moving.every((p) => p.joint.kind !== 'ball')) return geared(plan, between!, (p) => way(from, node(p.a), p) !== null);
  const linked = moving.some((p) => way(node(p.a), node(p.b), p) !== null) || plan.joints.some((p) => p.joint.follows);
  if (linked) return workedThrough(plan, mover, other, range);

  const stops: Stop[] = [];
  const said: string[] = [];
  for (const p of moving) {
    const j = p.joint;
    const axis = new THREE.Vector3(...j.axis).normalize();
    const at = new THREE.Vector3(...j.at);
    // Seen from `other`: the mover goes with the joint when it is on the side that moves, and the other way when it is held.
    const side = way(from, node(p.a), p) !== null;
    const put = (v: number, m: THREE.Matrix4) => stops.push({ joint: j, reading: v, moved: side ? m : m.clone().invert() });
    const about = (line: THREE.Vector3, degrees: number) => new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeRotationAxis(line, (degrees * Math.PI) / 180)).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    const [lo, hi] = range(j);
    if (j.kind === 'ball') {
      const across = new THREE.Vector3(Math.abs(axis.x) < 0.9 ? 1 : 0, Math.abs(axis.x) < 0.9 ? 0 : 1, 0).cross(axis).normalize();
      for (let r = 0; r < 12; r++) for (const part of [0.34, 0.67, 1]) put(hi * part, about(across.clone().applyAxisAngle(axis, (r * Math.PI) / 6), hi * part));
      said.push(`${j.name} leaned ${Number(hi.toFixed(1))}° every way`);
      continue;
    }
    const count = Math.max(1, Math.ceil(j.kind === 'slider' ? SLIDES : (hi - lo) / TURN));
    for (let i = 0; i <= count; i++) {
      const v = lo + ((hi - lo) * i) / count;
      put(v, j.kind === 'slider' ? new THREE.Matrix4().makeTranslation(axis.clone().multiplyScalar(v)) : about(axis, v));
    }
    said.push(`${j.name} from ${reads(j, lo)} to ${reads(j, hi)}`);
  }
  return { stops, said: list(said) + (moving.length > 1 ? ', one at a time' : '') };
}

/** Where the joint puts what it moves (its `a`) at a reading, in the model's own numbers. */
function turnedBy(j: Joint, v: number): THREE.Matrix4 {
  const axis = new THREE.Vector3(...j.axis).normalize();
  if (j.kind === 'slider') return new THREE.Matrix4().makeTranslation(axis.multiplyScalar(v));
  const [x, y, z] = j.at;
  return new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationAxis(axis, (v * Math.PI) / 180)).multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
}

/** Joints that only follow one another by a ratio (a train of gears) are worked out, not simulated, and go on until the slowest has been all the way round. */
function geared(plan: Plan, path: PlannedJoint[], moves: (p: PlannedJoint) => boolean): { stops: Stop[]; said: string } {
  const byId = new Map(plan.joints.map((p) => [p.joint.id, p.joint]));
  /** The joint it all goes by, and how far this one goes for each one of that. */
  const lead = (j: Joint, ratio = 1, seen = 0): { of: Joint; ratio: number } => {
    const up = j.follows && seen < 50 ? byId.get(j.follows.joint) : undefined;
    return up ? lead(up, ratio * j.follows!.ratio, seen + 1) : { of: j, ratio };
  };
  const all = path.map((p) => ({ joint: p.joint, side: moves(p), ...(p.joint.kind === 'fixed' ? { of: p.joint, ratio: 0 } : lead(p.joint)) }));
  const stops: Stop[] = [];
  const said: string[] = [];
  for (const of of new Set(all.filter((x) => x.ratio).map((x) => x.of))) {
    const going = all.filter((x) => x.of === of && x.ratio);
    const slow = going.reduce((a, b) => (Math.abs(b.ratio) < Math.abs(a.ratio) ? b : a));
    const turn = 360 / Math.abs(slow.ratio);
    const [lo, hi] = of.kind === 'slider' ? [of.min ?? 0, of.max ?? 0] : [of.min ?? (of.max === undefined ? 0 : of.max - turn), of.max ?? (of.min ?? 0) + turn];
    for (let i = 0; i <= MESHES; i++) {
      const v = lo + ((hi - lo) * i) / MESHES;
      // From the still part outwards, each joint carries what is beyond it.
      const moved = all.reduceRight((m, x) => {
        const t = turnedBy(x.joint, x.of === of ? v * x.ratio : 0);
        return m.multiply(x.side ? t : t.invert());
      }, new THREE.Matrix4());
      stops.push({ joint: slow.joint, reading: v * slow.ratio, moved });
    }
    const ends = [lo * slow.ratio, hi * slow.ratio].sort((a, b) => a - b);
    said.push(`${slow.joint.name} from ${reads(slow.joint, ends[0])} to ${reads(slow.joint, ends[1])}`);
  }
  return { stops, said: `${list(said)}, with what is linked going along` };
}

/** The scene's y-up numbers from the model's z-up ones. */
const UP = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
/** A loop pulled this far open (mm) is past where it can go. */
const OPEN = 0.5;
/** Seconds a joint is given to go one way, seconds between looks, and how hard it is pushed (N·m or N). */
const [LEG, LOOK, PUSH] = [2, 0.03, 1000];

async function workedThrough(plan: Plan, mover: number, other: number, range: (j: Joint) => [number, number]): Promise<{ stops: Stop[]; said: string }> {
  await initPhysics();
  const all = plan.parts.map((_, i) => i);
  // Nothing touches anything: the question is where things would run into each other, not what happens when they do.
  const loose: Plan = { ...plan, passing: [...all.map((i): [number, number] => [GROUND, i]), ...all.flatMap((i) => all.filter((k) => k > i).map((k): [number, number] => [i, k]))] };
  const turned = plan.joints.filter(({ joint: j }) => !j.close && !j.follows && (j.kind === 'hinge' || (j.kind === 'slider' && j.min !== undefined && j.max !== undefined))).slice(0, 8);
  const stops: Stop[] = [];
  const said: string[] = [];
  const place = (world: World) => UP.clone().invert().multiply(world.moved(other).clone().invert()).multiply(world.moved(mover, new THREE.Matrix4())).multiply(UP);
  for (const { joint: j } of turned) {
    const [lo, hi] = range(j);
    let [least, most, changes] = [0, 0, false];
    const mine: Stop[] = [];
    // Each way from where it is drawn by itself: pushed past where the rest lets it go, one way must not spoil the other.
    for (const end of [lo, hi]) {
      if (!end) continue;
      const world = new World(loose, { gravity: 0, motors: false, drives: [{ joint: j.id, most: PUSH }] });
      try {
        if (!world.drive(j.id, 0)) break;
        const began = place(world);
        for (let t = 0; t < LEG - 1e-9 && !world.broke; t += LOOK) {
          world.drive(j.id, end * Math.min(1, (t + LOOK) / LEG), PUSH, end / LEG);
          world.advance(LOOK);
          if (world.broke || plan.joints.some((p) => world.apart(p.joint.id) > OPEN)) break;
          const v = world.joint(j.id) ?? 0;
          [least, most] = [Math.min(least, v), Math.max(most, v)];
          const moved = place(world);
          changes ||= moved.elements.some((e, i) => Math.abs(e - began.elements[i]) > 1e-3);
          mine.push({ joint: j, reading: v, moved });
        }
      } finally {
        world.dispose();
      }
    }
    // A joint that does not move these two next to each other says nothing about them.
    if (!changes) continue;
    stops.push(...mine);
    said.push(`${j.name} from ${reads(j, least)} to ${reads(j, most)}`);
  }
  if (!stops.length) throw new DesignError(`no joint moves ${plan.parts[mover].name} and ${plan.parts[other].name} next to each other, so there is nothing to sweep`);
  return { stops, said: `${list(said)}, with what is linked going along` };
}

