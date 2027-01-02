/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Joint } from '../types';
import type { Doc } from '../core/doc';
import { useOf } from './use';
import { fail } from '../core/errors';
import { aboutOf, type About } from './about';
import { wireUp } from './circuit';
import { circuitReport } from './circuitRun';
import { planOf, type Plan } from './plan';
import { fitText, personFor, riderOf, type PersonSize } from './person';
import type { V3 } from './solid';
import { EARTH, PhysicsError, World, initPhysics, type WorldOptions } from './world';
import { AIR, glideOf } from './aero';
import { ROOM_C, matterOf, warmthOf } from './matter';

/** A model tried out with nobody watching: let it go for some seconds and say, in plain figures, what it did. */
export interface TryArgs extends Pick<WorldOptions, 'gravity' | 'tilt' | 'drop' | 'motors' | 'wind' | 'air' | 'airDensity' | 'aero' | 'launch'> {
  seconds?: number;
  /** Held from falling over, as a rider holds a bicycle. */
  upright?: boolean;
  /** Somebody in its seat, by their weight. */
  person?: PersonSize;
  loads?: { on: string; kg: number }[];
  pushes?: { on: string; newtons: number; towards: number | 'up' | 'down'; from?: number; seconds?: number }[];
  expect?: { what: 'stands' | 'stays' | 'moves' | 'reaches'; shape?: string; joint?: string; value?: number }[];
  /** The temperature it is tried at, °C (default 20: room temperature). */
  ambientC?: number;
}

const LONGEST = 20;
/** Real seconds one try may take before it is cut short. */
const PATIENCE = 20_000;
const r1 = (v: number) => { const r = Math.round(v * 10) / 10; return r === 0 ? 0 : r; };
const kilos = (v: number) => Number(v.toPrecision(3));

const number = (v: unknown, what: string, lo: number, hi: number): number | undefined => {
  if (v === undefined || v === null) return undefined;
  const x = Number(v);
  return Number.isFinite(x) && x >= lo && x <= hi ? x : fail(`${what} must be a number from ${lo} to ${hi}.`);
};

/** The furthest any corner of a part has gone from where it was drawn, mm. */
function gone(world: World, plan: Plan, part: number, m: THREE.Matrix4): number {
  const { min, max } = plan.parts[part].box;
  world.moved(part, m);
  let far = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? max[0] : min[0], i & 4 ? max[2] : min[2], -(i & 2 ? max[1] : min[1]));
    const was = p.clone();
    far = Math.max(far, p.applyMatrix4(m).distanceTo(was));
  }
  return far;
}

/** What a joint carried, for a report: N at its hardest and on the whole. */
const carriesOf = (world: World, id: string) => {
  const c = world.bears(id);
  return c && c.peak > 0 ? { carries: { mostN: kilos(c.peak), usuallyN: kilos(c.mean) } } : {};
};

/** Somebody in the model's seat, as a weight on it. */
export function sitterOf(plan: Plan, size: PersonSize) {
  if (size !== 'adult' && size !== 'child') return fail('person must be "adult" or "child".');
  const about = aboutOf(plan);
  const who = personFor(plan, null, size, () => null, about);
  return riderOf(who) ?? fail('It has no seat to put somebody on.', NO_PLACE);
}
const NO_PLACE = 'Name the shape they sit on seat, saddle, chair or cockpit, the one they stand on deck, or the one they work it by handle, crank or lever.';

/** Somebody who uses it, for a try: where they are, what they weigh on it, and what they do with it. */
function userOf(plan: Plan, about: About, size: PersonSize) {
  if (size !== 'adult' && size !== 'child') return fail('person must be "adult" or "child".');
  const who = personFor(plan, null, size, () => null, about);
  const uses = useOf(plan, about, who);
  return who.seat.part >= 0 || uses ? { who, uses, rider: riderOf(who) } : fail('It has nothing for somebody to sit on, stand on, push or work.', NO_PLACE);
}

/** How a cloth or a rope ended up: how high it hangs, how far it went, and what holds it. */
function bentText(world: World, s: Plan['soft'][number], i: number) {
  const p = world.bent(i);
  const z = s.held.map((_, k) => p[k * 3 + 2]);
  const far = Math.max(...s.form.points.map((q, k) => Math.hypot(...q.map((v, c) => p[k * 3 + c] - v))));
  const by = [...new Set(s.held.filter((h) => h !== null))].map((h) => (h < 0 ? 'the world' : world.plan.parts[h].name));
  return { name: s.body.name, shape: s.body.id, as: s.form.kind, kg: kilos(s.mass), lowest: r1(Math.min(...z) - s.form.radius), highest: r1(Math.max(...z) + s.form.radius), furthest: r1(far), ...(by.length ? { heldBy: by } : { loose: 'Nothing holds it: a shape drawn a little into it, or a fixed joint at a spot, would.' }) };
}

const unitOf = (j: Joint) => (j.kind === 'slider' ? 'mm' : 'degrees');

export async function tryOut(doc: Doc, a: TryArgs) {
  const seconds = number(a.seconds, 'seconds', 0.1, LONGEST) ?? 3;
  const gravity = number(a.gravity, 'gravity', 0, 100) ?? EARTH;
  const drop = number(a.drop, 'drop', 0, 5000) ?? 0;
  const tilt = a.tilt ? { degrees: number(a.tilt.degrees, 'tilt.degrees', 0, 80) ?? 0, towards: number(a.tilt.towards, 'tilt.towards', -360, 360) ?? 0 } : undefined;
  const air = a.air === true;
  const ambientC = number(a.ambientC, 'ambientC (°C)', -273, 3000) ?? ROOM_C;
  const airDensity = number(a.airDensity, 'airDensity (kg/m³)', 0, 10);
  const launch = a.launch
    ? { speed: number(a.launch.speed, 'launch.speed (m/s)', 0, 500) ?? 0, towards: number(a.launch.towards, 'launch.towards', -360, 360) ?? 0, climb: number(a.launch.climb, 'launch.climb', -90, 90) ?? 0 }
    : undefined;
  const aero = a.aero
    ? {
        ...(a.aero.wing !== undefined ? { wing: a.aero.wing === true } : {}),
        ...(a.aero.clMax !== undefined ? { clMax: number(a.aero.clMax, 'aero.clMax', 0, 3) } : {}),
        ...(a.aero.cl0 !== undefined ? { cl0: number(a.aero.cl0, 'aero.cl0', -1, 1) } : {}),
        ...(a.aero.cd0 !== undefined ? { cd0: number(a.aero.cd0, 'aero.cd0', 0, 5) } : {}),
        ...(a.aero.area !== undefined ? { area: number(a.aero.area, 'aero.area (cm²)', 0.001, 1e7) } : {}),
        ...(a.aero.span !== undefined ? { span: number(a.aero.span, 'aero.span (m)', 0.001, 100) } : {}),
      }
    : undefined;
  const wind = a.wind ? { speed: number(a.wind.speed, 'wind.speed (m/s)', 0, 60) ?? 0, towards: number(a.wind.towards, 'wind.towards', -360, 360) ?? 0 } : undefined;
  const plan = planOf(doc, { bends: true });
  const about = aboutOf(plan, doc.groups);
  if (!plan.parts.length && !plan.soft.length) return fail('There is nothing visible to try.', 'Add a shape first.');
  const partOf = (id: unknown, what: string): number => {
    const members = doc.groups.find((g) => g.id === id)?.bodyIds ?? [String(id)];
    const found = members.map((m) => plan.partOf.get(m)).find((n) => n !== undefined);
    const bends = plan.soft.find((x) => members.includes(x.body.id));
    if (found === undefined && bends) return fail(`${what}: ${bends.body.name} bends, so it has no one place or lean to name.`, 'Name what it is tied to or lies on; the report says how high it hangs and how far it went.');
    return found ?? fail(`${what}: no visible shape "${String(id)}".`, `Shapes: ${doc.bodies.filter((b) => b.visible).slice(0, 12).map((b) => `${b.id} (${b.name})`).join(', ')}`);
  };
  const jointOf = (id: unknown): Joint => plan.joints.find((p) => p.joint.id === id)?.joint ?? fail(`No joint "${String(id)}" that can move.`, `Joints: ${plan.joints.map((p) => `${p.joint.id} (${p.joint.name})`).join(', ') || 'none'}`);

  // What is asked of it is checked before anything runs.
  const top = (id: string, part: number): V3 => {
    const g = doc.groups.find((x) => x.id === id);
    const { box } = plan.parts[part];
    const shape = !g && plan.parts[part].bodies.find((b) => b.id === id);
    const xs = shape && !shape.frame ? shape.points : null;
    const middle = (k: 0 | 1) => (xs ? (Math.min(...xs.map((p) => (k ? p.y : p.x))) + Math.max(...xs.map((p) => (k ? p.y : p.x)))) / 2 : (box.min[k] + box.max[k]) / 2);
    return [middle(0), middle(1), shape && !shape.frame ? (shape.elevation ?? 0) + shape.extrusionHeight : box.max[2]];
  };
  const loads = (a.loads ?? []).map((l) => {
    const part = partOf(l.on, 'loads');
    return { part, at: top(l.on, part), kg: number(l.kg, 'kg', 0, 1e5) ?? fail('Each load needs kg.') };
  });
  const pushes = (a.pushes ?? []).map((p) => {
    const part = partOf(p.on, 'pushes');
    const n = number(p.newtons, 'newtons', 0, 1e6) ?? fail('Each push needs newtons.');
    const way = typeof p.towards === 'number' ? (p.towards * Math.PI) / 180 : p.towards === 'up' ? 'up' : p.towards === 'down' ? 'down' : fail('towards must be degrees round from x (0 right, 90 away, 180 left, 270 to the front), "up" or "down".');
    const force: V3 = way === 'up' ? [0, 0, n] : way === 'down' ? [0, 0, -n] : [n * Math.cos(way), n * Math.sin(way), 0];
    const from = number(p.from, 'from', 0, LONGEST) ?? 0;
    return { part, at: plan.parts[part].centre, force, from, until: from + (number(p.seconds, 'seconds', 0, LONGEST) ?? 0.5) };
  });
  const expected = (a.expect ?? []).map((e) => {
    if (e.what === 'reaches') return { ...e, joint: jointOf(e.joint), value: number(e.value, 'value', -1e6, 1e6) ?? fail('"reaches" needs a value (degrees or mm).') };
    if (!['stands', 'stays', 'moves'].includes(e.what)) return fail('what must be "stands", "stays", "moves" or "reaches".');
    return { ...e, joint: undefined, part: partOf(e.shape, 'expect'), value: number(e.value, 'value', 0, 1e6) ?? (e.what === 'moves' ? 1 : 2) };
  });

  const user = a.person === undefined ? null : userOf(plan, about, a.person);
  const riders = user?.rider ? [user.rider] : undefined;
  await initPhysics();
  let world: World;
  try {
    world = new World(plan, { gravity, tilt, drop, motors: a.motors, wind, air, airDensity, aero, launch, riders, ...(about.floats ? { water: about.floats } : {}) });
  } catch (e) {
    if (e instanceof PhysicsError) return fail(e.message);
    throw e;
  }
  try {
    const circuit = a.motors === false ? null : wireUp(world, doc.circuit, doc.joints);
    if (user?.uses) {
      const before = world.before;
      const w = world;
      w.before = (dt) => { before?.(dt); user.uses!.step(w, dt); };
    }
    if (a.upright ?? user?.uses?.level) world.setUpright(about.body);
    for (const l of loads) world.push(l.part, l.at, [0, 0, -l.kg * EARTH]);
    for (const p of pushes) world.push(p.part, p.at, p.force, p.from, p.until);
    const m = new THREE.Matrix4();
    const most = plan.parts.map(() => 0);
    const reach = new Map(plan.joints.map((p) => [p.joint.id, { least: 0, most: 0 }]));
    const began = Date.now();
    let pause = Date.now();
    let settled: number | null = null;
    while (world.time < seconds - 1e-6 && !world.broke && Date.now() - began < PATIENCE) {
      world.advance(0.02);
      plan.parts.forEach((p, i) => !p.fixed && (most[i] = Math.max(most[i], gone(world, plan, i, m))));
      for (const [id, r] of reach) {
        const v = world.joint(id) ?? 0;
        r.least = Math.min(r.least, v);
        r.most = Math.max(r.most, v);
      }
      settled = world.still ? settled ?? Math.max(0, world.time - 0.4) : null;
      // The server has other people to answer while this runs.
      if (Date.now() - pause > 12) {
        await new Promise((go) => setTimeout(go, 0));
        pause = Date.now();
      }
    }
    const lean = (i: number) => {
      const [w, x, y] = world.pose(i).turn;
      return { up: Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (x * x + y * y)))) * (180 / Math.PI), all: 2 * Math.acos(Math.min(1, Math.abs(w))) * (180 / Math.PI) };
    };
    // How high it was let go above the floor: that is the height a glide starts from.
    const ground = Math.min(0, ...plan.parts.map((p) => p.box.min[2]));
    const parts = plan.parts.map((p, i) => {
      const { at } = world.pose(i);
      const far = p.fixed ? 0 : gone(world, plan, i, m);
      const tip = p.fixed ? { up: 0, all: 0 } : lean(i);
      const fly = world.flying.find((f) => f.part === i);
      const glide = fly ? glideOf(fly.aero, p.mass, airDensity ?? AIR, gravity, Math.max(0, fly.from[2] - ground) * 0.001) : null;
      // Warmth: a threshold, not a thermal simulation. Said only when it is past a material's softening point.
      const warm = p.pieces.length ? warmthOf(p.pieces[0].matter, ambientC) : null;
      return {
        name: p.name,
        shapes: p.bodies.slice(0, 8).map((b) => b.id),
        ...(p.bodies.length > 8 ? { andMore: p.bodies.length - 8 } : {}),
        kg: kilos(p.mass),
        ...(fly
          ? {
              air: {
                wing: fly.aero.wing,
                area: Number((fly.aero.area / 100).toPrecision(3)),
                span: Number(fly.aero.span.toPrecision(3)),
                cl: fly.aero.clMax,
                cd: fly.aero.cd0,
                from: fly.aero.from,
                distance: r1(fly.distance),
                drop: r1(fly.drop),
                glideRatio: fly.drop > 1 ? Number((fly.distance / fly.drop).toPrecision(3)) : null,
                sinkRate: Number(fly.sink.toPrecision(3)) || 0,
                peakSpeed: Number(fly.peakSpeed.toPrecision(3)) || 0,
                liftShare: Number(fly.liftShare.toPrecision(2)) || 0,
                glided: fly.aero.wing && fly.liftShare >= 0.5 && fly.distance > Math.max(fly.drop, 1),
                ...(glide ? { glide } : {}),
              },
            }
          : {}),
        ...(p.fixed
          ? { fixed: true }
          : { moved: r1(far), ...(most[i] > far + 1 ? { furthest: r1(most[i]) } : {}), turned: r1(tip.all), tipped: tip.up > 15, end: { x: r1(at[0]), y: r1(at[1]), z: r1(at[2]) } }),
        ...(warm && warm.soft ? { soft: `${p.pieces[0].matter.name} is at or past its softening point (${warm.softenC} °C)` } : {}),
      };
    });
    const checks = expected.map((e) => {
      if (e.joint) {
        const r = reach.get(e.joint.id)!;
        const got = e.value < 0 ? r.least : r.most;
        return { check: `${e.joint.name} reaches ${e.value} ${unitOf(e.joint)}`, pass: !world.broke && (e.value < 0 ? got <= e.value + 0.5 : got >= e.value - 0.5), got: r1(got) };
      }
      const i = (e as { part: number }).part;
      const p = plan.parts[i];
      const far = p.fixed ? 0 : gone(world, plan, i, m);
      if (e.what === 'stands') return { check: `${p.name} stays standing`, pass: !world.broke && lean(i).up <= 15, got: `leans ${r1(lean(i).up)} degrees` };
      if (e.what === 'stays') return { check: `${p.name} stays within ${e.value} mm of where it is drawn`, pass: !world.broke && far <= e.value, got: r1(far) };
      return { check: `${p.name} moves at least ${e.value} mm`, pass: !world.broke && most[i] >= e.value, got: r1(most[i]) };
    });
    return {
      seconds: r1(world.time),
      settled: settled === null ? 'still moving at the end' : `at rest after ${r1(settled)} s`,
      ...(air ? { air: `Still air at ${airDensity ?? 1.225} kg/m³. Lift and drag from handbook figures: an estimate to watch and compare, not a wind tunnel.` } : {}),
      ...(ambientC !== ROOM_C ? { ambientC, warmth: `Tried at ${ambientC} °C. Warmth is a threshold against each material's softening point, not a thermal simulation: nothing here works out how a part heats up.` } : {}),
      ...(user ? { person: { fits: fitText(user.who, { hands: 0, feet: 0 }), does: user.uses?.says ?? 'They only sit or stand on it: there is nothing on it for them to work.', ...(about.body >= 0 ? { carriedIt: `${Math.round(plan.parts[about.body].fixed ? 0 : gone(world, plan, about.body, m))} mm` } : {}) } } : {}),
      ...(about.floats ? { water: about.floats.level >= about.floats.hull.rim ? 'It is heavier than the water it can push away, so it goes down.' : `It floats, with the water ${Math.round(about.floats.level - Math.min(...about.floats.hull.columns.map((c) => c.low)))} mm up its hull${user ? ' before anybody gets in' : ''}.` } : {}),
      ...(checks.length ? { passed: `${checks.filter((c) => c.pass).length} of ${checks.length}`, checks } : {}),
      parts,
      ...(plan.soft.length ? { bends: plan.soft.map((s, i) => bentText(world, s, i)) } : {}),
      ...(plan.joints.length
        ? {
            joints: plan.joints.map(({ joint }) => {
              const r = reach.get(joint.id)!;
              return { id: joint.id, name: joint.name, kind: joint.kind, from: r1(r.least), to: r1(r.most), end: r1(world.joint(joint.id) ?? 0), unit: unitOf(joint), ...carriesOf(world, joint.id) };
            }),
          }
        : {}),
      ...(circuit ? { circuit: circuitReport(circuit, doc.joints) } : {}),
      ...(plan.stuck.length ? { takenAsOnePiece: plan.stuck.slice(0, 12).map((s) => `${s.a} and ${s.b} overlap`) } : {}),
      ...(about.balances ? { balance: a.upright ? 'It was held upright, as a rider would.' : 'It stands on wheels in one line, so nothing but a rider keeps it up: give upright: true to try how it goes with one.' } : {}),
      ...(world.notes.length || world.broke || world.time < seconds - 0.05 ? { notes: [...world.notes, ...(world.broke ? ['It flew apart: something is forced into the same place as something else, or a motor is far too strong. What came before that is above.'] : world.time < seconds - 0.05 ? ['Too much is touching to work all of it out in time; it was stopped early.'] : [])] } : {}),
      estimate: air ? 'Rigid shapes with handbook weights, grip and a flat-plate wing: good for whether it stands, swings and glides, not a safety test or a wind tunnel. Nothing in the model was changed.' : 'Rigid shapes with handbook weights and grip: good for whether it stands, swings and clears, not a safety test. Nothing in the model was changed.',
    };
  } finally {
    world.dispose();
  }
}
