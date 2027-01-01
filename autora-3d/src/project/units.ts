/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Units and dimensions: every unit a formula may write, what one of it is in SI, and what a quantity is called when nobody says
 * which unit to show it in. Everything is worked in SI: metres, kilograms, seconds, kelvin, amperes; angles are plain numbers.
 */

/** Powers of metre, kilogram, second, kelvin and ampere (the last two left out when there are none). Angles have none: a radian is a plain number. */
export type Dims = [number, number, number, number?, number?];
/** A value in SI with its dimensions. `angle` marks a plain number that is an angle (radians), so it is shown in degrees. */
export interface Quantity { value: number; dims: Dims; angle?: boolean }

export const NONE: Dims = [0, 0, 0];
const L: Dims = [1, 0, 0];
const M: Dims = [0, 1, 0];
const T: Dims = [0, 0, 1];
export const K: Dims = [0, 0, 0, 1, 0];
const A: Dims = [0, 0, 0, 0, 1];
const each = (f: (i: number) => number): Dims => [f(0), f(1), f(2), f(3), f(4)];
export const add = (a: Dims, b: Dims, k = 1): Dims => each((i) => (a[i] ?? 0) + k * (b[i] ?? 0));
export const times = (a: Dims, k: number): Dims => each((i) => (a[i] ?? 0) * k);
export const sameDims = (a: Dims, b: Dims) => [0, 1, 2, 3, 4].every((i) => Math.abs((a[i] ?? 0) - (b[i] ?? 0)) < 1e-9);

const FORCE: Dims = [1, 1, -2];
const ENERGY: Dims = [2, 1, -2];
const POWER: Dims = [2, 1, -3];
const PRESSURE: Dims = [-1, 1, -2];
const VOLUME: Dims = [3, 0, 0];
const VOLT: Dims = [2, 1, -3, 0, -1];
const OHM: Dims = [2, 1, -3, 0, -2];
const FARAD: Dims = [-2, -1, 4, 0, 2];
const HENRY: Dims = [2, 1, -2, 0, -2];
const TESLA: Dims = [0, 1, -2, 0, -1];

/** 0 °C, in kelvin. */
export const ICE = 273.15;

const UNITS: Record<string, [number, Dims]> = {
  m: [1, L], mm: [1e-3, L], cm: [1e-2, L], km: [1e3, L], in: [0.0254, L], inch: [0.0254, L], ft: [0.3048, L], yd: [0.9144, L], mi: [1609.344, L], µm: [1e-6, L], um: [1e-6, L], nm: [1e-9, L],
  l: [1e-3, VOLUME], L: [1e-3, VOLUME], litre: [1e-3, VOLUME], litres: [1e-3, VOLUME], ml: [1e-6, VOLUME], cc: [1e-6, VOLUME],
  kg: [1, M], g: [1e-3, M], mg: [1e-6, M], lb: [0.45359237, M], oz: [0.028349523, M], t: [1000, M], tonne: [1000, M],
  s: [1, T], ms: [1e-3, T], µs: [1e-6, T], us: [1e-6, T], min: [60, T], h: [3600, T], day: [86400, T], days: [86400, T], year: [31557600, T], years: [31557600, T],
  rad: [1, NONE], mrad: [1e-3, NONE], deg: [Math.PI / 180, NONE], '°': [Math.PI / 180, NONE], rev: [2 * Math.PI, NONE], turn: [2 * Math.PI, NONE], turns: [2 * Math.PI, NONE], mol: [1, NONE], kmol: [1000, NONE],
  rpm: [(2 * Math.PI) / 60, times(T, -1)], Hz: [1, times(T, -1)], kHz: [1e3, times(T, -1)], MHz: [1e6, times(T, -1)], GHz: [1e9, times(T, -1)],
  mph: [0.44704, [1, 0, -1]], kph: [1 / 3.6, [1, 0, -1]], knot: [0.514444, [1, 0, -1]], knots: [0.514444, [1, 0, -1]], kn: [0.514444, [1, 0, -1]],
  N: [1, FORCE], mN: [1e-3, FORCE], µN: [1e-6, FORCE], kN: [1e3, FORCE], MN: [1e6, FORCE], lbf: [4.4482216, FORCE], kgf: [9.80665, FORCE], gf: [9.80665e-3, FORCE],
  Nm: [1, ENERGY], kNm: [1e3, ENERGY], Nmm: [1e-3, ENERGY],
  J: [1, ENERGY], mJ: [1e-3, ENERGY], µJ: [1e-6, ENERGY], kJ: [1e3, ENERGY], MJ: [1e6, ENERGY], GJ: [1e9, ENERGY], Wh: [3600, ENERGY], kWh: [3.6e6, ENERGY], cal: [4.184, ENERGY], kcal: [4184, ENERGY], BTU: [1055.06, ENERGY],
  W: [1, POWER], mW: [1e-3, POWER], µW: [1e-6, POWER], kW: [1e3, POWER], MW: [1e6, POWER], GW: [1e9, POWER], hp: [745.7, POWER],
  Pa: [1, PRESSURE], kPa: [1e3, PRESSURE], MPa: [1e6, PRESSURE], GPa: [1e9, PRESSURE], bar: [1e5, PRESSURE], mbar: [100, PRESSURE], atm: [101325, PRESSURE], psi: [6894.757, PRESSURE], ksi: [6894757, PRESSURE],
  K: [1, K], '°C': [1, K], degC: [1, K],
  A: [1, A], mA: [1e-3, A], µA: [1e-6, A], uA: [1e-6, A], kA: [1e3, A], Ah: [3600, [0, 0, 1, 0, 1]], mAh: [3.6, [0, 0, 1, 0, 1]],
  V: [1, VOLT], mV: [1e-3, VOLT], kV: [1e3, VOLT], Ω: [1, OHM], ohm: [1, OHM], ohms: [1, OHM], mΩ: [1e-3, OHM], mohm: [1e-3, OHM], kΩ: [1e3, OHM], kohm: [1e3, OHM],
  F: [1, FARAD], mF: [1e-3, FARAD], µF: [1e-6, FARAD], uF: [1e-6, FARAD], nF: [1e-9, FARAD], pF: [1e-12, FARAD], H: [1, HENRY], mH: [1e-3, HENRY], µH: [1e-6, HENRY], uH: [1e-6, HENRY],
  T: [1, TESLA], mT: [1e-3, TESLA], Wb: [1, [2, 1, -2, 0, -1]],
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
  { name: 'volume', dims: VOLUME, unit: 'cc' },
  { name: 'acceleration', dims: [1, 0, -2], unit: 'm/s^2' },
  { name: 'density', dims: [-3, 1, 0], unit: 'kg/m^3' },
  { name: 'stiffness', dims: [0, 1, -2], unit: 'N/mm' },
  { name: 'viscosity', dims: [-1, 1, -1], unit: 'Pa·s' },
  { name: 'mass flow', dims: [0, 1, -1], unit: 'kg/s' },
  { name: 'flow', dims: [3, 0, -1], unit: 'l/min' },
  { name: 'second moment of area', dims: [4, 0, 0], unit: 'mm^4' },
  { name: 'moment of inertia', dims: [2, 1, 0], unit: 'kg·m^2' },
  { name: 'spin-up', dims: [0, 0, -2], unit: 'rad/s^2' },
  { name: 'temperature', dims: K, unit: 'K' },
  { name: 'heat to warm it', dims: [2, 0, -2, -1], unit: 'J/kg·K' },
  { name: 'heat for each kilogram', dims: [2, 0, -2], unit: 'kJ/kg' },
  { name: 'heat conduction', dims: [1, 1, -3, -1], unit: 'W/m·K' },
  { name: 'heat film', dims: [0, 1, -3, -1], unit: 'W/m^2·K' },
  { name: 'heat flow for each area', dims: [0, 1, -3], unit: 'W/m^2' },
  { name: 'growth with heat', dims: [0, 0, 0, -1], unit: '1/K' },
  { name: 'current', dims: A, unit: 'A' },
  { name: 'voltage', dims: VOLT, unit: 'V' },
  { name: 'resistance', dims: OHM, unit: 'ohm' },
  { name: 'charge', dims: [0, 0, 1, 0, 1], unit: 'A·s' },
  { name: 'capacitance', dims: FARAD, unit: 'µF' },
  { name: 'inductance', dims: HENRY, unit: 'mH' },
  { name: 'magnetic field', dims: TESLA, unit: 'T' },
  { name: 'motor constant', dims: [2, 1, -2, 0, -1], unit: 'N·m/A' },
];

export const kindOf = (d: Dims) => KINDS.find((k) => sameDims(k.dims, d));
export const kindNamed = (name: string) => KINDS.find((k) => k.name === name);

/** What a quantity of these dimensions is, in words: its kind, or its base units written out. */
export const describe = (d: Dims) => kindOf(d)?.name ?? baseUnits(d);

/** Base units written out: "kg·m^2/s^3". */
export function baseUnits(d: Dims): string {
  const names = ['kg', 'm', 's', 'K', 'A'];
  const powers = [d[1], d[0], d[2], d[3] ?? 0, d[4] ?? 0].map((p) => Math.round(p * 1e6) / 1e6);
  const write = (i: number, p: number) => (p === 1 ? names[i] : `${names[i]}^${p}`);
  const up = powers.flatMap((p, i) => (p > 0 ? [write(i, p)] : []));
  const down = powers.flatMap((p, i) => (p < 0 ? [write(i, -p)] : []));
  return `${up.join('·') || '1'}${down.map((x) => `/${x}`).join('')}`;
}

/**
 * A unit written out ("N·m", "m/s", "mm^2", "W/m^2·K"): what one of it is. Null when it is not a unit. What follows a "/" with a
 * dot after it is all below the line, as it is read aloud: "W/m·K" is watts for each metre and each kelvin.
 */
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
    if (part === '1') continue;
    const m = /^([^\^]+)(?:\^(-?\d+(?:\.\d+)?))?$/.exec(part);
    if (!m || !Object.hasOwn(UNITS, m[1])) return null;
    const p = (m[2] ? Number(m[2]) : 1) * sign;
    const [f, d] = UNITS[m[1]];
    value *= f ** p;
    dims = add(dims, d, p);
  }
  return { value, dims };
}
