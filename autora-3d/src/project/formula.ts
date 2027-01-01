/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ICE, K, NONE, add, describe, kindOf, sameDims, times, unitOf, type Dims, type Quantity } from './units';

/**
 * The formula language: read once into a tree, then worked out as a quantity with its units (`evaluate` in quantity.ts), or
 * turned into a plain function of numbers for what is worked out thousands of times (an equation being solved, a gas's volume
 * at every step of a scene).
 */

export class FormulaError extends Error {}

export type Node =
  | { op: 'num'; v: number; dims: Dims; bare?: boolean }
  | { op: 'name'; name: string }
  | { op: 'fn'; f: string; args: Node[] }
  | { op: '+' | '-' | '*' | '/' | '^' | '<' | '>' | '<=' | '>='; a: Node; b: Node }
  | { op: 'neg'; a: Node };

/** `apart`: an operator with room round it, which is arithmetic: "5 kg * g" is not kilogram-grams. */
type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string; apart?: boolean };

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_µ°%Ω][\w.µΩ]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0].replace(/\.$/, '') }); i += id[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!='].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if (two === '**') { out.push({ t: 'op', v: '^' }); i += 2; continue; }
    if ('+-*/^(),·<>'.includes(c)) { out.push({ t: 'op', v: c === '·' ? '*' : c, ...(c === '*' || /\s/.test(src[i - 1] ?? '') || /\s/.test(src[i + 1] ?? '') ? { apart: true } : {}) }); i++; continue; }
    throw new FormulaError(`"${src}": cannot read "${c}".`);
  }
  return out;
}

const plain = (d: Dims, f: string) => { if (!sameDims(d, NONE)) throw new FormulaError(`${f}() takes a plain number or an angle, not ${describe(d)}.`); };
const alike = (ds: Dims[], f: string): Dims => {
  if (ds.some((d) => !sameDims(d, ds[0]))) throw new FormulaError(`${f}() compares things of one kind, not ${[...new Set(ds.map(describe))].join(' and ')}.`);
  return ds[0];
};
/** A function a formula may call: how many numbers it takes, what it makes of them, and of their dimensions (`takes`: when it takes only certain kinds). */
export interface Func { least: number; most?: number; work: (a: number[]) => number; dims: (d: Dims[]) => Dims; takes?: Dims[] }
const angle = (name: string, f: (x: number) => number): Func => ({ least: 1, work: ([x]) => f(x), dims: ([d]) => (plain(d, name), NONE) });
const keeps = (f: (x: number) => number): Func => ({ least: 1, work: ([x]) => f(x), dims: ([d]) => d });
/** Straight lines between points given as x1, y1, x2, y2…; flat beyond the ends. */
const between = (a: number[]) => {
  const x = a[0];
  const n = (a.length - 1) / 2;
  if (x <= a[1]) return a[2];
  for (let i = 1; i < n; i++) if (x <= a[1 + 2 * i]) { const [x0, y0, x1, y1] = a.slice(2 * i - 1, 2 * i + 3); return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return a[a.length - 1];
};

export const FUNCS: Record<string, Func> = {
  sqrt: { least: 1, work: ([x]) => Math.sqrt(x), dims: ([d]) => times(d, 0.5) },
  cbrt: { least: 1, work: ([x]) => Math.cbrt(x), dims: ([d]) => times(d, 1 / 3) },
  abs: keeps(Math.abs), round: keeps(Math.round), floor: keeps(Math.floor), ceil: keeps(Math.ceil),
  sign: { least: 1, work: ([x]) => Math.sign(x), dims: () => NONE },
  sin: angle('sin', Math.sin), cos: angle('cos', Math.cos), tan: angle('tan', Math.tan),
  asin: angle('asin', Math.asin), acos: angle('acos', Math.acos), atan: angle('atan', Math.atan),
  sinh: angle('sinh', Math.sinh), cosh: angle('cosh', Math.cosh), tanh: angle('tanh', Math.tanh),
  exp: angle('exp', Math.exp), ln: angle('ln', Math.log), log10: angle('log10', Math.log10),
  atan2: { least: 2, work: ([y, x]) => Math.atan2(y, x), dims: (d) => (alike(d, 'atan2'), NONE) },
  hypot: { least: 2, most: 9, work: (a) => Math.hypot(...a), dims: (d) => alike(d, 'hypot') },
  min: { least: 1, most: 50, work: (a) => Math.min(...a), dims: (d) => alike(d, 'min') },
  max: { least: 1, most: 50, work: (a) => Math.max(...a), dims: (d) => alike(d, 'max') },
  clamp: { least: 3, work: ([x, lo, hi]) => Math.max(lo, Math.min(hi, x)), dims: (d) => alike(d, 'clamp') },
  mod: { least: 2, work: ([a, b]) => a - b * Math.floor(a / b), dims: (d) => alike(d, 'mod') },
  if: { least: 3, work: ([c, a, b]) => (c > 0 ? a : b), dims: ([c, a, b]) => (plain(c, 'if'), alike([a, b], 'if')) },
  and: { least: 2, most: 9, work: (a) => (a.every((x) => x > 0) ? 1 : 0), dims: () => NONE },
  or: { least: 2, most: 9, work: (a) => (a.some((x) => x > 0) ? 1 : 0), dims: () => NONE },
  not: { least: 1, work: ([x]) => (x > 0 ? 0 : 1), dims: () => NONE },
  interp: {
    least: 5, most: 201, work: between,
    dims: (d) => {
      if (d.length % 2 === 0) throw new FormulaError('interp(x, x1, y1, x2, y2, ...) takes the value, then pairs.');
      alike(d.filter((_, i) => i === 0 || i % 2 === 1), 'interp');
      return alike(d.filter((_, i) => i > 0 && i % 2 === 0), 'interp');
    },
  },
};
/** Figures of nature a formula may call by name, unless the formula's own names say otherwise. */
const CONSTANTS: Record<string, Quantity> = { pi: { value: Math.PI, dims: NONE }, g: { value: 9.80665, dims: [1, 0, -2] } };

/** More functions (the air at a height, a liquid at a temperature) from a module that knows about such things. */
export const teach = (more: Record<string, Func>) => void Object.assign(FUNCS, more);

/**
 * Reads a formula. `known` says whether a word is a name of the reader's own; a word that is not is a unit, a constant or a
 * mistake. With `strict` a word standing by itself is always a name, and units only ever come after a number.
 */
export function parse(src: string, known: (name: string) => boolean, strict = false): Node {
  const p = new Parser(src, known, strict);
  return p.whole(false);
}
/** The same for a condition: "speed > 3 m/s". */
export function parseCondition(src: string, known: (name: string) => boolean, strict = false): Node {
  const p = new Parser(src, known, strict);
  return p.whole(true);
}

class Parser {
  private toks: Tok[];
  private i = 0;
  constructor(private src: string, private known: (name: string) => boolean, private strict: boolean) { this.toks = tokens(src); }

  whole(condition: boolean): Node {
    const out = condition ? this.compare() : this.sum();
    if (this.i < this.toks.length) this.fail(`did not expect "${this.toks[this.i].v}"`);
    return out;
  }
  private fail(why: string): never { throw new FormulaError(`"${this.src}": ${why}.`); }
  private peek = () => this.toks[this.i] as Tok | undefined;
  private isOp = (v: string) => this.peek()?.t === 'op' && this.peek()!.v === v;
  private expect(v: string) { if (!this.isOp(v)) this.fail(`expected "${v}"`); this.i++; }

  /** The longest run of unit words joined by · / ^ that reads as a unit, straight after a number. */
  private unitAfter(): Quantity | null {
    let best: { q: Quantity; end: number } | null = null;
    let text = '';
    const prev = (j: number, v: string) => { const t = this.toks[j - 1]; return t?.t === 'op' && t.v === v; };
    for (let j = this.i; j < this.toks.length; j++) {
      const t = this.toks[j];
      const before = this.toks[j - 1];
      // A name of the reader's is a name, not a unit, unless it comes straight after the number; so is g after arithmetic.
      if (t.t === 'id' && j > this.i && (this.known(t.v) || (t.v === 'g' && before.t === 'op' && before.apart))) break;
      if (t.t === 'id') text += t.v;
      else if (t.t === 'num' && t.v === 1 && j === this.i) text += '1';
      else if (t.t === 'op' && (t.v === '*' || t.v === '/' || t.v === '^') && j > this.i) text += t.v === '*' ? '·' : t.v;
      else if (t.t === 'num' && (prev(j, '^') || (prev(j, '-') && prev(j - 1, '^')))) text += String(t.v);
      else if (t.t === 'op' && t.v === '-' && prev(j, '^')) text += '-';
      else break;
      const q = (t.t === 'id' || t.t === 'num') && text !== '1' ? unitOf(text) : null;
      if (q) best = { q, end: j + 1 };
    }
    if (!best) return null;
    this.i = best.end;
    return best.q;
  }

  /** A number read as a temperature on a thermometer: "180 °C". Per degree, as in "W/m·°C", it is an ordinary unit. */
  private degrees(v: number): Node | null {
    const [t, next] = [this.peek(), this.toks[this.i + 1]];
    if (t?.t !== 'id' || !['°C', 'degC', '°F', 'degF'].includes(t.v) || (next?.t === 'op' && next.v === '^')) return null;
    this.i++;
    return { op: 'num', v: /F/.test(t.v) ? (v - 32) / 1.8 + ICE : v + ICE, dims: K };
  }

  private atom(): Node {
    const t = this.peek();
    if (!t) return this.fail('ends too soon');
    if (t.t === 'num') {
      this.i++;
      const warm = this.degrees(t.v);
      if (warm) return warm;
      const [next, then] = [this.peek(), this.toks[this.i + 1]];
      const u = next?.t === 'id' || (next?.t === 'num' && next.v === 1 && then?.t === 'op' && then.v === '/') ? this.unitAfter() : null;
      return u ? { op: 'num', v: t.v * u.value, dims: u.dims } : { op: 'num', v: t.v, dims: NONE, bare: true };
    }
    if (t.t === 'id') {
      this.i++;
      if (this.isOp('(') && Object.hasOwn(FUNCS, t.v)) return this.call(t.v);
      if (this.isOp('(')) this.fail(`there is no function "${t.v}"${t.v === 'log' ? ': say ln or log10' : ` (${Object.keys(FUNCS).join(', ')})`}`);
      if (this.known(t.v)) return { op: 'name', name: t.v };
      if (Object.hasOwn(CONSTANTS, t.v)) { const c = CONSTANTS[t.v]; return { op: 'num', v: c.value, dims: c.dims }; }
      if (this.strict && t.v !== '%' && t.v !== '°') return { op: 'name', name: t.v };
      const u = unitOf(t.v);
      return u ? { op: 'num', v: u.value, dims: u.dims } : this.fail(`nothing is called "${t.v}"`);
    }
    if (t.v === '(') { this.i++; const v = this.compare(); this.expect(')'); return v; }
    return this.fail(`unexpected "${t.v}"`);
  }
  private call(f: string): Node {
    this.expect('(');
    const args = [this.compare()];
    while (this.isOp(',')) { this.i++; args.push(this.compare()); }
    this.expect(')');
    const { least, most = least } = FUNCS[f];
    if (args.length < least || args.length > most) this.fail(`${f}() takes ${least === most ? least : `${least} or more`} value${most > 1 ? 's' : ''}`);
    return { op: 'fn', f, args };
  }
  private power(): Node {
    const a = this.atom();
    if (!this.isOp('^')) return a;
    this.i++;
    return { op: '^', a, b: this.unary() };
  }
  private unary(): Node {
    if (this.isOp('-')) {
      this.i++;
      // "-20 °C" is a place on the thermometer, not 20 °C taken away.
      const t = this.peek();
      if (t?.t === 'num') {
        this.i++;
        const warm = this.degrees(-t.v);
        if (warm) return warm;
        this.i--;
      }
      return { op: 'neg', a: this.unary() };
    }
    if (this.isOp('+')) { this.i++; return this.unary(); }
    return this.power();
  }
  private product(): Node {
    let a = this.unary();
    while (this.isOp('*') || this.isOp('/')) a = { op: (this.toks[this.i++] as { v: '*' | '/' }).v, a, b: this.unary() };
    return a;
  }
  private sum(): Node {
    let a = this.product();
    while (this.isOp('+') || this.isOp('-')) a = { op: (this.toks[this.i++] as { v: '+' | '-' }).v, a, b: this.product() };
    return a;
  }
  private compare(): Node {
    const a = this.sum();
    const t = this.peek();
    if (t?.t !== 'op' || !['<', '>', '<=', '>='].includes(t.v)) return a;
    this.i++;
    return { op: t.v as '<', a, b: this.sum() };
  }
}

/** What names in a formula stand for: a quantity, a plain number, or nothing known. */
export type Scope = (name: string) => Quantity | number | undefined;

/** A plain number next to a quantity of these dimensions is in the unit that quantity is usually written in. */
const unitScale = (d: Dims): number => { const k = kindOf(d); return k ? unitOf(k.unit)!.value : 1; };

/** Works a tree out as a quantity. `bare`: a plain number that has not been given a unit yet, and may take one from what it is added to. */
export function workOut(node: Node, scope: Scope, src: string): { value: number; dims: Dims; bare: boolean } {
  const fail = (why: string): never => { throw new FormulaError(`"${src}": ${why}.`); };
  const run = (n: Node): { value: number; dims: Dims; bare: boolean } => {
    switch (n.op) {
      case 'num': return { value: n.v, dims: n.dims, bare: !!n.bare };
      case 'name': {
        const v = scope(n.name);
        if (v === undefined) return fail(`nothing is called "${n.name}"`);
        return typeof v === 'number' ? { value: v, dims: NONE, bare: false } : { value: v.value, dims: v.dims, bare: false };
      }
      case 'neg': { const a = run(n.a); return { ...a, value: -a.value }; }
      case 'fn': {
        const args = n.args.map(run);
        try {
          return { value: FUNCS[n.f].work(args.map((a) => a.value)), dims: FUNCS[n.f].dims(args.map((a) => a.dims)), bare: false };
        } catch (e) { return fail(e instanceof FormulaError ? e.message.replace(/\.$/, '') : String(e)); }
      }
      case '^': {
        const [a, b] = [run(n.a), run(n.b)];
        if (!sameDims(b.dims, NONE)) return fail('a power must be a plain number');
        return { value: a.value ** b.value, dims: times(a.dims, b.value), bare: false };
      }
      case '*': case '/': {
        const [a, b] = [run(n.a), run(n.b)];
        return { value: n.op === '*' ? a.value * b.value : a.value / b.value, dims: add(a.dims, b.dims, n.op === '*' ? 1 : -1), bare: a.bare && b.bare };
      }
      default: {
        let [a, b] = [run(n.a), run(n.b)];
        if (!sameDims(a.dims, b.dims)) {
          if (b.bare) b = { ...b, value: b.value * unitScale(a.dims), dims: a.dims };
          else if (a.bare) a = { ...a, value: a.value * unitScale(b.dims), dims: b.dims };
          else return fail(n.op === '+' || n.op === '-' ? `cannot add ${describe(b.dims)} to ${describe(a.dims)}` : `cannot compare ${describe(a.dims)} with ${describe(b.dims)}`);
        }
        if (n.op === '+' || n.op === '-') return { value: n.op === '+' ? a.value + b.value : a.value - b.value, dims: a.dims, bare: a.bare && b.bare };
        return { value: Number(n.op === '<' ? a.value < b.value : n.op === '>' ? a.value > b.value : n.op === '<=' ? a.value <= b.value : a.value >= b.value), dims: NONE, bare: false };
      }
    }
  };
  return run(node);
}

/** A tree as a plain function of SI numbers, each name read from its place in one array. Its units are for the caller to have checked. */
export function compiled(node: Node, place: (name: string) => number): (x: ArrayLike<number>) => number {
  switch (node.op) {
    case 'num': { const { v } = node; return () => v; }
    case 'name': { const i = place(node.name); return (x) => x[i]; }
    case 'neg': { const a = compiled(node.a, place); return (x) => -a(x); }
    case 'fn': {
      const { work } = FUNCS[node.f];
      const args = node.args.map((n) => compiled(n, place));
      if (node.f === 'if') { const [c, a, b] = args; return (x) => (c(x) > 0 ? a(x) : b(x)); }
      if (args.length === 1) { const [a] = args; const one = [0]; return (x) => { one[0] = a(x); return work(one); }; }
      return (x) => work(args.map((f) => f(x)));
    }
    default: {
      const [a, b] = [compiled(node.a, place), compiled(node.b, place)];
      switch (node.op) {
        case '+': return (x) => a(x) + b(x);
        case '-': return (x) => a(x) - b(x);
        case '*': return (x) => a(x) * b(x);
        case '/': return (x) => a(x) / b(x);
        case '^': if (node.b.op === 'num' && node.b.v === 2) return (x) => { const v = a(x); return v * v; }; return (x) => a(x) ** b(x);
        case '<': return (x) => Number(a(x) < b(x));
        case '>': return (x) => Number(a(x) > b(x));
        case '<=': return (x) => Number(a(x) <= b(x));
        default: return (x) => Number(a(x) >= b(x));
      }
    }
  }
}

/** The same tree with its names said another way. */
export function renamed(node: Node, to: (name: string) => string): Node {
  if (node.op === 'num') return node;
  if (node.op === 'name') return { op: 'name', name: to(node.name) };
  if (node.op === 'fn') return { ...node, args: node.args.map((a) => renamed(a, to)) };
  return 'b' in node ? { ...node, a: renamed(node.a, to), b: renamed(node.b, to) } : { ...node, a: renamed(node.a, to) };
}

/** Every name a tree reads, each once. */
export function namesIn(node: Node, into = new Set<string>()): Set<string> {
  if (node.op === 'name') into.add(node.name);
  else if (node.op === 'fn') node.args.forEach((a) => namesIn(a, into));
  else if (node.op !== 'num') { namesIn(node.a, into); if ('b' in node) namesIn(node.b, into); }
  return into;
}

/** A tree written out again, as a person reads it. */
export function written(n: Node, within = 0): string {
  const wrap = (rank: number, s: string) => (rank < within ? `(${s})` : s);
  switch (n.op) {
    case 'num': return n.bare || sameDims(n.dims, NONE) ? String(Number(n.v.toPrecision(6))) : `${Number((n.v / unitScale(n.dims)).toPrecision(6))} ${kindOf(n.dims)?.unit ?? describe(n.dims)}`;
    case 'name': return n.name;
    case 'neg': return wrap(2, `-${written(n.a, 3)}`);
    case 'fn': return `${n.f}(${n.args.map((a) => written(a)).join(', ')})`;
    case '+': case '-': return wrap(1, `${written(n.a, 1)} ${n.op} ${written(n.b, 2)}`);
    case '*': case '/': return wrap(2, `${written(n.a, 2)} ${n.op} ${written(n.b, 3)}`);
    case '^': return wrap(4, `${written(n.a, 5)}^${written(n.b, 5)}`);
    default: return `${written(n.a, 1)} ${n.op} ${written(n.b, 1)}`;
  }
}
