/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import type { Circuit, PartState } from '../physics/circuit';
import type { World } from '../physics/world';
import type { Joint } from '../types';
import type { Acting } from './acting';
import type { Params } from './design';
import { MADE, electronicsOf, type Electronics, type Sensor } from './electronics';
import { figure, readable, type Quantity } from './quantity';

/**
 * A design's electronics at work while its machine moves: each sensor is read as often, as finely and as late as the real one,
 * the program goes round on its own clock, and what it decides goes to the drivers of the circuit, which push the joints with
 * what the battery can give at that moment. The remote sends what the hands do, unless the radio is cut.
 */
export interface Hands { hands?: Record<string, string | number>; radio?: string }
type Reader = { dims: Quantity['dims']; get: () => number };

interface Eye { s: Sensor; read: Reader; due: number; slow: number; range: [number, number] | null; step: number; noise: number; /** Pulses: how far it has turned, the last one counted, and when. */ turned: number; count: number; edge: number; at: number; gap: number; value: number }

const SENSED = 0.5;

export class Brain {
  private eyes: Eye[] = [];
  private held: { name: string; read: Reader | null; rest: number; range: [number, number]; remote: boolean; value: number }[] = [];
  private radio: Reader | null = null;
  private sentAt = 0;
  private nextSend = 0;
  private nextTick = 0;
  private asleep = 0;
  private started = false;
  /** Times it went round, the board stopped for want of volts, and had no answer. */
  ticks = 0; resets = 0; stuck = 0;
  private gone = 0;
  private servos: { id: string; joint: Joint; name: string; target: number | null; free: number; missed: number; range: [number, number] | null; stepper: boolean }[] = [];
  private most = new Map<string, [number, number]>();
  private least = Infinity;
  private used = 0;
  private dice = 1;

  constructor(readonly e: Electronics, private ways: { acting: Acting; world: World; circuit: Circuit; joints: Joint[] }, does: Hands) {
    const { acting, joints } = ways;
    for (const s of e.sensors) {
      const read = acting.reader(s.reads, `sensor ${s.name}`);
      const range = s.range ? [s.range[0].value, s.range[1].value] as [number, number] : null;
      const unit = (v: string | number | null) => (v === null ? 0 : typeof v === 'number' ? v : Math.abs(acting.reader(v, `sensor ${s.name}`).get()));
      const bits = s.wiring === 'volts' && e.board.bits && range ? Math.abs(range[1] - range[0]) / 2 ** e.board.bits : 0;
      this.eyes.push({ s, read, due: 0, slow: read.get(), range, step: Math.max(unit(s.step), bits), noise: unit(s.noise), turned: 0, count: 0, edge: 0, at: 0, gap: Infinity, value: 0 });
    }
    const given = new Map(Object.entries(does.hands ?? {}));
    for (const c of e.controls) { const h = given.get(c.name); given.delete(c.name); this.held.push({ name: c.name, read: h === undefined ? null : acting.reader(h, `hands ${c.name}`), rest: c.rest, range: c.range, remote: c.remote, value: c.rest }); }
    if (given.size) throw new Error(`hands: there is no control called ${[...given.keys()].join(', ')}. Controls: ${e.controls.map((c) => c.name).join(', ') || 'none'}.`);
    if (does.radio !== undefined) this.radio = acting.reader(does.radio, 'radio');
    for (const o of e.outputs) if (o.kind === 'servo' || o.kind === 'stepper') {
      const joint = joints.find((j) => j.id === o.joint)!;
      const slides = joint.kind === 'slider';
      this.servos.push({ id: `${MADE}${o.name}_driver`, joint, name: o.name, target: null, free: slides ? o.speed / 1000 : (o.speed * Math.PI) / 30, missed: 0, range: o.range ? o.range.map((v) => (slides ? v / 1000 : (v * Math.PI) / 180)) as [number, number] : null, stepper: o.kind === 'stepper' });
    }
    this.still();
  }

  private still() { for (const o of this.e.outputs) this.ways.circuit.command(`${MADE}${o.name}_driver`, { duty: 0, ...(o.kind === 'motor' ? { free: true } : {}) }); for (const s of this.servos) s.target = null; }
  private random() { this.dice = (this.dice * 48271) % 2147483647; return (this.dice / 2147483647) * 2 - 1; }

  step(dt: number) {
    const { world, circuit } = this.ways;
    const t = world.now;
    const { program, remote } = this.e;
    for (const y of this.eyes) this.sense(y, t, dt);
    // The hands, and what comes over the air of them.
    const alive = !this.radio || this.radio.get() > 0;
    const send = !!remote && t >= this.nextSend;
    if (send) { this.nextSend = t + remote.every; if (alive) this.sentAt = t; }
    for (const h of this.held) if (!h.remote || (send && alive)) h.value = h.read ? Math.max(h.range[0], Math.min(h.range[1], h.read.get())) : h.rest;
    const age = t - this.sentAt;
    if (remote && age > remote.lostAfter) this.gone += dt;
    // The board itself: without its volts it stops, and starts from the beginning a second later.
    const board = circuit.parts.find((p) => p.part.id === `${MADE}board`);
    if (this.started && board && t > 0.05 && board.lit === 0) { if (t >= this.asleep) this.resets++; this.asleep = t + 1; program.reset(); this.still(); }
    this.started = true;
    const battery = circuit.parts.find((p) => p.part.kind === 'battery');
    if (battery && t > 0.01) { this.least = Math.min(this.least, battery.volts); this.used -= battery.watts * dt; }
    if (t >= this.nextTick && t >= this.asleep) {
      this.nextTick = Math.max(t, this.nextTick + program.every) ;
      if (this.nextTick <= t) this.nextTick = t + program.every;
      for (const y of this.eyes) program.set(y.s.name, y.value);
      for (const h of this.held) program.set(h.name, h.value);
      if (remote) { program.set('remote.age', age); program.set('remote.lost', age > remote.lostAfter ? 1 : 0); }
      if (!program.tick(t)) this.stuck++;
      this.ticks++;
      for (const n of program.slots.keys()) { const v = program.get(n); const m = this.most.get(n); if (m) { m[0] = Math.min(m[0], v); m[1] = Math.max(m[1], v); } else this.most.set(n, [v, v]); }
      for (const o of this.e.outputs) {
        if (!program.writes.has(o.name)) continue;
        const v = program.get(o.name);
        const id = `${MADE}${o.name}_driver`;
        if (o.by === 'amps') circuit.command(id, Math.abs(v) < 1e-6 ? { free: true } : { amps: Math.max(-o.most, Math.min(o.most, o.driver?.both === false ? Math.max(0, v) : v)) });
        else if (o.by === 'angle') { const s = this.servos.find((x) => x.name === o.name)!; s.target = s.range ? Math.max(Math.min(...s.range), Math.min(Math.max(...s.range), v)) : v; }
        else circuit.command(id, { duty: Math.max(o.driver?.both === false ? 0 : -1, Math.min(1, v)) });
      }
    }
    // A servo finds its own way to the angle it was told, as hard as it can.
    for (const s of this.servos) {
      if (s.target === null) continue;
      const k = s.joint.kind === 'slider' ? 1e-3 : Math.PI / 180;
      const now = ((s.joint.start ?? 0) + (world.joint(s.joint.id) ?? 0)) * k;
      const rate = world.rate(s.joint.id) ?? 0;
      const near = s.joint.kind === 'slider' ? 0.001 : 0.05;
      const off = s.target - now;
      circuit.command(s.id, { duty: Math.max(-1, Math.min(1, off / near - (0.3 * rate) / s.free)) });
      if (s.stepper && Math.abs(off) > 4 * near) s.missed += dt;
    }
  }

  private sense(y: Eye, t: number, dt: number) {
    const raw = y.read.get();
    y.slow += y.s.lag > 0 ? (raw - y.slow) * Math.min(1, dt / y.s.lag) : raw - y.slow;
    if (y.s.wiring === 'pulses') {
      // It sees only its magnets going by: an angle is a count of them, a speed the time between two.
      const each = (2 * Math.PI) / y.s.perTurn;
      const spins = y.read.dims[2] === -1;
      const before = y.turned;
      y.turned = spins ? y.turned + raw * dt : raw;
      const n = Math.floor(y.turned / each);
      // A magnet that rocks to and fro at the edge is not counted twice: the switch lets go later than it takes.
      if (n !== y.count && Math.abs(y.turned / each - y.edge) > 0.3) {
        const way = Math.sign(y.turned - before) || 1;
        // When it went by, to better than a step of the simulation.
        y.edge = way > 0 ? n : n + 1;
        const when = t - Math.min(dt, Math.abs(y.turned - y.edge * each) / Math.max(1e-9, Math.abs(y.turned - before) / dt));
        y.gap = Math.max(1e-6, when - y.at) / Math.abs(n - y.count);
        y.at = when; y.count = n;
        y.value = spins ? (way * each) / y.gap : n * each;
      } else if (spins) y.value = t - y.at > SENSED ? 0 : Math.sign(y.value) * Math.min(Math.abs(y.value), each / Math.max(1e-6, t - y.at));
      return;
    }
    if (t < y.due) return;
    y.due = t + y.s.every;
    let v = y.slow + (y.noise ? y.noise * this.random() : 0);
    if (y.range) v = Math.max(Math.min(...y.range), Math.min(Math.max(...y.range), v));
    if (y.step) v = Math.round(v / y.step) * y.step;
    y.value = v;
  }

  /** What it is now, was at its most and its least: of a sensor, a control or anything the program works out. */
  measure(what: string, name: string): Quantity | null {
    const { program } = this.e;
    const dims = program.dims.get(name);
    const m = this.most.get(name);
    if (!dims || !m) return null;
    return what === 'value' ? { value: program.get(name), dims } : what === 'highest' ? { value: m[1], dims } : what === 'lowest' ? { value: m[0], dims } : null;
  }
  readonly names = () => [...this.e.program.slots.keys()];

  report(): { lines: string[]; wrong: string[] } {
    const { program, power, remote } = this.e;
    const show = (n: string) => `${n} ${readable(program.get(n), program.dims.get(n)!)}`;
    const mine = [...program.slots.keys()].filter((n) => n !== 'dt' && n !== 'time' && !program.figures.has(n) && !n.startsWith('remote.'));
    const lines = [
      `Program: ${this.ticks} times round on ${this.e.board.label}${remote && this.gone > 0.01 ? `; the radio was gone for ${figure(this.gone)} s` : ''}. At the end: ${mine.slice(0, 12).map(show).join(', ')}.`,
      ...(power && !power.adapter && Number.isFinite(this.least) ? [`Battery: down to ${figure(this.least)} V at its hardest, ${figure(this.used / 3600)} Wh used${this.used > 1 && this.ways.world.now > 1 ? `; like this it lasts about ${lasts((power.wh * 3600 * this.ways.world.now) / this.used)}` : ''}.`] : []),
    ];
    const wrong = [
      ...(this.resets ? [`the board stopped ${this.resets} time${this.resets > 1 ? 's' : ''} for want of volts and began again`] : []),
      ...(this.stuck ? [`the program had no answer ${this.stuck} times (a division by nothing?)`] : []),
      ...this.servos.filter((s) => s.missed > 0.2).map((s) => `${s.name} misses its steps: it is asked for more than it can push`),
    ];
    return { lines, wrong };
  }
}
const lasts = (s: number) => (s > 5400 ? `${figure(s / 3600)} hours` : s > 90 ? `${figure(s / 60)} minutes` : `${figure(s)} s`);

const SI: Record<string, { dims: Quantity['dims']; of: (p: PartState) => number }> = { volts: { dims: [2, 1, -3, 0, -1], of: (p) => p.volts }, amps: { dims: [0, 0, 0, 0, 1], of: (p) => (p.part.kind === 'battery' || p.part.kind === 'supply' ? -p.amps : p.amps) }, watts: { dims: [2, 1, -3], of: (p) => Math.abs(p.watts) }, charge: { dims: [0, 0, 0], of: (p) => p.charge ?? 0 } };
/** What a formula may read of a circuit's parts: "battery.volts", "motor.amps". */
export const electricOf = (circuit: () => Circuit | null) => (name: string) => {
  const m = /^(\w+)\.(volts|amps|watts|charge)$/.exec(name);
  const p = m && circuit()?.parts.find((x) => x.part.name === m[1]);
  return p ? { dims: SI[m![2]].dims, read: () => SI[m![2]].of(p) } : null;
};

/** The electronics of a model, at work in a world from now on; null when it has none. Each step of theirs comes before the machine's. */
export function brainFor(doc: Doc, params: Params | null, does: Hands, acting: Acting, world: World, circuit: Circuit | null): Brain | null {
  const e = params && circuit ? electronicsOf(doc, params) : null;
  if (!e || !circuit) return null;
  const brain = new Brain(e, { acting, world, circuit, joints: doc.joints ?? [] }, does);
  const then = world.before;
  world.before = (dt) => { acting.look(); brain.step(dt); then?.(dt); };
  return brain;
}
