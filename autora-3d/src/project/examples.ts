/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import design from '../../examples/engine/design.json';
import assembly from '../../examples/engine/main.asm.json';
import barrel from '../../examples/engine/parts/barrel.json';
import camshaft from '../../examples/engine/parts/camshaft.json';
import casing from '../../examples/engine/parts/case.json';
import crankshaft from '../../examples/engine/parts/crankshaft.json';
import exhaust from '../../examples/engine/parts/exhaust_valve.json';
import head from '../../examples/engine/parts/head.json';
import idler from '../../examples/engine/parts/idler.json';
import intake from '../../examples/engine/parts/intake_valve.json';
import piston from '../../examples/engine/parts/piston.json';
import rod from '../../examples/engine/parts/rod.json';
import rodTest from '../../examples/engine/rod.test.json';
import run from '../../examples/engine/run.tab.json';
import rotary from '../../examples/rotary/design.json';
import rotaryAssembly from '../../examples/rotary/main.asm.json';
import rotaryHousing from '../../examples/rotary/parts/housing.json';
import rotaryRotor from '../../examples/rotary/parts/rotor.json';
import rotaryShaft from '../../examples/rotary/parts/shaft.json';
import rotaryRun from '../../examples/rotary/run.tab.json';
import { DesignError } from './fault';

/** Whole designs that work, for an agent to read before it writes one like it. */
export const EXAMPLES: Record<string, { about: string; files: Record<string, unknown> }> = {
  engine: {
    about: 'A single-cylinder four-stroke engine that starts and runs on its own burning petrol: ready-made gears, cams and a crank, joints in a closed loop, springs, a scene with gas and a load, and a strength test',
    files: {
      'design.json': design, 'main.asm.json': assembly, 'run.tab.json': run, 'rod.test.json': rodTest,
      'parts/case.json': casing, 'parts/barrel.json': barrel, 'parts/head.json': head, 'parts/crankshaft.json': crankshaft, 'parts/rod.json': rod, 'parts/piston.json': piston,
      'parts/idler.json': idler, 'parts/camshaft.json': camshaft, 'parts/intake_valve.json': intake, 'parts/exhaust_valve.json': exhaust,
    },
  },
  rotary: {
    about: 'A rotary engine in five short files, written with formulas and nothing ready-made for it: its case and rotor drawn as curves, three chambers given only as how big they are at each angle of the shaft, their ports as areas, and petrol burning in them. Any other machine that shuts in a gas or a liquid is written this way',
    files: { 'design.json': rotary, 'main.asm.json': rotaryAssembly, 'run.tab.json': rotaryRun, 'parts/housing.json': rotaryHousing, 'parts/rotor.json': rotaryRotor, 'parts/shaft.json': rotaryShaft },
  },
};

export function exampleFiles(name: string): Record<string, unknown> {
  if (!Object.hasOwn(EXAMPLES, name)) throw new DesignError(`There is no example called "${name}".`, `Examples: ${Object.keys(EXAMPLES).join(', ')}`);
  return EXAMPLES[name].files;
}
