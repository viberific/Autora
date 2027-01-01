/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lawNamed } from './laws';
import { NEEDS } from './needs';
import { isObject } from './sheet';

/**
 * How to go about it, by what a machine has to do and never by what it is called: nothing here is a machine to copy. A new kind of
 * machine is several of these at once (an engine shuts in gas, turns a shaft, sheds heat, is flung about), so ask for those.
 * Every law named here exists (tests/engineering-3d.test.ts checks).
 */
interface Guide { for: string; words: string; do: string[]; laws: string; watch: string[] }

export const METHOD: string[] = [
  '1. Say what it must do in figures: force, speed, power, travel, how long, how hot, how big, how heavy. Guess what was not said, and say you did.',
  '2. Split it by what each piece does (guide lists the kinds). Find the one figure that sizes the rest: torque, pressure, or the power that must be shed as heat.',
  '3. Work the whole chain out in one work_out, unknowns and all: laws share names, any name can be the one asked for. best finds sizes, table compares materials.',
  '4. Read OUTSIDE and DISAGREES before the answers. Check the answer against something real of that kind (its weight, its speed, its pressure).',
  '5. Put the main sizes in design.json params as formulas of each other. Draw curves by formula, never as points worked out by hand.',
  '6. Make it move in a scene: joints, chambers for whatever is shut in, forces for any other push, loads for what it drives. Expect "no overlaps" and the figures from step 3.',
  '7. Take the loads the scene reports to the parts: work_out for wear, bearings and tiredness, a .test.json for each part that carries load.',
  'What no law covers, write as an equation of your own in work_out (its units are checked), say where it comes from, and say it was not checked.',
];

export const GUIDES: Record<string, Guide> = {
  push_with_gas: {
    for: 'gas that does work or is squeezed: engines of any shape, compressors, air motors, steam, air springs, nail drivers',
    words: 'engine piston rotary wankel combustion compressor steam air motor vane scroll stirling cylinder turbine expander pneumatic burn fuel petrol diesel gas fridge refrigerator motorcycle motorbike locomotive turbocharger supercharger sterling',
    do: [
      'Size: engine_power gives the volume from the power (mean_pressure 8 to 12 bar for petrol, 15 to 25 blown diesel, 3 to 7 air or steam). engine_cycles is the most it could ever make of its heat; expect half.',
      'The volume as a formula of the shaft or slider is the machine: a piston is area times slider; a rotor is rotary_chamber; vanes, scrolls and swash plates are formulas too. Write it once as a chamber\'s volume, and the push on every joint follows.',
      'A scene\'s chambers: { name, times (so many alike, `i` = 0, 1, 2... in their formulas), volume, gas, pressure, at, openings: [{ area, to, way }], burn: { fuel, lights, by, lasts }, walls, heat }. Ports and valves are areas: "900 mm^2 * open_between(shaft, 520 deg, 850 deg, 60 deg, 1080 deg)", or pi times the valve\'s width times its lift.',
      'Intake opening from a supply { pressure, at }; exhaust to "outside". Light a little before least volume: 20 to 30 deg of shaft, lasting 50 to 90 deg. A plain four-stroke piston engine can use the scene\'s own engine instead, which also tells knock.',
      'Start it with a drive that has starter: true, then release it; load the shaft (square for a fan, steady for a hoist) and expect settled_speed, power of chambers, peak_pressure of a chamber.',
    ],
    laws: 'engine_power engine_cycles rotary_chamber slider_crank squeezed compressor turbine steam_piston stirling burning choked warming',
    watch: ['Seals leak only if you say so: an opening of 1 to 3 mm^2 for each chamber. Without it a real one makes a tenth to a quarter less.', 'Peak pressure, not the mean, sizes pins, rods and case; it comes 10 to 20 deg after least volume.', 'About a third of the fuel\'s heat goes into the walls: see shed_heat.'],
  },
  push_with_liquid: {
    for: 'oil or water that pushes, is pumped or runs through pipes: presses, rams, diggers, pumps, water supply, brakes',
    words: 'hydraulic excavator pump press ram cylinder oil water pipe valve digger jack brake flow sprinkler irrigation dam turbine waterwheel tidal bulldozer',
    do: [
      'Pressure sizes it: 100 to 250 bar for oil gear, 3 to 6 bar for water pipes. Area is force over pressure; flow is area times speed; power is pressure times flow (displacement, pump_power).',
      'Pipes: 1 to 2 m/s sucking, 4 to 6 m/s pushing for oil, 1 to 3 m/s for water. pipe_loss says what is lost, asked for bore if that is what you want.',
      'A scene\'s chambers with liquid: "VG 46": one for each space, volume as a formula of its ram; openings between them or to a supply { pressure } are its valves and its pump. way: "in" is a check valve.',
      'Water that turns a wheel: water_wheel. Under-pressure on the way in boils it (spare in pump_power must stay above 2 to 3 m).',
    ],
    laws: 'pipe_loss pump_power displacement shut_in hole water_hammer along_a_stream depth water_wheel thin_gap',
    watch: ['A long ram buckles before it bends: buckling with ends 1 to 2.', 'Shutting a valve faster than quick in water_hammer adds its whole jump.', 'Oil at 10 °C is ten times thicker than at 60 °C: say at.'],
  },
  pass_on_turning: {
    for: 'gears, belts, chains, screws, clutches, shafts and bearings between what drives and what is driven',
    words: 'gear gearbox belt chain screw shaft clutch transmission differential planetary worm bearing coupling winch hoist drill lathe robot mixer grinder mill printer sewing escalator elevator conveyor windmill crusher washing waterwheel tidal turbocharger motorcycle bicycle',
    do: [
      'Torque sizes everything: turning, then each stage multiplies it. Up to 6 to 1 in a pair of gears, 10 in a planet set, 5 to 60 in a worm (which wastes 20 to 60%).',
      'Teeth: gear_pair checks bending and pitting; module about the cube root of (torque in N·m) times 0.6 in steel is a start. A shaft: shaft, or twist and stresses_together.',
      'Gears in a design: make gear with meshes, and joints that follow each other with the ratio (30 / 45, or below 0 where they turn opposite ways).',
      'Bearings: ball_bearing or bearing_life for rolling, oiled_bearing for plain (film_number over 0.1 floats), rubbing for dry.',
    ],
    laws: 'turning gears planet_gears worm_gear bevel_gears helical_gears belt_grip belt_length chain lift_screw disc_clutch cone_clutch key bearing_life oiled_bearing geared_load rolling_inside',
    watch: ['A motor through a big ratio feels its own weight, not the load\'s: geared_load.', 'Slanted teeth, worms and bevels push along the shaft: its bearings must take that.', 'A screw that must not run back needs holds over 1.'],
  },
  move_in_a_pattern: {
    for: 'linkages, cams, cranks, indexing and anything whose path matters: legs, wipers, grabs, looms, doors',
    words: 'linkage cam crank four-bar geneva ratchet walking leg arm gripper mechanism path scissor suspension folding excavator printer sewing automaton toy catapult trebuchet loom printing hinge latch lock key mousetrap trap spring umbrella pliers scissors stapler',
    do: [
      'Pick the motion: to and fro slider_crank, rocking four_bar, by steps geneva, any shape a cam. Draw it with a joint for each pin; close: true on the last pin of each ring.',
      'Drive one joint slowly in a scene and read travel, ratio and effort. "no stalls" says it goes all the way round.',
      'A part that must fit another all through a motion (a rotor, a lobe, a pocket for a moving pin): make fitted, with the motion as formulas of s.',
      'Then run it at speed: flung (slider_crank) grows with the square, and the scene\'s carried loads show it.',
    ],
    laws: 'slider_crank four_bar geneva lever rolling_inside gyro out_of_balance',
    watch: ['Near a dead point the push goes to nothing one way and without end the other: keep the push angle over 40 deg.', 'A cam needs a spring strong enough to follow it at top speed.'],
  },
  hold_up_a_load: {
    for: 'frames, bridges, cranes, shelves, towers, hooks, anything that must not break, bend too far or fall over',
    words: 'beam frame bridge crane tower truss building shelf bracket hook column stand roof wall foundation structure cable elevator lift hoist coaster ferris ladder chair furniture trebuchet excavator bow footbridge table bicycle scaffold mast tent',
    do: [
      'Loads first: weight, what it carries, wind (drag with 1.2 to 2 as its figure), and times 2 if it can be dropped on.',
      'Bending: a section law with a beam law, asked for height. Put the metal far from the middle (section_i, section_box, section_sandwich). Stiffness usually decides before strength: allow length / 300.',
      'What is pushed end to end: buckling; thin skins: shell_buckling. What is pulled: pull, hanging_cable, sling.',
      'Joins: bolt, weld, pin_in_eye, bolts_in_ring. Falling over: tipping and footing.',
      'best with least "weight" by the sizes and the material list gives the lightest that keeps every limit.',
    ],
    laws: 'section_i section_box section_round beam_rests beam_held_end beam_fixed bending buckling shell_buckling hole_in_strip step_in_shaft pin_in_eye bolts_in_ring endless_load crack tipping footing hanging_cable sling concrete_beam chances',
    watch: ['Anything loaded over a hundred thousand times fails at a third of its strength: endless_load, with the notch from step_in_shaft or hole_in_strip.', 'Welds lose a third of aluminium\'s strength, and all of a hardened steel\'s.'],
  },
  hold_pressure: {
    for: 'tanks, bottles, pipes, boilers, pressure hulls, windows in them, and vacuum',
    words: 'tank vessel boiler pressure bottle pipe submarine hull vacuum chamber dome window seal airlock',
    do: [
      'Thin (wall under a tenth of the radius): thin_wall, ball_wall, ends dished_end. Thick: thick_wall. Flat ends and windows: plate_round_held, and they come out ten times thicker.',
      'Pushed from outside (vacuum, deep water) it folds long before it yields: tube_collapse, ball_collapse.',
      'Safety 3.5 to 4 on parting for people near it, 1.25 to 1.5 on yield for flight tanks that are tested.',
      'Hot or very cold: give the material its at.',
    ],
    laws: 'thin_wall ball_wall thick_wall dished_end plate_round_held plate_round_rests tube_collapse ball_collapse depth bolts_in_ring crack heat_shock',
    watch: ['Test with water, never air: what a gas holds is let go as a blast.', 'Every hole needs the metal it lost put back round it.'],
  },
  fly: {
    for: 'wings, propellers, rotors, balloons, parachutes, gliders',
    words: 'aircraft airplane plane wing wind windmill propeller drone helicopter glider balloon parachute kite fan airship lift vacuum cleaner blower turbocharger arrow sail',
    do: [
      'wing gives area from weight and stall speed. lift_figure 0.4 to 0.6 cruising, 1.2 to 1.6 at most; bare 0.02 clean to 0.05 with struts. Its spar is a beam_held_end carrying half the weight times 3.8 or more.',
      'hover for anything that hangs on moving air: big slow rotors waste least. Keep tip under 0.7 of the speed of sound.',
      'Draw wings and blades with loft: foil_x, foil_y and turn for twist.',
      'Going up: air by air_density(height) in over_time. Coming down: falls_through. Floating: floating with density of the air less that of the gas (bundles).',
      'It must balance: its weight ahead of a quarter of the wing\'s depth, with a tail to hold it there.',
    ],
    laws: 'wing drag hover falls_through flies_far jet_engine floating gyro',
    watch: ['Small and slow (reynolds under 100000) wings do half as well: use bare 0.05 and most_lift 1.', 'Nothing here is proof enough for something that carries people.'],
  },
  push_by_jet: {
    for: 'rockets, jets, nozzles, thrusters, water jets, and getting about in space',
    words: 'rocket nozzle thrust orbit satellite spacecraft launch stage jet thruster space moon mars re-entry capsule',
    do: [
      'What speed must it gain? orbit and orbit_change; reaching low orbit from the ground takes about 9.4 km/s with drag and climbing. rocket turns that into full over empty weight for an exhaust speed; over about 6 km/s needs stages.',
      'jet_nozzle sizes the throat and exit for a thrust, from the chamber\'s pressure and heat and the gas\'s published gamma and R. Draw the inside as a turned profile with a line by formula. hot_nozzle says how hard the throat is heated: pipe_film for liquid behind the wall, or burns_away for one that chars.',
      'Tanks: hold_pressure, with the weight above it on a thin skin (shell_buckling). lifts of 1.2 to 1.6 at the start.',
      'The climb: over_time with height, speed and mass, gravity_at(height), and drag by air_density(height) and drag_mach(speed / air_sound(height)); when and stop for stages. A scene with a force along: "part" shows the start, the swing and the landing legs.',
      'Going round: glow sheds heat out there, since there is no air; sun_panel gives power.',
    ],
    laws: 'jet_nozzle choked nozzle_area gas_speed rocket orbit orbit_change hot_nozzle burns_away shock wedge_shock glow jet_engine',
    watch: ['What burns in it, and how it is guided, are not here and will not be: take the gas\'s published figures as given.', 'At sea level an exit thinned below 0.35 bar tears off the wall.', 'Learning and design only: no reason to build or fly one, least of all with people.'],
  },
  float_or_dive: {
    for: 'boats, buoys, submarines, floats',
    words: 'boat ship hull submarine buoy float raft kayak sail keel',
    do: ['floating: volume under water, then stands, which must be over nothing: 0.3 m or more for a small boat, 1 for one that carries sail.', 'hull for its speed and the water\'s drag; add as much again for waves near speed_most. Draw it with loft.', 'Diving: depth gives the pressure, then hold_pressure from outside.'],
    laws: 'floating hull depth drag tube_collapse ball_collapse hover', watch: ['Water loose inside takes away stands: divide the hold up.', 'Sea water wants bronze, 316 stainless, or paint and zinc: corrosion.'],
  },
  roll_along: {
    for: 'cars, bicycles, trains, carts, robots on wheels: driving, braking, turning',
    words: 'car vehicle bicycle train wheel cart truck motorbike motorcycle locomotive suspension brake steering tyre axle rover tractor coaster excavator skateboard',
    do: ['driving gives power for the top speed and torque for the steepest slope: size for whichever is worse. Drag area: 0.6 car, 0.35 cyclist, 6 truck.', 'braking and disc_brake: the stop, and how hot it leaves the disc. round_a_bend: slides before it tips.', 'Springs: spring_and_weight at 1 to 1.5 Hz for comfort, 2 to 3 for sport, damped 0.3. Tyres: tyre.', 'In a scene, drive the wheel joints and let it run on the ground or against loads.'],
    laws: 'driving braking disc_brake round_a_bend tipping spring_and_weight belt_grip', watch: ['Wheels only push as hard as grip times the weight on them.', 'Low speed is where torque and heat in the motor decide, not power.'],
  },
  worked_by_a_person: {
    for: 'bicycles, hand cranks, pumps, rowing, treadles, wheelchairs, tools and controls: anything legs, arms or hands push, hold or reach',
    words: 'bicycle bike pedal legs arms hand crank human person rider muscle treadle rowing rower wheelchair scooter skateboard manual lever handle foot exercise tricycle handcar wheelbarrow tool controls cockpit seat',
    do: ['person_power: what one body gives for how long. Legs give most; arms about half as much; both together tire the same heart, so add arms for short pushes, and where the legs are at a dead point.', 'hand_or_foot: the push for a power, its throw and its pace: legs 60 to 90 a minute, arms on a bar 30 to 60. Gear it so the pace stays there.', 'body_sizes: where hips, hands, knees and feet are for a small (1.55 m) and a big (1.90 m) user; what does not fit both is made to move.', 'In a scene: a push on the joint the hand or foot works, as a formula of its angle (legs: peak * abs(sin(crank.angle))), and an actor whose reach is checked.'],
    laws: 'person_power hand_or_foot body_sizes lever gears', watch: ['Two cranks have two dead points: set the second pair of pushes a quarter turn from the first.', 'Anything that runs back or runs on by itself (a fixed cog, a crank under load) hits whoever holds it: a freewheel or a ratchet.', 'Nothing may close on a finger: 25 mm clear or under 6 mm, and a guard on chains.'],
  },
  keep_time_or_measure: {
    for: 'watches, clocks, metronomes, scales, gauges, music, anything small and exact',
    words: 'watch clock pendulum balance hairspring escapement mainspring instrument scale gauge metronome music box precise small tiny violin guitar piano instrument telescope lens optics',
    do: [
      'What swings sets the time: balance_wheel with flat_spiral_spring for its hairspring, or pendulum. 28800 beats an hour is a modern watch, 18000 an old one, 3600 a long-case clock.',
      'Count back: clock_train from beats to the hands, each pair 6 to 10 to 1 with pinions of 7 or more. Energy: the swing loses power each time, and the mainspring (flat_spiral_spring and spring_barrel) must hold that for 40 hours or more, three quarters of it lost in the train.',
      'Draw in millimetres and hundredths: gears with form "clock", springs with strip and a spiral by formula. Put the hairspring on the balance\'s joint as its spring ("6.2e-7 N·m" for each radian).',
      'In a scene: step "0.5 ms", expect "period of balance near 0.25 s"; the escapement\'s kick is a force on the joint: "if(abs(balance) < 25 deg, 1.5e-8 N·m, 0 N·m) * sign(balance.speed)".',
    ],
    laws: 'balance_wheel flat_spiral_spring spring_barrel clock_train pendulum lever strain_gauge string growth',
    watch: ['Warmth: 1 °C on a plain steel hairspring is 11 seconds a day; a steel pendulum 0.5. Say so, or use invar.', 'At this size rubbing beats weight: pivots 0.1 mm across, hard steel on jewel.', 'How an escapement\'s teeth lock and let go is not worked out; its kick is put in as a force.'],
  },
  shed_heat: {
    for: 'cooling, heating, insulating, melting, drying, fridges, furnaces, brakes and electronics that get hot',
    words: 'heat cool radiator heatsink furnace oven boiler insulation fridge conditioner conditioning heat pump kettle exchanger hot temperature freeze solar thermal',
    do: [
      'How much: warming, rubbing, wire_ohms, or a scene\'s chambers. Then what carries it: wall_heat, pipe_heat, film_heat, glow, one after the other, since the worst of them decides.',
      'Films: still_air_film, stream_film, pipe_film with the gas or liquid as a bundle and of: "air". Or start with 5 to 10 still air, 50 a fan, 1000 water.',
      'More skin where the film is worst: fin. Two streams: heat_exchanger. In time: cools_in_time (even under 0.1) or soaks_in.',
      'For the drawn part: physics_heat, with heat put in and what blows on it.',
    ],
    laws: 'wall_heat pipe_heat film_heat glow still_air_film stream_film pipe_film fin heat_exchanger warming cools_in_time soaks_in heat_pump chip growth heat_shock',
    watch: ['Hot parts grow: growth against the gap round them (running_fit).', 'Over 300 °C glowing beats still air.'],
  },
  run_on_electricity: {
    for: 'motors, generators, magnets, batteries, heaters; and sensors, boards and programs: anything that must react, hold a value, follow a remote or run by itself',
    words: 'electric electronic remote controlled controller automatic arduino esp32 raspberry board program thermostat lamp alarm robot motor generator battery solenoid magnet coil servo robot loudspeaker sensor wire transformer solar relay maglev wind windmill printer elevator grinder mixer fan washing vacuum cleaner drone',
    do: ['motor_size from the steady torque, dc_motor for its speed, current and heat. Gear it so that it runs fast: a motor is sized by torque, not power.', 'battery from the energy with a third spare; wire_ohms for each wire.', 'When it must sense, decide or be steered: electronics.json (design_get example "control") says what feeds it, its controls, sensors and outputs, and its program in lines of formula. The board, pins, volts, fuse, wires and a list of parts to buy are worked out from that (design_run electronics), and a scene with "hands" runs the program with the machine. Every motor and sensor is a real one that can be bought: look up its figures and say where they are from.', 'Only switches, cells and motors: circuit in the assembly.', 'A pull from a magnet in a scene: a force whose effort is a formula of the gap, such as "-2 N * (3 mm / (slide + 1 mm))^2" (electromagnet).'],
    laws: 'dc_motor motor_size battery wire_ohms electromagnet coil magnet_gap wire_in_field mains_motor transformer capacitor rings_electric strain_gauge sun_panel geared_load chip', watch: ['Held still, a motor takes stall_torque\'s current and burns in seconds.', 'Magnets fade for good past their works_to.', 'A program does something safe when the radio, a sensor or the battery fails: say what, and try it in a scene (radio: "time < 5 s").', 'A big lithium battery can burn a house down: a finished pack with its protection board and charger, and say that a simulation does not prove it safe.'],
  },
  go_fast_or_shake: {
    for: 'what spins fast, is flung, shakes, rings or makes noise: flywheels, turbines, fans, washing machines, mounts, bells',
    words: 'vibration balance flywheel fast spin speed resonance noise shake turbine centrifuge whirl bell sound isolate violin guitar speaker coaster grinder catapult trebuchet throw washing bow arrow turbocharger',
    do: ['spin_disc and spin_ring: steel rims to about 200 m/s, the best fibre 800. out_of_balance for what is off centre.', 'shaft_whirl and spring_and_weight: run at under 0.7 or over 1.4 of what it shakes at. shaken says how much gets through a mount.', 'What rings: bar_rings, string, hollow_note; how loud: loudness.', 'In a scene, a step small enough: one part in fifty of a turn or of a swing.'],
    laws: 'spin_disc spin_ring out_of_balance shaft_whirl spring_and_weight shaken twisting_swing bar_rings string hollow_note loudness flywheel_energy gyro stopping_hard knock', watch: ['Twice as fast is four times the pull.', 'A disc with a hole, however small, is stressed twice what one without is.'],
  },
  very_small_or_big: {
    for: 'anything a hundred times smaller or bigger than usual, and copying a machine at another size',
    words: 'scale size miniature micro giant model scaled huge small bigger mems micromachine nano tiny accelerometer',
    do: ['Twice as long: 4 times the strength and skin, 8 times the weight, a quarter as many swings a second for its own bending in half... so small things are strong, quick and hard to keep turning; big ones sag under themselves and stay hot.', 'Small: rubbing, oil drag (thin_gap), liquid_edge and backlash decide; make shafts thin and gaps 1/500 of the size. Big: own weight, growth and shell_buckling decide; build in pieces that can be moved.', 'reynolds tells whether air or water acts as you are used to: under 2000 it is syrup.', 'Scenes, clearances and shapes here follow the size of the parts, from a tenth of a millimetre to a hundred metres.'],
    laws: 'thin_gap liquid_edge settles shell_buckling growth sizes_add_up', watch: ['A model at a tenth of the size flown at the same speed tells nothing about drag until reynolds matches.'],
  },
  choose_and_make: {
    for: 'which material, which process, which tolerances, what it costs to cut, bend, cast or print',
    words: 'material choose steel aluminium titanium plastic carbon make machining cast weld print bend sheet tolerance fit cost manufacture knife blade tool cut',
    do: ['choose_material, or a table over material: name in work_out: lightest beam for its stiffness (stiff^0.5 / density), lightest tie (strength / density).', 'Fits: fit, running_fit, press_fit. Sizes on top of each other: sizes_add_up. Cutting: cutting. Sheet: sheet_bend, punch. Casting and moulding: mould.', 'Walls: 0.8 mm printed, 2 mm moulded, 4 mm cast iron, 1 mm sheet. Inside corners take the cutter\'s radius.'],
    laws: 'cutting sheet_bend punch mould sizes_add_up fibre_mix growth chances', watch: ['A hundredth of a millimetre closer costs about twice as much: ask for it only where it runs or seals.'],
  },
};

/** Words that say nothing about which kind. */
const PLAIN = new Set('and the for that any its with machine machines device thing make made build design something works working'.split(' '));
const WORDS = Object.entries(GUIDES).map(([id, g]) => ({ id, words: new Set(`${id} ${g.words} ${g.for}`.toLowerCase().split(/[^a-z0-9]+/)) }));

/** The kinds that something said in words is, the likeliest first. */
export function kindsFor(words: string): string[] {
  const text = words.toLowerCase();
  const own = text.split(/[,;]| and /).map((t) => t.trim().replace(/\s+/g, '_')).filter((t) => Object.hasOwn(GUIDES, t));
  if (own.length) return own;
  const asked = text.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !PLAIN.has(w));
  const same = (x: string, a: string) => x === a || (a.length > 3 && (x === `${a}s` || `${x}s` === a || (x.length > 4 && a.length > 4 && (x.startsWith(a) || a.startsWith(x))) || (x.length > 3 && a.length > x.length + 2 && a.endsWith(x) && !(x === 'raft' && a.endsWith('craft')))));
  return WORDS.map((w) => ({ id: w.id, s: asked.reduce((s, a) => s + ([...w.words].some((x) => same(x, a)) ? 1 : 0), 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.id);
}

export function guide(given: unknown): unknown {
  const text = (isObject(given) ? String(given.for ?? given.words ?? '') : typeof given === 'string' ? given : '').toLowerCase();
  const list = Object.fromEntries(Object.entries(GUIDES).map(([id, g]) => [id, g.for]));
  if (!text.trim()) return { any_machine: METHOD, kinds: list, use: 'guide { for: "a steam winch" } gives those that fit.' };
  const ids = kindsFor(text);
  if (!ids.length) return { any_machine: METHOD, kinds: list, note: `No kind here names "${text}". If it is the name of a real thing, look it up first (web search) and see what it does; then ask for those kinds.` };
  return { any_machine: METHOD, ...Object.fromEntries(ids.map((id) => { const { do: steps, laws, watch } = GUIDES[id]; return [id, { do: steps, ...(NEEDS[id] ? { must_have: NEEDS[id].jobs } : {}), laws: Object.fromEntries(laws.split(' ').map((l) => [l, lawNamed(l)?.about ?? 'a ready sum'])), watch }]; })) };
}
