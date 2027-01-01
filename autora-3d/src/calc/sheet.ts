/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BUNDLES, NatureError, airAt } from '../physics/nature';
import { FormulaError, compiled, namesIn, parse, parseCondition, renamed, workOut, type Node } from '../project/formula';
import { ICE, K, NONE, describe, sameDims, unitOf, type Dims, type Quantity } from '../project/units';
import './functions';
import { CalcError } from './calc';
import { LAWS, lawNamed, type Law } from './laws';
import { SolveError, equation, kinds, sheetFor, type Equation, type Range, type Sheet } from './solver';

/**
 * One sum as it was asked: figures, bundles of figures (a material, a gas, a planet), laws and equations of the asker's own,
 * put together into one sheet whose units are checked and whose unknowns are worked out, whichever they are.
 */

/** What is known of one name. */
export interface Named { unit?: string; what?: string; from?: string; range?: Range; or?: string }
export interface Condition { src: string; node: Node; say?: string; from?: string }
export interface Asked {
  given?: Record<string, unknown>;
  laws?: unknown;
  equations?: unknown;
  guess?: Record<string, unknown>;
}
interface Bundle { kind: string; name: string; more: Record<string, unknown> }

const MIDDLE = /^\s*(.*?)\s*(?:±|\+\/-|\+-)\s*(.+?)\s*$/;
const DEGREES = /^\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*C|deg\s*C|C)\s*$/i;
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** One, several or none, as text. */
export const list = (v: unknown): string[] => (v === undefined ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
/** Names that mean one thing whoever says them, so that two laws sharing one is no news. */
const SAME = new Set('second_moment twist_moment edge stiff shear_stiff poisson strength ultimate density viscosity prandtl conducts heats gravity gamma R spin rate mu expand'.split(' '));
const WORD = /^[A-Za-z_][\w.]*$/;

/** The sheet's own words for something that will not go: a sum that says why. */
export function sayWhy<T>(work: () => T): T {
  try { return work(); } catch (e) {
    if (e instanceof CalcError) throw e;
    if (e instanceof FormulaError || e instanceof SolveError || e instanceof NatureError) throw new CalcError(e.message, HINT);
    throw e;
  }
}
export const HINT = 'design_calculate { what: "find", with: { words: "what it is about" } } lists the laws that fit, each with its names and units.';

/** How far apart two words are, for a name that was nearly right. */
function slips(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let was = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, was + Number(a[i - 1] !== b[j - 1])); was = t; } }
  return row[b.length];
}
export const nearest = (word: string, among: Iterable<string>) => [...among].map((n) => [n, slips(word.toLowerCase(), n.toLowerCase())] as const).filter(([, d]) => d <= Math.max(1, Math.floor(word.length / 3))).sort((a, b) => a[1] - b[1])[0]?.[0];

export class SumSheet {
  names = new Map<string, Named>();
  equations: Equation[] = [];
  /** Figures that are given, in SI, and how far each may be off. */
  fixed = new Map<string, number>();
  dims = new Map<string, Dims>();
  off = new Map<string, number>();
  bundles = new Map<string, Bundle>();
  good: Condition[] = [];
  assumes: string[] = [];
  /** A name two laws share, when they do not mean the same thing by it. */
  shared: string[] = [];
  /** Defaults that were used, by name. */
  took = new Map<string, string>();
  /** At what heat and pressure a gas or liquid was taken, when nobody said. */
  notes: string[] = [];
  ranges = new Map<string, Range>();
  private spelled = new Set<string>();
  /** A law's names said in full (drag.force), when it has none of its own: what each is here. */
  private full = new Map<string, string>();

  constructor(asked: Asked) {
    const given = { ...(asked.given ?? {}) };
    const laws = (Array.isArray(asked.laws) ? asked.laws : asked.laws === undefined ? [] : [asked.laws]) as unknown[];
    const own = (Array.isArray(asked.equations) ? asked.equations : asked.equations === undefined ? [] : [asked.equations]).map(String);
    // Bundles first, since their fields are names a formula may use. A law's own name (wire, fuel) is its figure, not a bundle.
    const loose: Record<string, unknown> = {};
    const figures = new Set(laws.flatMap((l) => Object.keys(lawNamed(String(isObject(l) ? l.law : l))?.vars ?? {})));
    const isFigure = (k: string, v: string) => figures.has(k) || (k === 'wire' && /\d\s*[a-z]/i.test(v) && !/^awg/i.test(v));
    for (const [k, v] of Object.entries(given)) {
      if (isObject(v)) this.bundles.set(k, bundleOf(k, v));
      else if (Object.hasOwn(BUNDLES, k) && typeof v === 'string' && !isFigure(k, v)) loose[k] = v;
    }
    for (const k of Object.keys(loose)) {
      const more = Object.fromEntries(['at', 'pressure'].flatMap((x) => (x === 'at' && x in given ? [[x, given[x]]] : [])));
      this.bundles.set('', { kind: k, name: String(loose[k]), more: { ...(this.bundles.get('')?.more ?? {}), ...more } });
      if (Object.keys(loose).length > 1) throw new CalcError(`given holds ${Object.keys(loose).join(' and ')} at once with no names of their own.`, `Name each: { steel: { material: "4140" }, water: { liquid: "water", at: "60 °C" } }, then read steel.strength, water.density.`);
      delete given[k];
      delete given.at;
    }
    for (const n of Object.keys(given)) if (!isObject(given[n])) { if (!WORD.test(n)) throw new CalcError(`"${n}" cannot be a name: letters, digits and _.`); this.spelled.add(n); }
    const each = laws.map((l) => this.lawOf(l));
    for (const { law, as, own } of each) if (!as) for (const n of Object.keys(law.vars)) if (!this.full.has(`${law.id}.${n}`)) this.full.set(`${law.id}.${n}`, own(n));
    for (const l of each) this.addLaw(l);
    for (const [i, src] of own.entries()) this.addEquation(src, own.length > 1 ? `your equation ${i + 1}` : 'your equation');
    for (const [n, v] of Object.entries(given)) if (!isObject(v)) this.give(n, v);
    for (const [n, v] of Object.entries(asked.guess ?? {})) this.guess(n, v);
    this.fillBundles();
  }

  private known = (n: string) => this.spelled.has(n) || this.names.has(n) || this.bundles.has(n.split('.')[0]);

  /** A name as it stands here. */
  private here = (n: string) => (this.names.has(n) ? n : (this.full.get(n) ?? n));
  /** What somebody wrote, with every name as it stands here. */
  read = (node: Node): Node => renamed(node, this.here);

  private lawOf(asked: unknown): { law: Law; as?: string; mapped: Record<string, unknown>; of: string[]; own: (n: string) => string } {
    const { law: id, as, with: given = {}, of } = (isObject(asked) ? asked : { law: asked }) as { law: unknown; as?: string; with?: Record<string, unknown>; of?: unknown };
    const law = lawNamed(String(id));
    if (!law) { const near = nearest(String(id), LAWS.map((l) => l.id)); throw new CalcError(`There is no law called "${String(id)}"${near ? `: is it ${near}?` : '.'}`, HINT); }
    if (as !== undefined && !/^[A-Za-z_]\w*$/.test(as)) throw new CalcError(`"${as}" cannot stand before a name: letters, digits and _.`);
    const mapped = { ...given };
    const strange = Object.keys(mapped).filter((k) => !(k in law.vars));
    if (strange.length) throw new CalcError(`${law.id} has no ${strange.join(', ')}.`, `It has ${Object.entries(law.vars).map(([n, v]) => `${n} (${v.unit}: ${v.what})`).join('; ')}`);
    const own = (n: string): string => {
      const m = mapped[n];
      if (typeof m === 'string' && WORD.test(m.trim()) && !Object.hasOwn({ pi: 1, g: 1 }, m.trim())) return m.trim();
      return as ? `${as}.${n}` : m !== undefined ? `${law.id}.${n}` : n;
    };
    return { law, as, mapped, of: list(of), own };
  }

  private addLaw({ law, as, mapped, of, own }: ReturnType<SumSheet['lawOf']>): void {
    for (const [n, v] of Object.entries(law.vars)) {
      const mine = own(n);
      const was = this.names.get(mine);
      const scale = v.unit === '-' || v.unit === 'C' ? 1 : unitOf(v.unit)!.value;
      const range: Range = v.lo !== undefined ? { lo: Number(v.lo) * scale, hi: Number(v.hi) * scale } : {};
      const dims = dimsOf(v.unit);
      if (was?.unit && !sameDims(dimsOf(was.unit), dims)) throw new CalcError(`${mine} is ${describe(dimsOf(was.unit))} in ${was.from} and ${describe(dims)} in ${law.id}.`, `Give one law names of its own: { law: "${law.id}", as: "b", with: { ... } }, and its names read b.${n}.`);
      if (was?.what && was.what !== v.what && !SAME.has(n) && !this.shared.includes(mine) && mapped[n] === undefined) this.shared.push(mine);
      if (this.bundles.has(mine.split('.')[0]) && mine.includes('.') && !as) continue;
      this.names.set(mine, was?.unit ? { ...was, ...(was.or === undefined && v.or !== undefined ? { or: v.or } : {}), what: was.what === v.what ? v.what : `${was.what} (${was.from}); ${v.what} (${law.id})` } : { unit: v.unit, what: v.what, from: law.id, ...(v.lo !== undefined ? { range } : {}), ...(v.or !== undefined ? { or: v.or } : {}) });
    }
    for (const b of of) {
      const has = this.bundles.has(b) ? fieldsOf(this.bundles.get(b)!) : null;
      if (!has) throw new CalcError(`of: "${b}" names no bundle in given.`, 'given: { water: { liquid: "water", at: "60 °C" } }, then of: "water".');
      for (const n of Object.keys(law.vars)) if (has.has(n) && mapped[n] === undefined) mapped[n] = `${b}.${n}`;
    }
    for (const src of law.says) {
      const e = equation(src, law.id, (n) => n in law.vars);
      this.equations.push({ ...e, left: renamed(e.left, own), right: renamed(e.right, own), names: new Set([...e.names].map(own)), from: as ? `${law.id} (${as})` : law.id });
    }
    for (const [when, say] of law.good) this.good.push({ src: when, node: renamed(parseCondition(when, (n) => n in law.vars, true), own), say, from: as ?? law.id });
    if (law.assumes && !this.assumes.includes(`${law.id}: ${law.assumes}`)) this.assumes.push(`${law.id}: ${law.assumes}`);
    for (const [n, v] of Object.entries(mapped)) if (own(n) !== String(v).trim()) this.give(own(n), v);
  }

  addEquation(src: string, from: string): void {
    this.push(equation(src, from, this.known));
  }
  private push(e: Equation): void {
    const [left, right] = [this.read(e.left), this.read(e.right)];
    this.equations.push({ ...e, left, right, names: namesIn(right, namesIn(left)) });
  }

  /** A figure, or a formula of other names. */
  private give(name: string, v: unknown): void {
    const { unit } = this.names.get(name) ?? {};
    this.names.set(name, { ...(this.names.get(name) ?? {}) });
    if (typeof v !== 'number' && typeof v !== 'string') throw new CalcError(`${name} must be a figure such as "12 mm", a formula, or a bundle such as { material: "4140" }.`);
    let text = String(v).trim();
    if (!text) throw new CalcError(`${name} is empty.`);
    let spread: string | null = null;
    const m = MIDDLE.exec(text);
    if (m) [text, spread] = [m[1], m[2]];
    const q = this.figure(text, unit, name);
    if (!q) { this.push(equation(`${name} = ${text}`, 'given', this.known)); return; }
    this.fixed.set(name, q.value);
    this.dims.set(name, q.dims);
    if (unit === undefined) { const own = /^-?[\d.]+(?:e[+-]?\d+)?\s*(\S.*)$/i.exec(text)?.[1]; if (own && unitOf(own) && !/°/.test(own)) this.names.get(name)!.unit = own.replace(/\*/g, '·'); else if (DEGREES.test(text)) this.names.get(name)!.unit = 'C'; }
    if (spread) {
      const pct = /^([\d.]+)\s*%$/.exec(spread);
      const own = /^-?[\d.]+(?:e[+-]?\d+)?\s*(\S.*)$/i.exec(text)?.[1];
      const scale = own && unitOf(own) ? unitOf(own)! : unit && unitOf(unit) ? unitOf(unit)! : { value: 1, dims: q.dims };
      const by = pct ? { value: (Math.abs(q.value) * Number(pct[1])) / 100, dims: q.dims } : /^[\d.]+(?:e[+-]?\d+)?$/i.test(spread) ? { value: Number(spread) * scale.value, dims: q.dims } : this.figure(spread.replace(/°C/, 'K'), undefined, name);
      if (!by || !sameDims(by.dims, q.dims)) throw new CalcError(`${name}: "± ${spread}" is not ${describe(q.dims)}.`);
      this.off.set(name, Math.abs(by.value));
    }
  }

  /** Text read as a figure in SI, or null when it holds names. A plain number is in `unit`. */
  figure(text: string, unit: string | undefined, what: string): Quantity | null {
    const warm = DEGREES.exec(text);
    if (warm && (unit === 'C' || unit === 'K')) return { value: Number(warm[1]) + (unit === 'C' ? ICE : 0), dims: K };
    const node = parse(text, this.known, true);
    if (namesIn(node).size) return null;
    const { value, dims, bare } = workOut(node, () => undefined, text);
    const want = unit ? dimsOf(unit) : null;
    const angled = bare && unit && unitOf(unit) && sameDims(unitOf(unit)!.dims, NONE);
    if (bare && unit === 'C') return { value: value + ICE, dims: K };
    if (want && (angled || (bare && !sameDims(want, NONE)))) return { value: value * unitOf(unit!)!.value, dims: want };
    if (want && !sameDims(want, dims)) throw new CalcError(`${what} must be ${describe(want)} (${unit === 'C' ? '°C' : unit}), not ${describe(dims)}.`);
    if (!Number.isFinite(value)) throw new CalcError(`${what} is not a figure.`);
    return { value, dims };
  }

  /** "5 mm", or "1 mm..50 mm": where to look for something no equation can be turned round to give. */
  private guess(name: string, v: unknown): void {
    const parts = String(v).split('..').map((p) => this.figure(p.trim(), this.names.get(name)?.unit, name));
    if (parts.some((p) => !p)) throw new CalcError(`guess ${name} must be a figure, or two with .. between them.`);
    this.ranges.set(name, parts.length > 1 ? { lo: parts[0]!.value, hi: parts[1]!.value } : { near: parts[0]!.value });
    if (!this.dims.has(name)) this.dims.set(name, parts[0]!.dims);
  }

  /** The figures of every bundle that some equation or condition reads. */
  fillBundles(use?: Iterable<string>): void {
    const read = new Set([...(use ?? []), ...this.equations.flatMap((e) => [...e.names]), ...this.good.flatMap((c) => [...namesIn(c.node)])]);
    for (const [name, b] of this.bundles) {
      const of = valuesOf(b, (text, unit, what) => this.figure(text, unit, what) ?? (() => { throw new CalcError(`${what} of ${name || b.kind} must be a figure, not a formula.`); })());
      if (!name) {
        // With no name of its own, it gives only what nothing else does, and never where it was looked up.
        const before = this.fixed.size;
        for (const [f, q] of Object.entries(of)) if (read.has(f) && !this.fixed.has(f) && !this.equations.some((e) => e.left.op === 'name' && e.left.name === f) && (!['temperature', 'pressure'].includes(f) || (f === 'temperature' && 'at' in b.more))) { this.fixed.set(f, q.value); this.dims.set(f, q.dims); this.names.set(f, { ...(this.names.get(f) ?? {}), from: b.name }); }
        if (this.fixed.size > before) this.sayWhen(b);
        continue;
      }
      for (const full of read) {
        if (!full.startsWith(`${name}.`)) continue;
        this.sayWhen(b);
        const f = full.slice(name.length + 1);
        if (!Object.hasOwn(of, f)) throw new CalcError(`${name} (${b.kind} ${b.name}) has no ${f}${Object.hasOwn(ALL_FIELDS, f) ? ' known here' : ''}.`, `It has ${Object.keys(of).join(', ')}. For another, give the figure yourself.`);
        this.fixed.set(full, of[f].value);
        this.dims.set(full, of[f].dims);
        this.names.set(full, { ...(this.names.get(full) ?? {}), unit: this.names.get(full)?.unit ?? (sameDims(of[f].dims, K) ? 'C' : undefined), from: b.name });
      }
    }
  }

  /** A gas or a liquid with no heat or pressure said is taken at the room's, and that is told. */
  private sayWhen(b: Bundle): void {
    const lacks = b.kind === 'gas' ? [...('at' in b.more ? [] : ['20 °C']), ...('pressure' in b.more ? [] : ['1.013 bar'])] : b.kind === 'liquid' && !('at' in b.more) ? ['20 °C'] : [];
    const line = `${b.name} at ${lacks.join(' and ')}`;
    if (lacks.length && !this.notes.includes(line)) this.notes.push(line);
  }

  /** What sort of thing every name is; an equation that does not balance is said here. */
  settleKinds(more: Equation[] = []): void {
    for (const [n, v] of this.names) if (v.unit && !this.dims.has(n)) this.dims.set(n, dimsOf(v.unit));
    this.dims = kinds([...this.equations, ...more], this.dims);
  }

  /** The order it is worked out in. Names nobody gave take their usual figure, one at a time, as long as something still hangs on them. */
  order(want: string[], more: string[] = []): Sheet {
    const ranges = () => new Map([...this.names].flatMap(([n, v]) => (v.range || this.ranges.has(n) ? [[n, { ...v.range, ...this.ranges.get(n) }] as const] : [])));
    for (;;) {
      const sheet = sheetFor(this.equations, [...this.fixed.keys(), ...more], this.dims, ranges());
      const open = new Set(sheet.open);
      const usual = [...open].filter((n) => this.names.get(n)?.or !== undefined).sort((a, b) => Number(want.includes(a)) - Number(want.includes(b)));
      if (!usual.length || (want.length && want.every((n) => !open.has(n)))) return sheet;
      const [n] = usual;
      const { or, unit } = this.names.get(n)!;
      const q = this.figure(or!, unit, n)!;
      this.fixed.set(n, q.value);
      this.dims.set(n, q.dims);
      this.took.set(n, or!);
    }
  }

  /** The figures given, in their places. */
  start(sheet: Sheet): Float64Array {
    const x = new Float64Array(sheet.place.size + 8).fill(NaN);
    for (const [n, v] of this.fixed) { const i = sheet.place.get(n); if (i !== undefined) x[i] = v; }
    return x;
  }

  /** What is still needed before these can be found, in words. */
  missing(sheet: Sheet, want: string[]): string {
    const open = new Set(sheet.open);
    const near = new Set(want.filter((n) => open.has(n)));
    for (let grew = true; grew;) { grew = false; for (const e of this.equations) { const names = [...e.names].filter((n) => open.has(n)); if (names.some((n) => near.has(n))) for (const n of names) if (!near.has(n)) { near.add(n); grew = true; } } }
    const holds = this.equations.filter((e) => [...e.names].some((n) => near.has(n))).length;
    const lacks = near.size - holds;
    const told = [...near].filter((n) => !want.includes(n)).map((n) => this.tell(n));
    const strange = want.filter((n) => !open.has(n) && !sheet.place.has(n));
    if (strange.length) return `Nothing here says anything about ${strange.map((n) => { const s = nearest(n, sheet.place.keys()); return s ? `${n} (is it ${s}?)` : n; }).join(', ')}. The names here: ${[...sheet.place.keys()].join(', ')}.`;
    return `${want.filter((n) => open.has(n)).join(', ')} cannot be found yet: ${lacks > 1 ? `${lacks} more figures are` : 'one more figure is'} needed, ${told.length ? `out of ${told.join('; ')}` : 'or another equation'}.`;
  }
  tell(n: string): string {
    const v = this.names.get(n);
    if (v?.what) return `${n} (${v.unit === '-' ? 'plain number' : v.unit === 'C' ? '°C' : v.unit}: ${v.what})`;
    const near = nearest(n, [...this.fixed.keys(), ...[...this.names].filter(([, x]) => x.what).map(([k]) => k)].filter((k) => k !== n));
    return near ? `${n} (nobody says what it is; is it ${near}?)` : n;
  }
}

const FIELDS = new Map<string, Set<string>>();
const ALL_FIELDS: Record<string, true> = Object.fromEntries(Object.values(BUNDLES).flatMap((b) => b.gives.split(/[^\w]+/).map((w) => [w, true as const])));

export const dimsOf = (unit: string): Dims => (unit === '-' ? NONE : unit === 'C' ? K : (unitOf(unit)?.dims ?? (() => { throw new CalcError(`"${unit}" is not a unit.`); })()));

function bundleOf(name: string, v: Record<string, unknown>): Bundle {
  const kind = Object.keys(v).find((k) => Object.hasOwn(BUNDLES, k));
  if (!kind) throw new CalcError(`${name} must say what it is: ${Object.entries(BUNDLES).map(([k, b]) => `{ ${k}: ... } ${b.is}`).join('; ')}.`);
  const { [kind]: what, ...more } = v;
  const strange = Object.keys(more).filter((k) => !['at', 'pressure'].includes(k));
  if (strange.length) throw new CalcError(`${name}: ${strange.join(', ')} is not something a ${kind} is asked by.`, 'at: its temperature (material, gas, liquid); pressure: from nothing (gas, liquid).');
  return { kind, name: String(what), more };
}

/** Every figure of a bundle, at the temperature and pressure it says (20 °C and one atmosphere when it does not). */
function valuesOf(b: Bundle, figure: (text: string, unit: string, what: string) => Quantity): Record<string, Quantity> {
  const T = b.more.at === undefined ? 293.15 : figure(String(b.more.at), 'C', 'at').value;
  const p = b.more.pressure === undefined ? 101325 : figure(String(b.more.pressure), 'bar', 'pressure').value;
  if (b.kind === 'air_at') {
    const air = airAt(figure(b.name, 'm', 'air_at').value);
    return { ...BUNDLES.gas.of('air', air.temperature, air.pressure), pressure: { value: air.pressure, dims: [-1, 1, -2] }, density: { value: air.density, dims: [-3, 1, 0] }, sound: { value: air.sound, dims: [1, 0, -1] } };
  }
  return BUNDLES[b.kind].of(b.name, T, p);
}
function fieldsOf(b: Bundle): Set<string> {
  const key = `${b.kind} ${b.name}`;
  if (!FIELDS.has(key)) FIELDS.set(key, new Set(Object.keys(valuesOf({ ...b, more: {} }, (t) => ({ value: Number.parseFloat(t) * (/km/.test(t) ? 1000 : 1), dims: NONE })))));
  return FIELDS.get(key)!;
}

/** Both sides of a condition as functions of the figures, and by how much of itself it holds (below nothing: it does not). */
export function margin(node: Node, at: (n: string) => number): { left: (x: ArrayLike<number>) => number; right: (x: ArrayLike<number>) => number; spare: (x: ArrayLike<number>) => number; up: boolean } | null {
  if (!('b' in node) || !['<', '>', '<=', '>='].includes(node.op)) return null;
  const [left, right] = [compiled(node.a, at), compiled(node.b, at)];
  const up = node.op === '<' || node.op === '<=';
  return { left, right, up, spare: (x) => { const [a, b] = [left(x), right(x)]; const size = Math.max(Math.abs(a), Math.abs(b)) || 1; return (up ? b - a : a - b) / size; } };
}
