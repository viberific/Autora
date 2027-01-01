/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { wireTakes } from '../physics/circuit';
import type { CircuitPart, Joint } from '../types';
import { PLACES } from './acting';
import { BOARDS, CELLS, DRIVERS, SENSORS, SERVOS, type Board, type Cell, type DriverModule, type Wiring } from './boards';
import type { Files, Params } from './design';
import { scopeFor } from './design';
import { DesignError, faults, said } from './fault';
import { parseCondition, workOut } from './formula';
import { planned } from './plan';
import { Program, type ProgramSpec } from './program';
import { FormulaError, amount, evaluate, figure, readable, type Quantity, type Scope } from './quantity';
import type { Remark } from './review';
import { unitOf, type Dims } from './units';

/**
 * electronics.json: what a machine senses, what it moves, what a person does with it and the rules in between. From that alone
 * the circuit is worked out: the board and its pins, the volts each part needs and what makes them, the fuse, the wires, and a
 * list of parts that can be bought. What it works out is then tried with the machine: the program reads the sensors and steers the
 * motors step by step (project/brain.ts), and the same program is written out for the real board (project/sketch.ts).
 */
type Num = string | number;
export interface SensorSpec { name: string; is?: string; wiring?: Wiring; reads: string; range?: [Num, Num]; step?: Num; every?: Num; lag?: Num; noise?: Num; per_turn?: number; feed?: [Num, Num]; gives?: Num; amps?: Num; at?: string; from?: string }
export interface OutputSpec {
  name: string; kind?: string; is?: string; turns?: string; by?: string;
  volts?: Num; speed?: Num; torque?: Num; kv?: Num; ohms?: Num; idle?: Num; most?: Num; watts?: Num; brushless?: boolean; range?: [Num, Num];
  driver?: string | { is?: string; feed?: [Num, Num]; amps?: Num; ohms?: Num; signal?: Num; both?: boolean; limits?: boolean; pins?: string; brushless?: boolean; from?: string };
  wire?: Num; at?: string; from?: string;
}
export interface ControlSpec { name: string; kind?: string; range?: [number, number]; on?: 'remote' | 'board'; rest?: number; at?: string }
export interface PowerSpec { cells?: string; cell?: string | Partial<{ volts: [Num, Num, Num]; ah: Num; ohms: Num; most: Num; lithium: boolean; from: string }>; adapter?: Num; amps?: Num; bms?: Num | boolean; charger?: string | boolean; fuse?: Num; at?: string; from?: string }
export interface ElectronicsFile {
  does?: string;
  board?: string; why?: string;
  /** What only a real computer does: "camera", "screen", "web page", "speech". */
  needs?: string[];
  board_at?: string;
  power?: PowerSpec;
  sensors?: SensorSpec[]; outputs?: OutputSpec[]; controls?: ControlSpec[];
  remote?: { by?: string; every?: Num; lost_after?: Num };
  program?: ProgramSpec;
}
export const ELECTRONICS = 'electronics.json';
export const ELECTRONICS_READS = 'electronics.json: { does: "...", board: "esp32" (left out: picked), power: { cells: "10s2p 18650" | adapter: "12 V", fuse, bms, charger, at: part }, controls: [{ name: "throttle", kind: "stick", range: [-1, 1], on: "remote" }], remote: { by: "esp-now", lost_after: "0.3 s" }, sensors: [{ name: "speed", is: "hall_switch", reads: "wheel.speed", per_turn: 7 }], outputs: [{ name: "motor", turns: "wheel", volts: "36 V", kv: "190 rpm/V", ohms: "0.07 ohm", most: "40 A", brushless: true, by: "amps", driver: "speed_controller" }], program: { every: "10 ms", keeps: { level: 0 }, does: ["goal = if(remote.lost, 0, throttle)", "level = level + clamp(goal - level, -2 * dt / 1 s, 0.8 * dt / 1 s)", "motor = level * 30 A"] } }';

export interface Sensor { name: string; label: string; wiring: Wiring; reads: string; range: [Quantity, Quantity] | null; step: Num | null; every: number; lag: number; noise: Num | null; perTurn: number; feed: [number, number]; gives: number; amps: number; at?: string; from?: string; known: boolean; what: string }
export interface Output {
  name: string; kind: 'motor' | 'servo' | 'stepper' | 'switched'; label: string; joint?: string; by: 'amps' | 'duty' | 'angle' | 'share';
  /** A motor as the circuit takes it: volts, free speed there (rpm or mm/s), and push held still (N·m or N). */
  volts: number; speed: number; strength: number; ohms: number; idle: number; most: number; watts: number; brushless: boolean; range: [number, number] | null;
  driver: (DriverModule & { key?: string }) | null; feed: [number, number] | null; wire: number; at?: string; from?: string; heats: boolean;
}
export interface Control { name: string; kind: string; range: [number, number]; rest: number; remote: boolean; at?: string }
export interface Buy { count: number; what: string; figures: string; does: string; from: string }
export interface Wire { from: string; to: string; mm2: number; amps: number; metres: number; note?: string }
export interface Electronics {
  file: ElectronicsFile; board: Board & { key: string }; why: string;
  sensors: Sensor[]; outputs: Output[]; controls: Control[];
  remote: { by: string; every: number; lostAfter: number } | null;
  power: { volts: [number, number, number]; wh: number; most: number; ohms: number; ah: number; fuse: number; label: string; cells: number; lithium: boolean; adapter: boolean; at?: string; kg: number } | null;
  program: Program;
  pins: { who: string; pin: string; does: string }[];
  circuit: CircuitPart[];
  wires: Wire[]; buys: Buy[]; remarks: Remark[];
}

/** Copper that is sold, mm², and fuses, A. */
const COPPER = [0.14, 0.25, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35];
const FUSES = [0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200];
const AWG: Record<number, number> = { 0.14: 26, 0.25: 24, 0.5: 20, 0.75: 18, 1: 17, 1.5: 16, 2.5: 14, 4: 12, 6: 10, 10: 8, 16: 6, 25: 4, 35: 2 };
/** Ids the worked-out circuit's parts begin with: they are made from the file, and never written out again as parts of their own. */
export const MADE = 'made:';
const AMP: Dims = [0, 0, 0, 0, 1];
const PLAIN: Dims = [0, 0, 0];

export function readElectronics(files: Files): ElectronicsFile | null {
  const text = files[ELECTRONICS];
  if (text === undefined) return null;
  let v: unknown;
  try { v = JSON.parse(text); } catch (e) { throw new DesignError(`${ELECTRONICS}: not valid JSON (${e instanceof Error ? e.message : String(e)}).`); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new DesignError(`${ELECTRONICS} is an object.`, ELECTRONICS_READS);
  return v as ElectronicsFile;
}

const DONE = new WeakMap<Doc, Electronics | null>();
/** The whole of a design's electronics, worked out once for each model; null when it has none. Throws a DesignError for what cannot be read. */
export function electronicsOf(doc: Doc, params: Params): Electronics | null {
  if (!DONE.has(doc)) {
    const file = readElectronics(doc.design?.files ?? {});
    DONE.set(doc, file ? work(doc, params, file) : null);
  }
  return DONE.get(doc)!;
}

const list = <T>(v: T[] | undefined, what: string): T[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new DesignError(`${ELECTRONICS}: ${what} is a list.`, ELECTRONICS_READS);
  return v;
};
const plainKey = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
/** The one a name means: by its key, or by words of what it is sold as. */
function named<T extends { label: string }>(table: Record<string, T>, is: unknown): [string, T] | null {
  const k = plainKey(is);
  if (!k) return null;
  if (Object.hasOwn(table, k)) return [k, table[k]];
  const flat = k.replace(/_/g, '');
  const hit = Object.entries(table).find(([key, t]) => key.replace(/_/g, '') === flat || flat.startsWith(key.replace(/_/g, '')) || plainKey(t.label).replace(/_/g, '').includes(flat));
  return hit ?? null;
}

function work(doc: Doc, params: Params, file: ElectronicsFile): Electronics {
  const wrong = faults();
  const own = scopeFor(params);
  const plan = planned(doc, params);
  const scope: Scope = (n) => own(n) ?? plan(n);
  const num = (v: unknown, unit: string, what: string): number => { try { return amount(v, unit, `${ELECTRONICS}: ${what}`, scope); } catch (e) { throw e instanceof FormulaError ? new DesignError(e.message) : e; } };
  const jointOf = (n: string, what: string): Joint => {
    const id = doc.design?.joints[n];
    const j = (doc.joints ?? []).find((x) => x.id === id || x.name === n);
    if (!j || (j.kind !== 'hinge' && j.kind !== 'slider')) throw new DesignError(`${ELECTRONICS}: ${what}: ${said(n)} is not a joint that turns or slides.`, `Joints: ${(doc.joints ?? []).filter((x) => x.kind === 'hinge' || x.kind === 'slider').map((x) => x.name).join(', ') || 'none'}.`);
    return j;
  };
  const shapeOf = (part: string | undefined, what: string): string | undefined => {
    if (!part) return undefined;
    const p = doc.design?.parts.find((x) => x.name === part);
    if (!p) { const s = doc.bodies.find((b) => b.name === part); if (s) return s.id; throw new DesignError(`${ELECTRONICS}: ${what} is at ${said(part)}, which is not a part.`, `Parts: ${(doc.design?.parts ?? []).map((x) => x.name).join(', ')}.`); }
    return p.shapes[0];
  };
  const out: Remark[] = [];
  const say = (grade: Remark['grade'], text: string, fix: string) => out.push({ grade, text, fix });
  const names = new Set<string>();
  const fresh = (n: unknown, what: string): string => {
    if (typeof n !== 'string' || !/^[A-Za-z_]\w*$/.test(n)) throw new DesignError(`${ELECTRONICS}: ${what} needs a name of letters and figures, such as "speed", not ${said(n)}.`);
    if (names.has(n)) throw new DesignError(`${ELECTRONICS}: two things are called "${n}".`);
    names.add(n);
    return n;
  };
  const pair = (v: unknown, unit: string, what: string): [number, number] => { if (!Array.isArray(v) || v.length !== 2) throw new DesignError(`${ELECTRONICS}: ${what} is [from, to].`); return [num(v[0], unit, what), num(v[1], unit, what)]; };

  // --- what a person does with it -------------------------------------------------------------------------
  const controls: Control[] = [];
  for (const c of list(file.controls, 'controls')) wrong.try(() => {
    const name = fresh(c.name, 'a control');
    const kind = plainKey(c.kind ?? 'stick');
    const onOff = /button|switch/.test(kind);
    const range = (c.range ?? (/stick|lever/.test(kind) ? [-1, 1] : [0, 1])) as [number, number];
    if (!Array.isArray(range) || range.length !== 2 || range.some((v) => typeof v !== 'number')) throw new DesignError(`${ELECTRONICS}: control ${name}: range is two plain numbers, such as [-1, 1].`);
    controls.push({ name, kind: onOff ? 'switch' : kind, range, rest: c.rest ?? (range[0] <= 0 && range[1] >= 0 ? 0 : range[0]), remote: c.on === 'remote', ...(c.at ? { at: c.at } : {}) });
  });

  // --- what it senses -------------------------------------------------------------------------------------
  const sensors: Sensor[] = [];
  for (const s of list(file.sensors, 'sensors')) wrong.try(() => {
    const name = fresh(s.name, 'a sensor');
    const hit = named(SENSORS, s.is);
    const m = hit?.[1];
    const wiring = s.wiring ?? m?.wiring;
    if (!wiring) throw new DesignError(`${ELECTRONICS}: sensor ${name}: ${s.is ? `no sensor called ${said(s.is)} is known here` : 'say which one it is'}.`, `is: ${Object.entries(SENSORS).map(([k, x]) => `${k} (${x.what})`).join(', ')}; or any other with its own wiring ("volts", "switch", "pulses", "bus", "echo", "one wire", "serial", "camera"), feed, gives, amps and from.`);
    if (typeof s.reads !== 'string') throw new DesignError(`${ELECTRONICS}: sensor ${name}: reads is a formula of the machine, such as "wheel.speed" or "lever".`);
    const q = (v: Num | undefined): Quantity | null => { if (v === undefined) return null; try { return evaluate(v, scope); } catch (e) { throw new DesignError(`${ELECTRONICS}: sensor ${name}: ${(e as Error).message}`); } };
    const r = s.range ?? m?.range;
    const ends = r ? [q(r[0])!, q(r[1])!] as [Quantity, Quantity] : null;
    const feed = s.feed ? pair(s.feed, 'V', `sensor ${name} feed`) : m?.feed ?? [3, 5.5];
    sensors.push({
      name, label: m?.label ?? String(s.is ?? name), wiring, reads: s.reads, range: ends, step: s.step ?? m?.step ?? null,
      every: num(s.every ?? m?.every ?? 0, 's', `sensor ${name} every`), lag: num(s.lag ?? m?.lag ?? 0, 's', `sensor ${name} lag`), noise: s.noise ?? m?.noise ?? null,
      perTurn: s.per_turn ?? 1, feed, gives: s.gives !== undefined ? num(s.gives, 'V', `sensor ${name} gives`) : m ? (m.gives === 'feed' ? -1 : m.gives === 'open' ? 0 : m.gives) : -1,
      amps: num(s.amps ?? m?.amps ?? 0.01, 'A', `sensor ${name} amps`), ...(s.at ? { at: s.at } : {}), ...(s.from ?? m?.from ? { from: s.from ?? m?.from } : {}), known: !!m, what: m?.what ?? '',
    });
    if (wiring === 'pulses' && s.per_turn === undefined) say('LOOK', `Sensor ${name} counts one pulse a turn.`, 'Say per_turn: how many magnets, slots or teeth pass it in a turn. More of them tell a low speed sooner.');
  });

  // --- what it moves -------------------------------------------------------------------------------------
  const outputs: Output[] = [];
  for (const o of list(file.outputs, 'outputs')) wrong.try(() => {
    const name = fresh(o.name, 'an output');
    const servo = named(SERVOS, o.is) ?? (plainKey(o.kind) === 'servo' && !o.torque ? (['mg996r', SERVOS.mg996r] as const) : null);
    const word = plainKey(o.kind ?? (servo ? 'servo' : o.turns ? 'motor' : 'switched'));
    const kind: Output['kind'] = word === 'servo' ? 'servo' : word === 'stepper' ? 'stepper' : /motor/.test(word) || (o.turns && word !== 'switched') ? 'motor' : 'switched';
    const moves = kind !== 'switched';
    const joint = moves && o.turns ? jointOf(o.turns, `output ${name}`) : null;
    if (moves && !joint) throw new DesignError(`${ELECTRONICS}: output ${name}: say which joint it turns, turns: "wheel".`, `Joints: ${(doc.joints ?? []).filter((x) => x.kind === 'hinge' || x.kind === 'slider').map((x) => x.name).join(', ') || 'none'}.`);
    const slides = joint?.kind === 'slider';
    const [spin, push] = slides ? ['mm/s', 'N'] : ['rpm', 'N·m'];
    const base = { name, kind, label: servo?.[1].label ?? String(o.is ?? (kind === 'switched' ? word : kind)), ...(joint ? { joint: joint.id } : {}), watts: 0, brushless: !!o.brushless, idle: o.idle !== undefined ? num(o.idle, 'A', `output ${name} idle`) : 0, range: null as [number, number] | null, wire: num(o.wire ?? '0.5 m', 'm', `output ${name} wire`), ...(o.at ? { at: o.at } : {}), ...(o.from ?? servo?.[1].from ? { from: o.from ?? servo?.[1].from } : {}), heats: word === 'heater' };
    if (kind === 'servo') {
      const s = servo?.[1];
      const feed = o.volts !== undefined ? [num(o.volts, 'V', `output ${name} volts`), num(o.volts, 'V', `output ${name} volts`)] as [number, number] : s?.feed ?? [4.8, 6];
      const strength = num(o.torque ?? s?.torque ?? '1 N·m', push, `output ${name} torque`);
      const speed = num(o.speed ?? s?.speed ?? '300 deg/s', spin, `output ${name} speed`);
      const most = num(o.most ?? s?.amps ?? 2, 'A', `output ${name} most`);
      const volts = Math.min(6, feed[1]);
      outputs.push({ ...base, by: 'angle', volts, speed, strength, ohms: volts / most, most, driver: null, feed, range: o.range ? pair(o.range, slides ? 'mm' : 'deg', `output ${name} range`) : null });
      return;
    }
    const d = o.driver;
    const key = typeof d === 'string' ? d : d?.is ?? (kind === 'stepper' ? 'a4988' : kind === 'switched' ? 'mosfet' : null);
    const hit = key ? named(DRIVERS, key) : null;
    if (typeof d === 'string' && !hit) throw new DesignError(`${ELECTRONICS}: output ${name}: no driver called ${said(d)} is known here.`, `driver: ${Object.entries(DRIVERS).map(([k, x]) => `${k} (${x.label}: ${x.feed[0]} to ${x.feed[1]} V, ${x.amps} A)`).join('; ')}; or any other with its figures: { is, feed: ["6 V", "30 V"], amps, ohms, signal, both, limits, from }.`);
    const mine = typeof d === 'object' ? d : {};
    const driver: Output['driver'] = hit || typeof d === 'object' ? {
      ...(hit?.[1] ?? { label: String(mine.is ?? 'driver'), feed: [5, 30], amps: 10, ohms: 0.05, both: true, signal: 2.5, pins: 'pd', hertz: 20000, channels: 1, from: '' }), ...(hit ? { key: hit[0] } : {}),
      ...(mine.feed ? { feed: pair(mine.feed, 'V', `output ${name} driver feed`) } : {}), ...(mine.amps !== undefined ? { amps: num(mine.amps, 'A', `output ${name} driver amps`) } : {}), ...(mine.ohms !== undefined ? { ohms: num(mine.ohms, 'ohm', `output ${name} driver ohms`) } : {}),
      ...(mine.signal !== undefined ? { signal: num(mine.signal, 'V', `output ${name} driver signal`) } : {}), ...(mine.both !== undefined ? { both: mine.both } : {}), ...(mine.limits !== undefined ? { limits: mine.limits } : {}), ...(mine.pins ? { pins: mine.pins } : {}), ...(mine.brushless ? { max_motor: 'brushless' as const } : {}), ...(mine.from ? { from: mine.from } : {}),
    } : null;
    if (kind === 'switched') {
      const volts = num(o.volts ?? '12 V', 'V', `output ${name} volts`);
      const watts = num(o.watts ?? (o.most !== undefined ? `(${o.most}) * (${typeof o.volts === 'number' ? `${o.volts} V` : o.volts ?? '12 V'})` : '5 W'), 'W', `output ${name} watts`);
      outputs.push({ ...base, by: 'share', volts, speed: 0, strength: 0, ohms: volts ** 2 / watts, most: watts / volts, watts, driver, feed: [volts * 0.8, volts * 1.25] });
      return;
    }
    if (kind === 'stepper') {
      const strength = num(o.torque ?? '0.4 N·m', push, `output ${name} torque`);
      const most = num(o.most ?? 1.5, 'A', `output ${name} most`);
      outputs.push({ ...base, by: 'angle', volts: num(o.volts ?? '12 V', 'V', `output ${name} volts`), speed: num(o.speed ?? '300 rpm', spin, `output ${name} speed`), strength, ohms: num(o.ohms ?? '2 ohm', 'ohm', `output ${name} ohms`), most, driver, feed: null, range: null });
      return;
    }
    const volts = num(o.volts ?? '12 V', 'V', `output ${name} volts`);
    const speed = o.speed !== undefined ? num(o.speed, spin, `output ${name} speed`) : o.kv !== undefined ? num(o.kv, 'rpm/V', `output ${name} kv`) * volts : NaN;
    if (!Number.isFinite(speed)) throw new DesignError(`${ELECTRONICS}: output ${name}: say how fast the motor goes by itself: speed (at its volts), or kv in rpm/V.`, 'Both are on any motor\'s sheet. design_calculate "motor_size" and "dc_motor" work out which is needed.');
    const k = volts / (slides ? speed / 1000 : (speed * Math.PI) / 30);
    const strength = o.torque !== undefined ? num(o.torque, push, `output ${name} torque`) : o.ohms !== undefined ? (k * volts) / num(o.ohms, 'ohm', `output ${name} ohms`) : NaN;
    if (!Number.isFinite(strength)) throw new DesignError(`${ELECTRONICS}: output ${name}: say how hard the motor pushes held still: torque (at its volts), or ohms of its winding.`, 'torque is the stall torque on its sheet.');
    const ohms = (volts * k) / strength;
    const by = plainKey(o.by ?? (driver?.limits && o.most !== undefined ? 'amps' : 'duty'));
    if (by !== 'amps' && by !== 'duty') throw new DesignError(`${ELECTRONICS}: output ${name}: by is "amps" (its push, for a driver that holds a current) or "duty" (-1 to 1: a share of the volts).`);
    const stall = volts / ohms;
    // A motor known by its winding is a good one: a thirtieth of what it may take keeps it going by itself.
    const idle = base.idle || (o.ohms !== undefined && o.most !== undefined ? num(o.most, 'A', `output ${name} most`) / 30 : 0);
    outputs.push({ ...base, by, volts, speed, strength, ohms, idle, most: Math.min(o.most !== undefined ? num(o.most, 'A', `output ${name} most`) : stall, driver?.amps ?? Infinity), driver, feed: null });
    if (by === 'amps' && driver && !driver.limits) say('WRONG', `${name} is told amps, and ${driver.label} cannot hold a current.`, 'Tell it a share of the volts (by: "duty", -1 to 1), or take a driver that holds a current (speed_controller).');
  });

  // --- the board ------------------------------------------------------------------------------------------
  const remote = file.remote || controls.some((c) => c.remote) ? { by: plainKey(file.remote?.by ?? 'esp_now').replace(/_/g, '-'), every: 0.02, lostAfter: 0.3 } : null;
  if (remote) wrong.try(() => { remote.every = num(file.remote?.every ?? '20 ms', 's', 'remote every'); remote.lostAfter = num(file.remote?.lost_after ?? '0.3 s', 's', 'remote lost_after'); });
  const heavy = [...(file.needs ?? []), ...sensors.filter((s) => s.wiring === 'camera').map((s) => s.name)];
  const picked = file.board ? named(BOARDS, file.board) : null;
  if (file.board && !picked) wrong.try(() => { throw new DesignError(`${ELECTRONICS}: no board called ${said(file.board)} is known here.`, `board: ${Object.entries(BOARDS).map(([k, b]) => `${k} (${b.good})`).join('; ')}. Left out, one is picked.`); });
  wrong.out();
  const wants = pinsWanted(sensors, outputs, controls, remote);
  const fits = (b: Board) => !('short' in givePins(b, wants));
  const [key, why] = picked ? [picked[0], file.why ?? picked[1].good] : heavy.length ? ['raspberry_pi', `it needs ${heavy.join(', ')}, which takes a real computer`]
    : remote && /now|wifi|bluetooth/.test(remote.by) ? ['esp32', 'its radio is built in'] : fits(BOARDS.arduino_nano) && sensors.every((s) => s.gives <= 0 || s.gives > 3.4) && outputs.length <= 4 ? ['arduino_nano', 'small, simple, and its 5 V suits the parts'] : fits(BOARDS.esp32) ? ['esp32', 'enough pins, quick, and it reads volts finely'] : ['arduino_mega', 'it has the pins for all of it'];
  const board = { ...BOARDS[key], key };
  if (heavy.length && board.code === 'arduino') say('WRONG', `It needs ${heavy.join(', ')}, and ${board.label} is too small for that.`, 'Use board "raspberry_pi" for that, and a small board beside it for anything that must be on time.');
  if (board.code === 'python' && outputs.some((o) => o.kind === 'motor')) say('LOOK', `${board.label} runs Linux, so now and then it is some milliseconds late: fine for deciding, not for holding a motor steady.`, 'Let a small board (esp32 or arduino_nano) steer the motors and take orders from it.');
  if (remote && /now|wifi|bluetooth/.test(remote.by) && !board.radio.includes(remote.by)) say('WRONG', `${board.label} has no ${remote.by} radio.`, 'board "esp32" has it built in; or remote.by "nrf24" or "rc", a radio of its own.');

  // --- what feeds it -------------------------------------------------------------------------------------
  let power: Electronics['power'] = null;
  const p = file.power;
  if (!p) say('MISSING', 'Nothing feeds it.', 'power: { cells: "3s1p 18650" } for a battery, or { adapter: "12 V", amps: 5 } from the mains through a bought adapter.');
  else wrong.try(() => {
    if (p.adapter !== undefined) {
      const volts = num(p.adapter, 'V', 'power adapter');
      const most = num(p.amps ?? 2, 'A', 'power amps');
      power = { volts: [volts, volts, volts], wh: 0, most, ohms: 0.02, ah: 0, fuse: p.fuse !== undefined ? num(p.fuse, 'A', 'power fuse') : 0, label: `${figure(volts)} V ${figure(most)} A adapter`, cells: 1, lithium: false, adapter: true, kg: 0, ...(p.at ? { at: p.at } : {}) };
      return;
    }
    const m = /^\s*(\d+)\s*s\s*(?:(\d+)\s*p)?\s*(.*)$/i.exec(String(p.cells ?? '1s'));
    if (!m) throw new DesignError(`${ELECTRONICS}: power cells is how many in a row and beside each other, and which: "10s2p 18650".`, `Cells: ${Object.entries(CELLS).map(([k, c]) => `${k} (${c.volts[1]} V, ${c.ah} Ah, ${c.most} A)`).join(', ')}.`);
    const [s, n] = [Number(m[1]), Number(m[2] ?? 1)];
    const hit = named(CELLS, typeof p.cell === 'string' ? p.cell : m[3] || '18650');
    if (!hit && typeof p.cell !== 'object') throw new DesignError(`${ELECTRONICS}: no cell called ${said(p.cell ?? m[3])} is known here.`, `Cells: ${Object.keys(CELLS).join(', ')}; or cell: { volts: [empty, usual, full], ah, ohms, most, from }.`);
    const mine = typeof p.cell === 'object' ? p.cell : {};
    const base: Cell = hit?.[1] ?? CELLS['18650'];
    const cell: Cell = { ...base, ...(mine.volts ? { volts: mine.volts.map((v) => num(v, 'V', 'cell volts')) as [number, number, number] } : {}), ...(mine.ah !== undefined ? { ah: num(mine.ah, 'Ah', 'cell ah') } : {}), ...(mine.ohms !== undefined ? { ohms: num(mine.ohms, 'ohm', 'cell ohms') } : {}), ...(mine.most !== undefined ? { most: num(mine.most, 'A', 'cell most') } : {}), ...(mine.lithium !== undefined ? { lithium: mine.lithium } : {}), ...(mine.from ? { from: mine.from, label: 'Cell' } : {}) };
    power = { volts: cell.volts.map((v) => v * s) as [number, number, number], wh: cell.volts[1] * s * cell.ah * n, most: cell.most * n, ohms: (cell.ohms * s) / n, ah: cell.ah * n, fuse: p.fuse !== undefined ? num(p.fuse, 'A', 'power fuse') : 0, label: `${cell.label}${s * n > 1 ? `s, ${s} in a row${n > 1 ? ` and ${n} beside each other` : ''}` : ''}`, cells: s * n, lithium: !!cell.lithium, adapter: false, kg: cell.kg * s * n, ...(p.at ? { at: p.at } : {}) };
  });
  wrong.out();
  return assemble(doc, params, scope, { file, board, why, sensors, outputs, controls, remote, power }, wants, out, shapeOf);
}

// ------------------------------------------------------------------------------------------------- the pins --

interface Want { who: string; does: string; can: string }
const LETTER: Record<string, [string, string]> = { p: ['p', 'pulses out'], d: ['d', 'on or off, out'], s: ['d', 'serial'] };

function pinsWanted(sensors: Sensor[], outputs: Output[], controls: Control[], remote: Electronics['remote']): Want[] {
  const out: Want[] = [];
  for (const s of sensors) {
    const on: Partial<Record<Wiring, [string, string][]>> = { volts: [['a', 'its volts']], switch: [['d', 'on or off']], pulses: [['i', 'its pulses'], ...(/encoder/i.test(s.label) ? [['i', 'the second channel'] as [string, string]] : [])], echo: [['d', 'trigger, out'], ['i', 'echo']], 'one wire': [['d', 'its data']], serial: [['d', 'its clock'], ['d', 'its data']] };
    for (const [can, does] of on[s.wiring] ?? []) out.push({ who: s.name, does, can });
  }
  const shared = new Map<string, number>();
  for (const o of outputs) {
    if (o.kind === 'servo') { out.push({ who: o.name, does: 'its angle, as pulses', can: 'p' }); continue; }
    if (!o.driver) { out.push({ who: o.name, does: 'on or off', can: 'd' }); continue; }
    const k = o.driver.key ?? o.name;
    shared.set(k, (shared.get(k) ?? 0) + 1);
    [...o.driver.pins].forEach((c, i) => { const [can, does] = LETTER[c] ?? LETTER.d; out.push({ who: o.name, does: c === 's' ? 'serial to its driver' : o.driver!.pins.length > 1 ? `${does} (${i + 1})` : does, can }); if (c === 's') out.push({ who: o.name, does: 'serial from its driver', can: 'd' }); });
  }
  for (const c of controls) if (!c.remote) out.push({ who: c.name, does: c.kind === 'switch' ? 'pressed or not' : 'its volts', can: c.kind === 'switch' ? 'd' : 'a' });
  if (remote?.by === 'nrf24') for (const d of ['CE', 'CSN', 'SCK', 'MOSI', 'MISO']) out.push({ who: 'radio', does: d, can: 'd' });
  if (remote?.by === 'rc') for (const c of controls) if (c.remote) out.push({ who: c.name, does: 'its channel, as pulses', can: 'i' });
  return out;
}

/** Gives each want a pin that can do it, the rarest first, and always the pin that can do the least besides. */
function givePins(board: Board, wants: Want[]): { pins: Electronics['pins'] } | { short: string } {
  const free = board.pins.split(' ').map((p) => { const m = /^([A-Z]?\d+)([a-z]+)$/.exec(p)!; return { pin: m[1], can: m[2] }; });
  const rank = (c: string) => free.filter((f) => f.can.includes(c)).length;
  const got = new Map<Want, string>();
  for (const w of [...wants].sort((a, b) => rank(a.can) - rank(b.can))) {
    const input = /^(its (volts|pulses|channel)|echo|the second|serial from)/.test(w.does);
    // A pin that only reads has no pull-up of its own, so a button cannot hang on it.
    const fits = free.filter((f) => f.can.includes(w.can) && ((input && !/^(pressed|on or off)/.test(w.does)) || !f.can.includes('n'))).sort((a, b) => (input && b.can.includes('n') ? 1 : 0) - (input && a.can.includes('n') ? 1 : 0) || a.can.length - b.can.length);
    if (!fits.length) return { short: `${w.who} (${w.does})` };
    got.set(w, fits[0].pin);
    free.splice(free.indexOf(fits[0]), 1);
  }
  return { pins: wants.map((w) => ({ who: w.who, pin: got.get(w)!, does: w.does })) };
}

// ---------------------------------------------------------------------------------- the circuit and its parts --

type Read = Pick<Electronics, 'file' | 'board' | 'why' | 'sensors' | 'outputs' | 'controls' | 'remote' | 'power'>;
/** Everything that follows from what is asked: pins, volts, regulators, fuse, wires, shopping list, and what is not right about it. */
function assemble(doc: Doc, params: Params, scope: Scope, e: Read, wants: Want[], remarks: Remark[], shapeOf: (part: string | undefined, what: string) => string | undefined): Electronics {
  const say = (grade: Remark['grade'], text: string, fix: string) => remarks.push({ grade, text, fix });
  const { board, sensors, outputs, controls, remote, power } = e;
  const V = (v: number) => `${figure(v)} V`;
  const given = givePins(board, wants);
  const pins = 'pins' in given ? given.pins : [];
  if ('short' in given) { const other = Object.entries(BOARDS).sort(([, a], [, b]) => Number(b.logic === board.logic) - Number(a.logic === board.logic)).find(([k, b]) => k !== board.key && b.code === board.code && !('short' in givePins(b, wants)) && (!remote || !/now|wifi|blue/.test(remote.by) || b.radio.length)); say('WRONG', `${board.label} has no pin left for ${given.short}: ${wants.length} are needed${board.bits ? '' : ', and it cannot read volts'}.`, other ? `board "${other[0]}" has enough.` : 'Put sensors on the shared bus, or use a second board.'); }
  const bus = sensors.filter((s) => s.wiring === 'bus');
  if (bus.length) pins.push({ who: bus.map((s) => s.name).join(', '), pin: board.bus.join(' and '), does: 'the shared bus: data and clock' });

  const buys: Buy[] = [{ count: 1, what: board.label, figures: `${board.logic} V pins, ${board.size.join(' x ')} mm`, does: `runs the program: ${e.why}`, from: board.from }];
  const circuit: CircuitPart[] = [];
  const wires: Wire[] = [];
  const put = (part: Omit<CircuitPart, 'id'>) => void circuit.push({ id: `${MADE}${part.name}`, ...part });
  const joints = new Map((doc.joints ?? []).map((j) => [j.id, j]));

  // How much each asks of what feeds it, at the very most and told by its driver.
  const full = power?.volts[2] ?? 0;
  const [low, usual] = [power?.volts[0] ?? 0, power?.volts[1] ?? 0];
  const servoVolts = outputs.filter((o) => o.kind === 'servo').map((o) => o.volts);
  const small = (o: Output) => o.kind === 'servo' || (o.kind === 'switched' && !!o.feed && (full > o.feed[1] * 1.05));
  const mains = outputs.filter((o) => !small(o));
  const bigAmps = mains.reduce((sum, o) => sum + (o.kind === 'motor' ? Math.min(o.most, (o.most * Math.max(o.volts, o.most * o.ohms)) / Math.max(1, low) ) : o.most), 0);

  // Lower volts where they are needed: one for the electronics, one for each other voltage.
  const rails: { volts: number; amps: number; net: string; who: string[] }[] = [];
  const rail = (volts: number, amps: number, who: string) => {
    if (power && Math.abs(full - volts) < 0.35 && power.adapter) return 'plus';
    let r = rails.find((x) => Math.abs(x.volts - volts) < 0.05 && (who === 'servo') === x.who.includes('servo'));
    if (!r) rails.push((r = { volts, amps: 0, net: `${figure(volts)} V${who === 'servo' ? ' servos' : ''}`, who: [] }));
    r.amps += amps;
    r.who.push(who);
    return r.net;
  };
  const direct = power && full <= board.feed[1] && low >= board.feed[0];
  const logicNet = direct ? 'plus' : rail(board.rail, board.amps, board.label);
  for (const s of sensors) if (s.feed[0] <= board.logic) { /* The board's own regulator feeds it. */ } else if (s.feed[1] >= board.rail && s.feed[0] <= board.rail && !direct) rail(board.rail, s.amps, s.name);
  if (servoVolts.length) { const v = Math.min(...servoVolts); const most = outputs.filter((o) => o.kind === 'servo').reduce((sum, o) => sum + o.most, 0); rail(v, most, 'servo'); }
  for (const o of outputs) if (o.kind === 'switched' && small(o)) rail(o.volts, o.most, o.name);

  if (power) {
    const at = shapeOf(power.at, 'power');
    const steady = bigAmps + rails.reduce((sum, r) => sum + (r.volts * r.amps) / 0.88 / Math.max(1, usual), 0) + (direct ? board.amps : 0);
    const main = copper(steady, 0.5, usual);
    const fuse = power.fuse || FUSES.find((f) => f >= steady * 1.25) || FUSES[FUSES.length - 1];
    power.fuse = fuse;
    put(power.adapter ? { name: 'adapter', kind: 'supply', nets: ['source', 'minus'], values: { volts: usual, amps: power.most }, ...(at ? { shape: at } : {}) } : { name: 'battery', kind: 'battery', nets: ['source', 'minus'], values: { volts: usual, ampHours: power.ah, ohms: Math.max(0.0001, power.ohms) }, ...(at ? { shape: at } : {}) });
    put({ name: 'fuse', kind: 'fuse', nets: ['source', 'fused'], values: { amps: fuse } });
    put({ name: 'power_switch', kind: 'switch', nets: ['fused', 'plus'], values: { amps: Math.max(fuse, 1) }, on: true });
    wires.push({ from: power.adapter ? 'adapter +' : 'battery +', to: 'fuse, switch, then everything\'s +', mm2: main, amps: steady, metres: 0.5 }, { from: power.adapter ? 'adapter -' : 'battery -', to: 'everything\'s - (one common minus)', mm2: main, amps: steady, metres: 0.5 });
    buys.push(power.adapter ? { count: 1, what: power.label, figures: `${V(usual)}, ${figure(power.most)} A`, does: 'feeds it from the mains', from: 'a certified one: never mains wiring of your own' } : { count: power.cells, what: power.label, figures: `all together ${V(usual)} (${figure(low)} empty to ${figure(full)} full), ${figure(power.ah)} Ah, ${figure(power.wh)} Wh, gives ${figure(power.most)} A, ${figure(power.kg)} kg`, does: 'the battery', from: String(e.file.power?.from ?? 'the cell\'s datasheet') });
    buys.push({ count: 1, what: `${figure(fuse)} A fuse and holder`, figures: `over the ${figure(steady)} A it takes at most, under what the wire stands`, does: 'melts before a wire does', from: 'any, for at least its volts' }, { count: 1, what: 'Power switch', figures: `${V(full)}, ${figure(Math.max(fuse, 1))} A`, does: 'off is off', from: 'any' });
    if (steady > power.most) say('WRONG', `At the very most it takes ${figure(steady)} A, and ${power.adapter ? 'the adapter' : 'the battery'} gives ${figure(power.most)} A.`, power.adapter ? 'A bigger adapter, or a lower most on its motors.' : 'More cells beside each other ("10s3p"), cells that give more, or a lower most on its motors.');
    if (e.file.power?.fuse !== undefined && fuse < steady) say('WRONG', `The ${figure(fuse)} A fuse would blow: it takes up to ${figure(steady)} A.`, `About ${figure(FUSES.find((f) => f >= steady * 1.25) ?? steady * 1.25)} A.`);
    if (fuse > wireTakes(main) * 1.6) say('WRONG', `The ${figure(fuse)} A fuse would let the wires burn first.`, 'A smaller fuse.');
    if (power.lithium) {
      if (!e.file.power?.bms) say('MISSING', 'A lithium battery with nothing that watches its cells.', `power.bms: "${figure(FUSES.find((f) => f >= steady * 1.1) ?? steady)} A": a protection board (BMS) for that many cells in a row, or a ready-made pack that has one.`);
      else buys.push({ count: 1, what: 'Battery protection board (BMS)', figures: `for its cells in a row, ${typeof e.file.power.bms === 'boolean' ? figure(steady * 1.1) : e.file.power.bms}${typeof e.file.power.bms === 'number' ? ' A' : ''}`, does: 'stops a cell going too full, too empty or too hot', from: 'its own sheet' });
      if (!e.file.power?.charger) say('MISSING', 'Nothing says how the battery is charged.', `power.charger: "${figure(full)} V lithium charger": one made for that many cells in a row.`);
      else buys.push({ count: 1, what: typeof e.file.power.charger === 'string' ? e.file.power.charger : `Lithium charger, ${V(full)}`, figures: `${V(full)}`, does: 'fills it again', from: 'one made for that many cells in a row' });
    }
    if (power.wh > 100 || full > 60) say('LOOK', `${power.wh > 100 ? `A ${figure(power.wh)} Wh battery holds enough to burn a room down when it is hurt, shorted or charged wrong` : `${V(full)} can hurt or kill`}. That it runs here does not prove it safe to build.`, 'Buy a finished pack with its protection board and charger rather than making one, and have somebody who knows batteries look at it before it is used.');
  } else for (const n of ['plus', 'minus']) if (n === 'plus') put({ name: 'bench_supply', kind: 'supply', nets: ['plus', 'minus'], values: { volts: 12, amps: 5 } });

  for (const r of rails) {
    const servo = r.who.includes('servo');
    const name = `regulator_${figure(r.volts).replace('.', '_')}V${servo ? '_servos' : ''}`;
    const amps = [1, 2, 3, 5, 8, 10, 15, 20, 30].find((a) => a >= r.amps * 1.3) ?? r.amps * 1.3;
    put({ name, kind: 'regulator', nets: ['plus', 'minus', r.net], values: { volts: r.volts, amps } });
    buys.push({ count: 1, what: `Step-down module to ${V(r.volts)}`, figures: `in: at least ${V(full)}, out: ${figure(amps)} A`, does: `feeds ${[...new Set(r.who)].join(', ')}`, from: full > 38 ? 'one made for the full volts of the battery: an LM2596 stops at 40 V' : 'for example an LM2596 or MP1584 module' });
    if (low < r.volts + 1) say('WRONG', `When the battery is low (${V(low)}) there is too little left to make ${V(r.volts)}.`, 'More cells in a row, or a step-up module.');
  }
  put({ name: 'board', kind: 'load', nets: [logicNet, 'minus'], values: { milliamps: board.amps * 1000, least: board.feed[0] - (board.logic < 4 ? 1.2 : 0.4) }, ...(e.file.board_at ? { shape: shapeOf(e.file.board_at, 'the board') } : {}) });

  // Sensors: what feeds them, and whether their signal suits the board.
  let dividers = 0;
  for (const s of sensors) {
    const own = s.feed[0] <= board.logic && s.feed[1] >= board.logic ? board.logic : board.rail;
    const signal = s.gives > 0 ? s.gives : s.gives === 0 ? board.logic : own;
    if (s.feed[0] > board.rail && s.name !== 'battery') say('WRONG', `${s.name} (${s.label}) needs ${V(s.feed[0])}, and there is ${V(own)}.`, 'Another sensor, or a rail for it.');
    const high = signal > board.logic + 0.3;
    if (high) dividers++;
    if (s.wiring === 'volts' && !board.bits) say('WRONG', `${board.label} cannot read volts, and ${s.name} gives them.`, 'Another board, or an ADS1115 converter on the shared bus.');
    if (/two resistors/i.test(s.label)) {
      const top = s.range ? Math.max(s.range[0].value, s.range[1].value) : full;
      const r = [22, 33, 47, 68, 82, 100, 120, 150, 180, 220].find((k) => (top * 10) / (k + 10) <= board.logic) ?? 330;
      if (top < full) say('WRONG', `${s.name} reads up to ${V(top)}, and the battery has ${V(full)} when it is full.`, `range: ["0 V", "${Math.ceil((full * 1.15) / 5) * 5} V"].`);
      wires.push({ from: 'battery +, after the switch', to: `pin ${pins.find((p) => p.who === s.name)?.pin ?? '?'}`, mm2: 0.25, amps: 0.0003, metres: 0.3, note: `through ${r} kΩ, with 10 kΩ from the pin to minus, so ${V(top)} comes down to ${V((top * 10) / (r + 10))}; set what full volts reads in the program to match` });
      buys.push({ count: 1, what: `${r} kΩ and 10 kΩ resistors, 1%`, figures: '0.25 W', does: `bring the battery's volts down for ${s.name}`, from: 'any' });
      continue;
    }
    wires.push({ from: `${s.name} +`, to: own === board.logic && board.logic < 4 ? 'the board\'s 3.3 V pin' : `${V(own)}`, mm2: 0.25, amps: s.amps, metres: 0.3 }, { from: `${s.name} -`, to: 'minus', mm2: 0.25, amps: s.amps, metres: 0.3 });
    for (const pin of pins.filter((x) => x.who === s.name)) wires.push({ from: `${s.name}: ${pin.does}`, to: `pin ${pin.pin}`, mm2: 0.25, amps: 0, metres: 0.3, ...(high ? { note: 'through 1 kΩ, with 2 kΩ from the pin to minus: it gives 5 V and the board stands 3.3' } : s.gives === 0 && s.wiring !== 'switch' ? { note: 'with 10 kΩ from the pin to the board\'s own volts' } : s.wiring === 'switch' ? { note: 'the other side to minus; the program pulls it up' } : {}) });
    buys.push({ count: 1, what: s.label, figures: s.wiring === 'pulses' ? `${s.perTurn} pulse${s.perTurn === 1 ? '' : 's'} a turn` : s.range ? `${readable(s.range[0].value, s.range[0].dims)} to ${readable(s.range[1].value, s.range[1].dims)}` : `by ${s.wiring}`, does: `tells ${s.name}`, from: s.from ?? '' });
    if (!s.known && !s.from) say('NOT PROVED', `The figures of sensor ${s.name} have no source.`, 'from: the datasheet they were read from. Look it up, do not remember it.');
  }
  if (bus.length) wires.push({ from: `${bus.map((s) => s.name).join(', ')}: data, clock`, to: `pins ${board.bus.join(', ')}`, mm2: 0.25, amps: 0, metres: 0.3 });
  if (dividers) buys.push({ count: dividers, what: '1 kΩ and 2 kΩ resistors', figures: '0.25 W', does: 'bring a 5 V signal down to 3.3 V', from: 'any' });

  // What it moves: a driver, its wires, and whether they suit each other.
  const channels = new Map<string, number>();
  for (const o of outputs) {
    const shape = shapeOf(o.at, `output ${o.name}`);
    const slides = o.joint ? joints.get(o.joint)?.kind === 'slider' : false;
    const unit = slides ? 'N' : 'N·m';
    const motor = { volts: o.volts, speed: o.speed, strength: o.strength, ...(o.idle ? { idle: o.idle } : {}) };
    if (o.kind === 'servo') {
      const r = rails.find((x) => x.who.includes('servo'));
      const net = r?.net ?? 'plus';
      put({ name: `${o.name}_driver`, kind: 'driver', nets: [net, 'minus', `${o.name} a`, `${o.name} b`], values: { amps: o.most, ohms: 0.05 } });
      put({ name: o.name, kind: 'motor', nets: [`${o.name} a`, `${o.name} b`], values: motor, joint: o.joint, ...(shape ? { shape } : {}) });
      wires.push({ from: `${o.name} red, brown`, to: `${net} and minus`, mm2: copper(o.most, o.wire, o.volts), amps: o.most, metres: o.wire }, ...pins.filter((x) => x.who === o.name).map((x) => ({ from: `${o.name} yellow`, to: `pin ${x.pin}`, mm2: 0.25, amps: 0, metres: o.wire })));
      buys.push({ count: 1, what: o.label, figures: `${figure(o.strength)} ${unit} at ${V(o.volts)}`, does: `moves ${joints.get(o.joint!)?.name}`, from: o.from ?? '' });
      continue;
    }
    const d = o.driver;
    if (!d) { say('MISSING', `Nothing lets the board steer ${o.name}: a pin gives 0.02 A and it takes ${figure(o.most)} A.`, `driver: ${Object.entries(DRIVERS).filter(([, x]) => x.feed[1] >= full && x.feed[0] <= low && x.amps >= Math.min(o.most, 50) && (!o.brushless || x.max_motor)).map(([k]) => `"${k}"`).slice(0, 4).join(' or ') || 'one of your own with its figures'}.`); }
    const net = o.kind === 'switched' && small(o) ? rails.find((r) => r.who.includes(o.name))?.net ?? 'plus' : 'plus';
    const seen = net === 'plus' ? [low, full] : [o.volts, o.volts];
    if (d) {
      if (seen[1] > d.feed[1]) say('WRONG', `${d.label} stands ${V(d.feed[1])}, and ${o.name} hangs on ${V(seen[1])} when the battery is full.`, 'A driver made for more volts, or fewer cells in a row.');
      if (seen[0] < d.feed[0]) say('WRONG', `${d.label} works from ${V(d.feed[0])}, and an empty battery gives ${V(seen[0])}.`, 'A driver for lower volts, or more cells in a row.');
      if (d.signal > board.logic) say('WRONG', `${d.label} wants a ${V(d.signal)} signal, and ${board.label} gives ${V(board.logic)}.`, 'A level shifter between them, or another driver.');
      if (o.brushless && !d.max_motor) say('WRONG', `${o.name} is a brushless motor, and ${d.label} is for one with brushes.`, 'driver "speed_controller" or "hobby_esc".');
      if (!o.brushless && d.key === 'hobby_esc') say('WRONG', `${d.label} is for a brushless motor.`, 'driver "bts7960" or "tb6612", or a brushless motor.');
      const stall = o.kind === 'motor' ? full / (o.ohms + d.ohms) : o.most;
      if (!d.limits && o.kind === 'motor' && stall > d.amps * 1.5) say('LOOK', `Held still at full volts ${o.name} would take ${figure(stall)} A, and ${d.label} gives ${figure(d.amps)} A and does not hold itself back.`, 'Bring its duty up slowly in the program and stop when it does not turn, or take a bigger driver.');
      const used = (channels.get(d.label) ?? 0) + 1;
      channels.set(d.label, used);
      if ((used - 1) % d.channels === 0) buys.push({ count: 1, what: d.label, figures: `${figure(d.feed[0])} to ${figure(d.feed[1])} V, ${figure(d.amps)} A${d.channels > 1 ? ' each' : ''}`, does: `lets the board steer ${o.name}`, from: d.from });
      if (!d.from) say('NOT PROVED', `The figures of the driver of ${o.name} have no source.`, 'driver.from: the datasheet they were read from.');
    }
    const [a, b] = [`${o.name} a`, o.kind === 'switched' ? 'minus' : `${o.name} b`];
    put({ name: `${o.name}_driver`, kind: 'driver', nets: [net, 'minus', a, b], values: { amps: d?.amps ?? Math.max(o.most, 1), ohms: d?.ohms ?? 0.05 }, });
    put(o.kind === 'switched' ? { name: o.name, kind: 'heater', nets: [a, 'minus'], values: { volts: o.volts, watts: o.watts }, ...(shape ? { shape } : {}) } : { name: o.name, kind: 'motor', nets: [a, b], values: motor, joint: o.joint, ...(shape ? { shape } : {}) });
    const mm2 = copper(o.most, o.wire, usual || o.volts);
    wires.push({ from: `${d?.label ?? 'driver'} out`, to: o.name, mm2, amps: o.most, metres: o.wire }, ...pins.filter((x) => x.who === o.name).map((x) => ({ from: `${d?.label ?? o.name}: ${x.does}`, to: `pin ${x.pin}`, mm2: 0.25, amps: 0, metres: 0.3 })));
    buys.push({ count: 1, what: `${o.label === 'motor' ? `${o.brushless ? 'Brushless' : 'Geared or plain'} motor` : o.label}`, figures: o.kind === 'switched' ? `${V(o.volts)}, ${figure(o.watts)} W` : `${V(o.volts)}, ${figure(o.speed)} ${slides ? 'mm/s' : 'rpm'} free, ${figure(o.strength)} ${unit} held still, ${figure(o.most)} A`, does: o.joint ? `turns ${joints.get(o.joint)?.name}` : o.name, from: o.from ?? '' });
    if (!o.from) say('NOT PROVED', `The figures of ${o.name} have no source.`, 'from: the datasheet or the shop page of a real one that can be bought. Look it up, do not remember it.');
  }

  for (const c of controls) buys.push({ count: 1, what: c.kind === 'switch' ? 'Push button' : 'Small stick or 10 kΩ pot with a spring', figures: '', does: `${c.name}, in ${c.remote ? 'the remote' : 'reach of the hand'}`, from: 'any' });
  if (remote) {
    buys.push(remote.by === 'rc' ? { count: 1, what: 'Ready-made radio transmitter and receiver', figures: `${controls.filter((c) => c.remote).length} channels`, does: 'the remote', from: 'its own sheet' } : { count: 1, what: `${remote.by === 'nrf24' ? 'A second board and two nRF24L01+ radios' : 'A second ESP32 board'}, a one-cell battery with its charger board, and a case`, figures: '', does: 'the remote', from: 'the same datasheets' });
    if (!/^(rc|nrf24|esp-now|wifi|bluetooth)$/.test(remote.by)) say('WRONG', `No way to send called ${said(remote.by)} is known here.`, 'remote.by: "esp-now" (board to board, the quickest to set up), "bluetooth", "wifi", "nrf24" or "rc" (a bought transmitter).');
  }

  // --- the program ---------------------------------------------------------------------------------------
  const reads = new Map<string, Dims>();
  for (const s of sensors) reads.set(s.name, dimsRead(doc, s, scope));
  for (const c of controls) reads.set(c.name, PLAIN);
  if (remote) { reads.set('remote.lost', PLAIN); reads.set('remote.age', [0, 0, 1]); }
  const writes = new Map<string, Dims>(outputs.map((o) => [o.name, o.by === 'amps' ? AMP : o.by === 'angle' && o.joint && joints.get(o.joint)?.kind === 'slider' ? [1, 0, 0] : PLAIN]));
  if (!e.file.program) say('MISSING', 'There is no program: nothing decides what its outputs do.', 'program: { every: "10 ms", keeps: {...}, does: ["motor = throttle * 30 A"] }.');
  const program = new Program(e.file.program ?? { does: [] }, reads, writes, scope);
  const told = program.writes;
  for (const o of outputs) if (e.file.program && !told.has(o.name)) say('WRONG', `The program never says what ${o.name} does.`, `A line such as "${o.name} = ${o.by === 'amps' ? '5 A' : o.by === 'angle' ? '30 deg' : '0.5'}".`);
  for (const s of sensors) if (e.file.program && !program.uses.has(s.name)) say('LOOK', `Nothing in the program reads ${s.name}.`, 'Use it, or leave the sensor out.');
  for (const c of controls) if (e.file.program && !program.uses.has(c.name)) say('LOOK', `Nothing in the program reads ${c.name}.`, 'Use it, or leave it out.');
  if (remote && e.file.program && !program.uses.has('remote.lost') && !program.uses.has('remote.age')) say('WRONG', 'When the radio drops out the program carries on with the last thing it was told.', 'Use remote.lost (1 when nothing came for a while): "goal = if(remote.lost, 0, throttle)".');
  if (outputs.some((o) => o.kind === 'motor') && !controls.length && !sensors.length) say('LOOK', 'Nobody and nothing tells it what to do: it has no control and no sensor.', 'A control to start and stop it, or the sensor it goes by.');
  return { ...e, program, pins, circuit, wires, buys: gather(buys), remarks };
}

/** The same thing bought twice is one line of the list. */
function gather(buys: Buy[]): Buy[] {
  const out = new Map<string, Buy>();
  for (const b of buys) { const k = `${b.what}|${b.figures}`; const was = out.get(k); if (was) { was.count += b.count; was.does = `${was.does}; ${b.does}`; } else out.set(k, { ...b }); }
  return [...out.values()];
}

/** The copper for so many amps over so many metres there and back: cool enough, and losing under 3% of the volts. */
function copper(amps: number, metres: number, volts: number): number {
  return COPPER.find((mm2) => wireTakes(mm2) >= amps && (volts <= 0 || (0.0186 * 2 * metres * amps) / mm2 < 0.03 * volts)) ?? COPPER[COPPER.length - 1];
}

/** What kind of thing a sensor's formula is, without a machine running: a joint is an angle or a length, .speed of it a spin or a speed. */
function dimsRead(doc: Doc, s: Sensor, scope: Scope): Dims {
  const jointOf = (n: string) => (doc.joints ?? []).find((j) => j.id === doc.design?.joints[n] || j.name === n);
  const stand: Scope = (name) => {
    if (name === 'time') return { value: 1, dims: [0, 0, 1] };
    const dot = name.lastIndexOf('.');
    const [head, field] = dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ''];
    const j = jointOf(field ? head : name);
    if (j && (!field || /^(angle|turn|turned|position|pos|travel|value|rotation)$/.test(field))) return { value: 1, dims: j.kind === 'slider' ? [1, 0, 0] : PLAIN };
    if (j && /^(speed|velocity|rate|omega|rpm)$/.test(field)) return { value: 1, dims: j.kind === 'slider' ? [1, 0, -1] : [0, 0, -1] };
    if (field === 'pressure') return { value: 1, dims: [-1, 1, -2] };
    if (field === 'temperature') return { value: 300, dims: [0, 0, 0, 1] };
    if (field === 'volume') return { value: 1, dims: [3, 0, 0] };
    if (field in PLACES && doc.design?.parts.some((p) => p.name === head)) return { value: 1, dims: PLACES[field] };
    if (/^battery\.?(volts|amps)?$/.test(name)) return { value: 1, dims: name.endsWith('amps') ? AMP : unitOf('V')!.dims };
    if (field === 'amps') return { value: 1, dims: AMP };
    return scope(name);
  };
  try { return workOut(parseCondition(s.reads, (n) => stand(n) !== undefined), stand, s.reads).dims; } catch (e) {
    throw new DesignError(`${ELECTRONICS}: sensor ${s.name} reads ${said(s.reads)}: ${(e as Error).message}`, 'A joint by its name is its angle or travel, name.speed its speed; a part has .x .y .z .speed, .roll .pitch .tilt (how it leans) and .wx .wy .wz (how fast it turns); a chamber .pressure .temperature; then battery.volts, battery.amps and an output\'s name.amps.');
  }
}

/** Its figures as lines, for design_run. */
export function electronicsText(e: Electronics): string[] {
  const wire = (w: Wire) => `${w.from} to ${w.to}: ${w.mm2} mm² (AWG ${AWG[w.mm2] ?? '-'})${w.amps >= 0.05 ? `, ${figure(w.amps)} A` : ''}${w.note ? `, ${w.note}` : ''}`;
  return [
    `Board: ${e.board.label}, ${e.why}.`,
    ...e.pins.map((p) => `Pin ${p.pin}: ${p.who}, ${p.does}`),
    ...e.wires.map((w) => `Wire: ${wire(w)}`),
    ...e.buys.map((b) => `Buy ${b.count} x ${b.what}${b.figures ? ` (${b.figures})` : ''}: ${b.does}.${b.from && b.from !== 'any' ? ` From: ${b.from}.` : ''}`),
    `Program: ${e.program.lines.length} line${e.program.lines.length === 1 ? '' : 's'} every ${figure(e.program.every * 1000)} ms. design_get file "${e.board.code === 'python' ? 'program.py' : 'program.ino'}" writes it out for the real board${e.remote && e.remote.by === 'esp-now' ? ', and "remote.ino" for the remote' : ''}.`,
  ];
}
