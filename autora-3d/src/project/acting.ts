/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import '../calc/functions';
import { GasChamber, LiquidChamber, supply, type Chamber, type Opening } from '../physics/chamber';
import { BUNDLES, FUELS, GAS_NAMES, NatureError } from '../physics/nature';
import type { World } from '../physics/world';
import type { Joint } from '../types';
import { said } from './fault';
import { compiled, namesIn, parse, parseCondition, workOut, type Node } from './formula';
import { MachineError } from './machine';
import { FormulaError, amount, figure, readable, sameDims, type Quantity, type Scope } from './quantity';
import { describe, unitOf, type Dims } from './units';

/**
 * What acts on a machine while a scene plays, written as formulas of how it stands: spaces whose volume its own joints change
 * (`chambers`: a gas or a liquid in them, with openings, fire and walls) and any other push (`forces`). A chamber says only how
 * big it is for each position of the joints. How hard it pushes each of them follows from that alone, whatever its shape: a
 * pressure that grows a space does work, and the push on a joint is the pressure times how much the space grows for each bit
 * the joint moves. So one description serves a piston, a rotor in its case, vanes, a gear pump, a bellows or a ram.
 */

type Text = string | number;
export interface OpeningSpec { area: Text; to?: string | { pressure?: Text; at?: Text; fresh?: boolean }; way?: 'both' | 'in' | 'out'; holds?: Text }
export interface ChamberSpec {
  name: string;
  /** So many alike, each with `i` (0, 1, 2...) in its formulas: the chambers of a rotor, the cells of a pump, the lifters of a drone. */
  times?: number;
  volume: string;
  /** A point in it, as drawn: the plan's check looks round from there to see whether its walls close (project/closed.ts). */
  inside?: Text[];
  gas?: string;
  liquid?: string;
  pressure?: Text;
  at?: Text;
  openings?: OpeningSpec[];
  burn?: { fuel?: string; lights: string; lasts: Text; by?: string; mixture?: Text; each?: Text; share?: Text };
  walls?: { at?: Text; area?: Text; film?: Text } | false;
  heat?: Text;
  /** Where it pushes, for the loads in the bearings: a part, a point of it as drawn, and the push for each pressure (an area, with its direction). */
  faces?: { on: string; at: Text[]; area: Text[] }[];
}
export interface ForceSpec { on: string; times?: number; at?: Text[]; push?: Text[]; turn?: Text[]; joint?: string; effort?: Text; along?: 'part' | 'world' }

interface Ways { /** What a circuit's parts read: "battery.volts", "motor.amps". */ electric?: (name: string) => { dims: Dims; read: () => number } | null; joint: (name: string) => Joint | null; part: (name: string) => number | null; place: (name: string) => [number, number, number] | null; scope: Scope; world: World; outside: number }

const FIELDS: Record<string, Dims> = { pressure: [-1, 1, -2], temperature: [0, 0, 0, 1], volume: [3, 0, 0] };
/** What can be read of a part, and what kind of thing each is. */
export const PLACES: Record<string, Dims> = { x: [1, 0, 0], y: [1, 0, 0], z: [1, 0, 0], speed: [1, 0, -1], rise: [1, 0, -1], roll: [0, 0, 0], pitch: [0, 0, 0], yaw: [0, 0, 0], tilt: [0, 0, 0], wx: [0, 0, -1], wy: [0, 0, -1], wz: [0, 0, -1], vx: [1, 0, -1], vy: [1, 0, -1], vz: [1, 0, -1], mass: [0, 1, 0] };
const RAD = Math.PI / 180;
const SETTLED = 0.6;
const W: Dims = [2, 1, -3];
type Fn = (x: ArrayLike<number>) => number;
interface Space { spec: ChamberSpec; c: Chamber; volume: Fn; moves: { id: string; slot: number; slider: boolean }[]; areas: { o: Opening; f: Fn; to: string }[]; heat: Fn | null; lights: Fn | null; lit: boolean; lasts: number; by: number | null; faces: { part: number; at: [number, number, number]; area: Fn[] }[]; short: number }
/** What went wrong with a formula, and for a name nobody knows, which names there are. */
const told = (e: unknown, what: string) => (e instanceof FormulaError || e instanceof NatureError ? new MachineError(`${what}: ${e.message}${/nothing is called/.test(e.message) ? ' A joint by its name is its angle or travel, and name.speed its speed; a part has .x .y .z .vx .vy .vz .speed .rise .mass, .roll .pitch .yaw .tilt (how it leans) and .wx .wy .wz (how fast it turns); a chamber .pressure .temperature .volume; then there are time, the params, the sliders and the plan\'s figures (sum_answer).' : ''}`) : e);
/** How a part leans, rad: over to its side (about x), nose down (about y), round (about z), or any way from upright. */
function leaning([w, x, y, z]: [number, number, number, number], way: string): number {
  if (way === 'tilt') return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (x * x + y * y))));
  if (way === 'roll') return Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  if (way === 'pitch') return Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))));
  return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
}
interface Push { label: string; part: number; at: [number, number, number]; force: Fn[]; turn: Fn[]; along: 'part' | 'world'; joint: Joint | null; effort: Fn | null; speed: number | null; most: number; sum: number; work: number }

/** One written so many times over, written out: `i` is which, in every formula of it. */
function eachOf<T extends { times?: number }>(list: T[]): T[] {
  return list.flatMap((one) => {
    if (one?.times === undefined) return [one];
    const { times, ...rest } = one;
    if (!Number.isInteger(times) || times < 1 || times > 60) throw new MachineError('times: how many alike, a whole number to 60.');
    const as = (v: unknown, i: number): unknown => typeof v === 'string' ? v.replace(/\bi\b/g, String(i)) : Array.isArray(v) ? v.map((x) => as(x, i)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, as(x, i)])) : v;
    return Array.from({ length: times }, (_, i) => ({ ...(as(rest, i) as T), ...('name' in rest ? { name: `${(rest as { name?: unknown }).name}${i + 1}` } : {}) }));
  });
}

export class Acting {
  readonly spaces: Space[] = [];
  private pushes: Push[] = [];
  private names = new Map<string, number>();
  private x: Float64Array = new Float64Array(400);
  /** What each name reads from the world, worked out again at each step. */
  private reads: { slot: number; read: () => number }[] = [];
  private dims = new Map<string, Dims>();
  private book: Chamber['books'][] | null = null;
  private began = 0;
  private notes: string[] = [];

  constructor(spaces: ChamberSpec[], pushes: ForceSpec[], private ways: Ways, private until: number) {
    const [chambers, forces] = [eachOf(spaces), eachOf(pushes)];
    const names = chambers.map((c, i) => String(c?.name ?? `chamber ${i + 1}`));
    if (new Set(names).size !== names.length) throw new MachineError('chambers: each needs a name of its own.');
    for (const c of chambers) this.addChamber(c, new Set(names));
    // Openings and fires last, since they may read any chamber.
    for (const s of this.spaces) this.open(s, names);
    for (const [i, f] of forces.entries()) this.addForce(f, `force ${i + 1}`);
  }

  /** What each chamber is pressed at now, Pa. */
  pressures = () => this.spaces.map((s) => ({ name: s.c.name, read: () => s.c.p }));

  // ------------------------------------------------------------------------------------------------ names --

  /** Where a name's figure is kept; a new one is looked for among the joints, the chambers, the parts, then the design's own figures. */
  private known(name: string): boolean {
    if (this.names.has(name)) return true;
    const { world, joint, part, scope } = this.ways;
    const add = (dims: Dims, read: () => number) => { const slot = this.names.size; this.names.set(name, slot); this.dims.set(name, dims); this.reads.push({ slot, read }); this.x[slot] = read(); return true; };
    if (name === 'time') return add([0, 0, 1], () => world.now);
    const dot = name.lastIndexOf('.');
    const head = dot > 0 ? name.slice(0, dot) : name;
    const said = dot > 0 ? name.slice(dot + 1) : '';
    const field = /^(velocity|rate|omega|rpm)$/.test(said) ? 'speed' : said;
    // A joint's own name is how far it has gone; some write that out.
    const j = joint(field === 'speed' || /^(angle|turn|turned|position|pos|travel|value|rotation)$/.test(said) ? head : name);
    if (j && j.kind !== 'ball' && j.kind !== 'fixed') {
      if (world.joint(j.id) === null) throw new MachineError(`${name} closes a loop, so nothing can push it. Put close: true on another joint of the ring instead.`);
      const k = j.kind === 'slider' ? 1e-3 : RAD;
      if (field === 'speed' && joint(head) === j) return add(j.kind === 'slider' ? [1, 0, -1] : [0, 0, -1], () => (world.speed(j.id) ?? 0) * k);
      return add(j.kind === 'slider' ? [1, 0, 0] : [0, 0, 0], () => ((j.start ?? 0) + (world.joint(j.id) ?? 0)) * k);
    }
    const space = this.spaces.find((s) => s.spec.name === head);
    if (space && field in FIELDS) return add(FIELDS[field], () => (field === 'pressure' ? space.c.p : field === 'temperature' ? space.c.T : space.c.V));
    const p = field in PLACES ? part(head) : null;
    if (p !== null) return add(PLACES[field], () => (field === 'speed' ? Math.hypot(...world.going(p)) : field === 'mass' ? world.plan.parts[p].mass : field === 'rise' ? world.going(p)[2] : field === 'roll' || field === 'pitch' || field === 'yaw' || field === 'tilt' ? leaning(world.pose(p).turn, field) : field[0] === 'w' ? world.spinning(p)['xyz'.indexOf(field[1])] : field[0] === 'v' ? world.going(p)['xyz'.indexOf(field[1])] : world.pose(p).at['xyz'.indexOf(field)] * 1e-3));
    const e = this.ways.electric?.(name);
    if (e) return add(e.dims, e.read);
    const v = scope(name);
    if (v === undefined) return false;
    const q: Quantity = typeof v === 'number' ? { value: v, dims: [0, 0, 0] } : v;
    const slot = this.names.size;
    this.names.set(name, slot);
    this.dims.set(name, q.dims);
    this.x[slot] = q.value;
    return true;
  }
  private slot = (n: string) => this.names.get(n)!;

  /** Any formula of how things stand, for whoever reads it from outside: what kind of thing it is, and how to ask for it. */
  reader(text: Text, what: string): { dims: Dims; get: () => number } {
    if (typeof text === 'number') return { dims: [0, 0, 0], get: () => text };
    try {
      const node = parseCondition(text, (n) => this.known(n));
      const { dims } = workOut(node, (n) => ({ value: this.x[this.slot(n)], dims: this.dims.get(n)! }), text);
      const f = compiled(node, this.slot);
      return { dims, get: () => f(this.x) };
    } catch (e) { throw told(e, what); }
  }
  /** Reads the machine again, for a world no scene of its own is played in. */
  look() { for (const r of this.reads) this.x[r.slot] = r.read(); }

  /** A formula as a function of how things stand, checked to give this kind of thing. A plain number is in `unit`. */
  private formula(text: Text, unit: string, what: string): Fn {
    if (typeof text === 'number') { const v = text * unitOf(unit)!.value; return () => v; }
    let node: Node;
    try {
      node = parse(text, (n) => this.known(n));
      const got = workOut(node, (n) => ({ value: this.x[this.slot(n)], dims: this.dims.get(n)! }), text);
      const want = unitOf(unit)!;
      if (got.bare && !namesIn(node).size) return () => got.value * want.value;
      if (!sameDims(got.dims, want.dims) && got.value !== 0) throw new FormulaError(`that is ${describe(got.dims)}, not ${describe(want.dims)} (${unit})`);
    } catch (e) { throw told(e, what); }
    return compiled(node, this.slot);
  }
  private condition(text: string, what: string): Fn {
    try {
      const node = parseCondition(text, (n) => this.known(n));
      workOut(node, (n) => ({ value: this.x[this.slot(n)], dims: this.dims.get(n)! }), text);
      return compiled(node, this.slot);
    } catch (e) { throw told(e, what); }
  }
  private num = (v: Text | undefined, unit: string, what: string, or: number): number => {
    if (v === undefined) return or;
    if (unit === '°C' && (typeof v === 'number' || /^-?[\d.]+$/.test(v))) return Number(v) + 273.15;
    try { return amount(v, unit, what, this.ways.scope) * unitOf(unit)!.value; } catch (e) { throw e instanceof FormulaError ? new MachineError(e.message) : e; }
  };

  // --------------------------------------------------------------------------------------------- building --

  private addChamber(spec: ChamberSpec, _all: Set<string>) {
    const what = `chamber ${spec.name}`;
    const strange = Object.keys(spec).filter((k) => !['name', 'volume', 'gas', 'liquid', 'pressure', 'at', 'openings', 'burn', 'walls', 'heat', 'faces', 'inside'].includes(k));
    if (strange.length) throw new MachineError(`${what} does not take ${strange.join(', ')}: name, volume, gas or liquid, pressure, at, openings, burn, walls, heat, faces.`);
    if (typeof spec.volume !== 'string') throw new MachineError(`${what}: volume is a formula of the joints that change it, such as "20 cc + pi / 4 * bore^2 * (piston + 1 mm)".`);
    const volume = this.formula(spec.volume, 'cc', `${what} volume`);
    const V = volume(this.x);
    if (!(V > 0)) throw new MachineError(`${what}: its volume is ${readable(V, [3, 0, 0])} as drawn. It must be more than nothing wherever the joints go.`);
    const node = parse(spec.volume, (n) => this.known(n));
    const moves = [...namesIn(node)].flatMap((n) => { const j = this.ways.joint(n); return j ? [{ id: j.id, slot: this.slot(n), slider: j.kind === 'slider' }] : []; });
    const { outside } = this.ways;
    const [pressure, temperature] = [this.num(spec.pressure, 'Pa', `${what} pressure`, outside), this.num(spec.at, '°C', `${what} at`, 293.15)];
    if (spec.liquid && (spec.burn || spec.gas)) throw new MachineError(`${what}: a liquid neither burns nor is a gas.`);
    if (spec.gas && !GAS_NAMES.some((g) => g === spec.gas!.toLowerCase())) { try { BUNDLES.gas.of(spec.gas, 300, 1e5); } catch (e) { throw new MachineError(`${what}: ${(e as Error).message}`); } }
    const s: Space = { spec, volume, moves, areas: [], heat: null, lights: null, lit: false, lasts: 0, by: null, faces: [], short: 0, c: null as never };
    if (spec.liquid) {
      try { s.c = new LiquidChamber(spec.name, V, { liquid: spec.liquid, pressure, temperature }, outside); } catch (e) { throw e instanceof NatureError ? new MachineError(`${what}: ${e.message}`) : e; }
    } else {
      const b = spec.burn;
      const fuel = b?.fuel ?? 'petrol';
      if (b && !Object.hasOwn(FUELS, fuel)) throw new MachineError(`${what} burn: no fuel ${said(fuel)} (${Object.keys(FUELS).join(', ')}).`);
      const least = spec.walls === false || (!spec.walls && !b) ? null : spec.walls ?? {};
      const wide = least?.area !== undefined ? this.formula(least.area, 'cm^2', `${what} walls area`) : null;
      s.c = new GasChamber(spec.name, V, { gas: spec.gas, pressure, temperature }, outside, b ? { fuel, ...(b.each !== undefined ? { each: this.num(b.each, 'kg', `${what} burn each`, 0) } : { mixture: this.num(b.mixture, 'rad', `${what} burn mixture`, 1) }), share: this.num(b.share, 'rad', `${what} burn share`, 0.82) } : null,
        least ? { area: wide ? () => wide(this.x) : (v) => 6 * v ** (2 / 3), temperature: this.num(least.at, '°C', `${what} walls at`, b ? 453.15 : temperature), ...(least.film !== undefined ? { film: this.num(least.film, 'W/m^2·K', `${what} walls film`, 0) } : {}) } : null);
    }
    this.spaces.push(s);
  }

  private open(s: Space, names: string[]) {
    const { spec, c } = s;
    const what = `chamber ${spec.name}`;
    for (const [i, o] of (spec.openings ?? []).entries()) {
      const w = `${what} opening ${i + 1}`;
      let to = c.side();
      if (o.to === undefined || o.to === 'outside') { const p = this.ways.outside; to = supply(() => p, 293.15, false); } else if (typeof o.to === 'string') {
        const other = this.spaces.find((x) => x.spec.name === o.to);
        if (!other || other === s) throw new MachineError(`${w}: to is "outside", another chamber (${names.filter((n) => n !== spec.name).join(', ') || 'there is none'}), or { pressure, at }.`);
        if (!!other.spec.liquid !== !!spec.liquid) throw new MachineError(`${w}: a gas and a liquid cannot run into one another here.`);
        to = other.c.side();
      } else { const p = o.to.pressure === undefined ? () => this.ways.outside : ((f) => () => f(this.x))(this.formula(o.to.pressure, 'bar', `${w} pressure`)); to = supply(p, this.num(o.to.at, '°C', `${w} at`, 293.15), o.to.fresh ?? !!spec.burn); }
      const opening: Opening = { area: 0, holds: this.num(o.holds, 'rad', `${w} holds`, 0.65), way: o.way ?? 'both', to, moved: 0 };
      c.openings.push(opening);
      s.areas.push({ o: opening, f: this.formula(o.area, 'mm^2', `${w} area`), to: typeof o.to === 'string' ? o.to : o.to ? 'a supply' : 'outside' });
    }
    if (spec.heat !== undefined) s.heat = this.formula(spec.heat, 'W', `${what} heat`);
    if (spec.burn) {
      const b = spec.burn;
      if (typeof b.lights !== 'string' || b.lasts === undefined) throw new MachineError(`${what} burn: say when it lights (a condition such as "mod(shaft, 1080 deg) > 1060 deg") and how long it lasts ("60 deg" by a joint, or "3 ms").`);
      s.lights = this.condition(b.lights, `${what} burn lights`);
      s.lit = true;
      if (b.by) { if (!this.known(b.by)) throw new MachineError(`${what} burn: no joint ${said(b.by)}.`); s.by = this.slot(b.by); s.lasts = this.num(b.lasts, 'deg', `${what} burn lasts`, 1); } else s.lasts = this.num(b.lasts, 's', `${what} burn lasts`, 1);
    }
    for (const [i, f] of (spec.faces ?? []).entries()) {
      const part = this.ways.part(f.on);
      if (part === null) throw new MachineError(`${what} face ${i + 1}: no part ${said(f.on)}.`);
      s.faces.push({ part, at: this.point(f.at, `${what} face ${i + 1} at`), area: this.three(f.area, 'mm^2', `${what} face ${i + 1} area`) });
    }
  }
  private three = (v: Text[] | undefined, unit: string, what: string): Fn[] => { if (!Array.isArray(v) || v.length !== 3) throw new MachineError(`${what} must be [x, y, z].`); return v.map((t, k) => this.formula(t, unit, `${what}[${k}]`)); };
  private point(v: Text[] | undefined, what: string): [number, number, number] {
    if (Array.isArray(v) && v.length === 1) { const at = this.ways.place(String(v[0])); if (at) return at; }
    if (!Array.isArray(v) || v.length !== 3) throw new MachineError(`${what} must be [x, y, z] as drawn, or [a frame's name].`);
    return v.map((t, k) => this.num(t, 'mm', `${what}[${k}]`, 0) * 1000) as [number, number, number];
  }

  private addForce(f: ForceSpec, label: string) {
    const joint = f.joint !== undefined ? this.ways.joint(f.joint) : null;
    if (f.joint !== undefined && (!joint || joint.kind === 'ball' || this.ways.world.joint(joint.id) === null)) throw new MachineError(`${label}: no joint ${said(f.joint)} that can be pushed.`);
    const part = f.joint !== undefined ? 0 : this.ways.part(String(f.on));
    if (part === null) throw new MachineError(`${label}: no part ${said(f.on)}. Say on (a part), at and push; or joint and effort.`);
    this.pushes.push({
      label: f.joint ?? f.on, part, joint, along: f.along ?? 'world', most: 0, sum: 0, work: 0,
      at: f.joint !== undefined ? [0, 0, 0] : f.at ? this.point(f.at, `${label} at`) : [...this.ways.world.plan.parts[part].centre] as [number, number, number],
      force: f.push ? this.three(f.push, 'N', `${label} push`) : [], turn: f.turn ? this.three(f.turn, 'N·m', `${label} turn`) : [],
      effort: joint ? this.formula(f.effort ?? 0, joint.kind === 'slider' ? 'N' : 'N·m', `${label} effort`) : null,
      speed: this.names.get(`${f.joint}.speed`) ?? null,
    });
  }

  // ---------------------------------------------------------------------------------------------- playing --

  /** How much a chamber grows for each metre, or radian, a joint moves. */
  private grows(s: Space, slot: number): number {
    const was = this.x[slot];
    const h = 1e-6;
    this.x[slot] = was + h;
    const more = s.volume(this.x);
    this.x[slot] = was - h;
    const less = s.volume(this.x);
    this.x[slot] = was;
    return (more - less) / (2 * h);
  }

  /** Before each step of the physics: `push` takes what is done to each joint, added to what others do to it. */
  step(dt: number, push: (joint: string, effort: number) => void) {
    const { world } = this.ways;
    for (const r of this.reads) this.x[r.slot] = r.read();
    if (!this.book && world.now >= SETTLED * this.until) {
      this.book = this.spaces.map((s) => ({ ...s.c.books }));
      this.spaces.forEach((s) => s.c.settle());
      this.pushes.forEach((p) => (p.sum = p.work = p.most = 0));
      this.began = world.now;
    }
    const liquids: { c: LiquidChamber; volume: number }[] = [];
    for (const s of this.spaces) {
      const { c } = s;
      const V = s.volume(this.x);
      if (!(V > 0)) { s.short++; continue; }
      for (const a of s.areas) a.o.area = Math.max(0, a.f(this.x));
      if (s.heat) c.heater = s.heat(this.x);
      if (s.lights && c instanceof GasChamber) {
        const now = s.lights(this.x) > 0;
        const clock = s.by !== null ? this.x[s.by] : world.now;
        if (now && !s.lit) c.light(clock);
        s.lit = now;
        c.through = c.lit ? Math.abs(clock - c.litFrom) / s.lasts : 0;
      }
      if (c instanceof LiquidChamber) liquids.push({ c, volume: V }); else c.step(dt, V);
    }
    if (liquids.length) LiquidChamber.together(liquids, dt);
    for (const s of this.spaces) {
      const over = s.c.p - this.ways.outside;
      if (s.faces.length) for (const f of s.faces) world.lean(f.part, f.at, f.area.map((a) => a(this.x) * over) as [number, number, number], [0, 0, 0], true);
      else for (const m of s.moves) { const by = this.grows(s, m.slot); push(m.id, over * by); world.brace(m.id, (s.c.stiff * by * by) / s.c.V); }
    }
    for (const p of this.pushes) {
      if (p.effort && p.joint) {
        const e = this.eased(p, dt);
        push(p.joint.id, e);
        p.most = Math.max(p.most, Math.abs(e)); p.sum += Math.abs(e) * dt;
        p.work += e * (world.speed(p.joint.id) ?? 0) * (p.joint.kind === 'slider' ? 1e-3 : RAD) * dt;
        continue;
      }
      const f = (p.force.length ? p.force.map((a) => a(this.x)) : [0, 0, 0]) as [number, number, number];
      world.lean(p.part, p.at, f, (p.turn.length ? p.turn.map((a) => a(this.x)) : [0, 0, 0]) as [number, number, number], p.along === 'part');
      p.most = Math.max(p.most, Math.hypot(...f)); p.sum += Math.hypot(...f) * dt;
    }
  }

  /** A push that falls off steeply with speed is worked in with what it does to the speed, or it would throw a light part back and forth. */
  private eased(p: Push, dt: number): number {
    const e = p.effort!(this.x);
    if (p.speed === null) return e;
    const was = this.x[p.speed];
    const h = 1e-4 * Math.max(1, Math.abs(was));
    this.x[p.speed] = was + h;
    const falls = ((e - p.effort!(this.x)) / h) * (dt / (this.ways.world.heavy(p.joint!.id) ?? 1));
    this.x[p.speed] = was;
    return falls > 0.2 ? e / (1 + falls) : e;
  }

  private get span() { return Math.max(1e-6, this.ways.world.now - this.began); }
  private since = (s: Space, k: keyof Chamber['books']) => s.c.books[k] - (this.book?.[this.spaces.indexOf(s)][k] ?? 0);

  /** "peak_pressure of a", "power of a", "flow of a"…, or of "chambers" for all of them; null when it is none of them. */
  measure(what: string, name: string): Quantity | null {
    const mine = name === 'chambers' ? this.spaces : this.spaces.filter((s) => s.spec.name === name);
    if (!mine.length) return null;
    const all = (k: keyof Chamber['books']) => mine.reduce((sum, s) => sum + this.since(s, k), 0) / this.span;
    switch (what) {
      case 'power': return { value: all('work'), dims: W };
      case 'pressure': return { value: mine[0].c.p, dims: [-1, 1, -2] };
      case 'temperature': return { value: mine[0].c.T, dims: [0, 0, 0, 1] };
      case 'peak_pressure': return { value: Math.max(...mine.map((s) => s.c.peakP)), dims: [-1, 1, -2] };
      case 'least_pressure': return { value: Math.min(...mine.map((s) => s.c.leastP)), dims: [-1, 1, -2] };
      case 'peak_temperature': return { value: Math.max(...mine.map((s) => s.c.peakT)), dims: [0, 0, 0, 1] };
      case 'flow': return { value: all('went'), dims: [0, 1, -1] };
      case 'fuel': return { value: all('fuel'), dims: [0, 1, -1] };
      case 'efficiency': return { value: all('work') / Math.max(1e-9, all('burnt') + all('heat')), dims: [0, 0, 0] };
      case 'fires': return { value: Math.min(...mine.map((s) => (s.c instanceof GasChamber ? s.c.fired : 0))), dims: [0, 0, 0] };
      default: return null;
    }
  }

  report(): { lines: string[]; wrong: string[] } {
    const [lines, wrong] = [[...this.notes], [] as string[]];
    if (this.spaces.length) {
      const sum = (k: keyof Chamber['books']) => this.spaces.reduce((s, x) => s + this.since(x, k), 0) / this.span;
      const [work, burnt, walls, heat] = [sum('work'), sum('burnt'), sum('walls'), sum('heat')];
      const kW = (v: number) => readable(v, W);
      lines.push(`Chambers, settled (last ${figure(this.span)} s): together they ${work >= 0 ? 'give' : 'take'} ${kW(Math.abs(work))}${burnt ? ` out of ${kW(burnt)} of heat made (${figure((100 * work) / burnt)}%), ${kW(walls)} into the walls` : ''}${heat ? `, ${kW(heat)} of heat put in` : ''}`);
      for (const s of this.spaces) {
        const { c } = s;
        const kg = (k: 'came' | 'went') => readable(this.since(s, k) / this.span, [0, 1, -1]);
        lines.push(`  ${c.name}: ${readable(c.leastP, [-1, 1, -2], 'bar')} to ${readable(c.peakP, [-1, 1, -2], 'bar')}${s.spec.liquid ? '' : `, to ${figure(c.peakT - 273.15)} °C`}, ${kW(this.since(s, 'work') / this.span)}${c.openings.length ? `, ${kg('came')} in, ${kg('went')} out` : ''}${c instanceof GasChamber && c.burning ? `, lit ${c.fired} times, ${readable(this.since(s, 'fuel') / this.span * 3600, [0, 1, 0])}/h of ${c.burning.fuel}` : ''}`);
        if (s.short) wrong.push(`${c.name}'s volume came to nothing or less: its formula must leave some room wherever the joints go`);
        if (c instanceof GasChamber && c.burning && !c.fired) wrong.push(`${c.name} never lit: nothing fresh was let in (an opening from a supply with fresh: true), or its "lights" never came true`);
        if (!s.moves.length && !s.faces.length) lines.push(`    No joint changes ${c.name}'s volume, so it pushes nothing`);
      }
    }
    for (const p of this.pushes) lines.push(`Force on ${p.label}: ${readable(p.sum / this.span, p.joint && p.joint.kind !== 'slider' ? [2, 1, -2] : [1, 1, -2])} on the whole, ${readable(p.most, p.joint && p.joint.kind !== 'slider' ? [2, 1, -2] : [1, 1, -2])} at most${p.effort ? `, giving ${readable(p.work / this.span, W)}` : ''}`);
    return { lines, wrong };
  }
}
