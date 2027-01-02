/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Matter } from './matter';

/**
 * The materials library: one row each, in handbook figures for the usual grade and temper, rounded. It is the one place a
 * figure for a material is written, so weight, strength tests, the calculators and the review all use the same one.
 * Strength is the yield (where a metal bends for good), or the breaking strength for what breaks; `ultimate` is where it parts.
 * A dash of common sense goes with every figure: a casting, a weld or a print is weaker than the bar the handbook pulled.
 */

/** How much of its strength a kind of metal still has when hot: [°C, share], straight lines between. */
const HOT: Record<string, [number, number][]> = {
  steel: [[20, 1], [300, 0.95], [400, 0.85], [500, 0.65], [600, 0.42], [700, 0.21], [800, 0.1], [1000, 0.03]],
  alloy: [[20, 1], [200, 0.93], [300, 0.87], [400, 0.78], [500, 0.6], [600, 0.35], [700, 0.15], [900, 0.04]],
  stainless: [[20, 1], [100, 0.8], [200, 0.68], [400, 0.55], [600, 0.47], [700, 0.42], [800, 0.3], [1000, 0.08]],
  iron: [[20, 1], [350, 0.95], [450, 0.8], [550, 0.55], [650, 0.3], [800, 0.1]],
  al6: [[20, 1], [100, 0.95], [150, 0.78], [205, 0.37], [260, 0.12], [315, 0.07], [370, 0.04]],
  al7: [[20, 1], [100, 0.89], [150, 0.37], [205, 0.17], [260, 0.12], [315, 0.09]],
  al2: [[20, 1], [100, 0.98], [150, 0.82], [205, 0.48], [260, 0.17], [315, 0.08]],
  alcast: [[20, 1], [150, 0.9], [205, 0.6], [260, 0.3], [315, 0.14], [370, 0.08]],
  titanium: [[20, 1], [200, 0.73], [300, 0.65], [400, 0.58], [500, 0.5], [600, 0.3], [800, 0.06]],
  nickel: [[20, 1], [300, 0.95], [540, 0.9], [650, 0.83], [760, 0.6], [870, 0.27], [980, 0.1]],
  copper: [[20, 1], [100, 0.93], [200, 0.8], [300, 0.5], [400, 0.25], [600, 0.08]],
  magnesium: [[20, 1], [100, 0.75], [150, 0.5], [200, 0.3], [300, 0.1]],
};

/** What the first eighteen materials (matter.ts), which saved models name, have besides their weight and grip. */
export const MORE: Record<string, Partial<Matter>> = {
  plastic: { family: 'plastic', ultimate: 50, fatigue: 10, conducts: 0.13, heats: 1800, hotC: 50, meltC: 170 },
  abs: { family: 'plastic', ultimate: 40, fatigue: 10, conducts: 0.18, heats: 1400, hotC: 80 },
  nylon: { family: 'plastic', ultimate: 60, fatigue: 15, conducts: 0.25, heats: 1700, hotC: 90, meltC: 220 },
  rubber: { family: 'rubber', ultimate: 15, conducts: 0.16, heats: 1900, hotC: 80 },
  foam: { family: 'plastic', conducts: 0.035, heats: 1400, hotC: 60 },
  fabric: { family: 'other', ultimate: 40, conducts: 0.05, heats: 1300, hotC: 100 },
  leather: { family: 'other', ultimate: 25, conducts: 0.14, heats: 1500, hotC: 70 },
  cardboard: { family: 'wood', conducts: 0.06, heats: 1400, hotC: 100 },
  plywood: { family: 'wood', conducts: 0.13, heats: 1600, hotC: 100 },
  pine: { family: 'wood', conducts: 0.12, heats: 1600, hotC: 100 },
  oak: { family: 'wood', conducts: 0.17, heats: 1700, hotC: 100 },
  aluminium: { family: 'metal', ultimate: 310, fatigue: 97, conducts: 167, heats: 896, hotC: 150, meltC: 582, hot: HOT.al6 },
  steel: { family: 'metal', ultimate: 400, fatigue: 200, conducts: 50, heats: 480, hotC: 400, meltC: 1425, hot: HOT.steel },
  brass: { family: 'metal', ultimate: 340, fatigue: 110, conducts: 115, heats: 380, hotC: 200, meltC: 885, hot: HOT.copper },
  glass: { family: 'ceramic', ultimate: 35, conducts: 1, heats: 840, hotC: 250, meltC: 1400 },
  concrete: { family: 'ceramic', ultimate: 3, conducts: 1.4, heats: 880, hotC: 300 },
  stone: { family: 'ceramic', ultimate: 10, conducts: 2.8, heats: 800, hotC: 400, meltC: 1200 },
  ceramic: { family: 'ceramic', ultimate: 40, conducts: 1.5, heats: 900, hotC: 900, meltC: 1700 },
  ice: { family: 'other', ultimate: 1, conducts: 2.2, heats: 2100, hotC: -5, meltC: 0 },
  wax: { family: 'other', ultimate: 2, conducts: 0.25, heats: 2900, hotC: 35, meltC: 60 },
};

type Family = NonNullable<Matter['family']>;
/** id, name, kg/m³, stiffness GPa, Poisson, strength MPa, breaks at MPa, fatigue MPa (0: none to give), W/m·K, J/kg·K, ×10⁻⁶/K, works to °C, soft at °C, melts at °C (0: chars or has no melting point). */
type Row = [string, string, number, number, number, number, number, number, number, number, number, number, number, number];

const metals = (hot: string, rows: Row[]) => make('metal', 0.45, 0.5, rows, HOT[hot]);
function make(family: Family, friction: number, bounce: number, rows: Row[], hot?: [number, number][], crush?: number): Matter[] {
  return rows.map(([id, name, density, gpa, narrows, strength, ultimate, fatigue, conducts, heats, expand, hotC, softenC, meltC]) => ({
    id, name, family, density, friction, bounce, stiff: gpa * 1000, narrows, strength, ultimate,
    ...(fatigue ? { fatigue } : {}),
    conducts, heats, expand, hotC, softenC,
    ...(meltC ? { meltC } : {}),
    ...(hot ? { hot } : {}),
    ...(crush ? { crush: strength * crush } : {}),
    clMax: 1.2, cl0: 0.1, cd0: 0.035,
  }));
}

/** What liquids share: they have no strength, and soften at the temperature they boil. id, name, kg/m³, W/m·K, J/kg·K, boils at °C. */
const liquids = (rows: [string, string, number, number, number, number][]): Matter[] => rows.map(([id, name, density, conducts, heats, boils]) => ({
  id, name, family: 'liquid', density, conducts, heats, softenC: boils, hotC: boils, friction: 0.05, bounce: 0, stiff: 2000, narrows: 0.49, strength: 0.001, expand: 70, clMax: 1.2, cl0: 0.1, cd0: 0.035,
}));

export const GRADES: Matter[] = [
  ...liquids([
    ['water', 'Water', 998, 0.6, 4180, 100],
    ['sea-water', 'Sea water', 1025, 0.6, 3990, 101],
    ['coolant', 'Coolant (glycol and water)', 1065, 0.42, 3400, 107],
    ['milk', 'Milk', 1030, 0.55, 3930, 100],
    ['coffee', 'Coffee', 1000, 0.6, 4180, 100],
    ['petrol', 'Petrol', 745, 0.13, 2220, 95],
    ['diesel', 'Diesel', 835, 0.13, 2100, 220],
    ['alcohol', 'Alcohol (ethanol)', 789, 0.17, 2440, 78],
    ['oil-engine', 'Engine oil', 870, 0.14, 1900, 300],
    ['oil-cooking', 'Cooking oil', 915, 0.17, 1970, 230],
    ['glycerine', 'Glycerine', 1260, 0.28, 2430, 290],
    ['honey', 'Honey', 1420, 0.5, 2300, 110],
    ['mercury', 'Mercury', 13550, 8.5, 139, 357],
  ]),
  ...metals('steel', [
    ['steel-1045', 'Steel 1045 (shafts)', 7850, 205, 0.29, 450, 585, 270, 50, 486, 11.5, 400, 1300, 1420],
    ['steel-4130', 'Steel 4130 (chromoly tube)', 7850, 205, 0.29, 435, 670, 310, 42.7, 477, 12.2, 450, 1300, 1430],
    ['steel-hsla', 'Structural steel S355', 7850, 210, 0.3, 355, 490, 230, 45, 480, 12, 400, 1300, 1450],
    ['steel-maraging', 'Maraging steel 300', 8000, 190, 0.3, 1900, 2000, 750, 25, 460, 10.3, 450, 1300, 1413],
  ]),
  ...metals('alloy', [
    ['steel-4140', 'Steel 4140, hardened and tempered', 7850, 205, 0.29, 655, 900, 420, 42.6, 473, 12.3, 400, 1300, 1416],
    ['steel-4340', 'Steel 4340, hardened and tempered', 7850, 205, 0.29, 860, 1000, 480, 44.5, 475, 12.3, 400, 1300, 1427],
    ['steel-spring', 'Spring steel (chrome silicon)', 7850, 205, 0.29, 1500, 1800, 600, 43, 475, 12, 220, 1300, 1420],
    ['steel-bearing', 'Bearing steel 52100, hardened', 7810, 210, 0.3, 1700, 2200, 800, 46.6, 475, 12.5, 150, 1300, 1424],
    ['steel-tool', 'Tool steel H13, hardened', 7800, 210, 0.3, 1400, 1700, 650, 24, 460, 11, 540, 1350, 1427],
    ['steel-carburised', 'Case-hardening steel 8620', 7850, 205, 0.29, 700, 950, 500, 46.6, 475, 12.2, 180, 1300, 1430],
  ]),
  ...metals('stainless', [
    ['stainless-304', 'Stainless 304', 8000, 193, 0.29, 215, 505, 240, 16.2, 500, 17.3, 800, 1350, 1400],
    ['stainless-316', 'Stainless 316', 8000, 193, 0.29, 205, 515, 240, 16.3, 500, 16, 800, 1330, 1375],
    ['stainless-17-4', 'Stainless 17-4 PH, H900', 7800, 197, 0.27, 1170, 1310, 540, 18, 460, 10.8, 315, 1300, 1404],
    ['stainless-valve', 'Valve steel 21-4N', 7700, 215, 0.3, 560, 1000, 370, 14.5, 500, 18, 850, 1300, 1370],
  ]),
  ...metals('al6', [
    ['aluminium-5083', 'Aluminium 5083 (marine)', 2660, 71, 0.33, 228, 317, 159, 117, 900, 23.8, 65, 480, 591],
    ['aluminium-6063', 'Aluminium 6063-T5 (extrusions)', 2700, 69, 0.33, 145, 186, 69, 209, 900, 23.4, 150, 480, 616],
  ]),
  ...metals('al7', [['aluminium-7075', 'Aluminium 7075-T6', 2810, 72, 0.33, 503, 572, 159, 130, 960, 23.4, 100, 470, 477]]),
  ...metals('al2', [
    ['aluminium-2024', 'Aluminium 2024-T3', 2780, 73, 0.33, 345, 483, 138, 121, 875, 23.2, 150, 480, 502],
    ['aluminium-2618', 'Aluminium 2618-T61 (forged pistons)', 2760, 74.5, 0.33, 370, 440, 125, 146, 875, 22.3, 250, 500, 549],
  ]),
  ...metals('alcast', [['aluminium-cast', 'Cast aluminium A356-T6', 2680, 72, 0.33, 165, 230, 60, 151, 963, 21.5, 200, 500, 557]]),
  ...metals('titanium', [
    ['titanium', 'Titanium Ti-6Al-4V', 4430, 114, 0.34, 880, 950, 510, 6.7, 526, 8.6, 400, 1550, 1604],
    ['titanium-2', 'Titanium grade 2 (pure)', 4510, 103, 0.37, 275, 345, 200, 16.4, 523, 8.6, 300, 1600, 1665],
  ]),
  ...metals('nickel', [
    ['inconel-718', 'Inconel 718', 8190, 200, 0.29, 1030, 1240, 520, 11.4, 435, 13, 700, 1200, 1260],
    ['inconel-625', 'Inconel 625', 8440, 208, 0.28, 460, 880, 400, 9.8, 410, 12.8, 980, 1230, 1290],
  ]),
  ...metals('copper', [
    ['copper', 'Copper C110, half hard', 8960, 117, 0.34, 220, 260, 90, 390, 385, 17, 150, 1000, 1083],
    ['bronze', 'Bearing bronze SAE 660', 8930, 100, 0.34, 125, 240, 110, 59, 376, 18, 230, 800, 855],
    ['bronze-aluminium', 'Aluminium bronze C954', 7450, 107, 0.32, 240, 585, 190, 59, 420, 16.2, 260, 980, 1027],
    ['beryllium-copper', 'Beryllium copper C172', 8250, 128, 0.3, 1100, 1300, 300, 115, 420, 17, 300, 830, 865],
  ]),
  ...metals('magnesium', [['magnesium', 'Magnesium AZ31B', 1770, 45, 0.35, 200, 260, 97, 96, 1050, 26, 120, 540, 566]]),
  ...metals('magnesium', [['zinc', 'Zinc die casting (Zamak 3)', 6600, 86, 0.3, 208, 283, 48, 113, 419, 27.4, 95, 350, 381]]),
  ...metals('copper', [
    ['lead', 'Lead', 11340, 16, 0.44, 5, 17, 3, 35, 129, 29, 80, 250, 327],
    ['tin', 'Tin', 7290, 50, 0.36, 11, 15, 3, 67, 228, 22, 80, 180, 232],
    ['silver', 'Silver', 10490, 83, 0.37, 55, 140, 40, 429, 235, 19, 200, 900, 962],
    ['gold', 'Gold', 19300, 78, 0.42, 30, 120, 30, 318, 129, 14.2, 200, 1000, 1064],
  ]),
  ...metals('nickel', [
    ['tungsten', 'Tungsten', 19300, 400, 0.28, 750, 980, 400, 173, 134, 4.5, 1500, 3000, 3422],
    ['molybdenum', 'Molybdenum', 10220, 329, 0.31, 560, 650, 350, 138, 251, 4.8, 1100, 2300, 2623],
  ]),
  ...make('metal', 0.4, 0.3, [
    ['iron-grey', 'Grey cast iron, class 30', 7150, 105, 0.26, 210, 214, 97, 50, 490, 11, 400, 1100, 1175],
  ], HOT.iron, 3.6),
  ...make('metal', 0.4, 0.4, [
    ['iron-ductile', 'Ductile iron 65-45-12', 7100, 169, 0.28, 310, 450, 200, 36, 460, 11.5, 400, 1100, 1150],
  ], HOT.iron),
  ...make('metal', 0.3, 0.3, [
    ['carbide', 'Tungsten carbide (6% cobalt)', 14900, 630, 0.22, 1500, 1500, 700, 100, 210, 5, 600, 1300, 2870],
  ], undefined, 3.5),

  ...make('plastic', 0.35, 0.4, [
    ['petg', 'Plastic (PETG)', 1270, 2.1, 0.38, 50, 53, 12, 0.2, 1200, 60, 65, 80, 245],
    ['asa', 'Plastic (ASA)', 1070, 2.2, 0.37, 40, 45, 10, 0.18, 1400, 95, 85, 100, 0],
    ['polycarbonate', 'Polycarbonate', 1200, 2.4, 0.37, 62, 66, 14, 0.2, 1200, 68, 115, 145, 230],
    ['acrylic', 'Acrylic', 1190, 3, 0.37, 65, 70, 15, 0.19, 1470, 72, 70, 100, 160],
    ['pom', 'Acetal (POM, Delrin)', 1410, 3, 0.37, 65, 70, 25, 0.31, 1470, 110, 90, 165, 175],
    ['hdpe', 'Polyethylene (HDPE)', 955, 1, 0.42, 25, 30, 8, 0.48, 1900, 120, 80, 125, 130],
    ['uhmw', 'UHMW polyethylene', 940, 0.8, 0.44, 21, 40, 8, 0.41, 1840, 150, 80, 125, 135],
    ['polypropylene', 'Polypropylene', 905, 1.4, 0.42, 33, 35, 10, 0.2, 1900, 100, 90, 150, 165],
    ['pvc', 'PVC, rigid', 1400, 3, 0.4, 50, 52, 12, 0.19, 1000, 60, 60, 80, 0],
    ['peek', 'PEEK', 1310, 3.6, 0.38, 97, 100, 40, 0.25, 1340, 47, 250, 330, 343],
    ['ultem', 'PEI (Ultem)', 1270, 3.2, 0.36, 100, 105, 30, 0.22, 1300, 55, 170, 215, 0],
    ['nylon-glass', 'Nylon with 30% glass', 1360, 8, 0.35, 130, 150, 45, 0.3, 1500, 30, 120, 210, 255],
    ['nylon-carbon', 'Nylon with carbon fibre (print)', 1180, 6, 0.35, 75, 90, 25, 0.35, 1500, 30, 110, 180, 220],
    ['resin', 'Printing resin, standard', 1180, 2.5, 0.38, 50, 55, 10, 0.2, 1500, 90, 45, 60, 0],
    ['epoxy', 'Epoxy, cured', 1200, 3, 0.35, 60, 65, 15, 0.2, 1100, 60, 80, 120, 0],
    ['phenolic', 'Phenolic (Tufnol, Bakelite)', 1350, 8, 0.33, 80, 90, 25, 0.3, 1500, 30, 120, 200, 0],
    ['pet', 'PET (bottles, sheet)', 1380, 2.8, 0.38, 55, 60, 14, 0.24, 1100, 65, 65, 75, 250],
    ['copolyester', 'Copolyester (Tritan)', 1180, 1.6, 0.39, 43, 50, 12, 0.19, 1400, 80, 95, 110, 0],
    ['polystyrene', 'Polystyrene, clear', 1050, 3.2, 0.35, 45, 48, 8, 0.14, 1300, 70, 70, 95, 0],
    ['hips', 'Polystyrene, tough (HIPS)', 1040, 2, 0.37, 25, 28, 7, 0.16, 1400, 80, 70, 95, 0],
    ['san', 'SAN (clear, stiff)', 1080, 3.6, 0.35, 65, 70, 12, 0.17, 1300, 70, 80, 105, 0],
    ['abs-pc', 'ABS and polycarbonate blend', 1140, 2.4, 0.37, 52, 55, 14, 0.2, 1400, 75, 100, 120, 0],
    ['ldpe', 'Polyethylene, soft (LDPE)', 920, 0.25, 0.45, 10, 14, 4, 0.33, 2200, 180, 65, 90, 112],
    ['polysulfone', 'Polysulfone (PSU, clear amber)', 1240, 2.5, 0.37, 70, 75, 20, 0.26, 1200, 56, 160, 185, 0],
    ['pbt', 'PBT (connectors)', 1310, 2.6, 0.38, 55, 58, 18, 0.27, 1300, 90, 120, 200, 223],
    ['pps', 'PPS with 40% glass', 1650, 14, 0.35, 160, 180, 60, 0.3, 1000, 25, 220, 260, 280],
    ['acetate', 'Cellulose acetate (spectacle frames)', 1300, 1.8, 0.39, 35, 40, 8, 0.2, 1500, 120, 60, 80, 0],
    ['resin-clear', 'Printing resin, clear', 1180, 2.7, 0.38, 55, 60, 10, 0.2, 1500, 90, 45, 60, 0],
  ]),
  ...make('plastic', 0.6, 0.3, [['vinyl', 'Vinyl (soft PVC, tubing, cable covers)', 1250, 0.02, 0.47, 12, 18, 3, 0.16, 1400, 200, 60, 75, 0]]),
  ...make('plastic', 0.08, 0.3, [['ptfe', 'PTFE (Teflon)', 2170, 0.5, 0.46, 12, 25, 4, 0.25, 1000, 130, 260, 300, 327]]),
  ...make('composite', 0.35, 0.4, [
    ['carbon-fibre', 'Carbon fibre laminate, woven', 1550, 60, 0.1, 500, 550, 250, 5, 1000, 3, 100, 130, 0],
    ['fibreglass', 'Glass fibre laminate', 1850, 20, 0.15, 220, 280, 70, 0.35, 900, 15, 100, 130, 0],
    ['fr4', 'Circuit board (FR-4)', 1850, 22, 0.14, 280, 310, 80, 0.3, 1100, 15, 130, 140, 0],
    ['aramid', 'Aramid laminate (Kevlar)', 1380, 30, 0.2, 400, 480, 200, 0.04, 1400, -2, 120, 150, 0],
  ]),
  ...make('rubber', 1, 0.6, [
    ['tpu', 'TPU 95A', 1210, 0.05, 0.45, 25, 40, 5, 0.2, 1700, 150, 80, 140, 220],
    ['nitrile', 'Nitrile rubber (seals)', 1200, 0.006, 0.48, 8, 15, 2, 0.24, 1900, 160, 110, 150, 0],
    ['silicone', 'Silicone rubber', 1150, 0.004, 0.48, 5, 9, 1.5, 0.2, 1300, 270, 230, 280, 0],
    ['viton', 'Fluorocarbon rubber (Viton)', 1850, 0.008, 0.48, 8, 13, 2, 0.22, 1650, 160, 200, 260, 0],
  ]),
  ...make('ceramic', 0.4, 0.4, [
    ['alumina', 'Alumina 99%', 3900, 370, 0.22, 260, 300, 150, 30, 880, 8, 1500, 1900, 2072],
    ['zirconia', 'Zirconia', 6050, 205, 0.3, 500, 700, 300, 2.5, 460, 10.5, 1000, 2200, 2700],
    ['silicon-carbide', 'Silicon carbide', 3150, 410, 0.14, 250, 390, 180, 120, 750, 4, 1400, 2500, 2730],
    ['silicon-nitride', 'Silicon nitride', 3250, 310, 0.27, 500, 700, 350, 28, 700, 3.2, 1200, 1700, 1900],
    ['glass-borosilicate', 'Borosilicate glass', 2230, 64, 0.2, 35, 40, 0, 1.1, 830, 3.3, 450, 820, 1250],
    ['glass-tempered', 'Toughened glass (doors, tables)', 2500, 70, 0.22, 120, 150, 50, 1, 840, 9, 250, 600, 1400],
    ['glass-laminated', 'Laminated glass (windscreens)', 2400, 60, 0.23, 35, 45, 0, 0.8, 900, 9, 60, 90, 0],
    ['glass-phone', 'Chemically strengthened glass (phones)', 2430, 72, 0.21, 400, 600, 150, 1.1, 800, 7.8, 350, 850, 1500],
    ['glass-crystal', 'Lead crystal', 3100, 60, 0.22, 30, 35, 0, 0.8, 650, 9, 200, 480, 900],
    ['glass-quartz', 'Quartz glass (fused silica)', 2200, 73, 0.17, 50, 60, 20, 1.4, 740, 0.55, 1000, 1680, 1715],
    ['glass-ceramic', 'Glass ceramic (hobs)', 2560, 92, 0.24, 90, 110, 40, 1.6, 800, 0.1, 700, 1100, 1350],
    ['sapphire', 'Sapphire (watch glasses)', 3980, 400, 0.27, 400, 450, 200, 35, 760, 5.6, 1500, 1900, 2040],
    ['brick', 'Brick', 1900, 15, 0.2, 3, 4, 0, 0.7, 840, 6, 900, 1200, 0],
    ['graphite', 'Graphite', 1800, 11, 0.2, 40, 45, 20, 110, 710, 4.5, 400, 3000, 0],
  ], undefined, 8),
  ...make('wood', 0.45, 0.35, [
    ['balsa', 'Balsa', 160, 3.5, 0.35, 15, 20, 5, 0.05, 1700, 30, 100, 180, 0],
    ['birch', 'Birch', 670, 13, 0.35, 75, 100, 25, 0.16, 1700, 30, 100, 180, 0],
    ['ash', 'Ash', 680, 12, 0.35, 80, 100, 30, 0.16, 1700, 30, 100, 180, 0],
    ['spruce', 'Spruce (aircraft)', 430, 10.5, 0.35, 55, 70, 20, 0.11, 1700, 30, 100, 180, 0],
    ['mdf', 'MDF', 750, 3.5, 0.3, 18, 25, 5, 0.14, 1700, 12, 90, 180, 0],
    ['bamboo', 'Bamboo', 700, 17, 0.33, 90, 140, 35, 0.17, 1700, 25, 100, 180, 0],
  ]),
];

/** What a design file, or a person, may call them; tried in order, the particular before the general. */
export const WORDS: [RegExp, string][] = [
  [/\b(sea|salt)[ -]?water|brine/, 'sea-water'], [/coolant|antifreeze|glycol/, 'coolant'], [/\bwater\b/, 'water'], [/\bmilk\b/, 'milk'], [/\bcoffee\b|\btea\b/, 'coffee'],
  [/petrol|gasoline/, 'petrol'], [/diesel|kerosene|paraffin oil|lamp oil/, 'diesel'], [/\balcohol|ethanol|methylated/, 'alcohol'], [/(cooking|olive|vegetable|sunflower) oil/, 'oil-cooking'], [/\boil\b/, 'oil-engine'],
  [/glycerin/, 'glycerine'], [/honey|syrup/, 'honey'], [/mercury/, 'mercury'],
  [/7075/, 'aluminium-7075'], [/2618/, 'aluminium-2618'], [/2024/, 'aluminium-2024'], [/5083|5052/, 'aluminium-5083'], [/6063/, 'aluminium-6063'],
  [/a35[67]|cast alu|alu\w* cast/, 'aluminium-cast'], [/bronze.*alu|alu\w* bronze|c954/, 'bronze-aluminium'], [/alumina|al2o3/, 'alumina'], [/6061|6082|alumin/, 'aluminium'],
  [/4340|300m/, 'steel-4340'], [/4140|42crmo/, 'steel-4140'], [/4130|chromoly/, 'steel-4130'], [/52100|100cr6|bearing steel/, 'steel-bearing'], [/1045|c45/, 'steel-1045'],
  [/8620|case.?harden/, 'steel-carburised'], [/spring steel|music wire|chrome.?silicon|1095|65mn/, 'steel-spring'], [/h13|tool steel|\bd2\b|\bo1\b|hss|high.?speed steel/, 'steel-tool'],
  [/maraging/, 'steel-maraging'], [/s355|hsla|a572/, 'steel-hsla'], [/17-4/, 'stainless-17-4'], [/21-4n|valve steel/, 'stainless-valve'], [/\b316/, 'stainless-316'], [/stainless|\b30[1-4]/, 'stainless-304'],
  [/ductile|nodular/, 'iron-ductile'], [/cast.?iron|gr[ae]y iron/, 'iron-grey'], [/steel|a36|1018|\biron\b/, 'steel'],
  [/inconel.*625|\b625\b/, 'inconel-625'], [/inconel|nimonic|superalloy|\b718\b/, 'inconel-718'], [/grade 2|cp.?titanium|pure titanium/, 'titanium-2'], [/titanium|ti-?6al/, 'titanium'],
  [/beryllium/, 'beryllium-copper'], [/bronze|babbitt/, 'bronze'], [/brass/, 'brass'], [/copper/, 'copper'], [/magnesium|az31/, 'magnesium'], [/zamak|zinc/, 'zinc'],
  [/tungsten carbide|cemented|\bcarbide insert/, 'carbide'], [/tungsten/, 'tungsten'], [/molybdenum/, 'molybdenum'], [/\blead\b/, 'lead'], [/\btin\b/, 'tin'], [/silver/, 'silver'], [/gold/, 'gold'],
  [/carbon.?fib.*(nylon|pa)|(nylon|pa\d*).*(carbon|\bcf\b)/, 'nylon-carbon'], [/glass.*nylon|(nylon|pa\d*).*(glass|gf)/, 'nylon-glass'],
  [/carbon.?fib|cfrp/, 'carbon-fibre'], [/fibre.?glass|fiber.?glass|gfrp|g10/, 'fibreglass'], [/fr-?4|circuit board/, 'fr4'], [/kevlar|aramid/, 'aramid'],
  [/petg|pet-g/, 'petg'], [/\bpet\b|mylar/, 'pet'], [/tritan|copolyester/, 'copolyester'], [/hips|high.?impact.?(poly)?styrene/, 'hips'], [/polystyrene/, 'polystyrene'], [/\bsan\b/, 'san'], [/pc.?abs|abs.?pc/, 'abs-pc'], [/ldpe/, 'ldpe'], [/polysulfone|\bpsu\b/, 'polysulfone'], [/\bpbt\b/, 'pbt'], [/\bpps\b/, 'pps'], [/acetate/, 'acetate'], [/clear resin|resin.*clear/, 'resin-clear'], [/vinyl|soft pvc|pvc.*(soft|tub|cable)/, 'vinyl'], [/\bpla\b/, 'plastic'], [/\babs\b/, 'abs'], [/\basa\b/, 'asa'], [/polycarbonate|lexan|\bpc\b/, 'polycarbonate'], [/acrylic|pmma|plexi/, 'acrylic'],
  [/pom|acetal|delrin/, 'pom'], [/uhmw/, 'uhmw'], [/hdpe|polyethylene/, 'hdpe'], [/polypropylene|\bpp\b/, 'polypropylene'], [/\bu?pvc\b/, 'pvc'], [/peek/, 'peek'], [/ultem|\bpei\b/, 'ultem'],
  [/ptfe|teflon/, 'ptfe'], [/epoxy/, 'epoxy'], [/phenolic|tufnol|bakelite/, 'phenolic'], [/resin/, 'resin'], [/nylon|pa12|pa6|\bpa\b|polyamide/, 'nylon'],
  [/\btpu\b/, 'tpu'], [/nitrile|nbr|buna/, 'nitrile'], [/silicone/, 'silicone'], [/viton|fkm/, 'viton'], [/rubber|neoprene/, 'rubber'],
  [/leather|suede/, 'leather'], [/cloth|fabric|textile|cotton|linen|canvas|denim|\bsilk\b|\bwool|\bfelt\b|hemp|jute|\btwine\b/, 'fabric'],
  [/foam|\beva\b/, 'foam'], [/cardboard|paper|\bcard\b/, 'cardboard'], [/mdf/, 'mdf'], [/plywood/, 'plywood'], [/balsa/, 'balsa'], [/birch/, 'birch'], [/\bash\b/, 'ash'], [/bamboo/, 'bamboo'],
  [/spruce/, 'spruce'], [/pine|\bfir\b|softwood/, 'pine'], [/oak|beech|maple|walnut|hardwood|wood/, 'oak'],
  [/zirconia/, 'zirconia'], [/silicon carbide|\bsic\b/, 'silicon-carbide'], [/silicon nitride/, 'silicon-nitride'], [/graphite/, 'graphite'], [/borosilicate|pyrex/, 'glass-borosilicate'], [/sapphire/, 'sapphire'],
  [/(tempered|toughened|safety).*glass/, 'glass-tempered'], [/laminated.*glass|windscreen|windshield/, 'glass-laminated'], [/gorilla|phone glass|strengthened glass/, 'glass-phone'], [/crystal/, 'glass-crystal'], [/quartz|fused silica/, 'glass-quartz'], [/glass.?ceramic|\bhob\b/, 'glass-ceramic'],
  [/glass/, 'glass'], [/concrete|cement/, 'concrete'], [/brick/, 'brick'], [/stone|granite|marble/, 'stone'], [/ceramic|porcelain/, 'ceramic'], [/\bice\b/, 'ice'], [/wax/, 'wax'],
];
