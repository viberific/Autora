/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import * as THREE from 'three';
import type { Joint } from '../types';
import type { Matter } from './matter';
import type { Soft } from './soft';
import { list, type Plan, type PlannedJoint } from './plan';
import { overlapOf, solidOf, type Piece } from './solid';
import { rubbing } from './bearing';
import { tyreStiffness, tyreUnder } from './tyre';
import { WATER, onHull, type Hull } from './water';
import { AIR, aeroOf, airOn, type Aero, type AeroOverride, type Flying } from './aero';
import type { V3 } from './solid';

/**
 * A model come alive: its parts fall, roll, swing on their joints and can be taken hold of. The engine underneath is MuJoCo
 * (Apache-2.0, Google DeepMind), told about the model in its own language: metres, kilograms, z up. Everything asked of a World,
 * and everything it answers, is in the model's own numbers (mm, x right, y away, z up).
 */
let mj: MainModule | null = null;
let starting: Promise<void> | null = null;

/** Starts the physics engine. Safe to call again. `wasmUrl` is where the .wasm file is served from (browsers). */
export function initPhysics(wasmUrl?: string): Promise<void> {
  starting ??= (async () => {
    const { default: load } = await import('@mujoco/mujoco');
    mj = await load(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
  })().catch((e) => {
    starting = null;
    throw e;
  });
  return starting;
}

/** Why a model cannot be tried, said to the person or agent. */
export class PhysicsError extends Error {}

export interface WorldOptions {
  /** m/s². The Earth's by default. */
  gravity?: number;
  /** The ground tips this many degrees, down towards this side (degrees round from x, seen from above). */
  tilt?: { degrees: number; towards: number };
  /** Everything loose starts this far off the ground, mm. */
  drop?: number;
  /** Whether motors are running at the start. */
  motors?: boolean;
  /**
   * Joints a scene drives to a target (Try it's `drive` step), each with the most it may push (N·m for a hinge, N for a slider).
   * They are hung in the tree, never closing a loop, so they can be driven. A drive starts off: `drive()` takes hold.
   */
  drives?: { joint: string; most: number; pace?: number }[];
  /**
   * For watching, never for proving: on a big mechanism, two parts whose joints already decide how they move past each other (a
   * piston in its bore, meshed gears) are not felt for against each other, which is most of the work.
   */
  light?: boolean;
  /** Parts that pass each other here because something else looks whether they fit (physics/tied.ts). */
  untouched?: [number, number][];
  /** The shortest step there is, for what happens fast (gas burning in a cylinder), or a shorter one still, s. */
  fine?: boolean | number;
  /** Air: lift and drag on every part that moves, as a wing (or a blunt body) in still air. Off unless asked for. */
  air?: boolean;
  /** kg/m³, instead of the sea-level 1.225. */
  airDensity?: number;
  /** Figures for this try alone, over the material's and the shape's own. */
  aero?: AeroOverride;
  /** Wind on what bends (a flag, a sail): m/s, and which way it blows, degrees round from x seen from above. */
  wind?: { speed: number; towards?: number };
  /** People (or a load that goes along) carried by a part: their weight and where its middle is, mm as drawn. */
  riders?: { part: number; at: V3; kg: number }[];
  /** The temperature it is tried at, °C (default 20: room temperature). A threshold against each material's softening point, not a thermal simulation. */
  ambientC?: number;
  /** It lies in water up to this height (mm, as drawn), held up by this hull, and not on the ground. */
  water?: { level: number; hull: Hull };
  /** Let go with a throw: m/s along a direction (degrees round from x, and how far up). */
  launch?: { speed?: number; towards?: number; climb?: number };
}

export const EARTH = 9.81;
/** One step, seconds: short enough that a thing the size of a coin rests on the ground without sinking or shivering. */
const STEP = 0.001;
/** The shortest step a design can ask for: what it costs in time is worth it only this far. */
const FINEST = 0.00025;
/** How long a touch takes to be pushed back, in steps. */
const TOUCH = 4;
const MM = 0.001;
const RAD = Math.PI / 180;

/** The step a design needs, seconds: a light part on a strong spring (a valve) would jump through its seat in one ordinary step. */
export function stepOf(plan: Plan, fine: boolean | number = false, light = false): number {
  if (typeof fine === 'number') return fine;
  // Cloth is most of the work and needs no step so short: watched, with nothing sprung about it, it is taken at half the pace.
  if (light && !fine && plan.soft.some((s) => s.form.kind === 'cloth') && !plan.joints.some((p) => p.joint.spring)) return 2 * STEP;
  let need = fine ? FINEST : STEP;
  // A rope with something on it is stiff and light, and little work.
  if (plan.soft.length && plan.soft.every((s) => s.form.kind === 'rope') && plan.soft.some((s) => loadOn(s, plan) > 0)) need = Math.min(need, STEP / 2);
  for (const { joint: j, a, b } of plan.joints) {
    if (!j.spring || j.kind === 'ball') continue;
    for (const i of [a, b]) {
      const p = plan.parts[i];
      if (!p || p.fixed) continue;
      const arm = new THREE.Vector3(...p.centre).sub(new THREE.Vector3(...j.at)).length() * MM;
      const [k, heft] = j.kind === 'slider' ? [j.spring / MM, p.mass] : [(j.spring * MM) / RAD, p.mass * arm * arm + Math.max(...p.inertia.slice(0, 3)) * MM * MM];
      const squeezed = Math.abs((j.rest ?? 0) - (j.start ?? 0)) * (j.kind === 'slider' ? MM : RAD);
      // Not a tenth of a millimetre (or of a degree) in its first step, nor more than a thirtieth of a swing in any.
      const jump = squeezed > 0 ? Math.sqrt((0.1 * (j.kind === 'slider' ? MM : RAD) * heft) / (k * squeezed)) : STEP;
      need = Math.min(need, jump, 0.2 * Math.sqrt(heft / k));
    }
  }
  return STEP / Math.ceil(STEP / Math.max(FINEST, need) - 1e-9);
}

const n = (v: number) => (Math.abs(v) < 1e-12 ? '0' : String(Number(v.toPrecision(9))));
const vec = (v: number[], k = 1) => v.map((x) => n(x * k)).join(' ');

/** Takes the model's z-up numbers to the scene's y-up ones, for a rotation (w, x, y, z). */
const quat = (q: ArrayLike<number>, at = 0) => new THREE.Quaternion(q[at + 1], q[at + 3], -q[at + 2], q[at]);

interface Hold {
  part: number;
  /** Where it was taken hold of, in the part's own numbers (m, from its centre). */
  on: THREE.Vector3;
  /** Where it is being pulled to (m). */
  to: THREE.Vector3;
  /** Carried level, facing the way it did (a scene's step), rather than tugged at by one spot (a hand). */
  level: boolean;
  stand: THREE.Quaternion;
  /** Pulled along the ground, rolling or sliding, and not lifted off it. */
  along?: boolean;
}

/** A joint in the model's own numbers: degrees, or mm. */
const shown = (j: Joint, v: number) => (j.kind === 'slider' ? v / MM : v / RAD);

/** What a try takes as stiffer or tougher than it is: everything here is rigid and nothing breaks. */
function stiffly(plan: Plan): string[] {
  const loose = plan.parts.filter((p) => !p.fixed);
  const named = (test: (m: Matter) => boolean) => [...new Set(loose.filter((p) => p.pieces.some((x) => test(x.matter))).map((p) => p.name))];
  const say = (names: string[]) => (names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : list(names));
  const [soft, brittle] = [named((m) => m.stiff < 250), named((m) => m.crush !== undefined)];
  return [
    ...(soft.length ? [`${say(soft)} ${soft.length > 1 ? 'are' : 'is'} soft, and taken as stiff here: a thin sheet or a long thin thing of it bends when it is set to (physics_set soft), a block does not squash.`] : []),
    ...(brittle.length ? [`${say(brittle)} ${brittle.length > 1 ? 'are' : 'is'} brittle, and whether a fall or a knock breaks ${brittle.length > 1 ? 'them' : 'it'} is not worked out.`] : []),
  ];
}

/** A joint's side of the story: what it carries. */
interface Carried {
  /** The engine's body whose tie to its parent this is, and which way round; or the constraints that close a loop. */
  body: number;
  flip: number;
  loops: number[];
  /** The part the force is told on (the joint's `a`). */
  part: number;
  /** A slider's axis (its joint in the engine): what pushes along it is no load on it. */
  along: number;
  v: number;
  joint: Joint;
  smooth: THREE.Vector3;
  now: number;
  peak: number;
  way: V3;
  /** Newtons times seconds, for what it carried on the whole. */
  sum: number;
}
/** How long a push must last to count, s: a knock shorter than this is as much the engine's stiffness as the machine's. */
const COUNTS = 0.003;
/** Standing on its feet and sinking into place is no work of the machine's. */
const SETTLES = 0.05;

export class World {
  readonly plan: Plan;
  readonly notes: string[];
  /** Seconds since it began. */
  time = 0;
  /** The numbers ran away (two things forced into the same place, a motor far too strong); it stopped there. */
  broke = false;
  private m!: MjModel;
  private d!: MjData;
  private body: number[];
  /** Where each soft shape's points begin among the engine's. */
  private softAt: number[] = [];
  /** Their own ways to move come last of all. */
  private softV = 0;
  private blows: [number, number] = [0, 0];
  private tugged: { soft: number; point: number; to: V3 } | null = null;
  private actuators: string[];
  private jointAt = new Map<string, { q: number; v: number; kind: Joint['kind'] }>();
  /** Which part is at the root of what each part hangs from, and what that whole weighs. */
  private root: number[];
  private heft: number[];
  private held: Hold | null = null;
  /** What drives these joints lets go while a hand has hold of their mechanism: by dof, and by their motors. */
  private slack = new Set<number>();
  private slackMotors = new Map<number, [number, number]>();
  private quiet = 0;
  private size: number;
  /** Pieces that bounce: which body, and how they answer a knock. */
  private springy: { geom: number; body: number; ref: [number, number]; on: boolean }[] = [];
  /** The part that is kept from falling over, as a rider keeps a bicycle; -1 for none. */
  private balanced = -1;
  private loads: { part: number; on: V3; force: V3; from: number; until: number }[] = [];
  /** Driven joints: which actuator and how much it may push. */
  /**
   * Driven joints. A drive holds its joint to the target by a constraint, worked out with every other one (a loop of joints
   * included), and lets go and pushes as hard as it may instead when holding would take more than that.
   */
  private driven = new Map<string, { eq: number; most: number; kind: Joint['kind']; q: number; v: number; target: number | null; rate: number; held: boolean; force: number; over: number; cool: number; onward: number }>();
  private eqStride = 0;
  /** Which part each engine body is (-1: the world). */
  private partOfBody: number[] = [];
  /** Air: each moving part's wing, and how it has flown so far. Empty when there is no air. */
  readonly flying: Flying[] = [];
  private airDensity = AIR;
  /** How long one step of the physics is, seconds. */
  readonly step: number;
  /** Called before each step of the physics: what pushes on joints from outside it (gas in a cylinder, a load) goes in here. */
  private wound = new Map<number, number>();
  before: ((seconds: number) => void) | null = null;
  private pushed = new Map<number, number>();
  /** What a braced joint weighs of itself, by dof. */
  private own = new Map<number, { armature: number; all: number }>();
  /** Joints turned over with no motor of their own, by dof: how fast (rad/s or m/s), what they weigh to turn, and the push it has come to need. */
  private spun = new Map<number, { speed: number; heavy: number; extra: number }>();
  private carried = new Map<string, Carried>();
  /** All that is loose, people included, kg. */
  private all: number;
  private water: { level: number; hull: Hull; kg: number } | null = null;
  /** What dips into the water to push by it: an oar's blade, by part. `flat`: turned so that it slips through. */
  private blades = new Map<number, { on: V3; area: number; flat: boolean }>();
  private airForce = { force: new THREE.Vector3(), torque: new THREE.Vector3() };

  constructor(plan: Plan, options: WorldOptions = {}) {
    if (!mj) throw new PhysicsError('The physics engine is not running yet.');
    if (!plan.parts.length && !plan.soft.length) throw new PhysicsError('There is nothing visible to try.');
    this.plan = plan;
    this.step = stepOf(plan, options.fine, options.light);
    const raise = (o: WorldOptions) => {
      const xml = write(plan, o);
      try {
        this.m = mj!.MjModel.from_xml_string(xml.xml);
      } catch (e) {
        throw new PhysicsError(`This model cannot be tried: ${e instanceof Error ? e.message : String(e)}`);
      }
      this.d = new mj!.MjData(this.m);
      return xml;
    };
    let built = raise(options);
    const bitten = this.bitten(plan, built.root, built.size);
    if (bitten.length) {
      this.d.delete();
      this.m.delete();
      built = raise({ ...options, untouched: [...(options.untouched ?? []), ...bitten] });
    }
    this.softV = this.m.nv - 3 * plan.soft.reduce((sum, s) => sum + s.held.filter((h) => h === null).length, 0);
    this.notes = [...plan.notes, ...built.notes, ...stiffly(plan)];
    this.root = built.root;
    this.size = built.size;
    const id = (kind: 'mjOBJ_BODY' | 'mjOBJ_JOINT', name: string) => mj!.mj_name2id(this.m, mj!.mjtObj[kind].value, name);
    this.body = plan.parts.map((_, i) => id('mjOBJ_BODY', `p${i}`));
    this.softAt = plan.soft.map((_, i) => (this.m.flex_vertadr as ArrayLike<number>)[mj!.mj_name2id(this.m, mj!.mjtObj.mjOBJ_FLEX.value, `s${i}`)]);
    built.tree.forEach((p, i) => {
      const at = id('mjOBJ_JOINT', `j${i}`);
      this.jointAt.set(p.joint.id, { q: this.m.jnt_qposadr[at], v: this.m.jnt_dofadr[at], kind: p.joint.kind });
    });
    built.tree.forEach((p, i) => {
      if (p.joint.kind === 'fixed') return;
      const at = this.jointAt.get(p.joint.id)!;
      const child = built.childs[i];
      this.carried.set(p.joint.id, { body: this.body[child], flip: child === p.a ? 1 : -1, loops: [], part: p.a, along: p.joint.kind === 'slider' ? id('mjOBJ_JOINT', `j${i}`) : -1, v: at.v, joint: p.joint, smooth: new THREE.Vector3(), now: 0, peak: 0, way: [0, 0, -1], sum: 0 });
    });
    for (const [joint, names] of built.loops) {
      const p = plan.joints.find((x) => x.joint.id === joint)!;
      this.carried.set(joint, { body: -1, flip: 1, loops: names.map((name) => mj!.mj_name2id(this.m, mj!.mjtObj.mjOBJ_EQUALITY.value, name)), part: p.a, along: -1, v: -1, joint: p.joint, smooth: new THREE.Vector3(), now: 0, peak: 0, way: [0, 0, -1], sum: 0 });
    }
    this.all = plan.parts.reduce((sum, p) => sum + (p.fixed ? 0 : p.mass), 0) + (options.riders ?? []).reduce((sum, r) => sum + (plan.parts[r.part]?.fixed ? 0 : r.kg), 0);
    this.actuators = built.motors;
    this.eqStride = this.m.neq ? (this.m.eq_data as ArrayLike<number>).length / this.m.neq : 0;
    built.drives.forEach((d, i) => {
      const kind = plan.joints.find((p) => p.joint.id === d.joint)!.joint.kind;
      const at = this.jointAt.get(d.joint)!;
      const eq = mj!.mj_name2id(this.m, mj!.mjtObj.mjOBJ_EQUALITY.value, `drive${i}`);
      this.driven.set(d.joint, { eq, most: d.most, kind, q: at.q, v: at.v, target: null, rate: 0, held: false, force: 0, over: 0, cool: 0, onward: 0 });
    });
    this.partOfBody = Array.from({ length: this.m.nbody }, () => -1);
    this.body.forEach((b, i) => (this.partOfBody[b] = i));
    const [ref, owner] = [this.m.geom_solref, this.m.geom_bodyid];
    for (let i = 0; i < this.m.ngeom; i++) if (ref[i * 2] > 0 && ref[i * 2 + 1] < 0.999) this.springy.push({ geom: i, body: owner[i], ref: [ref[i * 2], ref[i * 2 + 1]], on: true });
    this.heft = plan.parts.map((_, i) => plan.parts.reduce((sum, p, k) => sum + (this.root[k] === this.root[i] && !p.fixed ? p.mass + (options.riders ?? []).reduce((all, r) => all + (r.part === k ? r.kg : 0), 0) : 0), 0));
    if (options.water) this.water = { ...options.water, kg: this.heft[options.water.hull.part] };
    this.airDensity = options.airDensity ?? AIR;
    if (options.air) plan.parts.forEach((p, i) => {
      const aero = p.fixed ? null : aeroOf(p, options.aero);
      if (aero) this.flying.push({ part: i, aero, from: [...p.centre] as V3, top: p.centre[2], distance: 0, drop: 0, peakSpeed: 0, lifted: false, liftShare: 0, sink: 0 });
    });
    this.setMotors(options.motors !== false);
    this.setWind(options.wind);
    this.ease();
    if (options.launch) this.throwAll(options.launch);
  }

  /** Lets every loose part go at a speed and a direction, as a throw: m/s, degrees round from x and how far up. */
  throwAll(launch: { speed?: number; towards?: number; climb?: number }) {
    const speed = launch.speed ?? 0;
    if (!(speed > 0)) return;
    const [round, climb] = [(launch.towards ?? 0) * RAD, (launch.climb ?? 0) * RAD];
    const v = [speed * Math.cos(climb) * Math.cos(round), speed * Math.cos(climb) * Math.sin(round), speed * Math.sin(climb)];
    // Every loose part is thrown, whether or not the air is on: a throw is how a thing is let go.
    this.plan.parts.forEach((p, i) => {
      if (p.fixed) return;
      const b = this.body[i];
      // MuJoCo's own numbers: metres, x right, y away, z up -- the model's own axes, so the throw goes straight in.
      const at = this.m.body_dofadr[b];
      this.d.qvel[at + 0] = v[0];
      this.d.qvel[at + 1] = v[1];
      this.d.qvel[at + 2] = v[2];
    });
    for (const f of this.flying) {
      f.from = [...this.plan.parts[f.part].centre] as V3;
      f.top = f.from[2];
    }
    mj!.mj_forward(this.m, this.d);
  }

  dispose() {
    this.d.delete();
    this.m.delete();
  }

  /** Parts drawn slightly inside each other are let go of each other first, so nothing jumps when time starts. */
  private ease() {
    mj!.mj_forward(this.m, this.d);
    if (this.deepest() > -0.00002) return;
    const g = Array.from(this.m.opt.gravity as ArrayLike<number>);
    const ctrl = Array.from(this.d.ctrl as ArrayLike<number>);
    this.m.opt.gravity.set([0, 0, 0]);
    this.d.ctrl.fill(0);
    for (let i = 0; i < 120; i++) {
      mj!.mj_step(this.m, this.d);
      this.d.qvel.fill(0);
    }
    this.m.opt.gravity.set(g);
    this.d.ctrl.set(ctrl);
    this.d.time = 0;
    mj!.mj_forward(this.m, this.d);
  }

  /** The most any two parts are inside each other now, m (negative: how deep). */
  private deepest(): number {
    let deep = 0;
    this.touching((c) => (deep = Math.min(deep, c.dist)));
    return deep;
  }

  /**
   * Parts held to each other by joints that start inside each other only because of what they touch with: a round hole is made of
   * flats, and a tyre rolls as a full drum though its wheel is in its hole. Drawn clear of each other, they would jam from the
   * first moment, so they are left to pass.
   */
  private bitten(plan: Plan, root: number[], size: number): [number, number][] {
    mj!.mj_forward(this.m, this.d);
    const at = new Map(plan.parts.map((_, i) => [mj!.mj_name2id(this.m, mj!.mjtObj.mjOBJ_BODY.value, `p${i}`), i]));
    const deep = new Map<string, [number, number]>();
    const from = (i: number) => (plan.parts[i].fixed ? -1 : root[i]);
    const slight = 0.05 * MM * Math.min(1, size / (100 * MM));
    this.touching((c) => {
      const [a, b] = c.bodies.map((x) => at.get(x) ?? -1).sort((x, y) => x - y);
      if (a < 0 || a === b || c.dist > -slight || from(a) !== from(b)) return;
      deep.set(`${a},${b}`, [a, b]);
    });
    return [...deep.values()].filter(([a, b]) => plan.parts[a].bodies.every((x) => plan.parts[b].bodies.every((y) => {
      const [s, t] = [solidOf(x), solidOf(y)];
      return !s || !t || overlapOf(s, t) <= 0.0005;
    })));
  }

  private touching(look: (c: { dist: number; bodies: [number, number] }) => void) {
    const all = this.d.contact;
    const of = this.m.geom_bodyid;
    for (let i = 0; i < this.d.ncon; i++) {
      const c = all.get(i);
      if (!c) continue;
      // What a cloth or a rope touches is between it and them.
      if (c.geom[0] >= 0 && c.geom[1] >= 0) look({ dist: c.dist, bodies: [of[c.geom[0]], of[c.geom[1]]] });
      c.delete();
    }
    all.delete();
  }

  /**
   * Drives a joint towards `target` (degrees or mm from where it is drawn), which is itself moving at `rate` a second, pushing
   * at most `most` (N·m, or N). A hand on a crank: it keeps up while that is enough, and falls behind (stalls) when it is not.
   * Null lets go. False when the joint is not one this world drives.
   */
  drive(id: string, target: number | null, most?: number, rate = 0, onward = 0): boolean {
    const d = this.driven.get(id);
    if (!d) return false;
    d.onward = Math.sign(onward);
    if (most !== undefined) d.most = most;
    const unit = d.kind === 'slider' ? MM : RAD;
    if (target === null) {
      d.target = null;
      this.hold(d, false);
      this.d.qfrc_applied[d.v] = 0;
    } else {
      const was = d.target;
      d.target = target * unit;
      d.rate = rate * unit;
      // Taking hold where it is, so nothing jumps.
      if (was === null) this.hold(d, Math.abs(d.target - this.d.qpos[d.q]) < (d.kind === 'slider' ? MM : RAD));
    }
    this.quiet = 0;
    return true;
  }

  private hold(d: { eq: number; held: boolean; over: number; cool: number }, on: boolean) {
    d.held = on;
    d.over = 0;
    d.cool = on ? 0 : 20;
    this.d.eq_active[d.eq] = on ? 1 : 0;
  }

  /** Each step, before it: where each drive holds its joint, or how hard it pushes when it has let go. */
  private steer() {
    for (const d of this.driven.values()) {
      if (d.target === null || this.slack.has(d.v)) continue;
      const q = this.d.qpos[d.q];
      const near = d.kind === 'slider' ? MM : RAD;
      const band = d.kind === 'slider' ? 0.5 * MM : 0.5 * RAD;
      const vband = d.kind === 'slider' ? 0.02 : 0.2;
      const err = d.target - q;
      const derr = d.rate - this.d.qvel[d.v];
      if (d.held) {
        // The force it took to hold it last step; more than it may push for a few steps running, and it lets go.
        d.force = this.constraintForce(d.eq);
        d.over = Math.abs(d.force) > d.most ? d.over + 1 : 0;
        if (d.over > 2 || d.force * d.onward < 0) this.hold(d, false);
      } else {
        if (d.cool > 0) d.cool--;
        if (d.cool === 0 && Math.abs(err) < near && (err * derr < 0 || (Math.abs(err) < 0.1 * near && Math.abs(derr) < 0.1 * vband))) this.hold(d, true);
      }
      if (d.held) {
        this.d.qfrc_applied[d.v] = 0;
        (this.m.eq_data as Float64Array)[d.eq * this.eqStride] = d.target;
      } else {
        d.force = Math.max(-d.most, Math.min(d.most, d.most * (err / band + 0.25 * (derr / vband))));
        // One that only pushes onward (a starter's clutch) lets what outruns it go.
        if (d.force * d.onward < 0) d.force = 0;
        this.d.qfrc_applied[d.v] = d.force;
      }
      d.target += d.rate * this.step;
    }
  }

  /** The force an equality constraint makes on its joint now. */
  private constraintForce(eq: number): number {
    const [type, id, force] = [this.d.efc_type as ArrayLike<number>, this.d.efc_id as ArrayLike<number>, this.d.efc_force as ArrayLike<number>];
    const kind = mj!.mjtConstraint.mjCNSTR_EQUALITY.value;
    for (let i = 0; i < this.d.nefc; i++) if (type[i] === kind && id[i] === eq) return force[i];
    return 0;
  }

  /** After a step: what every joint carries, and how much its bearing rubs because of it. */
  private feel() {
    mj!.mj_rnePostConstraint(this.m, this.d);
    const inner = this.d.cfrc_int as ArrayLike<number>;
    const axes = this.d.xaxis as ArrayLike<number>;
    const speed = this.d.qvel as ArrayLike<number>;
    const [type, id, force] = [this.d.efc_type as ArrayLike<number>, this.d.efc_id as ArrayLike<number>, this.d.efc_force as ArrayLike<number>];
    const equality = mj!.mjtConstraint.mjCNSTR_EQUALITY.value;
    let rows = 0;
    while (rows < this.d.nefc && type[rows] === equality) rows++;
    let rub: Float64Array | null = null;
    const f = new THREE.Vector3();
    const share = Math.min(1, this.step / COUNTS);
    for (const c of this.carried.values()) {
      if (c.body >= 0) {
        f.set(inner[c.body * 6 + 3], inner[c.body * 6 + 4], inner[c.body * 6 + 5]).multiplyScalar(c.flip);
        if (c.along >= 0) {
          const axis = new THREE.Vector3(axes[c.along * 3], axes[c.along * 3 + 1], axes[c.along * 3 + 2]);
          f.addScaledVector(axis, -f.dot(axis));
        }
      } else {
        f.set(0, 0, 0);
        // Three rows to each pinned point: how hard it is pulled along x, y and z.
        for (let i = 0; i + 2 < rows; i++) if (c.loops.includes(id[i])) { f.x += force[i]; f.y += force[i + 1]; f.z += force[i + 2]; i += 2; }
      }
      c.smooth.lerp(f, share);
      c.now = c.smooth.length();
      if (this.d.time > SETTLES) {
        c.sum += c.now * this.step;
        if (c.now > c.peak) {
          c.peak = c.now;
          const q = this.d.xquat;
          const b = this.body[c.part] * 4;
          c.way = c.smooth.clone().applyQuaternion(new THREE.Quaternion(q[b + 1], q[b + 2], q[b + 3], q[b]).invert()).divideScalar(c.now).toArray() as V3;
        }
      }
      const { bearing, resist = 0 } = c.joint;
      if (bearing && c.v >= 0) {
        rub ??= this.m.dof_frictionloss as Float64Array;
        rub[c.v] = resist + rubbing(bearing, c.joint.kind === 'slider', c.now, speed[c.v]);
      }
    }
  }

  /**
   * What a joint carries, N: now, on the whole, and at its hardest, with which way that pushed on its part `a` (as that is drawn).
   * Null for one that is not there, or is held fast.
   */
  bears(id: string): { now: number; mean: number; peak: number; way: V3 } | null {
    const c = this.carried.get(id);
    return c ? { now: c.now, mean: c.sum / Math.max(this.step, this.d.time - SETTLES), peak: c.peak, way: c.way } : null;
  }

  /** Pushes on a joint from outside, from now until told otherwise: N·m, or N for a slider. What holds it is pushed the other way. */
  effortOn(id: string, force: number): boolean {
    const j = this.jointAt.get(id);
    if (!j || j.kind === 'ball' || !Number.isFinite(force)) return false;
    this.pushed.set(j.v, force);
    this.quiet = 0;
    return true;
  }

  /** Turned by an electric motor, this step on: N·m (or N) now, and how much less for each rad/s (or m/s) faster it goes. */
  wind(id: string, effort: number, less: number) {
    const j = this.jointAt.get(id);
    if (!j || j.kind === 'ball' || !Number.isFinite(effort)) return;
    // A light shaft would swing from one side to the other in a step: what the speed-up takes off is worked in at once.
    const heavy = Math.max(1e-12, this.m.dof_M0[j.v]);
    this.wound.set(j.v, effort / (1 + (less * this.step) / heavy));
    if (Math.abs(effort) > 1e-6) this.quiet = 0;
  }

  /** Seconds since it began, to the very step (`time` moves on only at the end of each stretch). */
  get now() { return this.d.time; }

  /** What a joint has to move, kg or kg·m², as it is drawn. */
  heavy(id: string): number | null {
    const j = this.jointAt.get(id);
    return !j || j.kind === 'ball' ? null : Math.max(1e-15, this.own.get(j.v)?.all ?? this.m.dof_M0[j.v]);
  }

  /**
   * A push that grows very quickly as a joint moves (a shut-in liquid): `stiff`, N/m or N·m/rad. A light part on it would swing to
   * and fro many times within one step and shake itself to pieces; it is made as heavy as the step can follow. What holds it, and
   * how fast it goes on the whole, stay the same; only how quickly it gets going does not. Asked for from `before`, at every step.
   */
  brace(id: string, stiff: number) {
    const j = this.jointAt.get(id);
    if (!j || j.kind === 'ball') return;
    const more = Math.max(0, stiff) * this.step ** 2;
    let own = this.own.get(j.v);
    if (!own) this.own.set(j.v, (own = { armature: this.m.dof_armature[j.v], all: this.m.dof_M0[j.v] }));
    const mass = more > 0.02 * own.all ? more : 0;
    if (this.m.dof_armature[j.v] !== own.armature + mass) {
      (this.m.dof_armature as Float64Array)[j.v] = own.armature + mass;
      // A part that hangs on one plain joint has its weight worked out once and for all: there it is told as well.
      (this.m.dof_M0 as Float64Array)[j.v] = own.all + mass;
    }
  }

  /** How fast a part's middle goes, m/s along x, y and z. */
  going(part: number): V3 {
    const b = this.body[part];
    const [p, w, r] = [this.d.xpos, this.d.cvel, this.m.body_rootid[b] * 3];
    // cvel is measured at the centre of the whole assembly, turning first.
    const out = new THREE.Vector3(w[b * 6], w[b * 6 + 1], w[b * 6 + 2]).cross(new THREE.Vector3(p[b * 3] - this.d.subtree_com[r], p[b * 3 + 1] - this.d.subtree_com[r + 1], p[b * 3 + 2] - this.d.subtree_com[r + 2]));
    return [out.x + w[b * 6 + 3], out.y + w[b * 6 + 4], out.z + w[b * 6 + 5]];
  }

  /** How fast a part turns, rad/s about x, y and z. */
  spinning(part: number): V3 {
    const b = this.body[part] * 6;
    return [this.d.cvel[b], this.d.cvel[b + 1], this.d.cvel[b + 2]];
  }

  /**
   * A push on a part for this step alone (asked for from `before`): newtons at a point of it (mm, as it is drawn), and newton-metres.
   * `turns`: they are said as the part is drawn, and turn with it.
   */
  lean(part: number, on: V3, force: V3, torque: V3, turns: boolean) {
    if (this.plan.parts[part].fixed || ![...force, ...torque].every(Number.isFinite)) return;
    const c = this.plan.parts[part].centre;
    const [b, q] = [this.body[part], this.d.xquat];
    const now = new THREE.Quaternion(q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], q[b * 4]);
    const arm = new THREE.Vector3(...on.map((v, k) => (v - c[k]) * MM) as V3).applyQuaternion(now);
    const [f, t] = [new THREE.Vector3(...force), new THREE.Vector3(...torque)];
    if (turns) { f.applyQuaternion(now); t.applyQuaternion(now); }
    this.apply(b, f, arm.cross(f).add(t));
    this.quiet = 0;
  }

  /** From here on as from the beginning: the clock at nothing, all as it stands. */
  restart() {
    this.d.time = 0;
    this.time = 0;
    this.quiet = 0;
  }

  /** Something is about to happen to it. */
  wake() { this.quiet = 0; }

  /** How fast a joint goes: rad/s or m/s; null for one that is not there. */
  rate(id: string): number | null {
    const j = this.jointAt.get(id);
    return !j || j.kind === 'ball' ? null : this.d.qvel[j.v];
  }

  /** How hard a driven joint is pushing now: N·m, or N for a slider; null when it is not driven. */
  effort(id: string): number | null {
    const d = this.driven.get(id);
    if (!d) return null;
    if (d.target === null) return 0;
    return Math.max(-d.most, Math.min(d.most, d.force));
  }

  /** How much a driven joint may push. */
  most(id: string): number | null {
    return this.driven.get(id)?.most ?? null;
  }

  /** Which parts touch now: pairs of part numbers (-1 is the ground or the world), each once, and how deep they are in, mm. */
  contacts(): { a: number; b: number; depth: number }[] {
    const out = new Map<string, { a: number; b: number; depth: number }>();
    this.touching((c) => {
      const [a, b] = c.bodies.map((x) => this.partOfBody[x] ?? -1).sort((x, y) => x - y);
      if (a === b) return;
      const key = `${a},${b}`;
      const was = out.get(key);
      const depth = Math.max(0, -c.dist / MM);
      if (!was || depth > was.depth) out.set(key, { a, b, depth });
    });
    return [...out.values()];
  }

  /** How far apart the two sides of a joint are now, mm: none for a joint in the tree; for one that closes a loop, how far it has opened. */
  apart(id: string): number {
    const p = this.plan.joints.find((x) => x.joint.id === id);
    if (!p) return 0;
    const at = new THREE.Vector3(p.joint.at[0], p.joint.at[2], -p.joint.at[1]);
    const one = at.clone().applyMatrix4(this.moved(p.a));
    const two = p.b < 0 ? at : at.clone().applyMatrix4(this.moved(p.b));
    return one.distanceTo(two);
  }

  /** Lets `seconds` pass. */
  advance(seconds: number) {
    if (this.broke) return;
    const steps = Math.max(1, Math.round(seconds / this.step));
    for (let i = 0; i < steps; i++) {
      this.d.xfrc_applied.fill(0);
      if (this.held) this.pull(this.held);
      if (this.loads.length) this.press();
      if (this.balanced >= 0) this.balance(this.balanced);
      if (this.springy.length) this.deaden();
      if (this.flying.length) this.blow();
      if (this.water) this.float();
      if (this.plan.soft.length) this.waft();
      this.before?.(this.step);
      for (const v of this.pushed.keys()) this.d.qfrc_applied[v] = 0;
      for (const v of this.spun.keys()) this.d.qfrc_applied[v] = 0;
      for (const v of this.wound.keys()) this.d.qfrc_applied[v] = 0;
      if (this.driven.size) this.steer();
      for (const [v, s] of this.spun) this.crank(v, s);
      for (const [v, force] of this.wound) this.d.qfrc_applied[v] += force;
      for (const [v, force] of this.pushed) this.d.qfrc_applied[v] += force;
      for (const v of this.slack) this.d.qfrc_applied[v] = 0;
      const before = this.d.time;
      mj!.mj_step(this.m, this.d);
      if (this.carried.size) this.feel();
      // The engine puts everything back to the start when a number stops being one; that is the end of this try.
      if (!(this.d.time > before) || !Number.isFinite(this.d.qpos[0] ?? 0)) {
        this.broke = true;
        return;
      }
    }
    this.time += steps * this.step;
    let fastest = 0;
    const v = this.d.cvel as ArrayLike<number>;
    for (const b of this.body) for (let k = 0; k < 6; k++) fastest = Math.max(fastest, Math.abs(v[b * 6 + k]) * (k < 3 ? this.size : 1));
    if (this.plan.soft.length) fastest = Math.max(fastest, this.flutter());
    this.quiet = fastest < this.size * 0.01 + 0.0005 ? this.quiet + steps * this.step : 0;
    if (this.flying.length) this.record();
    }

    /** The air on every moving part, this step: lift and drag from its speed through the air, and the tail's turn. */
    private blow() {
    const [v, q] = [this.d.cvel, this.d.xquat];
    const vel = new THREE.Vector3();
    const spin = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    for (const f of this.flying) {
      const b = this.body[f.part];
      vel.set(v[b * 6 + 3], v[b * 6 + 4], v[b * 6 + 5]);
      spin.set(v[b * 6], v[b * 6 + 1], v[b * 6 + 2]);
      quat.set(q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], q[b * 4]);
      airOn(f.aero, vel, spin, quat, this.airDensity, this.airForce);
      // MuJoCo takes the force about the body's own middle, in the world's numbers (m, kg, s).
      this.apply(b, this.airForce.force, this.airForce.torque);
    }
    }

    /** How each flying part has done: how far it has been, how far it came down, its fastest, and whether lift held it up. */
    private record() {
    const [p, v] = [this.d.xpos, this.d.cvel];
    for (const f of this.flying) {
      const b = this.body[f.part];
      const at: V3 = [p[b * 3] / MM, p[b * 3 + 1] / MM, p[b * 3 + 2] / MM];
      const dx = at[0] - f.from[0];
      const dy = at[1] - f.from[1];
      f.distance = Math.max(f.distance, Math.hypot(dx, dy));
      // How far it has come down from the highest it has been.
      f.top = Math.max(f.top, at[2]);
      f.drop = Math.max(f.drop, f.top - at[2]);
      const vz = v[b * 6 + 5];
      const speed = Math.hypot(v[b * 6 + 3], v[b * 6 + 4], vz);
      f.peakSpeed = Math.max(f.peakSpeed, speed);
      f.sink = Math.max(0, -vz);
      const weight = this.plan.parts[f.part].mass * EARTH;
      // How much of its weight the air is carrying: 1 is all of it, and then it is gliding rather than falling.
      const up = this.airForce.force.z;
      if (speed > 0.05 && weight > 0) f.liftShare = Math.max(f.liftShare, up / weight);
      if (f.liftShare >= 0.95) f.lifted = true;
    }
    }

  /** Where the points of a soft shape are now, in the model's own numbers (mm). */
  bent(soft: number, out = new Float32Array(this.plan.soft[soft].form.points.length * 3)): Float32Array {
    const at = this.d.flexvert_xpos as ArrayLike<number>;
    for (let i = 0, from = this.softAt[soft] * 3; i < out.length; i++) out[i] = at[from + i] / MM;
    return out;
  }

  /** The point of something soft that is nearest to a spot (mm): what a hand there would take. */
  nearest(soft: number, at: V3): number {
    const p = this.bent(soft);
    let best = 0;
    const far = (k: number) => (p[k * 3] - at[0]) ** 2 + (p[k * 3 + 1] - at[1]) ** 2 + (p[k * 3 + 2] - at[2]) ** 2;
    for (let k = 1; k * 3 < p.length; k++) if (far(k) < far(best)) best = k;
    return best;
  }

  /** A hand on a cloth or a rope, by one of its points, pulling it to a spot (mm); null lets go. */
  tug(soft: number, point: number, to: V3 | null) {
    this.tugged = to && this.plan.soft[soft].held[point] === null ? { soft, point, to } : null;
    this.quiet = 0;
  }

  setWind(wind: WorldOptions['wind']) {
    const round = (wind?.towards ?? 0) * RAD;
    this.blows = [(wind?.speed ?? 0) * Math.cos(round), (wind?.speed ?? 0) * Math.sin(round)];
    this.quiet = 0;
  }

  /** The air on what bends: it presses on each bit of a cloth, square to it, and takes the swing out of it; the wind is never quite steady. */
  private waft() {
    const [push, speed, mass, at] = [this.d.qfrc_applied as Float64Array, this.d.qvel as Float64Array, this.m.dof_M0 as Float64Array, this.d.flexvert_xpos as Float64Array];
    const t = this.d.time;
    const gust = 1 + 0.15 * Math.sin(t * 5.1) + 0.1 * Math.sin(t * 13.7 + 1);
    const veer = 0.12 * Math.sin(t * 3.3) + 0.08 * Math.sin(t * 8.9 + 2);
    const [wx, wy] = [gust * (this.blows[0] - veer * this.blows[1]), gust * (this.blows[1] + veer * this.blows[0])];
    let v = this.softV;
    this.plan.soft.forEach((s, i) => {
      const dof = s.held.map((h) => (h === null ? (v += 3) - 3 : -1));
      // A rope, and the threads of a cloth, are slowed a little whichever way they go, and blown along as much.
      const share = s.form.kind === 'cloth' ? 1 : 0.4;
      for (const d of dof) if (d >= 0) {
        push[d] = -share * mass[d] * (speed[d] - wx);
        push[d + 1] = -share * mass[d + 1] * (speed[d + 1] - wy);
        push[d + 2] = -share * mass[d + 2] * speed[d + 2];
      }
      if (s.form.kind !== 'cloth') return;
      const first = this.softAt[i];
      for (const e of s.form.elements) {
        const [a, b, c] = [(first + e[0]) * 3, (first + e[1]) * 3, (first + e[2]) * 3];
        const [ux, uy, uz, vx, vy, vz] = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2], at[c] - at[a], at[c + 1] - at[a + 1], at[c + 2] - at[a + 2]];
        const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const twice = Math.hypot(nx, ny, nz);
        if (twice < 1e-12) continue;
        let [rx, ry, rz] = [wx, wy, 0];
        for (const k of e) if (dof[k] >= 0) { rx -= speed[dof[k]] / 3; ry -= speed[dof[k] + 1] / 3; rz -= speed[dof[k] + 2] / 3; }
        const across = (rx * nx + ry * ny + rz * nz) / twice;
        const f = (0.5 * this.airDensity * 1.2 * across * Math.abs(across)) / 2 / 3;
        for (const k of e) if (dof[k] >= 0) { push[dof[k]] += f * nx; push[dof[k] + 1] += f * ny; push[dof[k] + 2] += f * nz; }
      }
    });
    if (!this.tugged) return;
    const { soft, point, to } = this.tugged;
    const free = (held: Soft['held']) => held.filter((h) => h === null).length;
    const dof = this.softV + 3 * (this.plan.soft.slice(0, soft).reduce((sum, s) => sum + free(s.held), 0) + free(this.plan.soft[soft].held.slice(0, point)));
    const from = (this.softAt[soft] + point) * 3;
    // As hard as a hand that has to lift some times its weight, and never so hard that one light point jumps past where it is going.
    const heavy = this.plan.soft[soft].mass;
    const most = 12 * EARTH * heavy;
    for (let k = 0; k < 3; k++) {
      const stiff = Math.min(heavy * 900, (0.1 * mass[dof + k]) / this.step ** 2);
      const pull = stiff * (to[k] * MM - (this.d.flexvert_xpos as ArrayLike<number>)[from + k]) - 2 * Math.sqrt(stiff * mass[dof + k]) * speed[dof + k];
      push[dof + k] += Math.max(-most, Math.min(most, pull));
    }
  }

  /** How fast the quickest point of what bends goes, m/s. */
  private flutter(): number {
    let most = 0;
    for (let v = this.softV; v < this.m.nv; v++) most = Math.max(most, Math.abs(this.d.qvel[v]));
    return most;
  }

  /** Whether the air is blowing on this world. */
  get hasAir() {
    return this.flying.length > 0;
  }

  /** Whether everything has come to rest. */
  get still() {
    return this.quiet > 0.4 && !this.held && !this.tugged && !(this.plan.soft.length && (this.blows[0] || this.blows[1]));
  }

  /** Where a part's centre is now (mm) and how it is turned (w, x, y, z). */
  pose(part: number): { at: V3; turn: [number, number, number, number] } {
    const [p, q, i] = [this.d.xpos, this.d.xquat, this.body[part]];
    return { at: [p[i * 3] / MM, p[i * 3 + 1] / MM, p[i * 3 + 2] / MM], turn: [q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]] };
  }

  /** How a part has moved since it was drawn, as the scene (y up) moves things. */
  moved(part: number, out = new THREE.Matrix4()): THREE.Matrix4 {
    const { at, turn } = this.pose(part);
    const c = this.plan.parts[part].centre;
    const q = quat(turn);
    const back = new THREE.Vector3(-c[0], -c[2], c[1]).applyQuaternion(q);
    return out.makeRotationFromQuaternion(q).setPosition(at[0] + back.x, at[2] + back.y, -at[1] + back.z);
  }

  /** How far a joint is from where it was drawn: degrees or mm. A ball joint says how far it leans. */
  joint(id: string): number | null {
    const j = this.jointAt.get(id);
    if (!j) return null;
    if (j.kind !== 'ball') return shown({ kind: j.kind } as Joint, this.d.qpos[j.q]);
    return (2 * Math.acos(Math.min(1, Math.abs(this.d.qpos[j.q])))) / RAD;
  }

  /** How fast a joint is going: degrees or mm a second. */
  speed(id: string): number | null {
    const j = this.jointAt.get(id);
    return !j || j.kind === 'ball' ? null : shown({ kind: j.kind } as Joint, this.d.qvel[j.v]);
  }

  setGravity(g: number) {
    this.m.opt.gravity.set([0, 0, -g]);
    this.quiet = 0;
  }

  setMotors(on: boolean, only?: string) {
    this.plan.joints.forEach((p) => {
      if (only && p.joint.id !== only) return;
      const i = this.actuators.indexOf(p.joint.id);
      const s = p.joint.motor?.speed ?? 0;
      if (i >= 0) this.d.ctrl[i] = on ? (p.joint.kind === 'slider' ? s * MM : (s * 2 * Math.PI) / 60) : 0;
      // Switched off, a motor lets go; it does not brake.
      if (i >= 0) this.m.actuator_forcerange.set(on ? [-p.joint.motor!.strength, p.joint.motor!.strength] : [0, 0], i * 2);
    });
    this.quiet = 0;
  }

  /** Keeps a joint going at this many degrees (or mm) a second, as a drill on its shaft would; null lets go. False when it cannot be driven. */
  spin(id: string, speed: number | null): boolean {
    const j = this.jointAt.get(id);
    if (!j || j.kind === 'ball') return false;
    this.d.qfrc_applied[j.v] = 0;
    if (speed === null) this.spun.delete(j.v);
    else this.spun.set(j.v, { speed: speed * (j.kind === 'slider' ? MM : RAD), heavy: this.m.dof_M0[j.v], extra: 0 });
    this.quiet = 0;
    return true;
  }

  /** One step of that: harder the further behind it is, up to what would throw the whole model about. */
  private crank(v: number, s: { speed: number; heavy: number; extra: number }) {
    const behind = s.speed - this.d.qvel[v];
    const stiff = s.heavy * 80;
    const all = this.all;
    const most = Math.max(stiff * Math.abs(s.speed), all * EARTH * this.size * 0.5);
    s.extra = Math.max(-most, Math.min(most, s.extra + behind * stiff * 4 * this.step));
    this.d.qfrc_applied[v] += Math.max(-most, Math.min(most, behind * stiff + s.extra));
  }

  /** Holds this part upright, as somebody on it would, and lets go with -1: it still rolls, turns and can be knocked. */
  setUpright(part: number) {
    this.balanced = part;
    this.quiet = 0;
  }

  private balance(part: number) {
    const b = this.body[part];
    const [q, w] = [this.d.xquat, this.d.cvel];
    const up = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], q[b * 4]));
    const lean = new THREE.Vector3(up.y, -up.x, 0);
    const angle = Math.atan2(lean.length(), up.z);
    // Three times what all the weight can topple it with, and slowed so that it does not rock.
    const all = this.all;
    const strong = 3 * all * EARTH * this.size;
    const slow = 2 * Math.sqrt(strong * all * this.size * this.size * 0.12);
    const torque = lean.lengthSq() > 1e-12 ? lean.normalize().multiplyScalar(strong * Math.min(angle, 0.6)) : lean;
    torque.x -= slow * w[b * 6];
    torque.y -= slow * w[b * 6 + 1];
    this.apply(b, new THREE.Vector3(), torque);
  }

  /** How fast a spot goes (m, m/s), of the body it is on. */
  private speedAt(b: number, spot: THREE.Vector3): THREE.Vector3 {
    const w = this.d.cvel;
    const r = this.m.body_rootid[b] * 3;
    const from = spot.clone().sub(new THREE.Vector3(this.d.subtree_com[r], this.d.subtree_com[r + 1], this.d.subtree_com[r + 2]));
    return new THREE.Vector3(w[b * 6], w[b * 6 + 1], w[b * 6 + 2]).cross(from).add(new THREE.Vector3(w[b * 6 + 3], w[b * 6 + 4], w[b * 6 + 5]));
  }

  /** A blade on a part: where it is (mm, as drawn), how big (m²), and whether it is turned flat, to slip back without pushing. */
  blade(part: number, on: V3, area: number, flat: boolean) {
    this.blades.set(part, { on, area, flat });
  }

  /** The water, this step: on the hull, and on whatever dips into it. */
  private float() {
    const { level, hull, kg } = this.water!;
    const turnOf = (b: number) => new THREE.Quaternion(this.d.xquat[b * 4 + 1], this.d.xquat[b * 4 + 2], this.d.xquat[b * 4 + 3], this.d.xquat[b * 4]);
    const atOf = (b: number) => new THREE.Vector3(this.d.xpos[b * 3], this.d.xpos[b * 3 + 1], this.d.xpos[b * 3 + 2]);
    const b = this.body[hull.part];
    const at = atOf(b);
    const w = this.d.cvel;
    onHull(hull, this.plan.parts[hull.part].centre, level, at, turnOf(b), this.speedAt(b, at), new THREE.Vector3(w[b * 6], w[b * 6 + 1], w[b * 6 + 2]), kg, this.airForce);
    this.apply(b, this.airForce.force, this.airForce.torque);
    for (const [part, { on, area, flat }] of this.blades) {
      const o = this.body[part];
      const c = this.plan.parts[part].centre;
      const arm = new THREE.Vector3(...on.map((v, k) => (v - c[k]) * MM) as V3).applyQuaternion(turnOf(o));
      const spot = atOf(o).add(arm);
      // A rower dips the blade in and lifts it out: the oar is drawn on one pin, so it is taken as in the water near its surface.
      if (flat || spot.z > level * MM + 1) continue;
      const v = this.speedAt(o, spot).setZ(0);
      const push = v.multiplyScalar(-0.5 * WATER * 1.2 * area * v.length()).clampLength(0, 400);
      this.apply(o, push, arm.cross(push));
    }
  }

  /** Something resting on, or pushing, a part: a force in newtons at a point of it (mm, where it was drawn), for a while. */
  push(part: number, on: V3, force: V3, from = 0, until = Infinity) {
    const c = this.plan.parts[part].centre;
    this.loads.push({ part, on: on.map((v, k) => (v - c[k]) * MM) as V3, force, from, until });
  }

  /**
   * A hand has hold of a mechanism (a part of it), or of none: what drives it lets go meanwhile, and it stops for the hand, as
   * somebody would stop a machine before they turn it over. Fire, motors, programs and turning it over all start again after.
   */
  yieldTo(part: number | null) {
    for (const [i, range] of this.slackMotors) this.m.actuator_forcerange.set(range, i * 2);
    this.slackMotors.clear();
    this.slack.clear();
    this.quiet = 0;
    if (part === null) return;
    // All that moves with it: through its joints, and through what follows them, but not through what is bolted down.
    const with_ = new Set([part]);
    const joints = new Set<string>();
    const loose = (i: number) => i >= 0 && !this.plan.parts[i].fixed;
    for (let grew = true; grew; ) {
      grew = false;
      for (const { joint: j, a, b } of this.plan.joints) {
        if (joints.has(j.id) || !([a, b].some((i) => loose(i) && with_.has(i)) || (j.follows && joints.has(j.follows.joint)) || this.plan.joints.some((x) => joints.has(x.joint.id) && x.joint.follows?.joint === j.id))) continue;
        joints.add(j.id);
        for (const i of [a, b]) if (loose(i)) with_.add(i);
        grew = true;
      }
    }
    for (const id of joints) {
      const at = this.jointAt.get(id);
      if (!at) continue;
      const dofs = at.kind === 'ball' ? 3 : 1;
      for (let k = 0; k < dofs; k++) { this.slack.add(at.v + k); this.d.qvel[at.v + k] = 0; }
      const i = this.actuators.indexOf(id);
      if (i >= 0) {
        const range = this.m.actuator_forcerange as Float64Array;
        this.slackMotors.set(i, [range[i * 2], range[i * 2 + 1]]);
        this.m.actuator_forcerange.set([0, 0], i * 2);
      }
      const d = this.driven.get(id);
      if (d?.held) this.hold(d, false);
    }
    mj!.mj_forward(this.m, this.d);
  }

  /**
   * Takes hold of a part at a point (mm, where it is now): `level` carries it off whole, stood up; otherwise it is a hand, which
   * works the joint the part hangs on, or picks up what is loose, held the way round it is. False when it is bolted down.
   */
  grab(part: number, at: V3, level = false): boolean {
    if (this.plan.parts[part].fixed) return false;
    const { at: centre, turn } = this.pose(part);
    const now = new THREE.Quaternion(turn[1], turn[2], turn[3], turn[0]);
    // Stood up the short way: whichever of its sides is nearest to being up goes up.
    const up = new THREE.Vector3(0, 0, 1);
    const sides = [0, 1, 2].flatMap((k) => [1, -1].map((s) => new THREE.Vector3().setComponent(k, s).applyQuaternion(now)));
    const stand = new THREE.Quaternion().setFromUnitVectors(sides.reduce((a, c) => (c.dot(up) > a.dot(up) ? c : a)), up).multiply(now);
    const q = now.clone().invert();
    const on = new THREE.Vector3(...at).sub(new THREE.Vector3(...centre)).multiplyScalar(MM).applyQuaternion(q);
    this.held = { part, on, to: new THREE.Vector3(...at).multiplyScalar(MM), level: level || this.carries(part), stand: level ? stand : now };
    this.quiet = 0;
    return true;
  }

  /** Takes hold of something to pull it along the ground: it rolls or slides to where it is led, and turns as it is pulled from one end, and never tips. */
  grabAlong(part: number, at: V3): boolean {
    if (!this.grab(part, at)) return false;
    Object.assign(this.held!, { level: false, along: true });
    return true;
  }

  /** Whether a part stands on the ground, or on something, just now. */
  rests(part: number): boolean {
    return this.contacts().some((c) => c.a === part || c.b === part);
  }

  /** Pulls what is held towards a point (mm). */
  drag(to: V3) {
    this.held?.to.set(to[0] * MM, to[1] * MM, to[2] * MM);
  }

  /** Lets go. It keeps the speed it had, up to what still lands within sight. */
  release() {
    const h = this.held;
    this.held = null;
    this.quiet = 0;
    if (!h || !this.carries(h.part)) return;
    const b = this.body[h.part];
    const v = this.d.cvel;
    const speed = Math.hypot(v[b * 6 + 3], v[b * 6 + 4], v[b * 6 + 5]);
    const most = Math.sqrt(2.5 * EARTH * this.size);
    const at = this.m.body_dofadr[b];
    if (speed > most) for (let k = 0; k < 6; k++) this.d.qvel[at + k] *= most / speed;
  }

  /** Whether a part stands loose by itself, with nothing else to hang from. */
  private carries(part: number): boolean {
    return this.root[part] === part && !this.plan.parts[part].fixed;
  }

  /** Whether a part hangs on a joint, for a hand to work it by. What is loose can only be picked up. */
  pulls(part: number): boolean {
    return this.root[part] !== part && !this.plan.parts[part].fixed;
  }

  /** Where the held point is now, mm; null when nothing is held. */
  get grip(): V3 | null {
    if (!this.held) return null;
    const { at, turn } = this.pose(this.held.part);
    const p = this.held.on.clone().applyQuaternion(new THREE.Quaternion(turn[1], turn[2], turn[3], turn[0]));
    return [at[0] + p.x / MM, at[1] + p.y / MM, at[2] + p.z / MM];
  }

  /**
   * What is carried is held by its middle and kept level; a hand tugs at the spot it took. A mechanism that stands loose is pushed
   * back just as hard at that same spot, on the part the rest hangs from: a hand works its joints and never drags it across the ground.
   */
  private pull(h: Hold) {
    const b = this.body[h.part];
    const [p, q, w] = [this.d.xpos, this.d.xquat, this.d.cvel];
    const turn = new THREE.Quaternion(q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], q[b * 4]);
    const arm = h.on.clone().applyQuaternion(turn);
    const centre = new THREE.Vector3(p[b * 3], p[b * 3 + 1], p[b * 3 + 2]);
    // cvel is measured at the centre of the whole assembly, turning first.
    const spin = new THREE.Vector3(w[b * 6], w[b * 6 + 1], w[b * 6 + 2]);
    const r = this.m.body_rootid[b] * 3;
    const from = centre.clone().add(arm).sub(new THREE.Vector3(this.d.subtree_com[r], this.d.subtree_com[r + 1], this.d.subtree_com[r + 2]));
    const speed = new THREE.Vector3(w[b * 6 + 3], w[b * 6 + 4], w[b * 6 + 5]);
    const light = this.m.body_invweight0[b * 2];
    let turns = this.m.body_invweight0[b * 2 + 1];
    let gives = light + (h.level ? 0 : turns * arm.lengthSq());
    const root = this.root[h.part];
    const base = !h.level && !h.along && root >= 0 && root !== h.part && !this.plan.parts[root].fixed ? this.body[root] : -1;
    const back = new THREE.Vector3();
    if (base >= 0) {
      spin.sub(new THREE.Vector3(w[base * 6], w[base * 6 + 1], w[base * 6 + 2]));
      speed.sub(new THREE.Vector3(w[base * 6 + 3], w[base * 6 + 4], w[base * 6 + 5]));
      back.copy(centre).add(arm).sub(new THREE.Vector3(p[base * 3], p[base * 3 + 1], p[base * 3 + 2]));
      gives += this.m.body_invweight0[base * 2] + this.m.body_invweight0[base * 2 + 1] * back.lengthSq();
      turns += this.m.body_invweight0[base * 2 + 1];
    }
    speed.add(spin.clone().cross(from));
    // As stiff as its size asks for: a small thing falls quicker, so it has to be held quicker too.
    // Along the ground it rubs, which a hand makes up for.
    const rate = Math.sqrt((20 * EARTH) / this.size) * (h.along ? 2 : 1);
    const mass = 1 / Math.max(1e-9, gives);
    const force = h.to.clone().sub(centre).sub(arm).multiplyScalar(rate * rate).sub(speed.multiplyScalar(2 * rate)).multiplyScalar(mass);
    if (h.along) {
      // At its middle, so that it does not fall over, and round its upright as far as the spot it is pulled by asks.
      force.setZ(0).clampLength(0, this.heft[h.part] * EARTH * 4);
      const about = new THREE.Vector3(0, 0, arm.clone().cross(force).z * 0.5 - (spin.z * rate) / Math.max(1e-9, turns));
      return this.apply(b, force, about);
    }
    force.clampLength(0, this.heft[h.part] * EARTH * 25);
    const torque = new THREE.Vector3();
    if (h.level) {
      // Its weight is carried too, or it would hang lower than it is held; the pull does not turn it, only standing it up does.
      const down = this.m.opt.gravity;
      force.sub(new THREE.Vector3(down[0], down[1], down[2]).multiplyScalar(this.heft[h.part]));
      const off = h.stand.clone().multiply(turn.clone().invert());
      if (off.w < 0) off.set(-off.x, -off.y, -off.z, -off.w);
      const lean = new THREE.Vector3(off.x, off.y, off.z);
      const angle = 2 * Math.asin(Math.min(1, lean.length()));
      const stand = lean.normalize().multiplyScalar(angle * rate * rate * 2).sub(spin.clone().multiplyScalar(2 * rate * 1.4));
      torque.addScaledVector(stand, 1 / Math.max(1e-9, turns));
    } else torque.copy(arm).cross(force).addScaledVector(spin, (-0.6 * rate) / Math.max(1e-9, turns));
    this.apply(b, force, torque);
    if (base < 0) return;
    const slow = torque.sub(arm.clone().cross(force));
    this.apply(base, force.clone().negate(), back.cross(force).add(slow).negate());
  }

  private apply(body: number, force: THREE.Vector3, torque: THREE.Vector3) {
    const x = this.d.xfrc_applied;
    [force.x, force.y, force.z, torque.x, torque.y, torque.z].forEach((v, k) => (x[body * 6 + k] += v));
  }

  /** A thing bounces when it is thrown down, not while it stands: the last hop, a hair high, would never end. */
  private deaden() {
    const v = this.d.cvel;
    let ref: Float64Array | null = null;
    for (const s of this.springy) {
      const b = s.body * 6;
      const on = Math.hypot(v[b + 3], v[b + 4], v[b + 5]) + Math.hypot(v[b], v[b + 1], v[b + 2]) * this.size * 0.5 > 0.05;
      if (on === s.on) continue;
      s.on = on;
      ref ??= this.m.geom_solref as Float64Array;
      ref[s.geom * 2] = on ? s.ref[0] : TOUCH * this.step;
      ref[s.geom * 2 + 1] = on ? s.ref[1] : 1;
    }
  }

  private press() {
    const now = this.d.time;
    for (const l of this.loads) {
      if (now < l.from || now >= l.until) continue;
      const b = this.body[l.part];
      const q = this.d.xquat;
      const arm = new THREE.Vector3(...l.on).applyQuaternion(new THREE.Quaternion(q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3], q[b * 4]));
      const force = new THREE.Vector3(...l.force);
      this.apply(b, force, arm.cross(force));
    }
  }

  /** Goes on from where another world is, when both are the same parts on the same joints (only what they are made of changed). */
  adopt(other: World): boolean {
    if (other.broke || other.m.nq !== this.m.nq || other.m.nv !== this.m.nv || other.plan.parts.some((p, i) => p.bodies.length !== this.plan.parts[i]?.bodies.length || p.bodies.some((b, k) => b.id !== this.plan.parts[i].bodies[k].id))) return false;
    if ([...this.jointAt.keys()].join() !== [...other.jointAt.keys()].join()) return false;
    this.d.qpos.set(other.d.qpos);
    this.d.qvel.set(other.d.qvel);
    this.time = other.time;
    mj!.mj_forward(this.m, this.d);
    return true;
  }
}

/** How thick a cloud of points is, as a share of how long: nothing when they all lie in one plane. */
function flatness(p: ArrayLike<number>): number {
  const at = (i: number) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
  const all = Array.from({ length: p.length / 3 }, (_, i) => at(i));
  const far = (by: (v: THREE.Vector3) => number) => all.reduce((best, v) => (by(v) > by(best) ? v : best), all[0]);
  const a = all[0];
  const b = far((v) => v.distanceTo(a));
  const long = b.distanceTo(a);
  if (!(long > 0)) return 0;
  const u = b.clone().sub(a).divideScalar(long);
  const off = (v: THREE.Vector3) => { const d = v.clone().sub(a); return d.addScaledVector(u, -d.dot(u)); };
  const c = off(far((v) => off(v).length()));
  if (!(c.length() > 1e-6 * long)) return 0;
  const n = new THREE.Vector3().crossVectors(u, c.normalize());
  const heights = all.map((v) => v.clone().sub(a).dot(n));
  return (Math.max(...heights) - Math.min(...heights)) / long;
}

/** Touching: how grippy and how bouncy, in the engine's words. */
function touch(friction: number, bounce: number, roll: number, stiff: number): string {
  // The grippier of two things decides, except that ice is slippery whatever stands on it; a bouncy one bounces on anything.
  const priority = friction < 0.2 ? 2 : bounce > 0.25 ? 1 : 0;
  const b = Math.min(0.95, Math.max(0, bounce));
  const damping = b < 0.01 ? 1 : -Math.log(b) / Math.sqrt(Math.PI ** 2 + Math.log(b) ** 2);
  return `friction="${n(friction)} ${n(roll * 0.02)} ${n(roll * 0.002)}" priority="${priority}" solref="${n(stiff / damping)} ${n(damping)}"`;
}

interface Written {
  xml: string;
  notes: string[];
  root: number[];
  /** Joints that are part of the tree, in the order of their names (j0, j1, …). */
  tree: PlannedJoint[];
  /** The part each of the tree's joints hangs, and the constraints that close each loop. */
  childs: number[];
  loops: Map<string, string[]>;
  /** Ids of the joints that are driven, in the engine's order. */
  motors: string[];
  /** Joints a scene drives, after the motors in the engine's order. */
  drives: { joint: string; most: number }[];
  /** How big it all is, m. */
  size: number;
}

/** What to hang on what: sliders first (they cannot be closed up again afterwards), then what is driven or limited. */
const weightOf = ({ joint: j }: PlannedJoint, driven: Set<string>) => (j.close ? -100 : 0) + (driven.has(j.id) ? 16 : 0) + (j.kind === 'slider' ? 8 : 0) + (j.motor || j.follows ? 4 : 0) + (j.min !== undefined || j.max !== undefined || j.spring ? 2 : 0) + (j.kind === 'hinge' ? 1 : 0);

/** From this many simple pieces on, a mechanism is too much to feel all over while somebody watches. */
const MANY = 2000;

/** Pairs of parts whose way past each other is settled by joints: those that follow another, or are in a closed ring of joints. */
export function guided(plan: Plan): [number, number][] {
  const node = (i: number) => (i < 0 || plan.parts[i].fixed ? -1 : i);
  const ringed = (p: PlannedJoint) => {
    const seen = new Set([node(p.a)]);
    const next = [node(p.a)];
    while (next.length) {
      const at = next.pop();
      for (const q of plan.joints) {
        if (q === p) continue;
        const [a, b] = [node(q.a), node(q.b)];
        const to = a === at ? b : b === at ? a : null;
        if (to === null || seen.has(to)) continue;
        if (to === node(p.b)) return true;
        seen.add(to);
        next.push(to);
      }
    }
    return false;
  };
  // Everything bolted down is one frame.
  const settled = new Set<number>();
  for (const p of plan.joints) {
    const lead = p.joint.follows && plan.joints.find((q) => q.joint.id === p.joint.follows?.joint);
    if (p.joint.kind !== 'fixed' && (lead || ringed(p))) for (const i of [p.a, p.b, ...(lead ? [lead.a] : [])]) settled.add(node(i));
  }
  const all = plan.parts.flatMap((_, i) => (settled.has(node(i)) ? [i] : []));
  const out = all.flatMap((a, k) => all.slice(k + 1).flatMap((b): [number, number][] => (node(a) === node(b) ? [] : [[a, b]])));
  return out;
}

function write(plan: Plan, options: WorldOptions): Written {
  const step = stepOf(plan, options.fine, options.light);
  const stiff = TOUCH * step;
  const notes: string[] = [];
  const { parts } = plan;
  const boxes = [...parts.map((p) => p.box), ...plan.soft.map((s) => solidOf(s.body)!.box)];
  const span = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k])) - Math.min(...boxes.map((b) => b.min[k])));
  const size = Math.max(0.005, Math.max(...span) * MM);
  const floor = Math.min(0, ...boxes.map((b) => b.min[2])) - (options.water ? 20000 : 0);

  // The tree: everything bolted down is one node with the ground.
  const WORLD = parts.length;
  const node = (i: number) => (i < 0 || parts[i].fixed ? WORLD : i);
  const lead = parts.map((_, i) => i).concat(WORLD);
  const find = (i: number): number => (lead[i] === i ? i : (lead[i] = find(lead[i])));
  const inTree: PlannedJoint[] = [];
  const loops: PlannedJoint[] = [];
  const driven = new Set((options.drives ?? []).map((d) => d.joint));
  for (const p of [...plan.joints].sort((x, y) => weightOf(y, driven) - weightOf(x, driven))) {
    const [a, b] = [find(node(p.a)), find(node(p.b))];
    if (a === b) loops.push(p);
    else {
      lead[a] = b;
      inTree.push(p);
    }
  }
  const root = parts.map((_, i) => i);
  const children = new Map<number, { joint: PlannedJoint; child: number; flipped: boolean }[]>();
  const seen = new Set<number>();
  const hang = (at: number, top: number) => {
    seen.add(at);
    if (at < WORLD) root[at] = top;
    for (const p of inTree) {
      const [a, b] = [node(p.a), node(p.b)];
      const child = a === at ? b : b === at ? a : -1;
      if (child < 0 || child === WORLD || seen.has(child)) continue;
      const mine = children.get(at) ?? [];
      children.set(at, mine);
      mine.push({ joint: p, child, flipped: child !== a });
      hang(child, at === WORLD ? -1 : top);
    }
  };
  parts.forEach((p, i) => p.fixed && seen.add(i));
  hang(WORLD, -1);
  const heavy = parts.map((_, i) => i).sort((x, y) => parts[y].mass - parts[x].mass);
  const free: number[] = [];
  for (const i of heavy) if (!seen.has(i)) {
    free.push(i);
    hang(i, i);
  }
  // Whatever hangs from the ground, or is part of it, has no root of its own to be carried by.
  parts.forEach((p, i) => p.fixed && (root[i] = i));

  const meshes: string[] = [];
  // A tyre goes down by its share of the weight on all of them, whatever hangs on what.
  const tyres = parts.filter((p) => p.pieces.some((x) => x.pressure !== undefined)).length;
  const share = tyres ? (parts.reduce((sum, p) => sum + (p.fixed ? 0 : p.mass), 0) + (options.riders ?? []).reduce((sum, r) => sum + r.kg, 0)) / tyres : 0;
  /** How a tyre touches: as softly as its air lets it, with a tenth of each bounce lost in the casing. */
  const blown = (bar: number, round: Piece & { kind: 'cylinder' }, width: number, friction: number) => {
    // A contact set half and half goes down by g over twice this, and a round stands on two spots, which halves it again.
    const pull = (tyreStiffness(bar, round.radius, width) * 1000) / Math.max(1e-6, share);
    const most = (0.5 / step) ** 2;
    const s = Math.min(most, pull / 4);
    return `friction="${n(friction)} ${n(round.radius * MM * 0.004)} ${n(round.radius * MM * 0.002)}" priority="3" solimp="0.5 0.5 0.001" solref="${n(-s)} ${n(-0.4 * Math.sqrt(s))}"`;
  };
  const shape = ({ piece, matter, pressure }: Plan['parts'][number]['pieces'][number], c: V3, mine: Plan['parts'][number]['pieces']): string => {
    const at = (p: ArrayLike<number>) => vec([0, 1, 2].map((k) => p[k] - c[k]), MM);
    if (piece.kind === 'ball') return `<geom type="sphere" size="${n(piece.radius * MM)}" pos="${at(piece.at)}" condim="6" ${touch(matter.friction, matter.bounce, piece.radius * MM, stiff)}/>`;
    if (piece.kind === 'cylinder' && pressure !== undefined) {
      const width = 2 * Math.max(...mine.map((x) => (x.pressure !== undefined && x.piece.kind === 'cylinder' ? x.piece.half : 0)));
      const crown = Math.max(...mine.map((x) => (x.pressure !== undefined && x.piece.kind === 'cylinder' ? x.piece.radius : 0)));
      // The rounds just under the crown would touch as well as it goes down, and each would hold it up as much again.
      if (piece.radius < crown && crown - piece.radius < 1.5 * tyreUnder(pressure, crown, width, share * EARTH).sag) return '';
      return `<geom type="cylinder" size="${n(piece.radius * MM)} ${n(piece.half * MM)}" pos="${at(piece.at)}" zaxis="${vec(piece.axis)}" condim="6" ${blown(pressure, piece, width, matter.friction)}/>`;
    }
    if (piece.kind === 'cylinder') return `<geom type="cylinder" size="${n(piece.radius * MM)} ${n(piece.half * MM)}" pos="${at(piece.at)}" zaxis="${vec(piece.axis)}" condim="6" ${touch(matter.friction, matter.bounce, piece.radius * MM, stiff)}/>`;
    if (piece.kind === 'box') return `<geom type="box" size="${vec(piece.half, MM)}" pos="${at(piece.at)}" quat="${vec(piece.turn)}" ${touch(matter.friction, matter.bounce, Math.min(...piece.half) * MM, stiff)}/>`;
    // A sliver as flat as paper has no inside for the engine to work with, and nothing to rest on that its neighbours have not.
    if (flatness(piece.points) < 1e-5) return '';
    const name = `m${meshes.length}`;
    const points: string[] = [];
    for (let i = 0; i < piece.points.length; i += 3) points.push(at([piece.points[i], piece.points[i + 1], piece.points[i + 2]]));
    meshes.push(`<mesh name="${name}" vertex="${points.join(' ')}" maxhullvert="64" inertia="shell"/>`);
    return `<geom type="mesh" mesh="${name}" ${touch(matter.friction, matter.bounce, 0.1 * size, stiff)}/>`;
  };

  const tree: PlannedJoint[] = [];
  const childs: number[] = [];
  const lift = options.drop ?? 0;
  const bodyOf = (i: number, from: V3 | null, link?: { joint: PlannedJoint; flipped: boolean }): string => {
    const p = parts[i];
    const pos = from ? p.centre.map((v, k) => v - from[k]) : [p.centre[0], p.centre[1], p.centre[2] + (p.fixed || link ? 0 : lift)];
    const kg = Math.max(1e-6, p.mass);
    // A sheet or a wire turns too easily for the step to follow: no part is easier to turn than a ball a tenth its size.
    const least = kg * (size * 0.004) ** 2;
    const I = p.inertia.map((v) => v * MM * MM);
    const inner = [
      p.fixed ? '' : `<inertial pos="0 0 0" mass="${n(kg)}" fullinertia="${vec([I[0] + least, I[1] + least, I[2] + least, I[3], I[4], I[5]])}"/>`,
      link ? jointXml(link.joint, link.flipped, p, (childs.push(i), tree.push(link.joint)) - 1, size, step) : p.fixed ? '' : '<freejoint/>',
      ...p.pieces.map((g) => shape(g, p.centre, p.pieces)),
      // Somebody on it: their weight where the middle of them is, spread as a person's is.
      ...(options.riders ?? []).filter((r) => r.part === i && !p.fixed && r.kg > 0).map((r) => `<body pos="${vec(r.at.map((v, k) => v - p.centre[k]), MM)}"><inertial pos="0 0 0" mass="${n(r.kg)}" diaginertia="${vec([1, 1, 0.3], r.kg * 0.05)}"/></body>`),
      ...(children.get(i) ?? []).map((c) => bodyOf(c.child, p.centre, c)),
      tiedTo(plan, i),
    ];
    return `<body name="p${i}" pos="${vec(pos, MM)}">${inner.join('')}</body>`;
  };
  const world = [
    ...parts.flatMap((p, i) => (p.fixed ? [bodyOf(i, null)] : [])),
    ...(children.get(WORLD) ?? []).map((c) => bodyOf(c.child, null, c)),
    ...free.map((i) => bodyOf(i, null)),
    tiedTo(plan, -1),
    ...plan.soft.map((s, i) => pointsXml(s, i, lift, plan, step)),
  ];

  const equal: string[] = [];
  /** The names of the constraints that close each loop. */
  const closed = new Map<string, string[]>();
  for (const p of loops) {
    const j = p.joint;
    if (j.kind === 'slider') {
      notes.push(`${j.name} closes a ring of sliding joints, which cannot be worked out yet; it is left loose.`);
      continue;
    }
    const c = parts[p.a].centre;
    // Twice as quick as a touch: at speed it opens by how hard the parts are flung, times the square of this.
    const points = j.kind === 'ball' ? [j.at] : [1, -1].map((s) => j.at.map((v, k) => v + (s * j.axis[k] * size) / MM / 8));
    closed.set(j.id, points.map((_, k) => `loop${closed.size}x${k}`));
    const names = closed.get(j.id)!;
    if (j.bearing) notes.push(`${j.name} closes a ring of joints: what it carries is worked out, but not how it rubs.`);
    for (const [k, at] of points.entries()) equal.push(`<connect name="${names[k]}" body1="p${p.a}" ${p.b < 0 ? '' : `body2="p${p.b}"`} anchor="${vec(at.map((v, k) => v - c[k]), MM)}" solref="${stiff / 2} 1" solimp="0.99 0.999 0.0001"/>`);
    if (j.motor || j.min !== undefined || j.max !== undefined || j.follows) notes.push(`${j.name} closes a ring of joints, so its motor and stops are left out; put them on another joint of the ring.`);
    if (driven.has(j.id)) notes.push(`${j.name} closes a ring of joints, so it cannot be driven; drive another joint of the ring.`);
  }
  for (const p of plan.joints) if (p.joint.close && !loops.includes(p)) notes.push(`${p.joint.name} is marked to close a loop, but there is no loop for it to close: it is an ordinary joint.`);
  const place = new Map(tree.map((p, i) => [p.joint.id, i]));
  for (const p of tree) {
    const f = p.joint.follows;
    const led = f && plan.joints.find((x) => x.joint.id === f.joint);
    if (!f || !led || !place.has(f.joint)) continue;
    const unit = (j: Joint) => (j.kind === 'slider' ? MM : RAD);
    equal.push(`<joint joint1="j${place.get(p.joint.id)}" joint2="j${place.get(f.joint)}" polycoef="0 ${n((f.ratio * unit(p.joint)) / unit(led.joint))} 0 0 0" solref="${stiff} 1" solimp="0.95 0.99 0.0001"/>`);
  }
  const motors: string[] = [];
  const drives = tree.flatMap((p, i) => {
    const m = p.joint.motor;
    if (!m) return [];
    motors.push(p.joint.id);
    return [`<velocity joint="j${i}" kv="${n(m.strength / (0.1 * pace(p.joint)))}" forcerange="${n(-m.strength)} ${n(m.strength)}"/>`];
  });
  const steered: { joint: string; most: number }[] = [];
  for (const d of options.drives ?? []) {
    const i = tree.findIndex((p) => p.joint.id === d.joint);
    if (i < 0 || tree[i].joint.kind === 'ball') continue;
    steered.push(d);
    // Held by a constraint that moves with the target, off until the drive takes hold.
    equal.push(`<joint name="drive${steered.length - 1}" joint1="j${i}" polycoef="0 0 0 0 0" active="false" solref="${stiff} 1" solimp="0.95 0.99 0.0001"/>`);
  }
  const skipped = options.light && parts.reduce((n, p) => n + p.pieces.length, 0) > MANY ? guided(plan) : [];
  if (skipped.length) notes.push('So many pieces that parts guided by their joints are not felt for against each other here: whether they would jam is for a try by Autora to say.');
  const passing = [...new Set([...plan.passing, ...skipped, ...(options.untouched ?? [])].filter(([a, b]) => a !== b).map(([a, b]) => [a, b].map((i) => (i < 0 ? 'world' : `p${i}`)).sort().join(' ')))].map((k) => k.split(' '));
  const g = options.gravity ?? EARTH;
  const [lean, side] = [(options.tilt?.degrees ?? 0) * RAD, (options.tilt?.towards ?? 0) * RAD];
  const down = [g * Math.sin(lean) * Math.cos(side), g * Math.sin(lean) * Math.sin(side), -g * Math.cos(lean)];
  const xml = `<mujoco><compiler angle="radian" balanceinertia="true" boundmass="1e-9" boundinertia="1e-15"/>
<option timestep="${step}" integrator="implicitfast" cone="elliptic" impratio="10" gravity="${vec(down)}"><flag filterparent="disable"/></option><size memory="64M"/>
<default><geom condim="4" solimp="0.95 0.99 0.0001"/><joint solreflimit="${stiff} 1" solimplimit="0.95 0.99 0.0001"/></default>
<asset>${meshes.join('')}</asset>
<worldbody><geom name="floor" type="plane" size="0 0 1" pos="0 0 ${n(floor * MM)}" friction="0.05 0.00001 0.000001" solref="${stiff} 1"/>${world.join('\n')}</worldbody>
<deformable>${plan.soft.map((s, i) => flexXml(s, i, plan, stiff)).join('')}</deformable>
<tendon>${plan.soft.map((s, i) => lengthsXml(s, i, stiff)).join('')}</tendon>
<contact>${passing.map(([a, b]) => `<exclude body1="${a}" body2="${b}"/>`).join('')}</contact>
<equality>${equal.join('')}${plan.soft.map((_, i) => `<flex flex="s${i}" solref="${stiff} 1" solimp="0.99 0.999 0.0001"/>`).join('')}</equality>
<actuator>${drives.join('')}</actuator></mujoco>`;
  return { xml, notes, root, tree, childs, loops: closed, motors, drives: steered, size };
}

/** What pulls on something soft, kg: all it is tied to but the heaviest (which holds it up), and what stands over it. */
function loadOn(s: Soft, plan: Plan): number {
  const on = [...new Set(s.held.filter((h) => h !== null))].map((h) => (h < 0 || plan.parts[h].fixed ? Infinity : plan.parts[h].mass)).sort((a, b) => b - a).slice(1).filter(Number.isFinite);
  const { min, max } = solidOf(s.body)!.box;
  const over = plan.parts.filter((p, i) => !p.fixed && !s.held.includes(i) && p.box.min[2] > (min[2] + max[2]) / 2 && [0, 1].every((k) => p.box.min[k] < max[k] && p.box.max[k] > min[k]));
  return on.reduce((sum, kg) => sum + kg, 0) + over.reduce((sum, p) => sum + p.mass, 0);
}

/** The loose points of something soft: each with its share of the weight, free to go anywhere. */
function pointsXml(s: Soft, i: number, lift: number, plan: Plan, step: number): string {
  const weighs = Math.max(1e-7, s.mass / s.form.points.length);
  // A tight line swings sideways quicker the lighter it is: what pulls on it makes its points as slow as the step can follow. They weigh no more for it.
  const across = s.form.kind === 'cloth' ? Math.sqrt(s.form.points.length) / 2 : 1;
  const kg = Math.max(weighs, (4 * 3 * EARTH * loadOn(s, plan) * step * step) / (s.form.spacing * MM * across));
  const own = vec([1, 1, 1], kg * (s.form.radius * MM) ** 2);
  return s.form.points.map((p, k) => (s.held[k] === null
    ? `<body name="s${i}v${k}" pos="${vec([p[0], p[1], p[2] + lift], MM)}"${kg > weighs ? ` gravcomp="${n(1 - weighs / kg)}"` : ''}><inertial pos="0 0 0" mass="${n(kg)}" diaginertia="${own}"/><joint type="slide" axis="1 0 0"/><joint type="slide" axis="0 1 0"/><joint type="slide" axis="0 0 1"/>${s.form.kind === 'rope' ? `<site name="s${i}t${k}"/>` : ''}</body>`
    : '')).join('');
}

/** The ends of ropes that are tied to a part (-1: the world), which their length is measured from. */
const tiedTo = (plan: Plan, part: number): string => plan.soft.flatMap((s, i) => (s.form.kind === 'rope' ? s.held.map((h, k) => (h === part ? `<site name="s${i}t${k}" pos="${vec(s.form.points[k].map((v, c) => v - (part < 0 ? 0 : plan.parts[part].centre[c])), MM)}"/>` : '')) : [])).join('');

/**
 * A rope between two things it is tied to is never longer than it is, whatever hangs from it. Its points are far too light to carry
 * that from one to the next: the whole of it is held at once.
 */
function lengthsXml(s: Soft, i: number, stiff: number): string {
  if (s.form.kind !== 'rope') return '';
  const tied = s.held.flatMap((h, k) => (h === null ? [] : [k]));
  return tied.slice(1).flatMap((to, k) => {
    const on = s.form.points.slice(tied[k], to + 1);
    if (on.length < 3) return [];
    const long = on.slice(1).reduce((sum, p, j) => sum + Math.hypot(...p.map((v, c) => v - on[j][c])), 0);
    return [`<spatial limited="true" range="0 ${n(long * MM)}" solreflimit="${stiff} 1" solimplimit="0.99 0.999 0.0001">${on.map((_, j) => `<site site="s${i}t${tied[k] + j}"/>`).join('')}</spatial>`];
  }).join('');
}

/** What holds the points together, and what they touch with. */
function flexXml(s: Soft, i: number, plan: Plan, stiff: number): string {
  const names = s.held.map((h, k) => (h === null ? `s${i}v${k}` : h < 0 ? 'world' : `p${h}`));
  const at = s.held.map((h, k) => (h === null ? '0 0 0' : vec(s.form.points[k].map((v, c) => v - (h < 0 ? 0 : plan.parts[h].centre[c])), MM)));
  return `<flex name="s${i}" dim="${s.form.kind === 'cloth' ? 2 : 1}" radius="${n(s.form.radius * MM)}" body="${names.join(' ')}" vertex="${at.join(' ')}" element="${s.form.elements.flat().join(' ')}"><contact selfcollide="none" condim="3" friction="${n(s.friction)} 0.0001 0.0001" solref="${stiff} 1"/></flex>`;
}

/** How fast a motor means to go, rad/s or m/s; one told to hold still counts as very slow. */
const pace = (j: Joint) => Math.max(j.kind === 'slider' ? 0.001 : 0.1, Math.abs(j.kind === 'slider' ? j.motor!.speed * MM : (j.motor!.speed * 2 * Math.PI) / 60));

function jointXml({ joint: j }: PlannedJoint, flipped: boolean, child: Plan['parts'][number], i: number, size: number, step: number): string {
  const at = vec(j.at.map((v, k) => v - child.centre[k]), MM);
  // A little of every swing is lost, as in anything real; a fiftieth of what it takes to stop one.
  const own = Math.max(child.mass, 1e-6);
  const slow = Math.sqrt(EARTH / size);
  if (j.kind === 'ball') return `<joint name="j${i}" type="ball" pos="${at}" damping="${n(own * size * size * slow * 0.02)}"${j.max === undefined ? '' : ` limited="true" range="0 ${n(j.max * RAD)}"`}/>`;
  const slider = j.kind === 'slider';
  const unit = slider ? MM : RAD;
  const limited = j.min !== undefined || j.max !== undefined;
  const range = limited ? ` limited="true" range="${n(Math.min(0, j.min ?? -1e6) * unit)} ${n(Math.max(0, j.max ?? 1e6) * unit)}"` : '';
  // N·mm a degree is N·m a radian after these two; N a mm is N a metre.
  const spring = j.spring ? ` stiffness="${n(slider ? j.spring / MM : (j.spring * MM) / RAD)}"${j.rest !== undefined ? ` springref="${n((j.rest - (j.start ?? 0)) * unit)}"` : ''}` : '';
  const turned = new THREE.Vector3(...child.centre).sub(new THREE.Vector3(...j.at)).length() * MM;
  // A motor has a weight of its own to get going: ten steps to full speed, or a strong one on a light part would never steady.
  const armature = j.motor ? ` armature="${n((j.motor.strength * step * 10) / pace(j))}"` : '';
  const damping = own * slow * 0.02 * (slider ? 1 : Math.min(size, turned + size * 0.05) ** 2);
  return `<joint name="j${i}" type="${slider ? 'slide' : 'hinge'}" pos="${at}" axis="${vec(j.axis.map((v) => (flipped ? -v : v)))}"${range}${spring} damping="${n(damping)}"${j.resist || j.bearing ? ` frictionloss="${n(Math.max(1e-9, j.resist ?? 0))}"` : ''}${armature}/>`;
}
