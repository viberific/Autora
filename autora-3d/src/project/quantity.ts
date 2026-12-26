/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Quantities with units, and the small formula language the design files use: "45 rpm", "50 deg + cadence * 12 s",
 * "pull * 2 * frame.glide * cadence / 1 rev". Everything is worked in SI (metres, kilograms, seconds; angles are plain
 * numbers in radians) with its dimensions carried along, so adding a length to a force is an error said in words and a
 * readout can be shown "as power (W)".
 */

/** Powers of metre, kilogram and second. Angles have none: a radian is a plain number. */
export type Dims = [number, number, number];
/** A value in SI with its dimensions. `angle` marks a plain number that is an angle (radians), so it is shown in degrees. */
export interface Quantity { value: number; dims: Dims; angle?: boolean }

export class FormulaError extends Error {}

const NONE: Dims = [0, 0, 0];
const L: Dims = [1, 0, 0];
const M: Dims = [0, 1, 0];
const T: Dims = [0, 0, 1];
const add = (a: Dims, b: Dims, k = 1): Dims => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const times = (a: Dims, k: number): Dims => [a[0] * k, a[1] * k, a[2] * k];
export const sameDims = (a: Dims, b: Dims) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

const FORCE: Dims = [1, 1, -2];
const ENERGY: Dims = [2, 1, -2];
const POWER: Dims = [2, 1, -3];
const PRESSURE: Dims = [-1, 1, -2];

/** Every unit a file may write, with what one of it is in SI. */
const UNITS: Record<string, [number, Dims]> = {
  m: [1, L], mm: [1e-3, L], cm: [1e-2, L], km: [1e3, L], in: [0.0254, L], inch: [0.0254, L], ft: [0.3048, L], µm: [1e-6, L], um: [1e-6, L],
  kg: [1, M], g: [1e-3, M], lb: [0.45359237, M], t: [1000, M],
  s: [1, T], ms: [1e-3, T], min: [60, T], h: [3600, T],
  rad: [1, NONE], deg: [Math.PI / 180, NONE], '°': [Math.PI / 180, NONE], rev: [2 * Math.PI, NONE], turn: [2 * Math.PI, NONE], turns: [2 * Math.PI, NONE],
  rpm: [(2 * Math.PI) / 60, times(T, -1)], Hz: [1, times(T, -1)],
  N: [1, FORCE], kN: [1e3, FORCE], lbf: [4.4482216, FORCE], kgf: [9.80665, FORCE],
  J: [1, ENERGY], kJ: [1e3, ENERGY], Wh: [3600, ENERGY],
  W: [1, POWER], kW: [1e3, POWER], hp: [745.7, POWER],
  Pa: [1, PRESSURE], kPa: [1e3, PRESSURE], MPa: [1e6, PRESSURE], GPa: [1e9, PRESSURE], bar: [1e5, PRESSURE], psi: [6894.757, PRESSURE],
  '%': [0.01, NONE],
};

/** What a quantity is, by its dimensions, and the unit it is shown in when nobody says. */
const KINDS: { name: string; dims: Dims; unit: string }[] = [
  { name: 'length', dims: L, unit: 'mm' },
  { name: 'mass', dims: M, unit: 'kg' },
  { name: 'time', dims: T, unit: 's' },
  { name: 'force', dims: FORCE, unit: 'N' },
  { name: 'torque', dims: ENERGY, unit: 'N·m' },
  { name: 'power', dims: POWER, unit: 'W' },
  { name: 'pressure', dims: PRESSURE, unit: 'MPa' },
  { name: 'speed', dims: [1, 0, -1], unit: 'm/s' },
  { name: 'spin', dims: [0, 0, -1], unit: 'rpm' },
  { name: 'area', dims: [2, 0, 0], unit: 'mm^2' },
  { name: 'angle', dims: NONE, unit: 'deg' },
];

export const kindOf = (d: Dims) => KINDS.find((k) => sameDims(k.dims, d));

/** A unit written out ("N·m", "m/s", "mm^2", "kg"): what one of it is. Null when it is not a unit. */
export function unitOf(text: string): Quantity | null {
  const s = text.trim().replace(/\*/g, '·').replace(/\s+/g, '');
  if (!s) return null;
  if (s === 'force(kg)' || s === 'kg-force') return { value: 9.80665, dims: FORCE };
  let value = 1;
  let dims: Dims = NONE;
  let sign = 1;
  for (const raw of s.split(/(?=[·/])/)) {
    let part = raw;
    if (part.startsWith('/')) { sign = -1; part = part.slice(1); } else if (part.startsWith('·')) { part = part.slice(1); }
    const m = /^([^\^]+)(?:\^(-?\d+(?:\.\d+)?))?$/.exec(part);
    if (!m || !UNITS[m[1]]) return null;
    const p = (m[2] ? Number(m[2]) : 1) * sign;
    const [f, d] = UNITS[m[1]];
    value *= f ** p;
    dims = add(dims, d, p);
  }
  return { value, dims };
}

// ---------------------------------------------------------------- the formula language --

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_µ°%][\w.µ]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0].replace(/\.$/, '') }); i += id[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!='].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/^(),·<>'.includes(c)) { out.push({ t: 'op', v: c === '·' ? '*' : c }); i++; continue; }
    if (c === '°' || c === '%') { out.push({ t: 'id', v: c }); i++; continue; }
    throw new FormulaError(`"${src}": cannot read "${c}".`);
  }
  return out;
}

/** What names in a formula stand for. A function given a name answers its quantity, or undefined when it does not know it. */
export type Scope = (name: string) => Quantity | number | undefined;

const FUNCS: Record<string, (a: Quantity[]) => Quantity> = {
  sqrt: ([x]) => ({ value: Math.sqrt(x.value), dims: times(x.dims, 0.5) }),
  abs: ([x]) => ({ value: Math.abs(x.value), dims: x.dims }),
  sin: ([x]) => ({ value: Math.sin(x.value), dims: NONE }),
  cos: ([x]) => ({ value: Math.cos(x.value), dims: NONE }),
  tan: ([x]) => ({ value: Math.tan(x.value), dims: NONE }),
  atan2: ([y, x]) => ({ value: Math.atan2(y.value, x.value), dims: NONE }),
  min: (a) => a.reduce((p, q) => (q.value < p.value ? q : p)),
  max: (a) => a.reduce((p, q) => (q.value > p.value ? q : p)),
  round: ([x]) => ({ value: Math.round(x.value), dims: x.dims }),
};

const asQ = (v: Quantity | number): Quantity => (typeof v === 'number' ? { value: v, dims: NONE } : v);

/**
 * Works a formula out. A plain number added to a quantity takes its unit (a CAD habit: "wall + 3" with wall in mm is 3 mm
 * more), which `plainIs` says when there is nothing to take it from (geometry is written in mm).
 */
export function evaluate(src: string | number, scope: Scope = () => undefined, plainIs?: Quantity): Quantity {
  if (typeof src === 'number') return plainIs ? { value: src * plainIs.value, dims: plainIs.dims } : { value: src, dims: NONE };
  const toks = tokens(String(src));
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new FormulaError(`"${src}": expected "${v}".`); i++; };
  /** Plain numbers that have not been given a unit yet: they may still take one from what they are added to. */
  const bare = new WeakSet<Quantity>();

  const unitAfter = (): Quantity | null => {
    // The longest run of unit words joined by · / ^ that reads as a unit.
    let best: { q: Quantity; end: number } | null = null;
    let text = '';
    for (let j = i; j < toks.length; j++) {
      const t = toks[j];
      if (t.t === 'id') text += t.v;
      else if (t.t === 'op' && (t.v === '*' || t.v === '/' || t.v === '^') && j > i) text += t.v === '*' ? '·' : t.v;
      else if (t.t === 'num' && toks[j - 1]?.t === 'op' && (toks[j - 1] as { v: string }).v === '^') text += String(t.v);
      else if (t.t === 'op' && t.v === '-' && toks[j - 1]?.t === 'op' && (toks[j - 1] as { v: string }).v === '^') text += '-';
      else break;
      const q = t.t === 'id' || t.t === 'num' ? unitOf(text) : null;
      // A name the scope knows is a name, not a unit, unless it comes straight after the number.
      if (q && (j === i || !(t.t === 'id' && scope(t.v) !== undefined))) best = { q, end: j + 1 };
    }
    if (!best) return null;
    i = best.end;
    return best.q;
  };

  const atom = (): Quantity => {
    const t = peek();
    if (!t) throw new FormulaError(`"${src}": ends too soon.`);
    if (t.t === 'num') {
      i++;
      const u = peek()?.t === 'id' ? unitAfter() : null;
      if (u) return { value: t.v * u.value, dims: u.dims };
      const q = { value: t.v, dims: NONE };
      bare.add(q);
      return q;
    }
    if (t.t === 'id') {
      i++;
      if (isOp('(') && FUNCS[t.v]) {
        i++;
        const args = [sum()];
        while (isOp(',')) { i++; args.push(sum()); }
        expect(')');
        return FUNCS[t.v](args);
      }
      if (t.v === 'pi') return { value: Math.PI, dims: NONE };
      if (t.v === 'g') return { value: 9.80665, dims: [1, 0, -2] };
      const known = scope(t.v);
      if (known !== undefined) return asQ(known);
      const u = unitOf(t.v);
      if (u) return u;
      throw new FormulaError(`"${src}": nothing is called "${t.v}".`);
    }
    if (t.v === '(') { i++; const v = sum(); expect(')'); return v; }
    throw new FormulaError(`"${src}": unexpected "${t.v}".`);
  };
  const power = (): Quantity => {
    const b = atom();
    if (!isOp('^')) return b;
    i++;
    const e = unary();
    if (!sameDims(e.dims, NONE)) throw new FormulaError(`"${src}": a power must be a plain number.`);
    return { value: b.value ** e.value, dims: times(b.dims, e.value) };
  };
  const unary = (): Quantity => {
    if (isOp('-')) { i++; const v = unary(); const q = { value: -v.value, dims: v.dims }; if (bare.has(v)) bare.add(q); return q; }
    if (isOp('+')) { i++; return unary(); }
    return power();
  };
  const product = (): Quantity => {
    let v = unary();
    while (isOp('*') || isOp('/')) {
      const op = toks[i++] as { v: string };
      const r = unary();
      const was = bare.has(v) && bare.has(r);
      v = op.v === '*' ? { value: v.value * r.value, dims: add(v.dims, r.dims) } : { value: v.value / r.value, dims: add(v.dims, r.dims, -1) };
      if (was) bare.add(v);
    }
    return v;
  };
  const sum = (): Quantity => {
    let v = product();
    while (isOp('+') || isOp('-')) {
      const op = toks[i++] as { v: string };
      let r = product();
      if (!sameDims(v.dims, r.dims)) {
        if (bare.has(r)) r = { value: r.value * unitScale(v.dims), dims: v.dims };
        else if (bare.has(v)) v = { value: v.value * unitScale(r.dims), dims: r.dims };
        else throw new FormulaError(`"${src}": cannot add ${describe(r.dims)} to ${describe(v.dims)}.`);
      }
      const both = bare.has(v) && bare.has(r);
      v = { value: op.v === '+' ? v.value + r.value : v.value - r.value, dims: v.dims };
      if (both) bare.add(v);
    }
    return v;
  };
  const out = sum();
  if (i < toks.length) throw new FormulaError(`"${src}": did not expect "${(toks[i] as { v: unknown }).v}".`);
  if (plainIs && bare.has(out) && sameDims(out.dims, NONE)) return { value: out.value * plainIs.value, dims: plainIs.dims };
  return out;
}

/** A plain number next to a quantity of these dimensions is in the unit that quantity is usually written in. */
function unitScale(d: Dims): number {
  const k = kindOf(d);
  return k ? unitOf(k.unit)!.value : 1;
}

export const describe = (d: Dims) => kindOf(d)?.name ?? `m^${d[0]}·kg^${d[1]}·s^${d[2]}`;

export const MM: Quantity = { value: 1e-3, dims: L };
export const DEG: Quantity = { value: Math.PI / 180, dims: NONE };
export const SECOND: Quantity = { value: 1, dims: T };

/** A quantity given as a number in `unit`, or as text with its own unit, in `unit`'s numbers; it must be the right kind. */
export function amount(v: unknown, unit: string, what: string, scope?: Scope): number {
  const u = unitOf(unit)!;
  if (typeof v !== 'number' && typeof v !== 'string') throw new FormulaError(`${what} must be a number in ${unit} or a quantity such as "${unit === 'mm' ? '12 mm' : `1 ${unit}`}".`);
  if (typeof v === 'string' && !v.trim()) throw new FormulaError(`${what} is empty.`);
  const q = evaluate(v, scope, u);
  if (!Number.isFinite(q.value)) throw new FormulaError(`${what} is not a number.`);
  if (!sameDims(q.dims, u.dims)) throw new FormulaError(`${what} must be ${describe(u.dims)} (${unit}), not ${describe(q.dims)}.`);
  return q.value / u.value;
}

const tidy = (n: number) => {
  if (!Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  const s = a >= 100 ? n.toFixed(0) : a >= 10 ? n.toFixed(1) : a >= 1 ? n.toFixed(2) : Number(n.toPrecision(3)).toString();
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
};

/**
 * A quantity shown the way a tab asks: "as power (W)", "in rpm", or by itself in the unit its kind is usually given in.
 * Says so when it is the wrong kind ("arms is a force, not a power").
 */
export function show(q: Quantity, how?: string): string {
  let unit: string | undefined;
  let kind: string | undefined;
  if (!how && q.angle) how = 'as angle (deg)';
  if (how) {
    const as = /^\s*(?:as\s+)?([a-z ]+?)?\s*(?:\(([^)]+)\))?\s*$/i.exec(how);
    const inUnit = /^\s*in\s+(.+)$/i.exec(how);
    if (inUnit) unit = inUnit[1].trim();
    else if (as) { kind = as[1]?.trim(); unit = as[2]?.trim(); }
  }
  // A plain number (a ratio, a count of turns) is shown as one unless an angle is asked for.
  if (!unit && !kind && sameDims(q.dims, NONE)) return tidy(q.value);
  if (!unit) unit = (kind ? KINDS.find((k) => k.name === kind) : kindOf(q.dims))?.unit;
  if (!unit) return `${tidy(q.value)} ${describe(q.dims)}`;
  const u = unit === 'kg' && kind === 'force' ? unitOf('force(kg)')! : unitOf(unit);
  if (!u) throw new FormulaError(`"${unit}" is not a unit.`);
  if (!sameDims(u.dims, q.dims)) throw new FormulaError(`that is ${describe(q.dims)}, not ${kind ?? describe(u.dims)}.`);
  return `${tidy(q.value / u.value)} ${unit}`;
}

export { tidy as figure };
