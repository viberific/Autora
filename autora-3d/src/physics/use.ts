/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { About } from './about';
import { AIR } from './aero';
import type { Person } from './person';
import type { Plan } from './plan';
import { solidOf } from './solid';
import { worker, workedBy } from './worked';
import type { World } from './world';

/**
 * How somebody uses what they are put on, worked out from the thing itself: what turns, rolls, floats or flies, and what their hands and
 * feet can get at. Pedals are trodden, a bar that rocks is pulled, a board on wheels is kicked along, a cart is pushed from behind, oars
 * are rowed, a swing is pumped, and where there is an engine or a propeller it is started. They only ever push on it with what a body (or
 * its engine) has: what comes of it is the mechanics' doing. New things need nothing here as long as they move in one of these ways.
 */
export interface Using {
  /** What they do with it, in a sentence. */
  says: string;
  /** Called at every step: pushes on the world, and moves their hands and feet (`who.act`). */
  step: (world: World, dt: number) => void;
  /** They keep it level while they use it, as anybody does who balances or steers. */
  level?: boolean;
}

const G = 9.81;
const UP = new THREE.Vector3(0, 1, 0);
const MM = 0.001;
const PROPS = /\b(prop(eller)?|rotor|air ?screw|main ?rotor)s?\b/;
const WINGS = /\bwings?\b/;
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-\d.]+/g, ' ').toLowerCase();
const scene = (v: ArrayLike<number>) => new THREE.Vector3(v[0], v[2], -v[1]);
const model = (v: THREE.Vector3): [number, number, number] => [v.x, -v.z, v.y];
const ease = (now: number, most: number) => Math.max(0, Math.min(1, (1 - now / most) * 2.5));

/** A hand or foot that goes out to a spot, stays on it while what they are on goes by, and comes back. */
class Limb {
  phase: 'home' | 'out' | 'on' | 'back' = 'home';
  at: THREE.Vector3 | null = null;
  private t = 0;
  private from = new THREE.Vector3();
  private spot = new THREE.Vector3();
  constructor(private readonly home: (m: THREE.Matrix4) => THREE.Vector3, private readonly goal: (m: THREE.Matrix4) => THREE.Vector3, private readonly lift: number) {}
  begin() { if (this.phase === 'home') { this.phase = 'out'; this.t = 0; } }
  /** `behind`: how far past the spot they have got. True while it pushes. */
  step(dt: number, m: THREE.Matrix4, behind: (spot: THREE.Vector3) => number, reach: number): boolean {
    this.t += dt;
    const go = (a: THREE.Vector3, b: THREE.Vector3, k: number) => { const s = k * k * (3 - 2 * k); this.at = a.clone().lerp(b, s).addScaledVector(UP, Math.sin(Math.PI * s) * this.lift); };
    if (this.phase === 'out') {
      const k = Math.min(1, this.t / 0.28);
      this.spot.copy(this.goal(m));
      go(this.home(m), this.spot, k);
      if (k === 1) { this.phase = 'on'; this.t = 0; }
    } else if (this.phase === 'on') {
      this.at = this.spot.clone();
      if (this.t > 0.55 || behind(this.spot) > reach) { this.phase = 'back'; this.t = 0; this.from.copy(this.spot); }
      return true;
    } else if (this.phase === 'back') {
      const k = Math.min(1, this.t / 0.32);
      go(this.from, this.home(m), k);
      if (k === 1) { this.phase = 'home'; this.at = null; }
    }
    return false;
  }
}

/** What they do with what they are on, or null when it is only to sit or stand on. */
export function useOf(plan: Plan, about: About, who: Person): Using | null {
  const base = who.seat.part;
  const s = who.scale;
  const k = s * s;
  const body = base >= 0 ? (about.body >= 0 && about.wheels.length + (about.floats ? 1 : 0) > 0 ? about.body : base) : -1;
  const free = body >= 0 && !plan.parts[body].fixed;
  const ahead = (who.along ?? who.facing).clone().setY(0).normalize();
  const named = (test: RegExp) => plan.parts.flatMap((p, i) => (test.test(words(p.name)) || p.bodies.some((b) => test.test(words(b.name))) ? [i] : []));
  const jointOf = (part: number) => plan.joints.find((j) => !j.joint.close && j.joint.kind === 'hinge' && (j.a === part || j.b === part));
  const engine = plan.joints.some((j) => j.joint.motor && !j.joint.close);
  const all = plan.parts.reduce((sum, p) => sum + (p.fixed ? 0 : p.mass), 0) + (base >= 0 && !who.pushes ? 75 * s ** 3 : 0);

  /** Where the thing heads now, level, and how fast it goes that way. */
  const way = (m: THREE.Matrix4) => ahead.clone().transformDirection(m).setY(0).normalize();
  const pace = (world: World, dir: THREE.Vector3) => scene(world.going(body)).dot(dir);
  const shove = (world: World, dir: THREE.Vector3, force: number) => world.lean(body, plan.parts[body].centre, model(dir.clone().multiplyScalar(force)), [0, 0, 0], false);
  /** Hands and feet are moved a few times a frame and not at every step of the mechanics. */
  const now = (act: NonNullable<Person['act']>) => { who.act = act; };

  const swing = base >= 0 ? pump(plan, about, who) : null;
  if (swing) return swing;

  const work = worker(plan, who);

  // ---- In the air -------------------------------------------------------------------------------------------------------
  const props = named(PROPS).filter((i) => i !== body && jointOf(i));
  const wings = plan.parts.flatMap((p) => p.bodies).filter((b) => WINGS.test(words(b.name))).flatMap((b) => solidOf(b) ?? []);
  if (free && props.length && !about.floats) {
    const spun = props.map((i) => ({ i, joint: jointOf(i)!.joint }));
    const lifts = spun.filter((p) => Math.abs(p.joint.axis[2]) > 0.8 * Math.hypot(...p.joint.axis));
    const area = wings.reduce((sum, w) => sum + (w.box.max[0] - w.box.min[0]) * (w.box.max[1] - w.box.min[1]) * 0.85, 0) * 1e-6;
    const weight = all * G;
    const high = Math.max(1.5, about.size * MM * 0.6);
    const start = plan.parts[body].centre[2];
    // A plane drawn solid, of nothing in particular, is far too heavy for its wings: it is taken to leave the ground at the speed one its size does.
    const said = plan.parts[body].bodies.some((b) => b.physical?.madeOf || b.physical?.density);
    const leaves = 2.2 * Math.sqrt(G * about.size * MM);
    let begun = false;
    const full = 9000;
    return {
      says: lifts.length ? 'They start it up, and it lifts off and hovers.' : area > 0 ? 'They start the propeller and roll along until the wings carry it.' : 'They start the propeller, and it pulls them along.',
      level: true,
      step(world) {
        if (!begun) { begun = true; for (const p of spun) if (!p.joint.motor) world.spin(p.joint.id, full); }
        const turning = Math.min(1, spun.reduce((sum, p) => sum + Math.abs(world.rate(p.joint.id) ?? 0), 0) / spun.length / (((p) => (p?.motor ? Math.max(1, p.motor.speed * 6 * Math.PI / 180) : full * Math.PI / 180))(spun[0].joint)));
        const m = world.moved(body);
        const dir = way(m);
        const v = scene(world.going(body));
        const up = (world.pose(body).at[2] - start) * MM;
        // The pilot holds a height: more lift below it and less above, never more than there is.
        const hold = (most: number) => Math.max(0, Math.min(most, weight * (1 + 0.7 * (high - up) - 1.1 * v.y)));
        if (lifts.length) world.lean(body, plan.parts[body].centre, [0, 0, hold(weight * 1.25 * turning * turning)], [0, 0, 0], false);
        else {
          const fast = Math.max(0, v.dot(dir));
          shove(world, dir, weight * 0.45 * turning * turning * ease(fast, 2 * leaves) - 0.5 * AIR * Math.max(area, 0.5) * 0.06 * fast * fast);
          const most = Math.max(0.5 * AIR * area * 1.4 * fast * fast, said || !area ? 0 : weight * 1.2 * (fast / leaves) ** 2);
          if (most > weight * 1.05 || up > 0.05) world.lean(body, plan.parts[body].centre, [0, 0, hold(most)], [0, 0, 0], false);
        }
      },
    };
  }

  // ---- On the water ----------------------------------------------------------------------------------------------------
  if (free && about.floats) {
    if (props.length || engine) {
      const spun = props.map((i) => jointOf(i)!.joint);
      let begun = false;
      return {
        says: 'They start the engine, and its screw drives them along.', level: true,
        step(world) {
          if (!begun) { begun = true; for (const j of spun) if (!j.motor) world.spin(j.id, 3600); }
          const dir = way(world.moved(body));
          shove(world, dir, all * 1.2 * ease(pace(world, dir), 6));
        },
      };
    }
    const oars = row(plan, who, body, ahead);
    if (oars) return oars;
    const side = new THREE.Vector3().crossVectors(ahead, UP).normalize();
    const box = plan.parts[body].box;
    const half = Math.min(700 * s, ((box.max[0] - box.min[0]) * Math.abs(side.x) + (box.max[1] - box.min[1]) * Math.abs(side.z)) / 2 + 40 * s);
    const level = about.floats.level;
    const rest = who.seat.at.clone().addScaledVector(ahead, 260 * s).addScaledVector(UP, 260 * s);
    const hands = [-1, 1].map((i) => new Limb((m) => rest.clone().addScaledVector(side, i * 180 * s).applyMatrix4(m), (m) => who.seat.at.clone().addScaledVector(ahead, 420 * s).addScaledVector(side, i * half).applyMatrix4(m).setY(level - 60 * s), 120 * s));
    let [turn, since] = [0, 0];
    return {
      says: 'They paddle it along with their hands.', level: true,
      step(world, dt) {
        const m = world.moved(body);
        const dir = way(m);
        if (hands.every((h) => h.phase === 'home') && (since += dt) > 0.1) { since = 0; hands[turn = 1 - turn].begin(); }
        const here = who.seat.at.clone().applyMatrix4(m);
        const pushing = hands.map((h) => h.step(dt, m, (spot) => here.dot(dir) - spot.dot(dir), 350 * s)).some(Boolean);
        if (pushing) shove(world, dir, 90 * k * ease(pace(world, dir), 1.6));
        now({ hands: hands.map((h, i) => h.at ?? rest.clone().addScaledVector(side, (i * 2 - 1) * 180 * s).applyMatrix4(m)) });
      },
    };
  }

  if (work) return { says: work.legs ? 'They pedal it.' : 'They work it by hand.', step: work };

  // ---- On wheels ----------------------------------------------------------------------------------------------------------
  const head = new THREE.Vector3(Math.cos((about.heading * Math.PI) / 180), 0, -Math.sin((about.heading * Math.PI) / 180));
  const rolls = free && about.wheels.length > 0 && Math.abs(head.dot(ahead)) > 0.6;
  if (engine) return { says: 'They start its motor.', step: () => {} };
  if (!rolls) return null;
  const floor = who.floor ?? 0;
  const side = new THREE.Vector3().crossVectors(ahead, UP).normalize();
  const span = (d: THREE.Vector3) => { const { min, max } = plan.parts[base].box; return Math.abs(d.x) * (max[0] - min[0]) + Math.abs(d.z) * (max[1] - min[1]); };
  const ankle = 85 * s;

  if (who.pushes) {
    const feet = who.feet.map((f) => f.at.clone());
    const spots = feet.map((f) => f.clone());
    let [going, t] = [-1, 0];
    const from = new THREE.Vector3();
    return {
      says: 'They walk behind it and push.',
      step(world, dt) {
        const m = world.moved(base);
        const dir = way(m);
        const v = pace(world, dir);
        shove(world, dir, 160 * k * ease(v, 1.25));
        const under = feet.map((f) => f.clone().applyMatrix4(m).setY(f.y));
        const late = spots.map((p, i) => under[i].dot(dir) - p.dot(dir));
        if (going < 0 && Math.max(...late) > 130 * s) { going = late[0] > late[1] ? 0 : 1; t = 0; from.copy(spots[going]); }
        const shown = spots.map((p) => p.clone());
        if (going >= 0) {
          const u = Math.min(1, (t += dt) / Math.max(0.2, Math.min(0.5, (0.3 * s) / Math.max(0.3, v))));
          const to = under[going].clone().addScaledVector(dir, 210 * s);
          shown[going].copy(from).lerp(to, u * u * (3 - 2 * u)).addScaledVector(UP, Math.sin(Math.PI * u) * 90 * s);
          if (u === 1) { spots[going].copy(to); going = -1; }
        }
        now({ feet: shown });
      },
    };
  }

  const deep = who.posture === 'stands' ? Math.max(0, who.seat.at.y - floor) : 0;
  const reachable = who.posture === 'stands' ? deep < 320 * s : who.seat.at.y - floor < 720 * s && !plan.parts[base].bodies.some((b) => /\b(floor|footwell|cabin|cockpit|chassis)\b/.test(words(b.name)));
  if (reachable) {
    const stands = who.posture === 'stands';
    // The foot further back does the kicking; sitting, they both do, in turn.
    const rear = who.feet[0].at.dot(ahead) < who.feet[1].at.dot(ahead) ? 0 : 1;
    const out = stands ? (Math.abs(who.facing.dot(ahead)) > 0.7 ? side.clone().multiplyScalar(rear * 2 - 1) : who.facing.clone()) : side;
    const wide = span(out) / 2 + 75 * s;
    const middle = plan.parts[base].box;
    const centre = new THREE.Vector3((middle.min[0] + middle.max[0]) / 2, 0, -(middle.min[1] + middle.max[1]) / 2);
    const limb = (i: number) => new Limb(
      (m) => who.feet[i].at.clone().applyMatrix4(m).addScaledVector(UP, who.feet[i].over ?? 0),
      (m) => {
        const at = stands ? who.seat.at.clone().addScaledVector(out, centre.clone().sub(who.seat.at).dot(out) + wide).addScaledVector(ahead, 190 * s) : who.seat.at.clone().addScaledVector(ahead, 470 * s).addScaledVector(side, (i * 2 - 1) * 130 * s);
        return at.applyMatrix4(m).setY(floor + ankle);
      },
      stands ? 110 * s + deep : 60 * s,
    );
    const legs = stands ? [limb(rear)] : [limb(0), limb(1)];
    const which = stands ? [rear] : [0, 1];
    const top = (stands ? 2.4 : 1.6) * Math.sqrt(s);
    let [turn, rest, down, kicks, gliding] = [0, 0.25, 0, 0, false];
    return {
      says: stands ? 'They kick it along with one foot, and glide.' : 'They push it along with their feet.',
      level: about.balances,
      step(world, dt) {
        const m = world.moved(base);
        const dir = way(m);
        const v = pace(world, dir);
        const upright = new THREE.Vector3(0, 1, 0).transformDirection(m).y > 0.8 && m.elements[13] < 80 * s;
        rest += dt;
        // A few kicks, then they let it roll, and kick again when it has slowed.
        if (gliding && v < top * 0.3) { gliding = false; kicks = 0; }
        if (!gliding && (kicks >= 4 || v > top * 0.92)) gliding = legs.every((l) => l.phase === 'home');
        if (upright && !gliding && legs.every((l) => l.phase === 'home') && rest > 0.12) { turn = (turn + 1) % legs.length; legs[turn].begin(); kicks++; }
        const here = who.seat.at.clone().applyMatrix4(m).addScaledVector(dir, stands ? 0 : 300 * s);
        let pushing = false;
        legs.forEach((l) => { if (l.step(dt, m, (spot) => here.dot(dir) - spot.dot(dir), (stands ? 330 : 120) * s)) pushing = true; if (l.phase !== 'home') rest = 0; });
        if (pushing && upright) shove(world, dir, Math.min(all * 2.2, (stands ? 190 : 130) * k) * ease(v, top));
        const want = legs.some((l) => l.phase !== 'home') ? 1 : 0;
        down += (want - down) * Math.min(1, dt * 9);
        const feet: (THREE.Vector3 | null)[] = [null, null];
        legs.forEach((l, n) => { feet[which[n]] = l.at; });
        now({ feet, sink: stands ? down * (deep * 0.9 + 35 * s) : 0, turn: stands && Math.abs(who.facing.dot(ahead)) < 0.7 ? down * 0.95 : 0 });
      },
    };
  }

  // Somebody at the wheel of what has an engine nobody drew: the wheels behind are driven.
  const fore = (i: number) => scene(plan.parts[i].centre).dot(ahead);
  const mean = about.wheels.reduce((sum, i) => sum + fore(i), 0) / about.wheels.length;
  const driven = about.wheels.filter((i) => fore(i) <= mean + 1).flatMap((i) => {
    const j = plan.joints.find((p) => !p.joint.close && p.joint.kind === 'hinge' && !p.joint.follows && (p.a === i || p.b === i));
    const box = plan.parts[i].box;
    return j ? [{ id: j.joint.id, radius: ((box.max[2] - box.min[2]) / 2) * MM, sense: (j.a === i ? 1 : -1) * (Math.sign(scene(j.joint.axis).dot(UP.clone().cross(ahead))) || 1) }] : [];
  });
  if (!driven.length) return null;
  return {
    says: 'They start it up and drive.', level: about.balances,
    step(world) {
      const v = pace(world, way(world.moved(body)));
      for (const w of driven) world.effortOn(w.id, (w.sense * all * 2 * w.radius * ease(v, 7 * Math.sqrt(s))) / driven.length);
    },
  };
}

/** A seat that hangs or rocks: they swing their weight with it, and it goes higher until it is as high as anybody likes. */
function pump(plan: Plan, about: About, who: Person): Using | null {
  const floor = Math.min(0, ...plan.parts.map((p) => p.box.min[2]));
  // What it hangs from: bolted down, or standing on its own feet.
  const still = (i: number) => i < 0 || plan.parts[i].fixed || (!about.wheels.includes(i) && plan.parts[i].box.min[2] < floor + 20);
  if (still(who.seat.part)) return null;
  let from = [who.seat.part];
  const seen = new Set(from);
  let pin: Plan['joints'][number] | null = null;
  while (from.length && !pin) {
    const next: number[] = [];
    for (const i of from) for (const j of plan.joints) {
      if (j.joint.close || (j.a !== i && j.b !== i)) continue;
      const other = j.a === i ? j.b : j.a;
      if (still(other)) { if (j.joint.kind === 'hinge' && !j.joint.motor && Math.abs(j.joint.axis[2]) < 0.4) pin = j; continue; }
      if (!seen.has(other)) { seen.add(other); next.push(other); }
    }
    from = next;
  }
  if (!pin || pin.joint.follows) return null;
  const at = scene(pin.joint.at);
  const arm = who.seat.at.distanceTo(at);
  const hangs = at.y > who.seat.at.y + arm * 0.5;
  // What turns on a pin under the seat is a stool, or a seesaw: that one is rocked, if it is not too steep to rock.
  if (!hangs && arm < 200 * who.scale) return null;
  const id = pin.joint.id;
  const effort = 75 * who.scale ** 3 * G * arm * MM * (hangs ? 0.09 : 0.35);
  let [sense, t] = [1, 0];
  return {
    says: hangs ? 'They swing on it, and go higher with each swing.' : 'They rock it to and fro.',
    step(world, dt) {
      const rate = world.rate(id) ?? 0;
      const angle = world.joint(id) ?? 0;
      t += dt;
      if (Math.abs(rate) > 0.06) { sense = Math.sign(rate); t = 0; } else if (t > 0.7) { sense = -sense; t = 0; }
      world.effortOn(id, Math.abs(angle) > 32 && Math.sign(angle) === sense ? 0 : sense * effort);
    },
  };
}

/** Oars: what their hands hold that turns on the boat and reaches out over the water. */
function row(plan: Plan, who: Person, body: number, ahead: THREE.Vector3): Using | null {
  const oars = [...new Set(who.hands.flatMap((h) => (h && h.part >= 0 && h.part !== body ? [h.part] : [])))].flatMap((part) => {
    const by = workedBy(plan, part, body);
    if (!by || by.joint.joint.kind !== 'hinge' || by.joint.joint.motor) return [];
    const pin = scene(by.joint.joint.at);
    const hand = who.hands.find((h) => h?.part === part)!;
    // The blade is the far end of it, on the other side of its pin from the hand.
    let [tip, far] = [pin.clone(), 0];
    for (const b of plan.parts[part].bodies) {
      const soup = solidOf(b)?.soup ?? [];
      for (let i = 0; i < soup.length; i += 3) {
        const p = new THREE.Vector3(soup[i], soup[i + 2], -soup[i + 1]);
        const d = p.clone().sub(pin).dot(pin.clone().sub(hand.at).normalize());
        if (d > far) [tip, far] = [p, d];
      }
    }
    if (far < 200 * who.scale) return [];
    const axis = scene(by.joint.joint.axis).normalize();
    const sense = by.joint.a === by.part ? 1 : -1;
    // Which way round takes the blade backwards, past the boat.
    const aft = -Math.sign(axis.clone().cross(tip.clone().sub(pin)).dot(ahead)) || 1;
    return [{ part, id: by.joint.joint.id, tip: model(tip.lerp(pin, 0.08)), way: aft * sense, handle: Math.max(0.15, hand.at.distanceTo(pin) * MM) }];
  });
  if (!oars.length) return null;
  const k = who.scale ** 2;
  let [pulling, t] = [true, 0];
  return {
    says: oars.length > 1 ? 'They row it with both oars.' : 'They scull it with the oar.', level: true,
    step(world, dt) {
      t += dt;
      const swept = (world.joint(oars[0].id) ?? 0) * oars[0].way;
      if (t > 0.25 && (pulling ? swept > 32 : swept < -32) || t > 1.8) { pulling = !pulling; t = 0; }
      for (const o of oars) {
        world.blade(o.part, o.tip, 0.05 * k, !pulling);
        const rate = (world.rate(o.id) ?? 0) * o.way * (pulling ? 1 : -1);
        world.effortOn(o.id, o.way * (pulling ? 220 : -70) * k * o.handle * ease(rate, pulling ? 1.6 : 1.9));
      }
    },
  };
}
