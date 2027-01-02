/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { C0, Cylinder, OUTSIDE, PETROL, type Books } from '../physics/gas';
import type { World } from '../physics/world';
import type { Joint } from '../types';
import { said } from './fault';
import { amount, figure, type Quantity, type Scope } from './quantity';

/** Something burning in cylinders, in a scene: the pistons, valves and crank are the model's own joints, and the gas pushes them. */
export interface EngineSpec {
  crank: string;
  bore: number | string;
  stroke: number | string;
  compression: number;
  cylinders: { piston: string; top?: number | string; fires: number | string; intake: string; exhaust: string }[];
  valves?: { intake?: number | string; exhaust?: number | string };
  manifold?: number | string;
  spark?: number;
  burn?: number;
  mixture?: number;
  octane?: number;
  wall?: number;
  from?: number | string;
}
/** What a joint has to work against: a steady drag, one that grows with speed, and one that grows with its square (a propeller). */
export interface LoadSpec { joint: string; steady?: number | string; viscous?: number | string; square?: number | string; from?: number | string }

export class MachineError extends Error {}

interface Pot { gas: Cylinder; piston: Joint; intake: Joint; exhaust: Joint; top: number; fires: number; went: [number, number]; opened: [number, number] }
interface Drag { joint: Joint; steady: number; viscous: number; square: number; from: number; took: number }

/** The last part of a scene, once it has settled, is what its figures are for. */
const SETTLED = 0.6;
const { PI } = Math;

export class Machine {
  private notes: string[] = [];
  private pots: Pot[] = [];
  private drags: Drag[] = [];
  private crank: Joint | null = null;
  private sense = 0;
  private area = 0;
  private clearance = 0;
  private stroke = 0;
  private from = 0;
  private book: Books[] | null = null;
  private began = 0;
  /** Each joint's reading when the settled part began. */
  private marks = new Map<string, number>();
  private readonly until: number;
  /** Degrees the crank turned, and for how long, in each half of the settled part. */
  private halves = [{ turned: 0, t: 0 }, { turned: 0, t: 0 }];

  constructor(engine: EngineSpec | undefined, loads: LoadSpec[], private world: World, duration: number, named: (name: string) => Joint | null, scope: Scope) {
    this.until = duration;
    const joint = (name: unknown, what: string, kind?: Joint['kind']) => {
      const j = typeof name === 'string' ? named(name) : null;
      if (!j) throw new MachineError(`${what}: no joint ${said(name)}.`);
      if (kind && j.kind !== kind) throw new MachineError(`${what}: ${String(name)} must be a ${kind === 'hinge' ? 'revolute joint' : 'slider'}.`);
      if (world.joint(j.id) === null || j.kind === 'ball') throw new MachineError(`${what}: ${String(name)} closes a loop, so nothing can push it. Put close: true on the pin joints (wrist pins) instead, and leave it off this one.`);
      return j;
    };
    const num = (v: unknown, unit: string, what: string, or?: number) => (v === undefined && or !== undefined ? or : amount(v, unit, what, scope));
    for (const [i, l] of loads.entries()) {
      const j = joint(l.joint, `load ${i + 1}`);
      const [f, w] = j.kind === 'slider' ? ['N', 'm/s'] : ['N·m', 'rad/s'];
      const turns = j.kind !== 'slider';
      this.drags.push({ joint: j, steady: num(l.steady, f, 'steady', 0), viscous: num(l.viscous, turns ? 'N·m·s' : 'N·s/m', `viscous (${f} for each ${w})`, 0), square: num(l.square, turns ? 'N·m·s^2' : 'N·s^2/m^2', 'square', 0), from: num(l.from, 's', 'load from', 0), took: 0 });
    }
    if (!engine) return;
    if (!Array.isArray(engine.cylinders) || !engine.cylinders.length) throw new MachineError('engine: say its cylinders: [{ piston, top, fires, intake, exhaust }].');
    this.crank = joint(engine.crank, 'engine crank', 'hinge');
    // An electric motor there would hold it to its own speed, and brake the engine with all it has.
    if (this.crank.motor) {
      world.setMotors(false, this.crank.id);
      this.notes.push(`${engine.crank} has a motor of its own (${figure(this.crank.motor.speed)} rpm, ${figure(this.crank.motor.strength)} N·m), which would brake the engine: it is switched off in this scene. Start it with a step that has starter: true.`);
    }
    const B = num(engine.bore, 'mm', 'engine bore') / 1000;
    this.stroke = num(engine.stroke, 'mm', 'engine stroke');
    this.area = (PI / 4) * B * B;
    const swept = (this.area * this.stroke) / 1000;
    if (!(engine.compression > 2 && engine.compression < 20)) throw new MachineError('engine: compression is a ratio, 3 to 16 for petrol.');
    this.clearance = swept / (engine.compression - 1);
    this.from = num(engine.from, 's', 'engine from', 0);
    const spec = { bore: B, swept, clearance: this.clearance, intake: num(engine.valves?.intake, 'mm', 'intake valve', 420 * B) / 1000, exhaust: num(engine.valves?.exhaust, 'mm', 'exhaust valve', 360 * B) / 1000, manifold: num(engine.manifold, 'bar', 'manifold', 0.95) * 1e5, inletK: 305, wallK: (engine.wall ?? 180) + C0, spark: engine.spark ?? 22, burn: engine.burn ?? 55, lambda: engine.mixture ?? 1, octane: engine.octane ?? 95 };
    this.pots = engine.cylinders.map((c, i) => {
      const what = `engine cylinder ${i + 1}`;
      const piston = joint(c.piston, `${what} piston`, 'slider');
      const top = num(c.top, 'mm', `${what} top`, 0);
      return { piston, intake: joint(c.intake, `${what} intake`, 'slider'), exhaust: joint(c.exhaust, `${what} exhaust`, 'slider'), top, fires: num(c.fires, 'deg', `${what} fires`), gas: new Cylinder(spec, this.volume(Math.abs(this.read(piston) - top))), went: [Infinity, -Infinity], opened: [0, 0] };
    });
  }

  /** What each cylinder's gas is pressed at now, Pa. */
  pressures = () => this.pots.map((p, i) => ({ name: this.pots.length > 1 ? `cylinder ${i + 1}` : 'the cylinder', read: () => p.gas.p }));
  private read = (j: Joint) => (j.start ?? 0) + (this.world.joint(j.id) ?? 0);
  /** How far a valve is off its seat, mm. It opens away from its stop at 0; what it is pressed into its seat by is no opening. */
  private lift(j: Joint): number {
    const v = this.read(j);
    return j.min !== undefined && j.min >= 0 ? Math.max(0, v) : j.max !== undefined && j.max <= 0 ? Math.max(0, -v) : Math.abs(v);
  }
  private volume = (mm: number) => this.clearance + (this.area * mm) / 1000;

  /** Before each step of the physics: what the gas and the loads do to the joints. `push` takes each, added to what others do to it. */
  step(dt: number, push: (joint: string, effort: number) => void) {
    const t = this.world.time;
    if (!this.book && t >= SETTLED * this.until) {
      this.book = this.pots.map((p) => ({ ...p.gas.books }));
      this.pots.forEach((p) => p.gas.settle());
      this.drags.forEach((d) => (d.took = 0));
      this.began = t;
    }
    for (const d of this.drags) {
      const v = ((this.world.speed(d.joint.id) ?? 0) * PI) / 180;
      const s = d.joint.kind === 'slider' ? (this.world.speed(d.joint.id) ?? 0) / 1000 : v;
      // A steady drag eases in from standing, or it would shake there.
      const all = t < d.from ? 0 : d.steady * Math.tanh(s / 0.5) + d.viscous * s + d.square * s * Math.abs(s);
      // A drag that would stop so light a thing within a step is worked in with the stopping, or it would throw it back and forth.
      const quick = ((d.viscous + 2 * d.square * Math.abs(s)) * dt) / (this.world.heavy(d.joint.id) ?? 1);
      const f = quick > 0.2 ? all / (1 + quick) : all;
      push(d.joint.id, -f);
      d.took += f * s * dt;
    }
    if (!this.crank) return;
    const now = this.read(this.crank);
    const rate = this.world.speed(this.crank.id) ?? 0;
    if (!this.sense && Math.abs(rate) > 120) this.sense = Math.sign(rate);
    const way = this.sense || 1;
    if (this.book) {
      const half = this.halves[t < ((1 + SETTLED) / 2) * this.until ? 0 : 1];
      half.turned += Math.abs(rate) * dt;
      half.t += dt;
    }
    for (const p of this.pots) {
      const x = this.read(p.piston);
      p.went = [Math.min(p.went[0], x), Math.max(p.went[1], x)];
      const lifts = [this.lift(p.intake), this.lift(p.exhaust)];
      p.opened = [Math.max(p.opened[0], lifts[0]), Math.max(p.opened[1], lifts[1])];
      const angle = (((way * (now - p.fires)) % 720) + 720) % 720;
      const away = Math.abs(x - p.top);
      p.gas.step(dt, this.volume(away), angle, way * (now - p.fires), way * rate, lifts[0] / 1000, lifts[1] / 1000, (this.stroke / 1000) * (Math.abs(rate) / 180), this.sense !== 0 && t >= this.from);
      // Gas pushes the piston away from the top, whichever way the joint counts.
      const out = Math.sign(x - p.top) || Math.sign((p.went[0] + p.went[1]) / 2 - p.top) || 1;
      push(p.piston.id, out * (p.gas.p - OUTSIDE) * this.area);
    }
  }

  /** Notes where each joint stood when the settled part began. */
  mark(id: string, reading: number, t: number) {
    if (t <= SETTLED * this.until + 0.011 || !this.marks.has(id)) this.marks.set(id, reading);
  }
  private get span() { return Math.max(1e-6, this.world.time - (this.book || !this.pots.length ? this.began : 0)); }
  private sum = (k: keyof Books) => this.pots.reduce((s, p, i) => s + p.gas.books[k] - (this.book?.[i][k] ?? 0), 0) / this.span;

  /** "power of engine", "power of crank" (what its load takes), "peak_pressure of engine"…; null when it is none of them. */
  measure(what: string, name: string, joint: Joint | null): Quantity | null {
    const W: Quantity['dims'] = [2, 1, -3];
    if (what === 'settled_speed' && joint) {
      const v = (this.read(joint) - (this.marks.get(joint.id) ?? 0)) / Math.max(1e-6, this.world.time - SETTLED * this.until);
      return joint.kind === 'slider' ? { value: v / 1000, dims: [1, 0, -1] } : { value: (v * PI) / 180, dims: [0, 0, -1] };
    }
    if (what === 'power' && joint) return { value: this.drags.filter((d) => d.joint.id === joint.id).reduce((s, d) => s + d.took, 0) / this.span, dims: W };
    if (name !== 'engine' || !this.pots.length) return null;
    const most = (f: (c: Cylinder) => number) => Math.max(...this.pots.map((p) => f(p.gas)));
    switch (what) {
      case 'power': return { value: this.sum('work'), dims: W };
      case 'fuel': return { value: this.sum('fuelKg'), dims: [0, 1, -1] };
      case 'efficiency': return { value: this.sum('work') / Math.max(1e-9, this.sum('fuelKg') * PETROL.heat), dims: [0, 0, 0] };
      case 'peak_pressure': return { value: most((c) => c.peakP), dims: [-1, 1, -2] };
      case 'peak_temperature': return { value: most((c) => c.peakT) - C0, dims: [0, 0, 0] };
      case 'knock': return { value: most((c) => c.knock), dims: [0, 0, 0] };
      case 'fires': return { value: Math.min(...this.pots.map((p) => p.gas.fired)), dims: [0, 0, 0] };
      default: return null;
    }
  }

  /** What happened, in lines, and what makes it no pass. */
  report(name: (j: Joint) => string): { lines: string[]; wrong: string[] } {
    const [lines, wrong] = [[...this.notes], [] as string[]];
    const kW = (v: number) => `${figure(v / 1000)} kW`;
    const load = this.drags.reduce((s, d) => s + d.took, 0) / this.span;
    if (this.pots.length) {
      const fuel = this.sum('fuelKg') * PETROL.heat;
      const [work, walls, exhaust] = [this.sum('work'), this.sum('walls'), this.sum('exhaust')];
      const v = this.measure('settled_speed', '', this.crank)!;
      lines.push(`Engine, settled (last ${figure(this.span)} s): ${figure(Math.abs(v.value) * (30 / PI))} rpm; the gas gives ${kW(work)} from ${figure(this.sum('fuelKg') * 3600)} kg/h of petrol (${figure((100 * work) / Math.max(1, fuel))}% of its heat)`);
      lines.push(`  Where the heat goes: work ${kW(work)}, walls ${kW(walls)}, exhaust ${kW(exhaust)}, not burnt or split apart ${kW(fuel - this.sum('fuel'))}, out of ${kW(fuel)}`);
      lines.push(`  Where the work goes: loads ${kW(load)}, rubbing, springs and speeding up ${kW(work - load)} (parts that touch lose more here than oiled metal does)`);
      const [P, T, k] = [this.measure('peak_pressure', 'engine', null)!.value, this.measure('peak_temperature', 'engine', null)!.value, this.measure('knock', 'engine', null)!.value];
      lines.push(`  Peak ${figure(P / 1e5)} bar (${figure((P - OUTSIDE) * this.area)} N on a piston), ${figure(T)} °C; knock ${figure(k)} (over 1 it knocks); fired ${this.pots.map((p) => p.gas.fired).join(', ')} times`);
      if (k > 1) wrong.push(`it knocks (${figure(k)}): lower the compression, or raise the octane or the speed`);
      if (this.pots.some((p) => !p.gas.fired)) wrong.push('not every cylinder fired');
      const [before, after] = this.halves.map((h) => h.turned / Math.max(1e-6, h.t) / 6);
      if (Math.abs(after - before) > 0.04 * after) lines.push(`  NOT SETTLED: it was still ${after > before ? 'speeding up' : 'slowing down'}, from ${figure(before)} to ${figure(after)} rpm, so these are not its steady figures. Run the scene longer.`);
      lines.push(`  Into the walls of each cylinder: ${this.pots.map((p, i) => figure((p.gas.books.walls - (this.book?.[i].walls ?? 0)) / this.span)).join(', ')} W. For how hot the parts get, give that to physics_heat as extra: about a third to the piston, half to the cylinder, the rest to its head`);
      const adds = work + walls + exhaust;
      if (this.pots.every((p) => p.gas.fired > 4) && Math.abs(adds - this.sum('fuel')) > 0.15 * this.sum('fuel')) lines.push('  It had not settled: the heat in and out still differ by more than 15%. Run it longer.');
      for (const [i, p] of this.pots.entries()) {
        const far = Math.max(Math.abs(p.went[0] - p.top), Math.abs(p.went[1] - p.top));
        const past = Math.min(p.top - p.went[0], p.went[1] - p.top);
        if (past > 0.02 * this.stroke) wrong.push(`${name(p.piston)} went ${figure(past)} mm past its top (${figure(p.top)} mm): give top as what it reads with the piston highest`);
        else if (Math.abs(far - this.stroke) > 0.03 * this.stroke) wrong.push(`${name(p.piston)} went ${figure(far)} mm from its top, not the stroke of ${figure(this.stroke)} mm`);
        p.opened.forEach((o, k2) => { if (o < 0.5) wrong.push(`cylinder ${i + 1}: ${name(k2 ? p.exhaust : p.intake)} never opened`); });
      }
    } else for (const d of this.drags) lines.push(`Load on ${name(d.joint)}: ${kW(d.took / this.span)}`);
    return { lines, wrong };
  }
}
