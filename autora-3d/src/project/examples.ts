/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import controlAsm from '../../examples/control/main.asm.json';
import controlBattery from '../../examples/control/parts/battery_box.json';
import controlBoard from '../../examples/control/parts/board_box.json';
import controlDesign from '../../examples/control/design.json';
import controlElectronics from '../../examples/control/electronics.json';
import controlRun from '../../examples/control/run.tab.json';
import controlStand from '../../examples/control/parts/stand.json';
import controlWheel from '../../examples/control/parts/wheel.json';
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
import rotaryBolts from '../../examples/rotary/parts/bolts.json';
import rotaryCover from '../../examples/rotary/parts/cover.json';
import rotaryDesign from '../../examples/rotary/design.json';
import rotaryExhaust from '../../examples/rotary/parts/exhaust.json';
import rotaryFlywheel from '../../examples/rotary/parts/flywheel.json';
import rotaryHousing from '../../examples/rotary/parts/housing.json';
import rotaryInlet from '../../examples/rotary/parts/inlet.json';
import rotaryMainAsm from '../../examples/rotary/main.asm.json';
import rotaryPlan from '../../examples/rotary/plan.json';
import rotaryPlug from '../../examples/rotary/parts/plug.json';
import rotaryRotor from '../../examples/rotary/parts/rotor.json';
import rotaryRunTab from '../../examples/rotary/run.tab.json';
import rotarySeals from '../../examples/rotary/parts/seals.json';
import rotaryShaft from '../../examples/rotary/parts/shaft.json';
import winchBolts from '../../examples/winch/parts/bolts.json';
import winchCrank from '../../examples/winch/parts/crank.json';
import winchCrankTest from '../../examples/winch/crank.test.json';
import winchDesign from '../../examples/winch/design.json';
import winchDrum from '../../examples/winch/parts/drum.json';
import winchFrame from '../../examples/winch/parts/frame.json';
import winchMainAsm from '../../examples/winch/main.asm.json';
import winchPlan from '../../examples/winch/plan.json';
import winchRunTab from '../../examples/winch/run.tab.json';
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
  control: {
    about: 'A wheel that holds the speed a dial asks for: the shortest design with electronics in it, to learn electronics.json from. What feeds it, a control, a sensor, a motor with its driver, and a program of four lines; a scene whose "hands" turn the dial while a load comes on',
    files: {
      'design.json': controlDesign, 'main.asm.json': controlAsm, 'electronics.json': controlElectronics, 'run.tab.json': controlRun,
      'parts/stand.json': controlStand, 'parts/wheel.json': controlWheel, 'parts/battery_box.json': controlBattery, 'parts/board_box.json': controlBoard,
    },
  },
  winch: {
    about: 'A hand winch: the shortest design that has everything in it, to learn the format from. A plan (targets, jobs and the parts that do them, sums held against checks), params, parts with holes for one another, joints with one following the other, a scene with a load, and a strength test',
    files: {
      'plan.json': winchPlan, 'design.json': winchDesign, 'main.asm.json': winchMainAsm, 'parts/frame.json': winchFrame, 'parts/bolts.json': winchBolts,
      'parts/crank.json': winchCrank, 'parts/drum.json': winchDrum, 'run.tab.json': winchRunTab, 'crank.test.json': winchCrankTest,
    },
  },
  rotary: {
    about: 'A whole rotary engine written with formulas and nothing ready-made for it: case, cover, ports, plug, bushes, bolts, shaft, flywheel, rotor and its corner strips; three chambers given only as how big they are at each angle of the shaft, their ports as areas, and petrol burning in them until it runs by itself. Any other machine that shuts in a gas or a liquid is written this way',
    files: {
      'plan.json': rotaryPlan, 'design.json': rotaryDesign, 'main.asm.json': rotaryMainAsm, 'parts/housing.json': rotaryHousing, 'run.tab.json': rotaryRunTab,
      'parts/cover.json': rotaryCover, 'parts/plug.json': rotaryPlug, 'parts/inlet.json': rotaryInlet, 'parts/exhaust.json': rotaryExhaust,
      'parts/bolts.json': rotaryBolts, 'parts/shaft.json': rotaryShaft, 'parts/flywheel.json': rotaryFlywheel, 'parts/rotor.json': rotaryRotor,
      'parts/seals.json': rotarySeals,
    },
  },
};

export function exampleFiles(name: string): Record<string, unknown> {
  if (!Object.hasOwn(EXAMPLES, name)) throw new DesignError(`There is no example called "${name}".`, `Examples: ${Object.keys(EXAMPLES).join(', ')}`);
  return EXAMPLES[name].files;
}
