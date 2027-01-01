/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CircuitPart, Joint } from '../types';
import type { World } from './world';

/**
 * Batteries, wires, switches, lamps, motors: what flows where, worked out as real circuit programs do. Every part is a small law
 * between its volts and its amps; a list of nets says which ends are joined; each step finds the volts at which nothing is left
 * over anywhere (Kirchhoff), going round again for the parts whose law bends (LEDs, diodes, transistors). SI units.
 */
export interface KindSpec {
  label: string;
  hint: string;
  /** What its ends are called, in the order of its nets. */
  ends: string[];
  /** Its numbers: what it has when nobody says, its unit, and what it may be. */
  values: Record<string, { label: string; unit: string; usual: number; min: number; max: number }>;
  /** It is on or off: a switch. */
  switches?: true;
}
const v = (label: string, unit: string, usual: number, min: number, max: number) => ({ label, unit, usual, min, max });
const TWO = ['plus', 'minus'];
const ENDS = ['one end', 'the other end'];
export const CIRCUIT_KINDS: Record<CircuitPart['kind'], KindSpec> = {
  battery: { label: 'Battery', hint: 'Runs down as it is used', ends: TWO, values: { volts: v('Volts', 'V', 9, 0.1, 1000), ampHours: v('Holds', 'Ah', 2, 0.001, 5000), ohms: v('Inside resistance', 'Ω', 0, 0, 1000), charge: v('Charged', '%', 100, 0, 100) } },
  supply: { label: 'Power supply', hint: 'From the mains: as many volts as it says, up to its amps', ends: TWO, values: { volts: v('Volts', 'V', 12, -1000, 1000), amps: v('At most', 'A', 5, 0.001, 1000) } },
  pulses: { label: 'Pulses', hint: 'On and off, so many times a second: a controller', ends: TWO, values: { volts: v('Volts', 'V', 5, -1000, 1000), hertz: v('Times a second', 'Hz', 1, 0.01, 100000), duty: v('On for', '%', 50, 0, 100), amps: v('At most', 'A', 1, 0.001, 1000) } },
  switch: { label: 'Switch', hint: 'A tap turns it on or off while it is played with', ends: ENDS, values: { amps: v('Made for', 'A', 5, 0.001, 1000) }, switches: true },
  lamp: { label: 'Lamp', hint: 'A bulb with a hot wire in it', ends: ENDS, values: { volts: v('Made for', 'V', 6, 0.1, 1000), watts: v('Power', 'W', 3, 0.001, 5000) } },
  led: { label: 'LED', hint: 'Lets current through one way, and glows; it needs a resistor', ends: TWO, values: { volts: v('Lights at', 'V', 2, 0.5, 200), milliamps: v('Made for', 'mA', 20, 0.1, 20000) } },
  resistor: { label: 'Resistor', hint: 'Holds the current back', ends: ENDS, values: { ohms: v('Resistance', 'Ω', 330, 0.0001, 1e9), watts: v('Can take', 'W', 0.25, 0.001, 5000) } },
  heater: { label: 'Heater', hint: 'Turns it all into heat', ends: ENDS, values: { volts: v('Made for', 'V', 12, 0.1, 1000), watts: v('Power', 'W', 24, 0.001, 50000) } },
  motor: { label: 'Motor', hint: 'Turns a joint, as hard as its current makes it', ends: TWO, values: { volts: v('Made for', 'V', 6, 0.1, 1000), speed: v('Free, it goes', '', 300, 0.001, 100000), strength: v('Held still, it pushes', '', 0.5, 0.00001, 1e6), idle: v('Turning nothing, it takes', 'A', 0, 0, 1000) } },
  wire: { label: 'Wire', hint: 'A long or thin one, whose own resistance matters', ends: ENDS, values: { metres: v('Length', 'm', 1, 0.001, 10000), mm2: v('Copper across', 'mm²', 0.75, 0.001, 500) } },
  fuse: { label: 'Fuse', hint: 'Melts before anything else does', ends: ENDS, values: { amps: v('Blows above', 'A', 1, 0.001, 1000) } },
  capacitor: { label: 'Capacitor', hint: 'Holds a little charge and gives it back', ends: TWO, values: { microfarads: v('Holds', 'µF', 1000, 1e-6, 1e9), volts: v('Can take', 'V', 25, 0.1, 10000) } },
  coil: { label: 'Coil', hint: 'Keeps a current going', ends: ENDS, values: { millihenries: v('Strength', 'mH', 10, 1e-6, 1e6), ohms: v('Resistance', 'Ω', 1, 0.0001, 1e6) } },
  diode: { label: 'Diode', hint: 'Lets current through one way only', ends: TWO, values: { volts: v('Drop', 'V', 0.7, 0.1, 5), amps: v('Made for', 'A', 1, 0.001, 1000) } },
  dial: { label: 'Dial', hint: 'A resistor whose middle can be turned from one end to the other', ends: ['one end', 'middle', 'the other end'], values: { ohms: v('Resistance', 'Ω', 10000, 0.01, 1e8), at: v('Turned to', '%', 50, 0, 100) } },
  transistor: { label: 'Transistor', hint: 'A small current into its base lets a big one through (NPN)', ends: ['collector', 'base', 'emitter'], values: { gain: v('Gain', '×', 100, 5, 5000), amps: v('Made for', 'A', 1, 0.001, 1000) } },
  relay: { label: 'Relay', hint: 'A coil that pulls a switch shut', ends: ['coil', 'other end of the coil', 'contact', 'other contact'], values: { volts: v('Pulls in for', 'V', 5, 0.1, 500), ohms: v('Coil', 'Ω', 70, 0.1, 1e6), amps: v('Contacts take', 'A', 10, 0.001, 1000) } },
  driver: { label: 'Driver', hint: 'Lets a small signal steer a big current, both ways: a motor driver or speed controller', ends: ['plus', 'minus', 'out', 'other out'], values: { duty: v('Lets through', '%', 0, -100, 100), amps: v('At most', 'A', 10, 0.001, 1000), ohms: v('Inside resistance', 'Ω', 0.05, 0.0001, 100) } },
  regulator: { label: 'Regulator', hint: 'Makes steady lower volts from higher ones', ends: ['in', 'minus', 'out'], values: { volts: v('Gives', 'V', 5, 0.5, 500), amps: v('At most', 'A', 3, 0.001, 1000), good: v('Gets through', '%', 88, 1, 100) } },
  load: { label: 'Electronics', hint: 'A board, a radio, sensors: takes its amps, and stops when the volts sag', ends: TWO, values: { milliamps: v('Takes', 'mA', 100, 0.001, 1e6), least: v('Stops under', 'V', 3, 0, 500) } },
};
export const KIND_IDS = Object.keys(CIRCUIT_KINDS) as CircuitPart['kind'][];
export const valueOf = (p: CircuitPart, key: string) => p.values?.[key] ?? CIRCUIT_KINDS[p.kind].values[key].usual;

/** Copper at a warm 40 °C, Ω·mm²/m. */
const COPPER = 0.0186;
/** Room heat, V: how sharply a junction turns on. */
const JUNCTION = 0.02585;
const CLOSED = 0.005;
const OPEN = 1e9;
const LEAK = 1e-10;
/** The share of what a good LED takes that comes out as light, and of what a hot wire does. */
const LED_LIGHT = 0.3;
const LAMP_LIGHT = 0.05;

/** What each millimetre of copper carries in free air before its cover gets too hot, A (about: 6 A for 0.5 mm², 16 for 1.5, 32 for 4). */
export const wireTakes = (mm2: number) => 11 * mm2 ** 0.75;

/** How many ohms there are inside a battery nobody gave a figure for: the less it holds, the more. */
const insideOf = (p: CircuitPart) => valueOf(p, 'ohms') || Math.max(0.0005, (0.02 * valueOf(p, 'volts')) / Math.sqrt(valueOf(p, 'ampHours')) / 3);

/** What a battery pushes with, by how full it is: a flat middle, and a steep end. */
const pushOf = (volts: number, full: number) => (full <= 0 ? 0 : volts * (0.97 + 0.11 * full - 0.35 * Math.exp(-full * 22)));

export interface PartState {
  part: CircuitPart;
  volts: number;
  /** Into its first end. */
  amps: number;
  /** What it takes out of the circuit, W (less than nothing: it puts in). */
  watts: number;
  /** What of that turns to heat, W. */
  heat: number;
  /** How brightly it shines next to what it was made for. */
  lit: number;
  /** A battery's: 0 to 1. */
  charge?: number;
  /** A motor's: degrees (or mm) a second, and N·m (or N) on its joint. */
  speed?: number;
  effort?: number;
  /** Why it does nothing any more: blown, burnt out. */
  dead: string | null;
  peakAmps: number;
  peakHeat: number;
  /** J, all told: what it took, or gave (less than nothing). */
  joules: number;
  heatJoules: number;
}

/** What a driver is told: a share of the supply's volts (-1 to 1), or amps to hold; `free` lets its motor turn by itself. */
export interface Command { duty?: number; amps?: number; free?: boolean }
/** What its current is held by: nothing, or these kinds, whose law bends. */
const BENT = new Set<CircuitPart['kind']>(['led', 'diode', 'transistor', 'supply', 'pulses', 'driver', 'regulator', 'load']);
interface Inner { told?: Command; out?: number; state: PartState; nodes: number[]; closed: boolean; was: number; current: number; hot: number; over: number; turned: number; guess: number[]; held: number }

/** Ax = b by elimination, in place. False when there is no one answer. */
function solve(a: Float64Array[], b: Float64Array): boolean {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (!(Math.abs(a[p][i]) > 1e-18)) return false;
    [a[i], a[p]] = [a[p], a[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      if (!f) continue;
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= a[i][c] * b[c];
    b[i] /= a[i][i];
  }
  return true;
}

export class Circuit {
  readonly parts: PartState[];
  private readonly said = new Map<string, string>();
  time = 0;
  /** The joints whose motors a circuit runs. */
  readonly joints: Set<string>;
  private inner: Inner[];
  private volts: Float64Array;
  private readonly bent: boolean;
  private readonly count: number;

  constructor(parts: CircuitPart[], private readonly slides: (joint: string) => boolean = () => false) {
    const names = new Map<string, number>();
    // The first supply's minus is what everything is measured from.
    const first = parts.find((p) => p.kind === 'battery' || p.kind === 'supply' || p.kind === 'pulses');
    if (first) names.set(first.nets[1], 0);
    this.inner = parts.map((part) => ({
      state: { part, volts: 0, amps: 0, watts: 0, heat: 0, lit: 0, dead: null, peakAmps: 0, peakHeat: 0, joules: 0, heatJoules: 0, ...(part.kind === 'battery' ? { charge: valueOf(part, 'charge') / 100 } : {}) },
      nodes: part.nets.map((n) => { if (!names.has(n)) names.set(n, names.size); return names.get(n)!; }),
      closed: !!part.on, was: 0, current: 0, hot: 0, over: 0, turned: 0, guess: [0.5, -1], held: 0,
    }));
    this.parts = this.inner.map((i) => i.state);
    // Between a diode's own ohms and its junction there is a place of its own.
    let own = Math.max(1, names.size);
    for (const i of this.inner) if (i.state.part.kind === 'led' || i.state.part.kind === 'diode') i.nodes.push(own++);
    this.count = own;
    this.volts = new Float64Array(this.count);
    this.bent = parts.some((p) => BENT.has(p.kind));
    this.joints = new Set(parts.flatMap((p) => (p.kind === 'motor' && p.joint ? [p.joint] : [])));
  }

  /** Turns a switch on or off; what it is now. */
  toggle(id: string, on?: boolean): boolean {
    const i = this.inner.find((x) => x.state.part.id === id && x.state.part.kind === 'switch');
    if (i) i.closed = on ?? !i.closed;
    return !!i?.closed;
  }
  /** Tells a driver what to do from now on. */
  command(id: string, told: Command) {
    const i = this.inner.find((x) => x.state.part.id === id);
    if (i) i.told = told;
  }
  isOn(id: string) { return !!this.inner.find((x) => x.state.part.id === id)?.closed; }

  /** What went wrong, or will: each thing once, as it stands now. */
  get notes() { return [...this.said.values()]; }
  private note(about: string, text: string) { this.said.set(about, text); }
  private kill(i: Inner, why: string) {
    if (i.state.dead) return;
    i.state.dead = why;
    this.note(`${i.state.part.id} dead`, `${i.state.part.name} ${why} after ${this.time < 0.1 ? 'a moment' : `${Number(this.time.toPrecision(2))} s`}.`);
  }

  /** How a motor does, from what is asked of it at its volts: turns (or mm) a second, how hard, and its winding. */
  private windingOf(p: CircuitPart) {
    const slides = !!p.joint && this.slides(p.joint);
    const free = slides ? valueOf(p, 'speed') / 1000 : (valueOf(p, 'speed') * 2 * Math.PI) / 60;
    const k = valueOf(p, 'volts') / free;
    // What goes on turning itself: as its sheet says, or a twentieth of what it takes held still.
    return { slides, k, ohms: (valueOf(p, 'volts') * k) / valueOf(p, 'strength'), rub: valueOf(p, 'idle') ? k * valueOf(p, 'idle') : 0.05 * valueOf(p, 'strength') };
  }

  /**
   * Lets `dt` seconds pass. `speedOf` says how fast a motor's joint goes now (rad/s or m/s), null for one that turns nothing;
   * `turn` is told how hard it is pushed, and how much less for each rad/s (or m/s) faster it goes.
   */
  step(dt: number, speedOf: (joint: string) => number | null = () => null, turn: (joint: string, effort: number, less: number) => void = () => {}) {
    const n = this.count;
    const u = this.volts;
    const at = (k: number) => (k === 0 ? 0 : u[k]);
    let g: Float64Array[] = [];
    let b = new Float64Array(0);
    // Between two nodes: amps = push + g·(volts across), out of the first and into the second.
    const law = (p: number, q: number, gain: number, push: number) => {
      if (p) { g[p - 1][p - 1] += gain; b[p - 1] -= push; if (q) g[p - 1][q - 1] -= gain; }
      if (q) { g[q - 1][q - 1] += gain; b[q - 1] += push; if (p) g[q - 1][p - 1] -= gain; }
    };
    const source = (p: number, q: number, volts: number, ohms: number) => law(p, q, 1 / ohms, -volts / ohms);
    const pulse = (part: CircuitPart) => {
      const [hertz, duty] = [valueOf(part, 'hertz'), valueOf(part, 'duty') / 100];
      // The part of this moment it is on for, so that what it comes to is right however fast it goes.
      const on = (x: number) => Math.floor(x) * duty + Math.min(x - Math.floor(x), duty);
      const from = this.time * hertz, till = from + dt * hertz;
      return valueOf(part, 'volts') * Math.min(1, Math.max(0, (on(till) - on(from)) / (till - from)));
    };
    /** Amps through a junction at these volts, and how much more for each volt. */
    const junction = (i: Inner, slot: number, wants: number, leak: number, sharp: number): [number, number, number] => {
      // From one go to the next it may not leap up the curve, or it never settles.
      const old = i.guess[slot];
      const turnOn = sharp * Math.log(sharp / (1.414 * leak));
      let now = wants;
      if (now > turnOn && Math.abs(now - old) > 2 * sharp) now = old > 0 ? (1 + (now - old) / sharp > 0 ? old + sharp * Math.log(1 + (now - old) / sharp) : turnOn) : sharp * Math.log(Math.max(1e-9, now / sharp));
      i.guess[slot] = now;
      const e = Math.exp(Math.min(200, now / sharp));
      const slope = (leak * e) / sharp + 1e-12;
      return [leak * (e - 1) + 1e-12 * now, slope, now];
    };
    let go = 0;
    const lawOf = (i: Inner, amps: boolean): number => {
      const { part, dead } = i.state;
      const [p, q] = i.nodes;
      const across = at(p) - at(q);
      const plain = (ohms: number, volts = 0) => { if (!amps) source(p, q, volts, ohms); return (across - volts) / ohms; };
      if (dead) return plain(OPEN);
      switch (part.kind) {
        case 'battery': return plain(insideOf(part), pushOf(valueOf(part, 'volts'), i.state.charge!));
        case 'supply': case 'pulses': {
          const volts = part.kind === 'pulses' ? pulse(part) : valueOf(part, 'volts');
          const most = valueOf(part, 'amps');
          const ohms = Math.max(1e-4, (Math.abs(valueOf(part, 'volts')) / most) * 1e-3);
          const wants = (across - volts) / ohms;
          // Past what it can give it holds the current, not the volts, until less is asked of it again.
          if (!amps && go > 0) i.held = i.held ? (wants * i.held > most ? i.held : 0) : Math.abs(wants) > most ? Math.sign(wants) : 0;
          if (!i.held) return plain(ohms, volts);
          const held = i.held * most;
          if (!amps) law(p, q, 1e-6, held - 1e-6 * volts);
          return held + 1e-6 * (across - volts);
        }
        case 'switch': return plain(i.closed ? CLOSED : OPEN);
        case 'lamp': { const hot = valueOf(part, 'volts') ** 2 / valueOf(part, 'watts'); return plain(hot * (0.1 + 0.9 * Math.min(1.3, i.hot))); }
        case 'heater': return plain(valueOf(part, 'volts') ** 2 / valueOf(part, 'watts'));
        case 'resistor': return plain(valueOf(part, 'ohms'));
        case 'wire': return plain((COPPER * valueOf(part, 'metres')) / valueOf(part, 'mm2'));
        case 'fuse': return plain(Math.min(2, 0.1 / valueOf(part, 'amps')));
        case 'motor': { const w = this.windingOf(part); return plain(w.ohms, w.k * i.turned); }
        case 'capacitor': { const c = (valueOf(part, 'microfarads') * 1e-6) / dt; if (!amps) law(p, q, c, -c * i.was); return c * (across - i.was); }
        case 'coil': { const r = valueOf(part, 'ohms') + (valueOf(part, 'millihenries') * 1e-3) / dt; const push = ((valueOf(part, 'millihenries') * 1e-3) / dt * i.current) / r; if (!amps) law(p, q, 1 / r, push); return across / r + push; }
        case 'led': case 'diode': {
          // Its own ohms take a tenth of its volts at what it is made for; the rest is the junction's.
          const rated = part.kind === 'led' ? valueOf(part, 'milliamps') / 1000 : valueOf(part, 'amps');
          const volts = valueOf(part, 'volts');
          const sharp = Math.max(JUNCTION, volts * 0.045);
          const leak = rated / (Math.exp((0.9 * volts) / sharp) - 1);
          const ohms = (0.1 * volts) / rated;
          const mid = i.nodes[2];
          if (amps) return (at(p) - at(mid)) / ohms;
          const [amp, slope, now] = junction(i, 0, at(mid) - at(q), leak, sharp);
          source(p, mid, 0, ohms);
          law(mid, q, slope, amp - slope * now);
          return 0;
        }
        case 'dial': {
          const [ohms, w] = [valueOf(part, 'ohms'), Math.min(0.9999, Math.max(0.0001, valueOf(part, 'at') / 100))];
          if (!amps) { source(p, q, 0, ohms * w); source(q, i.nodes[2], 0, ohms * (1 - w)); }
          return (at(p) - at(q)) / (ohms * w);
        }
        case 'transistor': {
          const [c, base, e] = i.nodes;
          const gain = valueOf(part, 'gain');
          const leak = valueOf(part, 'amps') / Math.exp(0.8 / JUNCTION);
          const [f, gf, vf] = junction(i, 0, at(base) - at(e), leak, JUNCTION);
          const [r, gr, vr] = junction(i, 1, at(base) - at(c), leak, JUNCTION);
          const back = 1;
          if (amps) return f - r - r / back;
          // Collector to emitter goes f - r; the base feeds f/gain to the emitter and r/back to the collector.
          law(base, e, gf / gain, f / gain - (gf / gain) * vf);
          law(base, c, gr / back, r / back - (gr / back) * vr);
          const add = (row: number, col: number, x: number) => { if (row && col) g[row - 1][col - 1] += x; };
          const push = f - gf * vf - r + gr * vr;
          for (const [row, s] of [[c, 1], [e, -1]]) { add(row, base, s * (gf - gr)); add(row, e, -s * gf); add(row, c, s * gr); if (row) b[row - 1] -= s * push; }
          return 0;
        }
        case 'driver': {
          const [, , a, c] = i.nodes;
          const told = i.told ?? { duty: valueOf(part, 'duty') / 100 };
          const [most, r] = [valueOf(part, 'amps'), valueOf(part, 'ohms')];
          const [feed, load] = [Math.max(1e-3, across), at(a) - at(c)];
          if (told.free || (told.amps === undefined && told.duty === undefined)) { if (!amps) { source(a, c, 0, OPEN); source(p, q, 0, OPEN); } i.out = 0; return 0; }
          // It gives a share of the supply's volts. Told amps, or past the most it lets through, it finds the share that gives those.
          const wants = told.amps === undefined ? null : Math.max(-most, Math.min(most, told.amps));
          const duty = Math.max(-1, Math.min(1, told.duty ?? 0));
          if (!amps) {
            const hold = (x: number) => Math.max(-1, Math.min(1, (load + x * r) / feed));
            const d = wants !== null ? hold(wants) : Math.abs((duty * feed - load) / r) > most ? hold(Math.sign(duty * feed - load) * most) : duty;
            i.held = go < 2 ? d : 0.5 * (d + i.held);
          }
          const d = i.held;
          const out = (i.out = (d * feed - load) / r);
          if (amps) return d * out;
          const put = (row: number, col: number, x: number) => { if (row && col) g[row - 1][col - 1] += x / r; };
          for (const [row, s] of [[a, -1], [c, 1], [p, d], [q, -d]]) { put(row, p, s * d); put(row, q, -s * d); put(row, a, -s); put(row, c, s); }
          return 0;
        }
        case 'regulator': {
          const o = i.nodes[2];
          const r = Math.max(0.002, (0.02 * valueOf(part, 'volts')) / valueOf(part, 'amps'));
          if (!amps) { const share = Math.min(1, valueOf(part, 'volts') / Math.max(0.1, across)); i.held = go < 2 ? share : 0.5 * (share + i.held); }
          const k = i.held;
          const now = (i.out = Math.max(0, (k * across - (at(o) - at(q))) / r));
          const takes = k / (valueOf(part, 'good') / 100);
          if (amps) return takes * now;
          if (go > 0 && now <= 0) { source(o, q, 0, OPEN); return 0; }
          const put = (row: number, col: number, x: number) => { if (row && col) g[row - 1][col - 1] += x / r; };
          for (const [row, s] of [[o, -1], [p, takes], [q, 1 - takes]]) { put(row, p, s * k); put(row, q, s * (1 - k)); put(row, o, -s); }
          return 0;
        }
        case 'load': {
          const [draw, least] = [valueOf(part, 'milliamps') / 1000, Math.max(0.3, valueOf(part, 'least'))];
          // Steady amps while it has its volts; less and less under that.
          if (across < least) return plain(least / draw);
          if (!amps) law(p, q, 1e-6, draw - 1e-6 * across);
          return draw;
        }
        case 'relay': {
          if (!amps) { source(p, q, 0, valueOf(part, 'ohms')); source(i.nodes[2], i.nodes[3], 0, i.closed ? CLOSED : OPEN); }
          return across / valueOf(part, 'ohms');
        }
      }
    };
    for (const i of this.inner) if (i.state.part.kind === 'motor') {
      const real = i.state.part.joint ? speedOf(i.state.part.joint) : null;
      if (real !== null) i.turned = real;
    }
    for (go = 0; go < (this.bent ? 80 : 1); go++) {
      g = Array.from({ length: n - 1 }, () => new Float64Array(n - 1));
      b = new Float64Array(n - 1);
      for (let k = 0; k < n - 1; k++) g[k][k] = LEAK;
      for (const i of this.inner) lawOf(i, false);
      if (n > 1 && !solve(g, b)) { this.note('circuit', 'The circuit could not be worked out.'); return; }
      let change = 0;
      for (let k = 1; k < n; k++) { change = Math.max(change, Math.abs(b[k - 1] - u[k]) / (1e-6 + 1e-4 * Math.abs(b[k - 1]))); u[k] = b[k - 1]; }
      if (go > 0 && change < 1) break;
    }
    // Read before the clock moves on: what pulses is asked what it does at the moment that was worked out.
    const amps = this.inner.map((i) => lawOf(i, true));
    this.time += dt;
    this.inner.forEach((i, k) => this.after(i, amps[k], dt, at, turn));
  }

  /** What a step's current did to a part: how warm, how full, whether it is still in one piece. */
  private after(i: Inner, amps: number, dt: number, at: (k: number) => number, turn: (joint: string, effort: number, less: number) => void) {
    const s = i.state;
    const { part } = s;
    const across = at(i.nodes[0]) - at(i.nodes[part.kind === 'transistor' ? 2 : part.kind === 'dial' ? 2 : 1]);
    s.volts = across;
    s.amps = Math.abs(amps) < 1e-9 ? 0 : amps;
    s.watts = across * s.amps;
    s.heat = Math.max(0, s.watts);
    s.lit = 0;
    const strain = (load: number, most: number, slow: number, why: string) => {
      // Over what it takes, it warms towards the end of it: twice over, in `slow` seconds or so.
      i.over = Math.max(0, i.over + ((load / most) ** 2 - 1.6 - i.over * 0.5) * (dt / slow));
      if (i.over > 1) this.kill(i, why);
    };
    switch (part.kind) {
      case 'battery': {
        const holds = valueOf(part, 'ampHours') * 3600;
        const before = s.charge!;
        s.charge = Math.max(0, Math.min(1, before + (s.amps * dt) / holds));
        s.heat = s.amps ** 2 * insideOf(part);
        if (before > 0 && s.charge <= 0) this.note(`${part.id} flat`, `${part.name} ran flat after ${Math.round(this.time)} s.`);
        if (-s.amps > 20 * valueOf(part, 'ampHours') && this.time > 0.05) this.note(part.id, `${part.name} gives ${Number((-s.amps).toPrecision(3))} A, far more than one that holds ${valueOf(part, 'ampHours')} Ah should: a short, or too much hung on it.`);
        break;
      }
      case 'supply': case 'pulses':
        s.heat = 0;
        if (Math.abs(s.amps) >= valueOf(part, 'amps') * 0.999) this.note(part.id, `${part.name} is at the most it can give (${valueOf(part, 'amps')} A), so its volts drop.`);
        break;
      case 'lamp': {
        const share = Math.max(0, s.watts) / valueOf(part, 'watts');
        i.hot += (Math.min(1.6, share ** 0.4) - i.hot) * Math.min(1, dt / 0.05);
        s.lit = i.hot < 0.45 ? 0 : i.hot ** 4;
        s.heat *= 1 - LAMP_LIGHT;
        if (Math.abs(across) > 1.45 * valueOf(part, 'volts') && i.hot > 1.1) this.kill(i, `burnt out: ${Number(Math.abs(across).toPrecision(3))} V on a ${valueOf(part, 'volts')} V bulb`);
        break;
      }
      case 'led': {
        const rated = valueOf(part, 'milliamps') / 1000;
        s.lit = Math.max(0, s.amps / rated);
        s.heat *= 1 - LED_LIGHT;
        strain(Math.max(0, s.amps), rated, 1, `burnt out: ${Math.round(s.amps * 1000)} mA through an LED made for ${valueOf(part, 'milliamps')} mA (it needs a resistor)`);
        if (across < -Math.max(5, 2 * valueOf(part, 'volts'))) this.note(part.id, `${part.name} is the wrong way round, with more volts on it than it can hold back.`);
        break;
      }
      case 'fuse': strain(Math.abs(s.amps), valueOf(part, 'amps'), 1, `blew at ${Number(Math.abs(s.amps).toPrecision(3))} A`); break;
      case 'diode': strain(Math.max(0, s.amps), valueOf(part, 'amps'), 3, `burnt out at ${Number(s.amps.toPrecision(3))} A`); break;
      case 'transistor':
        s.heat = Math.abs(s.watts);
        strain(Math.abs(s.amps), valueOf(part, 'amps'), 1, `burnt out at ${Number(Math.abs(s.amps).toPrecision(3))} A`);
        break;
      case 'resistor': if (s.watts > valueOf(part, 'watts') * 1.02) this.note(part.id, `${part.name} has to get rid of ${Number(s.watts.toPrecision(2))} W and is made for ${valueOf(part, 'watts')}: it will burn.`); break;
      case 'wire': if (Math.abs(s.amps) > wireTakes(valueOf(part, 'mm2'))) this.note(part.id, `${part.name} carries ${Number(Math.abs(s.amps).toPrecision(3))} A; ${valueOf(part, 'mm2')} mm² of copper takes about ${Number(wireTakes(valueOf(part, 'mm2')).toPrecision(2))}: it gets hot.`); break;
      case 'switch': if (Math.abs(s.amps) > valueOf(part, 'amps')) this.note(part.id, `${part.name} carries ${Number(Math.abs(s.amps).toPrecision(3))} A and is made for ${valueOf(part, 'amps')}.`); break;
      case 'capacitor':
        s.heat = 0; i.was = across;
        if (Math.abs(across) > valueOf(part, 'volts')) this.note(part.id, `${part.name} has ${Number(across.toPrecision(3))} V on it and takes ${valueOf(part, 'volts')}.`);
        break;
      case 'driver':
        s.amps = i.out ?? 0;
        s.heat = s.amps ** 2 * valueOf(part, 'ohms');
        if (Math.abs(s.amps) >= valueOf(part, 'amps') * 0.999) this.note(part.id, `${part.name} is at the most it lets through (${valueOf(part, 'amps')} A).`);
        break;
      case 'regulator':
        s.heat = Math.max(0, s.watts) * (1 - valueOf(part, 'good') / 100);
        s.amps = i.out ?? 0;
        if (s.amps > valueOf(part, 'amps') * 1.001) this.note(part.id, `${part.name} gives ${Number(s.amps.toPrecision(3))} A and is made for ${valueOf(part, 'amps')}: it gets hot and lets go.`);
        break;
      case 'load':
        s.lit = across < valueOf(part, 'least') ? 0 : 1;
        if (!s.lit && this.time > 0.02) this.note(part.id, `${part.name} had only ${Number(across.toPrecision(3))} V at ${Number(this.time.toPrecision(3))} s and needs ${valueOf(part, 'least')}: it stops and starts again.`);
        break;
      case 'coil': i.current = s.amps; s.heat = s.amps ** 2 * valueOf(part, 'ohms'); break;
      case 'dial': s.heat = s.amps ** 2 * valueOf(part, 'ohms'); break;
      case 'relay': i.closed = Math.abs(across) > valueOf(part, 'volts') * (i.closed ? 0.2 : 0.7); break;
      case 'motor': {
        const w = this.windingOf(part);
        s.heat = s.amps ** 2 * w.ohms;
        const pull = w.k * s.amps;
        const less = w.k ** 2 / w.ohms;
        const moving = Math.abs(i.turned) > 1e-6 ? Math.sign(i.turned) : 0;
        // What it takes to turn itself: against the way it goes, and never more than what would stop it.
        const net = moving ? pull - moving * w.rub : Math.sign(pull) * Math.max(0, Math.abs(pull) - w.rub);
        s.effort = net;
        if (part.joint) turn(part.joint, net, less);
        else {
          // On nothing: up to speed in about a tenth of a second.
          const settles = (net + less * i.turned) / less;
          i.turned += (settles - i.turned) * Math.min(1, dt / 0.1);
        }
        s.speed = w.slides ? i.turned * 1000 : (i.turned * 180) / Math.PI;
        // Held still at full volts it cooks in half a minute or so.
        const free = valueOf(part, 'volts') / w.ohms;
        if (Math.abs(s.amps) > 0.8 * free && Math.abs(across) > 0.5 * valueOf(part, 'volts') && this.time > 1) this.note(part.id, `${part.name} is all but held still, drawing ${Number(Math.abs(s.amps).toPrecision(3))} A: left so, it burns out.`);
        break;
      }
    }
    s.peakAmps = Math.max(s.peakAmps, Math.abs(s.amps));
    s.peakHeat = Math.max(s.peakHeat, s.heat);
    s.joules += s.watts * dt;
    s.heatJoules += s.heat * dt;
  }

  /** What each shape makes, W: now, or on the whole since the start. */
  heat(onTheWhole = false): Map<string, number> {
    const out = new Map<string, number>();
    for (const s of this.parts) if (s.part.shape) {
      const w = onTheWhole && this.time > 0 ? s.heatJoules / this.time : s.heat;
      if (w > 1e-6) out.set(s.part.shape, (out.get(s.part.shape) ?? 0) + w);
    }
    return out;
  }
  /** How brightly each shape that shines does, next to what it was made for. */
  lights(): Map<string, number> {
    return new Map(this.parts.flatMap((s) => (s.part.shape && (s.part.kind === 'lamp' || s.part.kind === 'led') ? [[s.part.shape, s.lit] as [string, number]] : [])));
  }
}

/** The circuit of a model, before anything runs it. */
export const circuitFor = (parts: CircuitPart[], joints: Joint[] | undefined) => new Circuit(parts, (id) => joints?.find((j) => j.id === id)?.kind === 'slider');

/** Runs the model's motors from its circuit: from now on, each step of the world is a step of the circuit too. */
export function wireUp(world: World, parts: CircuitPart[] | undefined, joints: Joint[] | undefined): Circuit | null {
  if (!parts?.length) return null;
  const circuit = circuitFor(parts, joints);
  hook(world, circuit);
  return circuit;
}

/** The same circuit goes on in another world: one made again with somebody on the seat. */
export function hook(world: World, circuit: Circuit) {
  for (const id of circuit.joints) world.setMotors(false, id);
  const first = world.before;
  world.before = (dt) => {
    first?.(dt);
    circuit.step(dt, (id) => world.rate(id), (id, effort, less) => world.wind(id, effort, less));
  };
}

/** The circuit by itself, with nothing on its motors: settled after a moment. */
export function settled(parts: CircuitPart[], joints?: Joint[], seconds = 1.5): Circuit {
  const c = new Circuit(parts, (id) => joints?.find((j) => j.id === id)?.kind === 'slider');
  for (let t = 0; t < seconds; t += 0.005) c.step(0.005);
  return c;
}

const joined = new WeakMap<CircuitPart[], Map<string, number>>();
/** The heat a model's circuit makes when left on, W by shape; null without a circuit. */
export function circuitHeat(doc: { circuit?: CircuitPart[]; joints?: Joint[] }): Map<string, number> | undefined {
  if (!doc.circuit?.length) return undefined;
  if (!joined.has(doc.circuit)) joined.set(doc.circuit, settled(doc.circuit, doc.joints).heat());
  return joined.get(doc.circuit);
}
