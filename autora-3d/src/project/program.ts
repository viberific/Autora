/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import '../calc/functions';
import { DesignError, said } from './fault';
import { compiled, namesIn, parse, workOut, type Node } from './formula';
import { FormulaError, amount, sameDims, type Quantity, type Scope } from './quantity';
import { describe, type Dims } from './units';

/**
 * What a board does over and over: a list of lines, each a name and a formula of what it senses, what it is told, and what it
 * keeps from one time to the next. Written in the same language as every other formula of a design, units and all, so that it can
 * be checked, tried with the machine and written out for the real board from one and the same text (project/sketch.ts).
 */
export interface ProgramSpec { every?: string | number; keeps?: Record<string, string | number>; does: string[] | Record<string, string> }
export interface Line { name: string; node: Node; src: string }

const kind = (d: Dims) => (sameDims(d, [0, 0, 0]) ? 'a plain number or an angle' : describe(d));

export class Program {
  /** Seconds from one go to the next. */
  readonly every: number;
  readonly lines: Line[] = [];
  /** What is kept, as it starts. */
  readonly keeps = new Map<string, Quantity>();
  /** Every figure of the design it mentions, in SI units. */
  readonly figures = new Map<string, number>();
  readonly uses = new Set<string>();
  readonly writes = new Set<string>();
  readonly dims = new Map<string, Dims>();
  readonly slots = new Map<string, number>();
  readonly x: Float64Array;
  private readonly run: { to: number; f: (x: ArrayLike<number>) => number }[] = [];

  constructor(spec: ProgramSpec, readonly reads: Map<string, Dims>, readonly outputs: Map<string, Dims>, scope: Scope) {
    const where = (what: string) => `electronics.json: program ${what}`;
    const tell = (e: unknown, what: string): never => { throw e instanceof FormulaError ? new DesignError(`${where(what)}: ${e.message}`) : e; };
    if (!spec || typeof spec !== 'object') throw new DesignError(`${where('')}is { every, keeps, does: ["name = formula", ...] }.`);
    try { this.every = amount(spec.every ?? '10 ms', 's', 'every', scope); } catch (e) { this.every = 0.01; tell(e, 'every'); }
    if (!(this.every >= 0.0005 && this.every <= 60)) throw new DesignError(`${where('every')} is from 0.5 ms to a minute.`);
    const place = (n: string, d: Dims) => { if (!this.slots.has(n)) { this.slots.set(n, this.slots.size); this.dims.set(n, d); } return this.slots.get(n)!; };
    place('time', [0, 0, 1]);
    place('dt', [0, 0, 1]);
    for (const [n, d] of reads) place(n, d);
    for (const [n, v] of Object.entries(spec.keeps ?? {})) {
      if (this.reads.has(n)) throw new DesignError(`${where('keeps')}: "${n}" is already a sensor or a control.`);
      try { const q = typeof v === 'number' ? { value: v, dims: [0, 0, 0] as Dims } : workOut(parse(v, (x) => scope(x) !== undefined), scope, v); this.keeps.set(n, { value: q.value, dims: q.dims }); place(n, q.dims); } catch (e) { tell(e, `keeps ${n}`); }
    }
    const does = Array.isArray(spec.does) ? spec.does : spec.does && typeof spec.does === 'object' ? Object.entries(spec.does).map(([k, v]) => `${k} = ${v}`) : null;
    if (!does) throw new DesignError(`${where('does')} is a list of lines, "name = formula".`);
    const set = new Set<string>();
    for (const [i, raw] of does.entries()) {
      const what = `line ${i + 1}`;
      if (typeof raw !== 'string') throw new DesignError(`${where(what)} is text, "name = formula", not ${said(raw)}.`);
      const text = raw.replace(/;\s*$/, '').replace(/\s*(\/\/|#).*$/, '').trim();
      if (!text) continue;
      const m = /^([A-Za-z_]\w*)\s*([+\-*/]?)=(?!=)\s*(.+)$/.exec(text);
      if (!m) throw new DesignError(`${where(what)}: ${said(raw)} is not "name = formula".`, 'To choose, use if(condition, this, otherwise): "motor = if(button > 0.5, 10 A, 0 A)". There are no blocks or loops: every line is worked out each time round, and what is in keeps is there again the next time.');
      const [, name, op, rest] = m;
      if (this.reads.has(name) || name === 'dt' || name === 'time') throw new DesignError(`${where(what)}: "${name}" is ${name === 'dt' || name === 'time' ? 'the clock' : 'a sensor or a control'}: it can be read, not set.`);
      const src = op ? `${name} ${op} (${rest})` : rest;
      const known = (n: string) => {
        if (this.reads.has(n) || this.keeps.has(n) || set.has(n) || n === 'dt' || n === 'time') { this.uses.add(n); return true; }
        // Its own outputs may be read back once they were set: what it was told last.
        if (this.outputs.has(n)) return false;
        const v = scope(n);
        if (v === undefined) return false;
        const q = typeof v === 'number' ? { value: v, dims: [0, 0, 0] as Dims } : v;
        this.figures.set(n, q.value);
        place(n, q.dims);
        return true;
      };
      let node: Node;
      let got: { dims: Dims; bare: boolean };
      try {
        node = parse(src, known);
        got = workOut(node, (n) => ({ value: this.figures.get(n) ?? this.keeps.get(n)?.value ?? 1, dims: this.dims.get(n)! }), src);
      } catch (e) {
        if (e instanceof FormulaError) {
          const lost = /nothing is called "([^"]+)"/.exec(e.message)?.[1];
          throw new DesignError(`${where(what)}: ${e.message}`, lost ? `It can read: ${[...this.reads.keys(), ...this.keeps.keys(), ...set, 'dt', 'time'].join(', ')}, and the design's own params. ${this.outputs.has(lost) ? `"${lost}" is an output: keep what it was told under a name of its own in keeps.` : 'The machine itself it knows only through a sensor; a value it must remember goes in keeps.'}` : undefined);
        }
        throw e;
      }
      const want = this.outputs.get(name) ?? this.keeps.get(name)?.dims ?? (set.has(name) ? this.dims.get(name) : undefined);
      if (want && !sameDims(want, got.dims)) {
        if (!got.bare) throw new DesignError(`${where(what)}: ${name} is ${kind(want)}, and this gives ${kind(got.dims)}.`);
        // A plain number for an output is in the unit it is told in: amps, or mm.
        if (sameDims(want, [1, 0, 0])) node = { op: '*', a: node, b: { op: 'num', v: 1e-3, dims: want } } as Node;
      }
      place(name, want ?? got.dims);
      set.add(name);
      if (this.outputs.has(name) || this.keeps.has(name)) this.writes.add(name);
      this.lines.push({ name, node, src });
    }
    for (const n of this.lines.flatMap((l) => [...namesIn(l.node)])) this.uses.add(n);
    this.x = new Float64Array(this.slots.size);
    this.reset();
    for (const l of this.lines) this.run.push({ to: this.slots.get(l.name)!, f: compiled(l.node, (n) => this.slots.get(n)!) });
  }

  /** As it is when it is switched on. */
  reset() {
    this.x.fill(0);
    for (const [n, v] of this.figures) this.x[this.slots.get(n)!] = v;
    for (const [n, q] of this.keeps) this.x[this.slots.get(n)!] = q.value;
    this.x[this.slots.get('dt')!] = this.every;
  }
  set(name: string, value: number) { const i = this.slots.get(name); if (i !== undefined) this.x[i] = value; }
  get(name: string): number { return this.x[this.slots.get(name)!] ?? 0; }

  /** Once round; false when something in it has no answer (a division by nothing). */
  tick(time: number): boolean {
    this.x[0] = time;
    let well = true;
    for (const l of this.run) { const v = l.f(this.x); if (Number.isFinite(v)) this.x[l.to] = v; else well = false; }
    return well;
  }
}
