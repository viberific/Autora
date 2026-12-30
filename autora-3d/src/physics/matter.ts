/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D } from '../types';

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
}

/** Ordinary handbook figures, rounded: good for how a thing moves, not for a certificate. */
export const MATTER: Matter[] = [
  { id: 'plastic', name: 'Plastic (PLA)', density: 1240, friction: 0.4, bounce: 0.35, stiff: 3000, narrows: 0.36, strength: 45, clMax: 1.2, cl0: 0.1, cd0: 0.04 },
  { id: 'abs', name: 'Plastic (ABS)', density: 1050, friction: 0.4, bounce: 0.4, stiff: 2000, narrows: 0.37, strength: 35, clMax: 1.2, cl0: 0.1, cd0: 0.04 },
  { id: 'nylon', name: 'Nylon', density: 1140, friction: 0.25, bounce: 0.45, stiff: 1500, narrows: 0.39, strength: 40, clMax: 1.2, cl0: 0.1, cd0: 0.04 },
  { id: 'rubber', name: 'Rubber', density: 1150, friction: 1, bounce: 0.75, stiff: 5, narrows: 0.45, strength: 8, clMax: 1.0, cl0: 0.1, cd0: 0.06 },
  { id: 'foam', name: 'Foam', density: 60, friction: 0.7, bounce: 0.2, stiff: 5, narrows: 0.2, strength: 0.2, clMax: 1.1, cl0: 0.12, cd0: 0.06 },
  { id: 'cardboard', name: 'Cardboard', density: 700, friction: 0.45, bounce: 0.1, stiff: 2000, narrows: 0.3, strength: 15, clMax: 1.1, cl0: 0.1, cd0: 0.05 },
  { id: 'plywood', name: 'Plywood', density: 600, friction: 0.45, bounce: 0.3, stiff: 8000, narrows: 0.3, strength: 30, clMax: 1.15, cl0: 0.1, cd0: 0.045 },
  { id: 'pine', name: 'Pine', density: 500, friction: 0.45, bounce: 0.35, stiff: 9000, narrows: 0.35, strength: 40, clMax: 1.15, cl0: 0.1, cd0: 0.045 },
  { id: 'oak', name: 'Oak', density: 720, friction: 0.45, bounce: 0.4, stiff: 11000, narrows: 0.35, strength: 60, clMax: 1.15, cl0: 0.1, cd0: 0.045 },
  { id: 'aluminium', name: 'Aluminium', density: 2700, friction: 0.45, bounce: 0.5, stiff: 69000, narrows: 0.33, strength: 240, clMax: 1.2, cl0: 0.1, cd0: 0.035 },
  { id: 'steel', name: 'Steel', density: 7850, friction: 0.45, bounce: 0.55, stiff: 200000, narrows: 0.3, strength: 250, clMax: 1.2, cl0: 0.1, cd0: 0.035 },
  { id: 'brass', name: 'Brass', density: 8500, friction: 0.35, bounce: 0.5, stiff: 100000, narrows: 0.34, strength: 200, clMax: 1.2, cl0: 0.1, cd0: 0.035 },
  { id: 'glass', name: 'Glass', density: 2500, friction: 0.4, bounce: 0.6, stiff: 70000, narrows: 0.22, strength: 35, crush: 700, clMax: 1.2, cl0: 0.1, cd0: 0.03 },
  { id: 'concrete', name: 'Concrete', density: 2400, friction: 0.65, bounce: 0.2, stiff: 30000, narrows: 0.2, strength: 3, crush: 30, clMax: 1.1, cl0: 0.1, cd0: 0.055 },
  { id: 'stone', name: 'Stone', density: 2700, friction: 0.6, bounce: 0.3, stiff: 50000, narrows: 0.25, strength: 10, crush: 130, clMax: 1.1, cl0: 0.1, cd0: 0.055 },
  { id: 'ceramic', name: 'Ceramic', density: 2300, friction: 0.45, bounce: 0.5, stiff: 70000, narrows: 0.22, strength: 40, crush: 400, clMax: 1.2, cl0: 0.1, cd0: 0.03 },
  { id: 'ice', name: 'Ice', density: 917, friction: 0.04, bounce: 0.2, stiff: 9000, narrows: 0.33, strength: 1, crush: 5, clMax: 1.2, cl0: 0.1, cd0: 0.03 },
  { id: 'wax', name: 'Wax', density: 900, friction: 0.35, bounce: 0.1, stiff: 200, narrows: 0.4, strength: 1.5, clMax: 1.15, cl0: 0.1, cd0: 0.045 },
];

export const DEFAULT_MATTER = 'plastic';

export const matterById = (id: string | undefined): Matter | undefined => MATTER.find((m) => m.id === id);

/** A shape's own figures: its material's, with whatever the shape sets for itself. */
export function matterOf(body: Body3D): Matter {
  const p = body.physical ?? {};
  const base = matterById(p.madeOf) ?? matterById(DEFAULT_MATTER)!;
  return { ...base, density: p.density ?? base.density, friction: p.friction ?? base.friction, bounce: p.bounce ?? base.bounce, clMax: p.cl ?? base.clMax, cl0: p.cl0 ?? base.cl0, cd0: p.cd ?? base.cd0 };
}
