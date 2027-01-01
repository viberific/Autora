/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { solveLinear } from '../calc/solver';
import { gasHeats, liquidAt, FUELS } from './nature';

/**
 * What is shut in a space whose size changes: a gas (an engine's charge, a compressor's air, steam) or a liquid (a ram, a pump),
 * with openings to the outside, a supply or another space. It knows nothing of the shape round it, only its volume from one
 * moment to the next, so it serves a piston, a rotor's flank, a vane, a bellows or a tank alike. One zone, evenly mixed.
 * SI throughout.
 */

export interface Books { work: number; burnt: number; walls: number; carried: number; heat: number; fuel: number; came: number; went: number }
export interface Filling { gas?: string; liquid?: string; pressure: number; temperature: number }

/** What one stream through an opening carries: kg/s out of here (below nothing: in), and the heat in it. */
interface Side { pressure: () => number; temperature: () => number; fresh: () => number; /** The space it is, when it is one. */ of?: Chamber; take?: (kg: number, joules: number, fresh: number) => void }
export interface Opening { area: number; holds: number; way: 'both' | 'in' | 'out'; to: Side; moved: number }

/** kg/s through an opening of a gas, from the greater pressure to the less; no more than the speed of sound lets by. */
export function gasThrough(p1: number, T1: number, p2: number, area: number, k: number, R: number): number {
  if (p1 <= p2 || area <= 0) return 0;
  const r = Math.max(p2 / p1, (2 / (k + 1)) ** (k / (k - 1)));
  return ((area * p1) / Math.sqrt(R * T1)) * Math.sqrt(((2 * k) / (k - 1)) * (r ** (2 / k) - r ** ((k + 1) / k)));
}

export abstract class Chamber {
  readonly books: Books = { work: 0, burnt: 0, walls: 0, carried: 0, heat: 0, fuel: 0, came: 0, went: 0 };
  readonly openings: Opening[] = [];
  peakP = 0;
  leastP = Infinity;
  peakT = 0;
  /** Heat put in from outside (a boiler, a heater), W. */
  heater = 0;
  constructor(readonly name: string, public V: number, public p: number, public T: number, readonly outside: number) {}
  abstract readonly fresh: number;
  abstract step(dt: number, volume: number): void;
  abstract take(kg: number, joules: number, fresh: number): void;
  /** Forgets the peaks, for a look at steady running. */
  settle() { this.peakP = this.peakT = 0; this.leastP = Infinity; }
  protected mark() { this.peakP = Math.max(this.peakP, this.p); this.leastP = Math.min(this.leastP, this.p); this.peakT = Math.max(this.peakT, this.T); }
  /** How much it stiffens as it is squeezed, Pa. */
  abstract readonly stiff: number;
  side = (): Side => ({ of: this, pressure: () => this.p, temperature: () => this.T, fresh: () => this.fresh, take: (kg, joules, fresh) => this.take(kg, joules, fresh) });
}

export interface Burning { fuel: string; /** Air over what the fuel needs, brought in with it; or kg of fuel put in each time. */ mixture?: number; each?: number; /** Share that becomes heat. */ share: number }
/** Heat into the walls: their area for a volume, and how hot they are. */
export interface Walls { area: (volume: number) => number; temperature: number; film?: number }

export class GasChamber extends Chamber {
  private m: number;
  private R: number;
  private warm: [number, number, number, number];
  private u0: number;
  /** Fresh air or charge in it, kg. */
  private freshKg: number;
  private fire: { done: number; heat: number; from: number } | null = null;
  /** What the pressure was when it was last shut, for how much a burn stirs it. */
  private shut = { p: 1e5, V: 1, T: 300 };
  private quick = 0;
  fired = 0;

  constructor(name: string, volume: number, fill: Filling, outside: number, readonly burning: Burning | null, readonly walls: Walls | null) {
    super(name, volume, fill.pressure, fill.temperature, outside);
    const { gas, R } = gasHeats(fill.gas ?? 'air', fill.temperature);
    this.R = R;
    // Heat to warm a kilogram with its room fixed, as a + bT + cT² + dT³.
    this.warm = [gas.warm[0] - 8.314462618, gas.warm[1], gas.warm[2], gas.warm[3]].map((v) => (v * 1000) / gas.M) as GasChamber['warm'];
    this.u0 = 0;
    this.u0 = this.energy(200);
    this.m = (fill.pressure * volume) / (R * fill.temperature);
    this.freshKg = 0;
    this.mark();
  }
  get fresh() { return this.freshKg / this.m; }
  get stiff() { return this.p * (1 + this.R / this.heats(this.T)); }
  get mass() { return this.m; }

  /** J/kg over 200 K, and how quickly it grows. The fits stop at 1800 K; past that it grows as it did there. */
  private energy(T: number): number {
    const [a, b, c, d] = this.warm;
    const t = Math.min(1800, T);
    return a * t + (b * t * t) / 2 + (c * t ** 3) / 3 + (d * t ** 4) / 4 + (T > t ? (T - t) * this.heats(t) : 0) - this.u0;
  }
  private heats(T: number): number { const t = Math.min(1800, Math.max(150, T)); const [a, b, c, d] = this.warm; return a + b * t + c * t * t + d * t ** 3; }
  private hotAt(u: number, near: number): number {
    let T = near;
    for (let i = 0; i < 4; i++) { const by = (this.energy(T) - u) / this.heats(T); T = Math.max(30, T - by); if (Math.abs(by) < 0.01) break; }
    return T;
  }

  /** Sets light to it: false when there is not enough to burn. */
  light(turned: number): boolean {
    const b = this.burning;
    if (!b || this.fire) return false;
    const [heat, needs] = FUELS[b.fuel];
    const over = needs * (b.mixture ?? 1);
    const air = b.each !== undefined ? this.freshKg : (this.freshKg * over) / (over + 1);
    const fuel = b.each ?? this.freshKg - air;
    this.books.fuel += fuel;
    if (!(fuel > 0) || (b.mixture ?? 1) > 1.7 || this.freshKg < 0.3 * this.m) return false;
    this.fire = { done: 0, heat: Math.min(fuel, air / needs) * heat * b.share, from: turned };
    this.freshKg = 0;
    this.fired++;
    return true;
  }
  /** How far through the burn it is, from nothing to one; it makes its heat along Wiebe's curve. */
  burn(through: number): number {
    if (!this.fire) return 0;
    const done = through >= 1 ? 1 : 1 - Math.exp(-5 * Math.max(0, through) ** 3);
    const heat = (done - this.fire.done) * this.fire.heat;
    this.fire.done = done;
    if (through >= 1) this.fire = null;
    return heat;
  }
  get lit() { return this.fire !== null; }
  get litFrom() { return this.fire?.from ?? 0; }
  through = 0;

  take(kg: number, joules: number, fresh: number) {
    const u = this.m * this.energy(this.T) + joules;
    this.m = Math.max(1e-12, this.m + kg);
    this.freshKg = Math.max(0, Math.min(this.m, this.freshKg + fresh));
    this.T = this.hotAt(u / this.m, this.T);
    this.p = (this.m * this.R * this.T) / this.V;
  }

  step(dt: number, volume: number) {
    const { R } = this;
    const N = 8;
    const [h, dV] = [dt / N, (volume - this.V) / N];
    const open = this.openings.some((o) => o.area > 0);
    this.quick += (Math.abs(volume - this.V) / dt - this.quick) * Math.min(1, dt / 0.02);
    const heatOfBurn = this.burn(this.through) / N;
    this.books.burnt += heatOfBurn * N;
    for (let i = 0; i < N; i++) {
      const k = 1 + R / this.heats(this.T);
      let [kg, joules, fresh] = [0, 0, 0];
      const flow = this.energy(this.T) + R * this.T;
      for (const o of this.openings) {
        const [p2, T2] = [o.to.pressure(), o.to.temperature()];
        const out = o.way === 'in' ? 0 : o.holds * gasThrough(this.p, this.T, p2, o.area, k, R) * h;
        const into = o.way === 'out' ? 0 : o.holds * gasThrough(p2, T2, this.p, o.area, k, R) * h;
        // No more than half of what evens it out in one go, or a small space would swing about.
        const even = (Math.abs(this.p - p2) * this.V) / (2 * k * R * Math.max(this.T, T2));
        const by = Math.sign(into - out) * Math.min(Math.abs(into - out), even);
        if (!by) continue;
        const carries = by * (by > 0 ? this.energy(T2) + R * T2 : flow);
        const f = by * (by > 0 ? o.to.fresh() : this.fresh);
        kg += by; joules += carries; fresh += f;
        o.moved += by;
        o.to.take?.(-by, -carries, -f);
        if (by > 0) this.books.came += by; else this.books.went -= by;
      }
      if (open) this.shut = { p: this.p, V: this.V, T: this.T };
      let wall = 0;
      if (this.walls) {
        const area = this.walls.area(this.V);
        const size = Math.cbrt(this.V) * 1.2;
        // Woschni's: stirred by how fast it is squeezed, and by the burn.
        const cold = this.shut.p * (this.shut.V / this.V) ** 1.32;
        const stir = 4.5 * (this.quick / Math.max(1e-9, area / 3)) + (this.fire ? 3.24e-3 * ((this.shut.V * this.shut.T) / (this.shut.p * this.shut.V)) * Math.max(0, this.p - cold) : 0);
        const film = this.walls.film ?? 3.26 * size ** -0.2 * (this.p / 1000) ** 0.8 * this.T ** -0.55 * Math.max(0.5, stir) ** 0.8;
        wall = Math.sign(this.T - this.walls.temperature) * Math.min(Math.abs(film * area * (this.T - this.walls.temperature) * h), 0.3 * this.m * this.heats(this.T) * Math.abs(this.T - this.walls.temperature));
      }
      const work = this.p * dV;
      const u = this.m * this.energy(this.T) + heatOfBurn + this.heater * h - wall - work + joules;
      this.m = Math.max(1e-12, this.m + kg);
      this.freshKg = Math.max(0, Math.min(this.m, this.freshKg + fresh));
      this.V += dV;
      this.T = this.hotAt(u / this.m, this.T);
      this.p = (this.m * R * this.T) / this.V;
      this.books.work += work - this.outside * dV;
      this.books.walls += wall;
      this.books.heat += this.heater * h;
      this.books.carried += joules;
      this.mark();
    }
  }
}

/** A liquid, a little springy (its own, and the air and hoses in it), that boils away sooner than it pulls. */
export class LiquidChamber extends Chamber {
  private m: number;
  private rho: number;
  private vapour: number;
  /** How stiff it is, Pa. */
  readonly stiff: number;
  readonly fresh = 0;
  constructor(name: string, volume: number, fill: Filling, outside: number) {
    super(name, volume, fill.pressure, fill.temperature, outside);
    const l = liquidAt(fill.liquid!, fill.temperature, fill.pressure);
    this.rho = l.density.value;
    this.vapour = l.vapour?.value ?? 500;
    this.stiff = 0.65 * l.stiff.value;
    this.m = this.holds(fill.pressure, volume)[0];
    this.mark();
  }
  /** What it holds at a pressure, kg, and how much more for each pascal. Under its vapour's pressure it is part steam. */
  private holds(p: number, V: number): [number, number] {
    const full = this.rho * V;
    if (p >= this.vapour) return [full * (1 + (p - this.outside) / this.stiff), full / this.stiff];
    const at = (full * (1 + (this.vapour - this.outside) / this.stiff)) / this.vapour;
    return [at * p, at];
  }
  /** kg/s in through an opening for a drop in pressure to here, and how that grows with the drop. It eases off smoothly near nothing. */
  private through(o: Opening, drop: number): [number, number] {
    if (o.area <= 0 || (drop > 0 && o.way === 'out') || (drop < 0 && o.way === 'in')) return [0, 0];
    const [C, soft] = [o.holds * o.area * Math.sqrt(2 * this.rho), Math.abs(drop) + 50];
    return [(C * drop) / Math.sqrt(soft), (C * (0.5 * Math.abs(drop) + 50)) / soft ** 1.5];
  }

  /**
   * Every liquid at once, since a push on one is felt in all it runs into: the pressures at which what flows, what is held and the
   * room there is all agree at the end of the step (Newton's method from where they were).
   */
  static together(all: { c: LiquidChamber; volume: number }[], dt: number) {
    const n = all.length;
    const at = new Map<Chamber, number>(all.map(({ c }, i) => [c, i]));
    const p = all.map(({ c }) => c.p);
    const links = all.flatMap(({ c }, i) => c.openings.map((o) => ({ c, i, o, j: o.to.of ? (at.get(o.to.of) ?? -1) : -1 })));
    const off = (q: number[], J: number[][] | null): number[] => {
      const f = all.map(({ c, volume }, i) => { const [kg, more] = c.holds(q[i], volume); if (J) J[i][i] -= more; return c.m - kg; });
      for (const { c, i, o, j } of links) {
        const [flow, more] = c.through(o, (j < 0 ? o.to.pressure() : q[j]) - q[i]);
        f[i] += flow * dt;
        if (J) J[i][i] -= more * dt;
        if (j < 0) continue;
        f[j] -= flow * dt;
        if (J) { J[i][j] += more * dt; J[j][j] -= more * dt; J[j][i] += more * dt; }
      }
      return f;
    };
    const size = (f: number[]) => Math.max(...f.map((v, i) => Math.abs(v) / (all[i].c.rho * all[i].volume)));
    for (let it = 0; it < 40; it++) {
      const J = all.map(() => new Array<number>(n).fill(0));
      const f = off(p, J);
      const was = size(f);
      if (was < 1e-12) break;
      const by = solveLinear(J, f);
      if (!by) break;
      for (let k = 1; k > 1e-3; k /= 2) { const q = p.map((v, i) => Math.max(0, v - k * by[i])); if (size(off(q, null)) < was || k < 2e-3) { q.forEach((v, i) => (p[i] = v)); break; } }
    }
    for (const { c, i, o, j } of links) {
      const kg = c.through(o, (j < 0 ? o.to.pressure() : p[j]) - p[i])[0] * dt;
      if (!kg) continue;
      o.moved += kg;
      for (const [x, by] of [[i, kg], [j, -kg]]) if (x >= 0) { const { c: it } = all[x]; it.m += by; if (by > 0) it.books.came += by; else it.books.went -= by; }
    }
    all.forEach(({ c, volume }, i) => { c.p = p[i]; c.books.work += (p[i] - c.outside) * (volume - c.V); c.V = volume; c.mark(); });
  }
  take(kg: number) { this.m += kg; }
  step(dt: number, volume: number) { LiquidChamber.together([{ c: this, volume }], dt); }
}

/** Something outside with a pressure of its own: the air round it, a supply, a tank too big to notice. */
export const supply = (pressure: () => number, temperature: number, fresh: boolean): Side => ({ pressure, temperature: () => temperature, fresh: () => Number(fresh) });

