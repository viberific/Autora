/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ICE, type Dims, type Quantity } from '../project/units';
import { matterNamed, strengthLeft, warmthOf, type Matter } from './matter';

/**
 * The world as it is, for the sums: the air at a height, gases and liquids at a temperature, the planets, what ordinary fuels
 * give, threads, magnets. Handbook figures and the usual fits to them, each good to a few hundredths over the range it says.
 * SI throughout: pascals, kelvin, kilograms, metres, seconds.
 */

export class NatureError extends Error {}

const [RU, G0] = [8.314462618, 9.80665];
const q = (value: number, dims: Dims = [0, 0, 0]): Quantity => ({ value, dims });
const PA: Dims = [-1, 1, -2];
const KELVIN: Dims = [0, 0, 0, 1];
const DENSITY: Dims = [-3, 1, 0];
const SPEED: Dims = [1, 0, -1];
const VISCOUS: Dims = [-1, 1, -1];
const CONDUCTS: Dims = [1, 1, -3, -1];
const HEATS: Dims = [2, 0, -2, -1];
const ENERGY_KG: Dims = [2, 0, -2];
const LENGTH: Dims = [1, 0, 0];

// ------------------------------------------------------------------------------------------------- the air --

/** The standard atmosphere's layers: from this height, m, it changes by so many K for each metre. */
const LAYERS: [number, number][] = [[0, -0.0065], [11000, 0], [20000, 0.001], [32000, 0.0028], [47000, 0], [51000, -0.0028], [71000, -0.002]];
/** Above it, km and kg/m³: how thin it is where satellites are. It breathes with the sun, by half or double. */
const THIN: [number, number, number][] = [[86, 6.96e-6, 187], [100, 5.6e-7, 195], [120, 2.22e-8, 360], [150, 2.08e-9, 634], [200, 2.54e-10, 855], [300, 1.92e-11, 976], [400, 2.8e-12, 996], [500, 5.2e-13, 999], [700, 3.1e-14, 1000], [1000, 3.6e-15, 1000]];

export interface Air { pressure: number; density: number; temperature: number; sound: number }
/** The standard atmosphere at a height over the sea, m. */
export function airAt(height: number): Air {
  const R = 287.053;
  const H = (6356766 * height) / (6356766 + height);
  if (H > 84852) {
    const km = height / 1000;
    if (km >= 1000) return { pressure: 0, density: 0, temperature: 1000, sound: Math.sqrt(1.4 * R * 1000) };
    const i = Math.max(1, THIN.findIndex(([k]) => k > km));
    const [[a, d0, t0], [b, d1, t1]] = [THIN[i - 1], THIN[i]];
    const k = Math.max(0, (km - a) / (b - a));
    const [density, temperature] = [d0 * (d1 / d0) ** k, t0 + (t1 - t0) * k];
    return { density, temperature, pressure: density * R * temperature, sound: Math.sqrt(1.4 * R * temperature) };
  }
  let [T, p] = [288.15, 101325];
  for (let i = 0; i < LAYERS.length; i++) {
    const [from, lapse] = LAYERS[i];
    const to = Math.min(H, LAYERS[i + 1]?.[0] ?? Infinity);
    const T1 = T + lapse * (to - from);
    p *= lapse ? (T1 / T) ** (-G0 / (R * lapse)) : Math.exp((-G0 * (to - from)) / (R * T));
    T = T1;
    if (to === H) break;
  }
  return { pressure: p, temperature: T, density: p / (R * T), sound: Math.sqrt(1.4 * R * T) };
}

// ------------------------------------------------------------------------------------------------- the gases --

/** kg/kmol; heat to warm a kmol, kJ/K, as a + bT + cT² + dT³ (273 to 1800 K); viscosity: Pa·s at T0 with Sutherland's S. */
interface Gas { names: RegExp; name: string; M: number; warm: [number, number, number, number]; mu: [number, number, number]; critical: [number, number] }
const GASES: Gas[] = [
  { names: /^(dry )?air$/, name: 'air', M: 28.965, warm: [28.11, 1.967e-3, 4.802e-6, -1.966e-9], mu: [1.716e-5, 273.15, 110.4], critical: [132.5, 3.77e6] },
  { names: /^nitrogen$|^n2$/, name: 'nitrogen', M: 28.014, warm: [28.9, -1.571e-3, 8.081e-6, -2.873e-9], mu: [1.663e-5, 273.15, 107], critical: [126.2, 3.39e6] },
  { names: /^oxygen$|^o2$/, name: 'oxygen', M: 31.999, warm: [25.48, 1.52e-2, -7.155e-6, 1.312e-9], mu: [1.919e-5, 273.15, 139], critical: [154.6, 5.04e6] },
  { names: /^hydrogen$|^h2$/, name: 'hydrogen', M: 2.016, warm: [29.11, -1.916e-3, 4.003e-6, -8.704e-10], mu: [8.411e-6, 273.15, 97], critical: [33.2, 1.3e6] },
  { names: /^helium$|^he$/, name: 'helium', M: 4.0026, warm: [20.786, 0, 0, 0], mu: [1.87e-5, 273.15, 79.4], critical: [5.2, 0.227e6] },
  { names: /^argon$|^ar$/, name: 'argon', M: 39.948, warm: [20.786, 0, 0, 0], mu: [2.125e-5, 273.15, 144], critical: [150.8, 4.87e6] },
  { names: /^(carbon dioxide|co2)$/, name: 'carbon dioxide', M: 44.01, warm: [22.26, 5.981e-2, -3.501e-5, 7.469e-9], mu: [1.37e-5, 273.15, 222], critical: [304.1, 7.38e6] },
  { names: /^(steam|water vapou?r|h2o)$/, name: 'steam', M: 18.015, warm: [32.24, 1.923e-3, 1.055e-5, -3.595e-9], mu: [1.12e-5, 350, 1064], critical: [647.1, 22.06e6] },
  { names: /^(methane|natural gas|ch4)$/, name: 'methane', M: 16.043, warm: [19.89, 5.024e-2, 1.269e-5, -1.101e-8], mu: [1.027e-5, 273.15, 198], critical: [190.6, 4.6e6] },
  { names: /^(propane|c3h8|lpg)$/, name: 'propane', M: 44.097, warm: [-4.04, 0.3048, -1.572e-4, 3.174e-8], mu: [7.5e-6, 273.15, 278], critical: [369.8, 4.25e6] },
  { names: /^(ammonia|nh3|r717)$/, name: 'ammonia', M: 17.031, warm: [27.568, 2.563e-2, 9.9072e-6, -6.6909e-9], mu: [9.3e-6, 273.15, 503], critical: [405.4, 11.3e6] },
  { names: /^(exhaust|burnt gas|combustion gas|flue gas)$/, name: 'exhaust', M: 28.8, warm: [28.4, 4.6e-3, 3.2e-6, -1.4e-9], mu: [1.67e-5, 273.15, 120], critical: [140, 4e6] },
];
export const GAS_NAMES = GASES.map((x) => x.name);
/** A gas's heat to warm a kilogram at a temperature, J/kg·K. The fits stop at 1800 K; past that it is held there. */
export function gasHeats(name: string, T: number): { cp: number; R: number; gas: Gas } {
  const gas = GASES.find((x) => x.names.test(name.trim().toLowerCase()));
  if (!gas) throw new NatureError(`No gas called "${name}" here: ${GAS_NAMES.join(', ')}. For another, give its gamma and molar mass yourself.`);
  const t = Math.max(200, Math.min(1800, T));
  const [a, b, c, d] = gas.warm;
  return { cp: ((a + b * t + c * t * t + d * t ** 3) * 1000) / gas.M, R: (RU * 1000) / gas.M, gas };
}
export function gasAt(name: string, T: number, p: number): Record<string, Quantity> {
  const { cp, R, gas } = gasHeats(name, T);
  const gamma = cp / (cp - R);
  const [m0, T0, S] = gas.mu;
  const mu = m0 * (T / T0) ** 1.5 * ((T0 + S) / (T + S));
  const conducts = mu * (cp + 1.25 * R);
  return {
    temperature: q(T, KELVIN), pressure: q(p, PA), density: q(p / (R * T), DENSITY), gamma: q(gamma), R: q(R, HEATS), heats: q(cp, HEATS), heats_shut: q(cp - R, HEATS),
    viscosity: q(mu, VISCOUS), conducts: q(conducts, CONDUCTS), prandtl: q((mu * cp) / conducts), sound: q(Math.sqrt(gamma * R * T), SPEED), molar_mass: q(gas.M / 1000, [0, 1, 0]), critical_temperature: q(gas.critical[0], KELVIN), critical_pressure: q(gas.critical[1], PA),
  };
}

// ------------------------------------------------------------------------------------------------- the liquids --

/** Water's boiling pressure at a temperature, Pa (Wagner and Pruss), and the other way round. */
export function boilingPressure(T: number): number {
  const Tc = 647.096;
  if (T >= Tc) return 22.064e6;
  const t = 1 - Math.max(255, T) / Tc;
  return 22.064e6 * Math.exp((Tc / Math.max(255, T)) * (-7.85951783 * t + 1.84408259 * t ** 1.5 - 11.7866497 * t ** 3 + 22.6807411 * t ** 3.5 - 15.9618719 * t ** 4 + 1.80122502 * t ** 7.5));
}
export function boilingPoint(p: number): number {
  let [lo, hi] = [255, 647.096];
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (boilingPressure(m) < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/** Heat to boil a kilogram of water away, J/kg. */
export const latent = (T: number) => 2.257e6 * Math.max(0, (1 - T / 647.096) / (1 - 373.15 / 647.096)) ** 0.38;

interface Liquid { names: RegExp; name: string; density: number; swells: number; heats: number; conducts: number; stiff: number; boils: number; /** cSt at 40 and 100 °C (oils), or Pa·s at 20 and 60 °C. */ oil?: [number, number]; thin?: [number, number] }
const oil = (names: RegExp, name: string, density: number, at40: number, at100: number): Liquid => ({ names, name, density, swells: 7e-4, heats: 1950, conducts: 0.14, stiff: 1.6e9, boils: 573, oil: [at40, at100] });
const thin = (names: RegExp, name: string, density: number, swells: number, heats: number, conducts: number, stiff: number, boils: number, a: number, b: number): Liquid => ({ names, name, density, swells, heats, conducts, stiff, boils: boils + ICE, thin: [a, b] });
const LIQUIDS: Liquid[] = [
  oil(/^(sae ?10w?|sae 10w-?30|10w-?30|engine oil)$/, 'SAE 10W-30', 870, 66, 10.3), oil(/^(sae ?30|oil|oil-engine)$/, 'SAE 30', 885, 95, 11), oil(/^sae ?5w-?30|5w-?30$/, 'SAE 5W-30', 855, 61, 10.8), oil(/^(sae ?40|15w-?40|sae 15w-?40)$/, 'SAE 15W-40', 880, 112, 15), oil(/^(gear oil|sae ?90|80w-?90)$/, 'SAE 80W-90', 895, 140, 15),
  oil(/^(iso )?vg ?22$/, 'ISO VG 22', 860, 22, 4.3), oil(/^((iso )?vg ?32|hydraulic oil light)$/, 'ISO VG 32', 865, 32, 5.4), oil(/^((iso )?vg ?46|hydraulic oil)$/, 'ISO VG 46', 870, 46, 6.8), oil(/^(iso )?vg ?68$/, 'ISO VG 68', 875, 68, 8.7), oil(/^(iso )?vg ?100$/, 'ISO VG 100', 880, 100, 11.4), oil(/^(iso )?vg ?220$/, 'ISO VG 220', 890, 220, 19), oil(/^(iso )?vg ?460$/, 'ISO VG 460', 900, 460, 30.5),
  oil(/^(watch oil|clock oil)$/, 'watch oil', 900, 64, 9.5), oil(/^(atf|gearbox oil)$/, 'ATF', 850, 35, 7.4),
  thin(/^(sea ?-?water|salt water)$/, 'sea water', 1025, 2.6e-4, 3990, 0.6, 2.34e9, 101, 1.08e-3, 0.51e-3), thin(/^(coolant|glycol mix|antifreeze)$/, 'coolant (half glycol)', 1070, 4.5e-4, 3400, 0.42, 2.6e9, 107, 3.9e-3, 1.45e-3),
  thin(/^(petrol|gasoline)$/, 'petrol', 740, 9.5e-4, 2220, 0.13, 1.1e9, 95, 0.6e-3, 0.4e-3), thin(/^diesel$/, 'diesel', 835, 8.3e-4, 2100, 0.13, 1.4e9, 220, 4.4e-3, 2e-3), thin(/^(kerosene|jet fuel|paraffin)$/, 'kerosene', 805, 9e-4, 2050, 0.12, 1.3e9, 190, 1.8e-3, 1e-3),
  thin(/^(ethanol|alcohol)$/, 'ethanol', 789, 1.1e-3, 2440, 0.17, 0.9e9, 78, 1.2e-3, 0.59e-3), thin(/^(glycerine|glycerin|glycerol)$/, 'glycerine', 1260, 5e-4, 2430, 0.285, 4.35e9, 290, 1.41, 0.081), thin(/^mercury$/, 'mercury', 13546, 1.8e-4, 139, 8.5, 28.5e9, 357, 1.55e-3, 1.36e-3), thin(/^milk$/, 'milk', 1030, 3e-4, 3930, 0.55, 2.3e9, 100, 2.1e-3, 0.8e-3),
];
export const LIQUID_NAMES = ['water', ...LIQUIDS.map((x) => x.name)];
export function liquidAt(name: string, T: number, p: number): Record<string, Quantity> {
  const text = name.trim().toLowerCase();
  const c = T - ICE;
  if (/^(fresh )?water$/.test(text)) {
    const density = 1000 * (1 - ((c + 288.9414) / (508929.2 * (c + 68.12963))) * (c - 3.9863) ** 2);
    const mu = 2.414e-5 * 10 ** (247.8 / (T - 140));
    const heats = 4180 + 0.013 * (c - 35) ** 2;
    const conducts = -0.5752 + 6.397e-3 * T - 8.151e-6 * T * T;
    const t = 1 - T / 647.096;
    return {
      temperature: q(T, KELVIN), pressure: q(p, PA), density: q(density, DENSITY), viscosity: q(mu, VISCOUS), heats: q(heats, HEATS), conducts: q(conducts, CONDUCTS), prandtl: q((mu * heats) / conducts), swells: q(Math.max(0, 2.07e-4 + 9e-6 * (c - 20)), [0, 0, 0, -1]),
      stiff: q(2.2e9, PA), sound: q(Math.sqrt(2.2e9 / density), SPEED), vapour: q(boilingPressure(T), PA), boils: q(boilingPoint(p), KELVIN), latent: q(latent(T), ENERGY_KG), tension: q(0.2358 * t ** 1.256 * (1 - 0.625 * t), [0, 1, -2]),
    };
  }
  const l = LIQUIDS.find((x) => x.names.test(text) || x.name.toLowerCase() === text);
  if (!l) throw new NatureError(`No liquid called "${name}" here: ${LIQUID_NAMES.join(', ')}. For another, give its density and viscosity yourself.`);
  const density = l.density * (1 - l.swells * (c - 20));
  let mu: number;
  if (l.oil) {
    // Walther's straight line through its two grade points.
    const w = (v: number) => Math.log10(Math.log10(v + 0.7));
    const [a, b] = [w(l.oil[0]), w(l.oil[1])];
    const [x, y] = [Math.log10(40 + ICE), Math.log10(100 + ICE)];
    mu = (10 ** (10 ** (a + ((b - a) * (Math.log10(T) - x)) / (y - x))) - 0.7) * 1e-6 * density;
  } else mu = l.thin![0] * (l.thin![1] / l.thin![0]) ** ((1 / T - 1 / 293.15) / (1 / 333.15 - 1 / 293.15));
  return { temperature: q(T, KELVIN), pressure: q(p, PA), density: q(density, DENSITY), viscosity: q(mu, VISCOUS), heats: q(l.heats, HEATS), conducts: q(l.conducts, CONDUCTS), prandtl: q((mu * l.heats) / l.conducts), swells: q(l.swells, [0, 0, 0, -1]), stiff: q(l.stiff, PA), sound: q(Math.sqrt(l.stiff / density), SPEED), boils: q(l.boils, KELVIN) };
}

// --------------------------------------------------------------------------------- planets, fuels, threads, magnets --

/** G times mass m³/s², radius m, pull at the ground m/s², one turn s, distance from what it goes round m. */
const BODIES: Record<string, [number, number, number, number, number]> = {
  sun: [1.32712e20, 6.957e8, 274, 2.19e6, 0], mercury: [2.2032e13, 2.4397e6, 3.7, 5.067e6, 5.791e10], venus: [3.24859e14, 6.0518e6, 8.87, 2.0997e7, 1.0821e11], earth: [3.986004e14, 6.371e6, 9.80665, 86164, 1.49598e11], moon: [4.9049e12, 1.7374e6, 1.62, 2.3606e6, 3.844e8],
  mars: [4.2828e13, 3.3895e6, 3.71, 88643, 2.2794e11], jupiter: [1.26687e17, 6.9911e7, 24.79, 35730, 7.7857e11], saturn: [3.7931e16, 5.8232e7, 10.44, 38362, 1.43353e12], uranus: [5.794e15, 2.5362e7, 8.87, 62064, 2.87246e12], neptune: [6.8365e15, 2.4622e7, 11.15, 57996, 4.49506e12],
};
export const BODY_NAMES = Object.keys(BODIES);
/** Ordinary fuels burnt in air: heat J/kg (water leaving as steam), kg of air for each kg, and its density kg/m³. */
export const FUELS: Record<string, [number, number, number]> = {
  petrol: [44e6, 14.7, 740], diesel: [42.8e6, 14.5, 835], kerosene: [43.1e6, 14.7, 805], ethanol: [26.8e6, 9, 789], methanol: [19.9e6, 6.47, 792], methane: [50e6, 17.2, 0.668], propane: [46.4e6, 15.7, 1.88], butane: [45.7e6, 15.5, 2.5], hydrogen: [120e6, 34.3, 0.0838], coal: [28e6, 9.5, 850], wood: [17e6, 5.8, 550],
};
/** Coarse metric threads down to a watch's: across mm, pitch mm. */
export const THREADS: Record<string, number> = { 'M0.5': 0.125, 'M0.6': 0.15, 'M0.8': 0.2, M1: 0.25, 'M1.2': 0.25, 'M1.4': 0.3, 'M1.6': 0.35, M2: 0.4, 'M2.5': 0.45, M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M14: 2, M16: 2, M20: 2.5, M24: 3, M30: 3.5, M36: 4, M42: 4.5, M48: 5, M56: 5.5, M64: 6 };
/** Permanent magnets: what field is left in them, tesla, and the hottest they stand, °C. */
const MAGNETS: Record<string, [number, number]> = { N35: [1.2, 80], N42: [1.3, 80], N52: [1.45, 60], N42SH: [1.3, 150], smco: [1.05, 300], ferrite: [0.39, 250], alnico: [1.2, 500] };
/** Resistance, Ω·m at 20 °C, and how much it grows for each °C. */
const RESISTS: [RegExp, number, number][] = [[/^silver/, 1.59e-8, 0.0038], [/^copper/, 1.72e-8, 0.00393], [/^gold/, 2.44e-8, 0.0034], [/^aluminium/, 3.4e-8, 0.0039], [/^tungsten/, 5.6e-8, 0.0045], [/^zinc/, 5.9e-8, 0.0037], [/^brass/, 6.6e-8, 0.002], [/^(tin|lead)/, 1.6e-7, 0.004], [/^bronze|^beryllium/, 1.2e-7, 0.001], [/^stainless/, 7.2e-7, 0.001], [/^(steel|iron)/, 1.7e-7, 0.005], [/^titanium/, 1.7e-6, 0.0004], [/^inconel/, 1.25e-6, 0.0001], [/^graphite/, 1.1e-5, -0.0005]];
/** How well it stands a crack, MPa·√m. */
const TOUGH: [RegExp, number][] = [[/^steel-(4140|1045|4130)|^steel$|^steel-hsla/, 90], [/^steel-4340/, 75], [/^steel-maraging/, 80], [/^steel-(spring|carburised)/, 45], [/^steel-(bearing|tool)/, 20], [/^stainless-(304|316)/, 200], [/^stainless/, 60], [/^titanium/, 60], [/^inconel/, 100], [/^aluminium-7075/, 26], [/^aluminium-2/, 34], [/^aluminium-cast/, 18], [/^aluminium/, 29], [/^iron-ductile/, 60], [/^iron-grey/, 20], [/^(brass|copper|bronze)/, 80], [/^magnesium/, 16], [/^carbide/, 12], [/^zirconia/, 8], [/^silicon-nitride/, 6], [/^(alumina|sapphire)/, 4], [/^silicon-carbide/, 3.5], [/^glass-ceramic/, 1.5], [/^glass/, 0.75], [/^(concrete|brick|stone|ceramic)/, 1], [/^polycarbonate/, 2.2], [/^(acrylic|polystyrene|san|resin|epoxy)/, 0.8], [/^(nylon|pom|petg|abs|asa|pet|hips)/, 2.5], [/^(plastic|phenolic)/, 1.5], [/^peek/, 4], [/^(carbon-fibre|fibreglass)/, 30]];

/** Everything known of a material at a temperature, for a sum: all in SI. */
export function matterAt(name: string, T: number): Record<string, Quantity> {
  const m = matterNamed(name);
  if (!m) throw new NatureError(`No material like "${name}" here. design_calculate what "materials" lists them all.`);
  const c = T - ICE;
  const left = strengthLeft(m, c);
  if (left <= 0) throw new NatureError(`${m.name} has nothing left at ${Math.round(c)} °C: it softens at ${m.softenC} °C.`);
  const stiffLeft = m.hot ? 1 - 0.45 * Math.max(0, (c - 20) / (m.softenC - 20)) : warmthOf(m, c).stiffKeeps;
  const MPa = (v: number) => q(v * 1e6, PA);
  const resists = RESISTS.find(([re]) => re.test(m.id));
  const tough = TOUGH.find(([re]) => re.test(m.id));
  return {
    strength: MPa(m.strength * left), crush: MPa((m.crush ?? m.strength) * left), ultimate: MPa((m.ultimate ?? m.strength) * left), ...(m.fatigue ? { fatigue: MPa(m.fatigue * left) } : {}),
    shear: MPa(0.577 * m.strength * left), stiff: MPa(m.stiff * stiffLeft), shear_stiff: MPa((m.stiff * stiffLeft) / (2 * (1 + m.narrows))), poisson: q(m.narrows), density: q(m.density, DENSITY), expand: q(m.expand * 1e-6, [0, 0, 0, -1]), friction: q(m.friction),
    temperature: q(T, KELVIN), works_to: q((m.hotC ?? m.softenC) + ICE, KELVIN), softens: q(m.softenC + ICE, KELVIN),
    ...(m.conducts ? { conducts: q(m.conducts, CONDUCTS) } : {}), ...(m.heats ? { heats: q(m.heats, HEATS) } : {}), ...(m.meltC !== undefined ? { melts: q(m.meltC + ICE, KELVIN) } : {}),
    ...(resists ? { resists: q(resists[1] * (1 + resists[2] * (c - 20)), [3, 1, -3, 0, -2]) } : {}), ...(tough ? { tough: q(tough[1] * 1e6, [-0.5, 1, -2]) } : {}),
  };
}

const one = <V,>(from: Record<string, V>, name: string, what: string): V => {
  const key = Object.keys(from).find((k) => k.toLowerCase() === name.trim().toLowerCase());
  if (!key) throw new NatureError(`No ${what} called "${name}" here: ${Object.keys(from).join(', ')}.`);
  return from[key];
};
/** A bundle of figures by kind: `{ body: "Mars" }`, `{ thread: "M8" }`… for a name in a sum, read as name.gravity, name.pitch. */
export const BUNDLES: Record<string, { is: string; gives: string; of: (name: string, T: number, p: number) => Record<string, Quantity> }> = {
  material: { is: 'a material (at a temperature)', gives: 'strength, ultimate, fatigue, crush, shear, stiff, shear_stiff, poisson, density, expand, conducts, heats, friction, works_to, softens, melts, resists (electric), tough', of: (n, T) => matterAt(n, T) },
  gas: { is: `a gas at a temperature and pressure (${GAS_NAMES.join(', ')})`, gives: 'density, gamma, R, heats, heats_shut, viscosity, conducts, prandtl, sound, molar_mass, temperature, pressure', of: gasAt },
  liquid: { is: 'a liquid at a temperature (water, sea water, oils by grade, coolant, petrol, diesel, ethanol, glycerine, mercury)', gives: 'density, viscosity, heats, conducts, prandtl, swells, stiff (bulk), sound, boils; water also vapour, latent, tension', of: liquidAt },
  body: { is: `a planet or moon (${BODY_NAMES.join(', ')})`, gives: 'gravity, radius, mu, day, distance', of: (n) => { const [mu, r, g, day, far] = one(BODIES, n, 'planet'); return { mu: q(mu, [3, 0, -2]), radius: q(r, LENGTH), gravity: q(g, [1, 0, -2]), day: q(day, [0, 0, 1]), distance: q(far, LENGTH) }; } },
  fuel: { is: `a fuel burnt in air (${Object.keys(FUELS).join(', ')})`, gives: 'heat, air (kg for each kg), density', of: (n) => { const [heat, air, density] = one(FUELS, n, 'fuel'); return { heat: q(heat, ENERGY_KG), air: q(air), density: q(density, DENSITY) }; } },
  thread: { is: 'a metric thread (M0.5 to M64)', gives: 'across, pitch, area (of its core), minor', of: (n) => { const pitch = one(THREADS, n, 'thread'); const d = Number(n.trim().slice(1)); return { across: q(d / 1000, LENGTH), pitch: q(pitch / 1000, LENGTH), minor: q((d - 1.2269 * pitch) / 1000, LENGTH), area: q((Math.PI / 4) * (d - 0.9382 * pitch) ** 2 * 1e-6, [2, 0, 0]) }; } },
  magnet: { is: `a magnet (${Object.keys(MAGNETS).join(', ')})`, gives: 'field (left in it), works_to', of: (n) => { const [b, hot] = one(MAGNETS, n, 'magnet'); return { field: q(b, [0, 1, -2, 0, -1]), works_to: q(hot + ICE, KELVIN) }; } },
  wire: { is: 'a copper wire by its AWG number', gives: 'across, area, ohms_per_metre', of: (n) => { const no = Number(n.replace(/^awg\s*/i, '')); if (!Number.isFinite(no) || no < -3 || no > 56) throw new NatureError(`"${n}" is not a wire gauge: 0 to 56.`); const d = 0.000127 * 92 ** ((36 - no) / 39); const a = (Math.PI / 4) * d * d; return { across: q(d, LENGTH), area: q(a, [2, 0, 0]), ohms_per_metre: q(1.72e-8 / a, [1, 1, -3, 0, -2]) }; } },
  air_at: { is: 'the standard air at a height', gives: 'pressure, density, temperature, sound, viscosity, gamma, heats, conducts', of: () => ({}) },
};
export type { Matter };
