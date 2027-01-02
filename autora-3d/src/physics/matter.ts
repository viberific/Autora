/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';
import { GRADES, MORE, WORDS } from './materials';

/** What things are really made of: how heavy, how grippy and how bouncy. How they look is another matter (`materialType`). */
export interface Matter {
  id: string;
  name: string;
  /** kg/m³. */
  density: number;
  /** Grip against an ordinary table (dry), 0 to 1.5. */
  friction: number;
  /** How much of its speed it keeps when dropped on a hard floor, 0 to 0.95. */
  bounce: number;
  /** How stiff it is, MPa, and how much it narrows when it is stretched (Poisson's ratio). */
  stiff: number;
  narrows: number;
  /** What it takes before it bends for good, or breaks, MPa. */
  strength: number;
  /** Breaks rather than bends: `strength` is then for being pulled, and this is what it stands being squeezed, MPa. */
  crush?: number;
  /** Air: the most lift it makes as a wing, its lift at zero angle, and its drag with no lift. */
  clMax?: number;
  cl0?: number;
  cd0?: number;
  /** Temperature, °C: where it starts to soften (or melt), and how much it grows per degree (1/K, ×10⁻⁶). */
  softenC: number;
  expand: number;
  /** What kind of thing it is, and whether it melts, °C (what chars, or only goes soft, has no melting point). */
  family?: 'metal' | 'plastic' | 'composite' | 'rubber' | 'ceramic' | 'wood' | 'liquid' | 'other';
  meltC?: number;
  /** The hottest it should work at for long, °C. */
  hotC?: number;
  /** How much of its strength is left when hot: [°C, share]. Without it, a straight line down to softenC. */
  hot?: [number, number][];
  /** Where it parts, and what it stands millions of times over (a polished bar, loaded both ways), MPa. */
  ultimate?: number;
  fatigue?: number;
  /** How well heat goes through it, W/m·K, and how much it takes to warm it, J/kg·K. */
  conducts?: number;
  heats?: number;
}

/** Room temperature, °C: the standard environment. Other temperatures belong to the material, not to the shape. */
export const ROOM_C = 20;
/** Ordinary handbook figures, rounded: good for how a thing moves, not for a certificate. */
const FIRST: Matter[] = [
  { id: 'plastic', name: 'Plastic (PLA)', density: 1240, friction: 0.4, bounce: 0.35, stiff: 3000, narrows: 0.36, strength: 45, clMax: 1.2, cl0: 0.1, cd0: 0.04, softenC: 60, expand: 68 },
  { id: 'abs', name: 'Plastic (ABS)', density: 1050, friction: 0.4, bounce: 0.4, stiff: 2000, narrows: 0.37, strength: 35, clMax: 1.2, cl0: 0.1, cd0: 0.04, softenC: 100, expand: 90 },
  { id: 'nylon', name: 'Nylon', density: 1140, friction: 0.25, bounce: 0.45, stiff: 1500, narrows: 0.39, strength: 40, clMax: 1.2, cl0: 0.1, cd0: 0.04, softenC: 190, expand: 80 },
  { id: 'rubber', name: 'Rubber', density: 1150, friction: 1, bounce: 0.75, stiff: 5, narrows: 0.45, strength: 8, clMax: 1.0, cl0: 0.1, cd0: 0.06, softenC: 180, expand: 200 },
  { id: 'foam', name: 'Foam', density: 60, friction: 0.7, bounce: 0.2, stiff: 5, narrows: 0.2, strength: 0.2, clMax: 1.1, cl0: 0.12, cd0: 0.06, softenC: 70, expand: 60 },
  { id: 'cardboard', name: 'Cardboard', density: 700, friction: 0.45, bounce: 0.1, stiff: 2000, narrows: 0.3, strength: 15, clMax: 1.1, cl0: 0.1, cd0: 0.05, softenC: 180, expand: 40 },
  { id: 'plywood', name: 'Plywood', density: 600, friction: 0.45, bounce: 0.3, stiff: 8000, narrows: 0.3, strength: 30, clMax: 1.15, cl0: 0.1, cd0: 0.045, softenC: 180, expand: 30 },
  { id: 'pine', name: 'Pine', density: 500, friction: 0.45, bounce: 0.35, stiff: 9000, narrows: 0.35, strength: 40, clMax: 1.15, cl0: 0.1, cd0: 0.045, softenC: 180, expand: 30 },
  { id: 'oak', name: 'Oak', density: 720, friction: 0.45, bounce: 0.4, stiff: 11000, narrows: 0.35, strength: 60, clMax: 1.15, cl0: 0.1, cd0: 0.045, softenC: 180, expand: 30 },
  { id: 'aluminium', name: 'Aluminium', density: 2700, friction: 0.45, bounce: 0.5, stiff: 69000, narrows: 0.33, strength: 240, clMax: 1.2, cl0: 0.1, cd0: 0.035, softenC: 600, expand: 23 },
  { id: 'steel', name: 'Steel', density: 7850, friction: 0.45, bounce: 0.55, stiff: 200000, narrows: 0.3, strength: 250, clMax: 1.2, cl0: 0.1, cd0: 0.035, softenC: 1300, expand: 12 },
  { id: 'brass', name: 'Brass', density: 8500, friction: 0.35, bounce: 0.5, stiff: 100000, narrows: 0.34, strength: 200, clMax: 1.2, cl0: 0.1, cd0: 0.035, softenC: 900, expand: 19 },
  { id: 'glass', name: 'Glass', density: 2500, friction: 0.4, bounce: 0.6, stiff: 70000, narrows: 0.22, strength: 35, crush: 700, clMax: 1.2, cl0: 0.1, cd0: 0.03, softenC: 600, expand: 9 },
  { id: 'concrete', name: 'Concrete', density: 2400, friction: 0.65, bounce: 0.2, stiff: 30000, narrows: 0.2, strength: 3, crush: 30, clMax: 1.1, cl0: 0.1, cd0: 0.055, softenC: 1000, expand: 10 },
  { id: 'stone', name: 'Stone', density: 2700, friction: 0.6, bounce: 0.3, stiff: 50000, narrows: 0.25, strength: 10, crush: 130, clMax: 1.1, cl0: 0.1, cd0: 0.055, softenC: 900, expand: 8 },
  { id: 'ceramic', name: 'Ceramic', density: 2300, friction: 0.45, bounce: 0.5, stiff: 70000, narrows: 0.22, strength: 40, crush: 400, clMax: 1.2, cl0: 0.1, cd0: 0.03, softenC: 1100, expand: 6 },
  { id: 'ice', name: 'Ice', density: 917, friction: 0.04, bounce: 0.2, stiff: 9000, narrows: 0.33, strength: 1, crush: 5, clMax: 1.2, cl0: 0.1, cd0: 0.03, softenC: 0, expand: 50 },
  { id: 'fabric', name: 'Cloth (cotton)', density: 450, friction: 0.5, bounce: 0.02, stiff: 50, narrows: 0.3, strength: 25, clMax: 1.1, cl0: 0.1, cd0: 0.06, softenC: 150, expand: 20 },
  { id: 'leather', name: 'Leather', density: 860, friction: 0.6, bounce: 0.1, stiff: 100, narrows: 0.4, strength: 20, clMax: 1.1, cl0: 0.1, cd0: 0.06, softenC: 120, expand: 40 },
  { id: 'wax', name: 'Wax', density: 900, friction: 0.35, bounce: 0.1, stiff: 200, narrows: 0.4, strength: 1.5, clMax: 1.15, cl0: 0.1, cd0: 0.045, softenC: 45, expand: 250 },
];

/** Every material there is: the first ones, which saved models name, and the library's grades. */
export const MATTER: Matter[] = [...FIRST.map((m) => ({ ...m, ...MORE[m.id] })), ...GRADES];

export const DEFAULT_MATTER = 'plastic';

export const matterById = (id: string | undefined): Matter | undefined => MATTER.find((m) => m.id === id);

/** The material a name means ("6061-T6", "cast iron", "steel-4340"); undefined when nothing here is like it. */
export function matterNamed(name: string): Matter | undefined {
  const text = name.trim().toLowerCase();
  return matterById(text) ?? MATTER.find((m) => m.name.toLowerCase() === text) ?? matterById(WORDS.find(([re]) => re.test(text))?.[1]);
}

/** The share of its strength a material has left at a temperature: from its own hot figures, else a straight line down to where it softens. */
export function strengthLeft(m: Pick<Matter, 'softenC' | 'hot'>, atC: number): number {
  if (atC <= ROOM_C) return 1;
  if (atC >= m.softenC) return 0;
  const line = m.hot ?? [[ROOM_C, 1], [m.softenC, 0]];
  const next = line.findIndex(([c]) => c >= atC);
  if (next < 0) return line[line.length - 1][1];
  const [[c0, k0], [c1, k1]] = [line[next - 1], line[next]];
  return k0 + ((k1 - k0) * (atC - c0)) / (c1 - c0);
}

/**
 * What a temperature does to a material: whether it is at or past its softening point, and how much of its stiffness and
 * strength is left. A threshold, not a thermal simulation: nothing here works out how a part heats up, how heat flows
 * through it, or how long it takes. At room temperature (20 °C) everything is at full strength.
 */
export interface Warmth {
  /** The temperature it was asked about, °C. */
  atC: number;
  /** Its softening point, °C. */
  softenC: number;
  /** At or past the softening point: it has given up its stiffness and strength. */
  soft: boolean;
  /** How much of its strength is left: 1 at room temperature and below, down to 0 at the softening point. */
  keeps: number;
  /** How much of its stiffness is left: that goes more slowly. */
  stiffKeeps: number;
}

/**
 * How a material holds up at a temperature: soft once it reaches its softening point, and steadily weaker as it gets
 * there from room temperature (by its own hot figures where it has them, else a straight line from 20 °C to softenC).
 */
export function warmthOf(m: Pick<Matter, 'softenC' | 'hot'>, atC: number): Warmth {
  const span = Math.max(1, m.softenC - ROOM_C);
  const line = atC <= ROOM_C ? 1 : Math.max(0, Math.min(1, (m.softenC - atC) / span));
  return { atC, softenC: m.softenC, soft: atC >= m.softenC, keeps: Number(strengthLeft(m, atC).toPrecision(3)), stiffKeeps: Number(line.toPrecision(3)) };
}

/** How much a part has grown at a temperature, mm per mm: (atC - 20) × expansion × 10⁻⁶. */
export const growthAt = (m: Pick<Matter, 'expand'>, atC: number) => (atC - ROOM_C) * m.expand * 1e-6;

/** A shape's own figures: its material's, with whatever the shape sets for itself. */
export function matterOf(body: Body3D): Matter {
  const p = body.physical ?? {};
  const base = matterById(p.madeOf) ?? matterById(DEFAULT_MATTER)!;
  return { ...base, density: p.density ?? base.density, friction: p.friction ?? base.friction, bounce: p.bounce ?? base.bounce, clMax: p.cl ?? base.clMax, cl0: p.cl0 ?? base.cl0, cd0: p.cd ?? base.cd0 };
}
