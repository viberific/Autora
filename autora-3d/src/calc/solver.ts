/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FUNCS, FormulaError, compiled, namesIn, parse, written, type Node } from '../project/formula';
import { NONE, add, describe, sameDims, times, type Dims } from '../project/units';

/**
 * Equations solved for whatever is not known. Any equation serves any way round: pressure from a wall, or the wall from the
 * pressure. What depends on what is worked out first (which equation gives which name, which must be solved together), then each
 * piece is turned round exactly where that can be done, and searched for where it cannot. The order is kept, so the same sheet
 * worked out again with other figures (a table, a step in time, a search for the best) is only arithmetic.
 */

export interface Equation { src: string; left: Node; right: Node; names: Set<string>; from: string }
export class SolveError extends Error {}

const num = (v: number, dims: Dims = NONE): Node => ({ op: 'num', v, dims });
const bin = (op: '+' | '-' | '*' | '/' | '^', a: Node, b: Node): Node => ({ op, a, b });
const fn = (f: string, ...args: Node[]): Node => ({ op: 'fn', f, args });

/** "a = b", its names read off. `known` says which words are names already; the rest are too, unless they follow a number. */
export function equation(src: string, from: string, known: (n: string) => boolean): Equation {
  const sides = src.split(/(?<![<>=!])=(?!=)/);
  if (sides.length !== 2) throw new FormulaError(`"${src}" is not an equation: write one side = the other.`);
  const [left, right] = sides.map((s) => parse(s, known, true));
  return { src: src.trim(), left, right, names: namesIn(right, namesIn(left)), from };
}

const count = (n: Node, x: string): number => (n.op === 'name' ? Number(n.name === x) : n.op === 'num' ? 0 : n.op === 'fn' ? n.args.reduce((s, a) => s + count(a, x), 0) : count(n.a, x) + ('b' in n ? count(n.b, x) : 0));

/** The equation turned round to say what `x` is, or null when that cannot be done exactly. `twice`: another answer is as good. */
export function turnRound(e: Pick<Equation, 'left' | 'right'>, x: string): { is: Node; twice: string | null } | null {
  const [l, r] = [count(e.left, x), count(e.right, x)];
  if (l + r !== 1) return null;
  let [n, other] = l ? [e.left, e.right] : [e.right, e.left];
  let twice: string | null = null;
  while (n.op !== 'name') {
    if (n.op === 'num') return null;
    if (n.op === 'neg') { other = { op: 'neg', a: other }; n = n.a; continue; }
    if (n.op === 'fn') {
      const back: Record<string, (o: Node) => Node> = { sqrt: (o) => bin('^', o, num(2)), cbrt: (o) => bin('^', o, num(3)), exp: (o) => fn('ln', o), ln: (o) => fn('exp', o), log10: (o) => bin('^', num(10), o), sin: (o) => fn('asin', o), cos: (o) => fn('acos', o), tan: (o) => fn('atan', o), asin: (o) => fn('sin', o), acos: (o) => fn('cos', o), atan: (o) => fn('tan', o) };
      if (!Object.hasOwn(back, n.f)) return null;
      if (n.f === 'sin') twice = '180° less it';
      if (n.f === 'cos') twice = 'the same the other way';
      other = back[n.f](other);
      n = n.args[0];
      continue;
    }
    const inA: boolean = count(n.a, x) === 1;
    const [a, b]: [Node, Node] = [n.a, n.b];
    switch (n.op) {
      case '+': other = bin('-', other, inA ? b : a); break;
      case '-': other = inA ? bin('+', other, b) : bin('-', a, other); break;
      case '*': other = bin('/', other, inA ? b : a); break;
      case '/': other = inA ? bin('*', other, b) : bin('/', a, other); break;
      case '^':
        if (inA) {
          if (b.op === 'num' && b.v % 2 === 0) twice = 'the same below nothing';
          other = bin('^', other, b.op === 'num' ? num(1 / b.v) : bin('/', num(1), b));
        } else other = bin('/', fn('ln', other), fn('ln', a));
        break;
      default: return null;
    }
    n = inA ? a : b;
  }
  return { is: other, twice };
}

// ------------------------------------------------------------------------------------------- dimensions --

/** Powers of the five units, some of them those of names not yet known. */
interface Form { c: number[]; v: Map<string, number> }
const five = (d: Dims) => [0, 1, 2, 3, 4].map((i) => d[i] ?? 0);
const dimsOf = (c: number[]) => c as unknown as Dims;

/**
 * What kind of thing each name is, from the equations it stands in, and whether every equation balances: a length never equals a
 * force. `known` holds the names whose kind is settled; the rest are found where the equations settle them.
 */
export function kinds(equations: Equation[], known: Map<string, Dims>): Map<string, Dims> {
  const rows: Form[] = [];
  const mix = (a: Form, b: Form, k: number): Form => {
    const v = new Map(a.v);
    for (const [n, x] of b.v) { const s = (v.get(n) ?? 0) + k * x; if (Math.abs(s) < 1e-9) v.delete(n); else v.set(n, s); }
    return { c: a.c.map((x, i) => x + k * b.c[i]), v };
  };
  const scale = (a: Form, k: number): Form => ({ c: a.c.map((x) => x * k), v: new Map([...a.v].map(([n, x]) => [n, x * k])) });
  let src = '';
  const settle = (f: Form, why: () => string) => {
    let form = f;
    for (const r of rows) { const [lead, k] = r.v.entries().next().value!; const x = form.v.get(lead); if (x) form = mix(form, r, -x / k); }
    if (!form.v.size) {
      if (form.c.some((x) => Math.abs(x) > 1e-6)) throw new SolveError(`"${src}" does not balance: ${why()}.`);
      return;
    }
    rows.push(form);
  };
  const none: Form = { c: [0, 0, 0, 0, 0], v: new Map() };
  const say = (f: Form) => (f.v.size ? 'something else' : describe(dimsOf(f.c)));
  const isNought = (n: Node) => n.op === 'num' && n.v === 0;
  const same = (a: Form, b: Form) => settle(mix(a, b, -1), () => `one part is ${say(a)}, the other ${say(b)}`);
  const plain = (a: Form, what: string) => settle(a, () => `${what} must be a plain number, not ${say(a)}`);
  const run = (n: Node): Form => {
    switch (n.op) {
      case 'num': return { c: five(n.dims), v: new Map() };
      case 'name': { const d = known.get(n.name); return d ? { c: five(d), v: new Map() } : { c: [0, 0, 0, 0, 0], v: new Map([[n.name, 1]]) }; }
      case 'neg': return run(n.a);
      case '*': case '/': return mix(run(n.a), run(n.b), n.op === '*' ? 1 : -1);
      case '^': {
        const [a, b] = [run(n.a), run(n.b)];
        plain(b, 'a power');
        const names = namesIn(n.b);
        if (!names.size) return scale(a, compiled(n.b, () => 0)([]));
        plain(a, `what is raised to a power that is not a figure (${written(n.a)})`);
        return none;
      }
      case 'fn': {
        const args = n.args.map(run);
        const alike = (list: Form[]) => { list.slice(1).forEach((x, i) => { if (!isNought(n.args[args.indexOf(x)]) && !isNought(n.args[i])) same(list[0], x); }); return list[0]; };
        if (n.f === 'sqrt') return scale(args[0], 0.5);
        if (n.f === 'cbrt') return scale(args[0], 1 / 3);
        if (['abs', 'round', 'floor', 'ceil'].includes(n.f)) return args[0];
        if (['min', 'max', 'hypot', 'clamp', 'mod'].includes(n.f)) return alike(args);
        if (n.f === 'open_between') { alike(args); return none; }
        if (n.f === 'atan2') { alike(args); return none; }
        if (n.f === 'if') { const [, a, b] = args; if (!isNought(n.args[1]) && !isNought(n.args[2])) same(a, b); return isNought(n.args[1]) ? b : a; }
        if (n.f === 'interp') { alike(args.filter((_, i) => i === 0 || i % 2 === 1)); return alike(args.filter((_, i) => i > 0 && i % 2 === 0)); }
        if (['sign', 'and', 'or', 'not'].includes(n.f)) return none;
        // The rest take what they say they take: asked with what is known, else with nothing.
        const f = FUNCS[n.f];
        if (f.takes) { f.takes.forEach((d, i) => settle(mix(args[i], { c: five(d), v: new Map() }, -1), () => `${n.f}() takes ${describe(d)} there, not ${say(args[i])}`)); return { c: five(f.dims(f.takes)), v: new Map() }; }
        args.forEach((a) => plain(a, `what ${n.f}() is given`));
        return none;
      }
      default: {
        const [a, b] = [run(n.a), run(n.b)];
        if (!isNought(n.a) && !isNought(n.b)) same(a, b);
        return n.op === '+' || n.op === '-' ? (isNought(n.a) ? b : a) : none;
      }
    }
  };
  for (const e of equations) {
    src = e.src;
    const [l, r] = [run(e.left), run(e.right)];
    if (!isNought(e.left) && !isNought(e.right)) same(l, r);
  }
  // Back from the last row to the first, each leading name settled when nothing else unknown stands beside it.
  const out = new Map(known);
  for (let pass = 0; pass < 2; pass++) for (const r of [...rows].reverse()) {
    const [lead, k] = r.v.entries().next().value!;
    let c = [...r.c];
    let open = false;
    for (const [n, x] of r.v) if (n !== lead) { const d = out.get(n); if (!d) { open = true; break; } c = c.map((v, i) => v + x * five(d)[i]); }
    if (!open) out.set(lead, dimsOf(c.map((v) => { const p = Math.round((-v / k) * 1e6) / 1e6; return p === 0 ? 0 : p; })));
  }
  return out;
}

// --------------------------------------------------------------------------------------- finding a root --

export interface Range { lo?: number; hi?: number; near?: number }

/** Where `f` is nothing (as a share of what it compares, -1 to 1), over a range or, with none, over every size there is. */
export function roots(f: (x: number) => number, range: Range, dims: Dims): number[] {
  const try1 = (a: number, b: number, fa: number, fb: number): number | null => {
    let [x0, x1, y0, y1] = [a, b, fa, fb];
    for (let i = 0; i < 200; i++) {
      // Regula falsi, halved every other time so that it cannot creep.
      const m = i % 2 ? (x0 + x1) / 2 : x1 - (y1 * (x1 - x0)) / (y1 - y0);
      const y = f(m);
      if (!Number.isFinite(y)) return null;
      if (Math.abs(y) < 1e-13 || Math.abs(x1 - x0) < 1e-13 * Math.max(Math.abs(x0), Math.abs(x1))) return Math.abs(y) < 1e-5 ? m : null;
      if (Math.sign(y) === Math.sign(y0)) [x0, y0] = [m, y]; else [x1, y1] = [m, y];
    }
    const m = (x0 + x1) / 2;
    return Math.abs(f(m)) < 1e-5 ? m : null;
  };
  /** Touching nothing without crossing it: the bottom of a dip. */
  const dip = (a: number, b: number): number | null => {
    let [lo, hi] = [a, b];
    for (let i = 0; i < 90; i++) { const [p, q] = [lo + 0.382 * (hi - lo), lo + 0.618 * (hi - lo)]; if (Math.abs(f(p)) < Math.abs(f(q))) hi = q; else lo = p; }
    const m = (lo + hi) / 2;
    return Math.abs(f(m)) < 1e-9 ? m : null;
  };
  const scan = (xs: number[]): number[] => {
    const out: number[] = [];
    const ys = xs.map(f);
    for (let i = 0; i < xs.length; i++) {
      if (!Number.isFinite(ys[i])) continue;
      if (ys[i] === 0) { out.push(xs[i]); continue; }
      if (i && Number.isFinite(ys[i - 1]) && ys[i - 1] !== 0 && Math.sign(ys[i]) !== Math.sign(ys[i - 1])) { const r = try1(xs[i - 1], xs[i], ys[i - 1], ys[i]); if (r !== null) out.push(r); }
      else if (i > 1 && Math.abs(ys[i - 1]) < 0.01 && Math.abs(ys[i - 1]) < Math.abs(ys[i]) && Math.abs(ys[i - 1]) < Math.abs(ys[i - 2])) { const r = dip(xs[i - 2], xs[i]); if (r !== null) out.push(r); }
    }
    return out.filter((x, i) => out.findIndex((y) => Math.abs(x - y) <= 1e-7 * Math.max(Math.abs(x), Math.abs(y), 1e-30)) === i);
  };
  if (range.near !== undefined && Number.isFinite(range.near) && range.near !== 0) {
    const n = range.near;
    for (const w of [0.02, 0.3]) { const found = scan(Array.from({ length: 9 }, (_, i) => n * (1 + w * (i / 4 - 1))).sort((a, b) => a - b)); if (found.length) return [found.sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]]; }
  }
  const steps = (lo: number, hi: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
  const logs = (lo: number, hi: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lo * (hi / lo) ** (i / n));
  const { lo, hi } = range;
  if (lo !== undefined && hi !== undefined) return scan([...new Set([...steps(lo, hi, 300), ...(lo > 0 && hi / lo > 20 ? logs(lo, hi, 300) : [])])].sort((a, b) => a - b));
  const [least, most] = sameDims(dims, [0, 0, 0, 1]) ? [1, 1e5] : sameDims(dims, NONE) ? [1e-7, 1e9] : [1e-12, 1e15];
  const up = scan(logs(Math.max(least, lo ?? least), Math.min(most, hi ?? most), 1000));
  if (up.length || (lo !== undefined && lo >= 0)) return up;
  return [...(Math.abs(f(0)) < 1e-12 ? [0] : []), ...scan(logs(least, most, 1000).map((x) => -x).reverse())];
}

// ----------------------------------------------------------------------------------------------- the order --

type Step = { gives: number[]; from: Equation[]; run: (x: Float64Array, warm: boolean) => string | null };
export interface Sheet {
  /** Every name's place in the array of figures, in SI. */
  place: Map<string, number>;
  steps: Step[];
  /** What the equations settle, and what they leave open. */
  settled: string[];
  open: string[];
  /** Equations that settle nothing more, and so must agree with the rest. */
  spare: Equation[];
  /** Other answers that were as good, by name. */
  others: Map<string, number[]>;
  /**
   * Works it all out, from the figures that are given. Null, or what could not be. `warm`: what the array holds now is a good
   * first guess. With `bad`, it goes on past what could not be, notes why under each name, and leaves no figure there.
   */
  run: (x: Float64Array, warm?: boolean, bad?: Map<string, string>) => string | null;
  /** The same sheet with only the steps these names need. */
  only: (names: Iterable<string>) => Sheet;
}

/** How far apart two sides are, as a share of their size. */
const apart = (a: number, b: number) => (a === b ? 0 : (a - b) / (Math.abs(a) + Math.abs(b)));

/** Works out in which order the equations give what is not known. `ranges`: where a name may lie; `like`: a figure it is probably near. */
export function sheetFor(equations: Equation[], known: Iterable<string>, dims: Map<string, Dims>, ranges: Map<string, Range> = new Map()): Sheet {
  const given = new Set(known);
  const place = new Map<string, number>();
  const at = (n: string) => { let i = place.get(n); if (i === undefined) place.set(n, (i = place.size)); return i; };
  for (const n of given) at(n);
  for (const e of equations) for (const n of e.names) at(n);
  const unknown = [...new Set(equations.flatMap((e) => [...e.names]))].filter((n) => !given.has(n));
  const open = new Map(equations.map((e) => [e, unknown.filter((n) => e.names.has(n))]));
  const others = new Map<string, number[]>();

  // Which equation gives which name: a matching, then what cannot be reached from a name nothing gives.
  const giver = new Map<string, Equation>();
  const gives = new Map<Equation, string>();
  const assign = (e: Equation, seen: Set<string>): boolean => {
    for (const n of open.get(e)!) {
      if (seen.has(n)) continue;
      seen.add(n);
      const was = giver.get(n);
      if (!was || assign(was, seen)) { giver.set(n, e); gives.set(e, n); return true; }
    }
    return false;
  };
  // Those that say one name outright first: they are what a person would use.
  for (const e of [...equations].sort((a, b) => open.get(a)!.length - open.get(b)!.length)) assign(e, new Set());
  const loose = new Set(unknown.filter((n) => !giver.has(n)));
  for (let grew = true; grew;) {
    grew = false;
    for (const e of equations) if (gives.has(e) && !loose.has(gives.get(e)!) && open.get(e)!.some((n) => loose.has(n))) { loose.add(gives.get(e)!); grew = true; }
  }

  // Tarjan's: what must be solved together, each lot after those it needs.
  const [index, low, on, stack] = [new Map<Equation, number>(), new Map<Equation, number>(), new Set<Equation>(), [] as Equation[]];
  const lots: Equation[][] = [];
  const visit = (e: Equation) => {
    index.set(e, index.size); low.set(e, index.get(e)!); stack.push(e); on.add(e);
    for (const n of open.get(e)!) {
      const f = giver.get(n);
      if (!f || f === e || loose.has(n)) continue;
      if (!index.has(f)) { visit(f); low.set(e, Math.min(low.get(e)!, low.get(f)!)); } else if (on.has(f)) low.set(e, Math.min(low.get(e)!, index.get(f)!));
    }
    if (low.get(e) !== index.get(e)) return;
    const lot: Equation[] = [];
    for (let f: Equation | undefined; f !== e;) { f = stack.pop()!; on.delete(f); lot.push(f); }
    lots.push(lot);
  };
  for (const e of equations) if (gives.has(e) && !loose.has(gives.get(e)!) && !index.has(e)) visit(e);

  const residual = (e: Equation) => { const [l, r] = [compiled(e.left, at), compiled(e.right, at)]; return (x: Float64Array) => apart(l(x), r(x)); };
  const why = (names: string[]) => `${names.join(' and ')} could not be found from ${names.length > 1 ? 'these equations together' : 'this equation'}`;
  const rangeOf = (n: string): Range => ranges.get(n) ?? {};
  const inside = (n: string, v: number) => { const { lo, hi } = rangeOf(n); return (lo === undefined || v >= lo - 1e-9 * Math.abs(lo)) && (hi === undefined || v <= hi + 1e-9 * Math.abs(hi)); };

  const steps = lots.map((lot): Step => {
    const names = lot.map((e) => gives.get(e)!);
    const slots = names.map(at);
    if (lot.length === 1) {
      const [e] = lot;
      const [n] = names;
      const turned = turnRound(e, n);
      const search = searching(residual(e), slots[0], rangeOf(n), dims.get(n) ?? NONE, n, others);
      if (!turned) return { gives: slots, from: lot, run: (x, warm) => (search(x, warm) ? null : `${n} could not be found from "${e.src}"`) };
      const is = compiled(turned.is, at);
      return { gives: slots, from: lot, run: (x) => {
        const v = is(x);
        if (turned.twice?.startsWith('180')) others.set(n, [Math.PI - v]);
        x[slots[0]] = v;
        if (Number.isFinite(v) && inside(n, v)) return null;
        if (turned.twice?.startsWith('180') && inside(n, Math.PI - v)) { x[slots[0]] = Math.PI - v; others.set(n, [v]); return null; }
        return `"${e.src}" gives no ${n}${Number.isFinite(v) ? ` where it can be (${v.toPrecision(4)} in SI units)` : ' with these figures'}`;
      } };
    }
    // Several at once: guess one, let the others follow, and look for the guess the last equation agrees with.
    let best: { tear: string; order: { slot: number; is: (x: ArrayLike<number>) => number }[]; last: Equation } | null = null;
    for (const tear of [...names].sort((a, b) => Number(ranges.has(b)) - Number(ranges.has(a)))) {
      const have = new Set([tear]);
      const left = new Set(lot);
      const order: { slot: number; is: (x: ArrayLike<number>) => number }[] = [];
      for (let moved = true; moved;) {
        moved = false;
        for (const e of left) {
          const need = open.get(e)!.filter((n) => names.includes(n) && !have.has(n));
          if (need.length !== 1) continue;
          const t = turnRound(e, need[0]);
          if (!t) continue;
          order.push({ slot: at(need[0]), is: compiled(t.is, at) });
          have.add(need[0]);
          left.delete(e);
          moved = true;
        }
      }
      if (left.size === 1 && have.size === names.length) { best = { tear, order, last: [...left][0] }; break; }
    }
    if (best) {
      const { tear, order, last } = best;
      const end = residual(last);
      const through = (x: Float64Array) => { for (const o of order) x[o.slot] = o.is(x); return end(x); };
      const search = searching(through, at(tear), rangeOf(tear), dims.get(tear) ?? NONE, tear, others, (x) => names.every((n) => inside(n, x[at(n)])));
      return { gives: slots, from: lot, run: (x, warm) => (search(x, warm) ? (through(x), null) : why(names)) };
    }
    const all = lot.map(residual);
    return { gives: slots, from: lot, run: (x, warm) => (together(all, slots, names.map(rangeOf), names.map((n) => dims.get(n) ?? NONE), x, warm) ? null : why(names)) };
  });
  const sheet = (use: Step[]): Sheet => ({
    place, others, steps: use, settled: use.flatMap((s) => s.from.map((e) => gives.get(e)!)), open: [...loose],
    spare: equations.filter((e) => !gives.has(e) && open.get(e)!.every((n) => !loose.has(n))),
    run: (x, warm = false, bad) => {
      for (const s of use) {
        const wrong = s.run(x, warm);
        if (!wrong) continue;
        if (!bad) return wrong;
        for (const e of s.from) bad.set(gives.get(e)!, wrong);
        for (const i of s.gives) x[i] = NaN;
      }
      return null;
    },
    only: (names) => {
      const need = new Set(names);
      const keep = new Set<Step>();
      for (const s of [...steps].reverse()) if (s.from.some((e) => need.has(gives.get(e)!))) { keep.add(s); for (const e of s.from) for (const n of e.names) need.add(n); }
      return sheet(steps.filter((s) => keep.has(s)));
    },
  });
  return sheet(steps);
}

/** One name looked for: near where it was, else everywhere it may be. The least above nothing is taken when several do, and the rest are kept to be told. */
function searching(f: (x: Float64Array) => number, slot: number, range: Range, dims: Dims, name: string, others: Map<string, number[]>, fits: (x: Float64Array) => boolean = () => true) {
  return (x: Float64Array, warm: boolean): boolean => {
    const at = (v: number) => { x[slot] = v; return f(x); };
    const found = roots(at, { ...range, ...(warm && x[slot] ? { near: x[slot] } : {}) }, dims).filter((v) => { at(v); return fits(x); });
    if (!found.length) return false;
    const pick = range.near !== undefined ? found.reduce((a, b) => (Math.abs(b - range.near!) < Math.abs(a - range.near!) ? b : a)) : found.find((v) => v > 0) ?? found[0];
    if (!warm) others.set(name, found.filter((v) => v !== pick));
    x[slot] = pick;
    at(pick);
    return true;
  };
}

/** Several names no one of which leads to the rest: Newton's method from many starts, each name in its own size. */
function together(all: ((x: Float64Array) => number)[], slots: number[], ranges: Range[], dims: Dims[], x: Float64Array, warm: boolean): boolean {
  const n = slots.length;
  const typical = dims.map((d) => { const [m, kg, s, k] = [d[0], d[1], d[2], d[3] ?? 0]; return 0.1 ** Math.max(-3, Math.min(4, m)) * 10 ** kg * 0.1 ** Math.max(-3, Math.min(3, s)) * 300 ** k; });
  const keep = slots.map((s) => x[s]);
  for (let start = 0; start < 60; start++) {
    slots.forEach((s, i) => {
      const { lo, hi, near } = ranges[i];
      const spin = ((start * 0.754877666 + i * 0.569840291 + start * i * 0.13) % 1);
      const from = near ?? (lo !== undefined && hi !== undefined ? lo + (hi - lo) * (start ? spin : 0.5) : typical[i]);
      x[s] = warm && !start && keep[i] ? keep[i] : lo !== undefined && hi !== undefined ? from : from * (start ? 10 ** ((spin - 0.5) * 6) : 1);
    });
    let y = all.map((f) => f(x));
    let size = Math.hypot(...y);
    for (let it = 0; it < 60 && Number.isFinite(size) && size > 1e-12; it++) {
      const J = slots.map((s) => { const v = x[s]; const h = 1e-6 * (Math.abs(v) || 1e-6); x[s] = v + h; const d = all.map((f, k) => ((f(x) - y[k]) / h) * (Math.abs(v) || 1e-6)); x[s] = v; return d; });
      const step = solveLinear(all.map((_, r) => J.map((c) => c[r])), y);
      if (!step) break;
      const was = slots.map((s) => x[s]);
      let took = false;
      for (let k = 1; k > 1e-3; k /= 2) {
        slots.forEach((s, i) => { const by = Math.max(-0.9, Math.min(3, -k * step[i])); x[s] = was[i] + by * (Math.abs(was[i]) || 1e-6); });
        const z = all.map((f) => f(x));
        if (Math.hypot(...z) < size) { y = z; size = Math.hypot(...z); took = true; break; }
      }
      if (!took) { slots.forEach((s, i) => (x[s] = was[i])); break; }
    }
    if (size < 1e-8 && slots.every((s, i) => Number.isFinite(x[s]) && (ranges[i].lo === undefined || x[s] >= ranges[i].lo!) && (ranges[i].hi === undefined || x[s] <= ranges[i].hi!))) return true;
  }
  return false;
}

/** A small set of straight equations, by elimination; null when they do not settle it. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!(Math.abs(m[p][c]) > 1e-14)) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}

export { add as addDims, times as timesDims };
