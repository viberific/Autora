/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The gas in one cylinder of a four-stroke petrol engine, a moment at a time: what flows past the valves as far as they are
 * really open, the burn, the work on the piston, the heat into the walls, and whether the last of the charge goes off by
 * itself (knock). One zone, evenly mixed; air whose heat capacity rises with temperature. Orifice flow, Wiebe's burn, Woschni's
 * heat transfer, Douaud and Eyzat's knock delay: the usual textbook model, right to about a tenth for an ordinary engine.
 * SI throughout: metres, kilograms, seconds, pascals, kelvin.
 */

export const R = 287;
export const OUTSIDE = 101_325;
export const C0 = 273.15;
/** Petrol: heat J/kg, air it needs kg/kg, and the share that becomes heat (what splits apart when hot, and hides in gaps, does not). */
export const PETROL = { heat: 44e6, air: 14.7, burns: 0.82 };

const energy = (T: number) => (690 + 0.055 * T) * T;
const enthalpy = (T: number) => energy(T) + R * T;
const warmth = (u: number) => (Math.sqrt(690 * 690 + 0.22 * Math.max(0, u)) - 690) / 0.11;
const { PI } = Math;

/** kg/s through an opening of `area`, from p1, T1 to p2; choked when the drop is big enough. */
export function flow(p1: number, T1: number, p2: number, area: number): number {
  if (p1 <= p2 || area <= 0) return 0;
  const k = 1.35;
  const r = Math.max(p2 / p1, (2 / (k + 1)) ** (k / (k - 1)));
  return ((0.65 * area * p1) / Math.sqrt(R * T1)) * Math.sqrt(((2 * k) / (k - 1)) * (r ** (2 / k) - r ** ((k + 1) / k)));
}

export interface CylinderSpec {
  bore: number;
  /** Volume left with the piston at the top, m³, and what it sweeps. */
  clearance: number;
  swept: number;
  /** Valve heads' seats across, m. */
  intake: number;
  exhaust: number;
  /** What it breathes from: Pa (under one bar: the throttle is partly shut) and K. */
  manifold: number;
  inletK: number;
  wallK: number;
  /** Degrees of crank: the spark before top, and how long the burn takes. */
  spark: number;
  burn: number;
  /** Air over what the fuel needs (1: just enough). */
  lambda: number;
  octane: number;
}

export interface Books { work: number; fuel: number; walls: number; exhaust: number; fuelKg: number; airKg: number }

export class Cylinder {
  p = OUTSIDE;
  T = 400;
  V: number;
  private m: number;
  /** Fresh charge in it, kg, and what the burn is doing. */
  private fresh = 0;
  private burning: { from: number; done: number; heat: number; delay: number } | null = null;
  private armed = false;
  private shut = { p: OUTSIDE, V: 1, T: 400 };
  fired = 0;
  peakP = 0;
  peakT = 0;
  /** Over 1: the end of the charge would go off by itself. */
  knock = 0;
  /** Joules since the start. */
  readonly books: Books = { work: 0, fuel: 0, walls: 0, exhaust: 0, fuelKg: 0, airKg: 0 };

  constructor(readonly spec: CylinderSpec, volume: number) {
    this.V = volume;
    this.m = (this.p * volume) / (R * this.T);
  }

  /** Forgets the peaks, for a look at steady running. */
  settle() {
    this.peakP = this.peakT = this.knock = 0;
  }

  /**
   * A step of `dt` to a new volume, with the valves `inLift` and `outLift` open (m). `angle`: degrees of crank past the top
   * where it fires, 0 to 720; `turned`: degrees all told, always rising; `rate`: degrees a second; `piston`: its mean speed, m/s.
   */
  step(dt: number, volume: number, angle: number, turned: number, rate: number, inLift: number, outLift: number, piston: number, lit = true) {
    const s = this.spec;
    const area = (PI / 4) * s.bore ** 2;
    const opening = (lift: number, d: number) => Math.min(PI * d * Math.max(0, lift - 2e-5), (PI / 4) * d * d * 0.9);
    const [ai, ae] = [opening(inLift, s.intake), opening(outLift, s.exhaust)];
    const N = 8;
    const [h, dV] = [dt / N, (volume - this.V) / N];
    const lead = (((angle + s.spark) % 720) + 720) % 720;
    if (lead > 300 && lead < 700) this.armed = true;
    if (lead < 60 && this.armed && lit) {
      this.armed = false;
      const air = (this.fresh * PETROL.air * s.lambda) / (PETROL.air * s.lambda + 1);
      const fuel = this.fresh - air;
      // Too little fuel for the air, or too little fresh charge among the burnt: it does not catch.
      if (fuel > 0 && s.lambda < 1.7 && this.fresh > 0.3 * this.m) {
        this.burning = { from: turned - lead, done: 0, heat: Math.min(fuel, air / PETROL.air) * PETROL.heat * PETROL.burns, delay: 0 };
        this.fired++;
        this.books.fuel += this.burning.heat;
      }
      this.books.fuelKg += fuel;
      this.books.airKg += air;
      this.fresh = 0;
    }
    for (let i = 0; i < N; i++) {
      const mi = flow(s.manifold, s.inletK, this.p, ai);
      const back = flow(this.p, this.T, s.manifold, ai);
      const me = flow(this.p, this.T, OUTSIDE, ae);
      const suck = flow(OUTSIDE, 800, this.p, ae);
      let dQ = 0;
      if (this.burning) {
        const x = Math.max(0, Math.min(1, (turned + rate * h * i - this.burning.from) / s.burn));
        const done = 1 - Math.exp(-5 * x ** 3);
        dQ = (done - this.burning.done) * this.burning.heat;
        this.burning.done = done;
      }
      if (ai + ae > 0) this.shut = { p: this.p, V: this.V, T: this.T };
      // What the pressure would be with no fire, for how much the burn stirs it.
      const cold = this.shut.p * (this.shut.V / this.V) ** 1.32;
      const stir = 2.28 * piston + (this.burning ? 3.24e-3 * ((s.swept * this.shut.T) / (this.shut.p * this.shut.V)) * Math.max(0, this.p - cold) : 0);
      const film = 3.26 * s.bore ** -0.2 * (this.p / 1000) ** 0.8 * this.T ** -0.55 * Math.max(0.5, stir) ** 0.8;
      const wall = film * (2.2 * area + (4 * Math.max(0, this.V - s.clearance)) / s.bore) * (this.T - s.wallK) * h;
      if (this.burning && ai + ae === 0 && this.burning.done < 0.9) {
        // Fuel and air squeezed together warm less than air alone (a ratio of heats of 1.31).
        const end = this.shut.T * (this.p / this.shut.p) ** 0.237;
        this.burning.delay += (h * 1000) / (17.68 * (s.octane / 100) ** 3.402 * (this.p / OUTSIDE) ** -1.7 * Math.exp(3800 / end));
        this.knock = Math.max(this.knock, this.burning.delay);
      }
      if (this.burning && this.burning.done > 0.993) this.burning = null;
      const work = this.p * dV;
      const out = (me + back) * h;
      const u = this.m * energy(this.T) + dQ - wall - work + (mi * enthalpy(s.inletK) + suck * enthalpy(800)) * h - out * enthalpy(this.T);
      const lost = this.fresh * Math.min(1, out / this.m);
      this.fresh += mi * h - lost;
      this.m = Math.max(1e-9, this.m + (mi + suck) * h - out);
      this.V += dV;
      this.T = Math.max(150, warmth(u / this.m));
      this.p = (this.m * R * this.T) / this.V;
      this.books.work += work - OUTSIDE * dV;
      this.books.walls += wall;
      this.books.exhaust += out * enthalpy(this.T) - (mi * enthalpy(s.inletK) + suck * enthalpy(800)) * h;
      this.peakP = Math.max(this.peakP, this.p);
      this.peakT = Math.max(this.peakT, this.T);
    }
  }
}

/** How far open a valve is, 0 to 1, `off` degrees from its peak, shut `half` degrees either side: the smooth 2-6-8 polynomial, gentle over the nose. */
export function liftAt(off: number, half: number): number {
  const x = Math.abs(off) / half;
  return x >= 1 ? 0 : 1 - 2 * x ** 2 + 2 * x ** 6 - x ** 8;
}

/** Its slope and how that bends, per degree and per degree squared (of the same share). */
export function liftSlope(off: number, half: number): [number, number] {
  const x = off / half;
  if (Math.abs(x) >= 1) return [0, 0];
  return [(-4 * x + 12 * x ** 5 - 8 * x ** 7) / half, (-4 + 60 * x ** 4 - 56 * x ** 6) / half ** 2];
}

export interface Running { rpm: number; indicated: number; torque: number; fuelKgH: number; airKgH: number; walls: number; exhaust: number; fuel: number; efficiency: number; meanPressure: number; peakP: number; peakT: number; knock: number; fills: number; fired: boolean }

/** One cylinder run at a steady speed with an ordinary crank and valves, until it settles: what the engine would do, before it is drawn. */
export function runSteady(spec: CylinderSpec, o: { stroke: number; rod: number; rpm: number; lift: number; opens: number; peak: number }): Running {
  const [r, rate, area] = [o.stroke / 2, o.rpm * 6, (PI / 4) * spec.bore ** 2];
  const at = (deg: number) => {
    const a = (deg * PI) / 180;
    return spec.clearance + area * (r + o.rod - r * Math.cos(a) - Math.sqrt(o.rod ** 2 - (r * Math.sin(a)) ** 2));
  };
  const cylinder = new Cylinder(spec, at(360));
  const DEG = 0.5;
  const CYCLES = 8;
  let before = { ...cylinder.books };
  for (let i = 1; i <= (CYCLES * 720) / DEG; i++) {
    const turned = 360 + i * DEG;
    const angle = turned % 720;
    const near = (peak: number) => ((angle - peak + 1080) % 720) - 360;
    cylinder.step(DEG / rate, at(turned), angle, turned, rate, o.lift * liftAt(near(360 + o.peak), o.opens / 2), o.lift * liftAt(near(360 - o.peak), o.opens / 2), (o.stroke * o.rpm) / 30);
    if (i === ((CYCLES - 1) * 720) / DEG) {
      before = { ...cylinder.books };
      cylinder.settle();
    }
  }
  const per = o.rpm / 120;
  const of = (k: keyof Books) => (cylinder.books[k] - before[k]) * per;
  const full = (spec.swept * OUTSIDE) / (R * 298);
  return {
    rpm: o.rpm, indicated: of('work'), torque: of('work') / ((o.rpm * 2 * PI) / 60), fuelKgH: of('fuelKg') * 3600, airKgH: of('airKg') * 3600, walls: of('walls'), exhaust: of('exhaust'), fuel: of('fuelKg') * PETROL.heat,
    efficiency: of('work') / Math.max(1e-9, of('fuelKg') * PETROL.heat), meanPressure: of('work') / per / spec.swept, peakP: cylinder.peakP, peakT: cylinder.peakT, knock: cylinder.knock, fills: of('airKg') / per / full, fired: cylinder.fired >= CYCLES - 2,
  };
}
