/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What any machine of a kind must have done for it, whatever it is called: the jobs. A thing that has never been built is several
 * kinds at once, so its jobs are known before its shape is; a plan says for each which parts do it, or why none has to
 * (project/plan.ts holds the design to that). Nothing here is a part to copy: a job is what has to happen, never how.
 */
export interface KindNeeds {
  /** By name: the job, said so that whoever reads it can see whether a part does it. */
  jobs: Record<string, string>;
  /** What it must reach, with the usual figures where nobody said: these size everything else. */
  targets: string;
  /** One of these laws at least has to have been worked out. */
  sums: string;
}

/** Done in every machine that has more than one part. */
export const ALWAYS: Record<string, string> = {
  hold_together: 'a frame, case or body that every other part is held by',
  fasten: 'bolts, pins, welds or clips that hold the parts to it and let it be put together',
  control: 'what somebody starts, stops and sets it with',
};

const COOL = 'what carries its heat away: fins, a fan, a jacket, or air past it';
const OIL = 'what keeps the parts that rub apart: oil, grease, or a material that needs none';
const BEARINGS = 'bearings or bushes for everything that turns, on both sides of its load';

export const NEEDS: Record<string, KindNeeds> = {
  push_with_gas: {
    jobs: {
      shut_in: 'walls all round the gas: the case, and a cover at each end or a head',
      seal: 'rings, tips or a close gap where a moving wall meets a standing one',
      let_in: 'the way in for the fresh charge, open at the right time: a port or valve',
      let_out: 'the way out for what is spent, open at the right time: a port or valve and its pipe',
      feed: 'where the gas or the fuel and air come from: tank, carburettor or injector, or a bottle or boiler',
      light: 'what lights it: a spark plug or glow plug that reaches into the gas (or squeezing, for diesel)',
      turn_out: 'what the push turns or moves, and where that comes out: crank, eccentric or rod, with an end outside the case',
      carry_on: 'what carries it from one push to the next: a flywheel, or more chambers',
      start: 'what turns it the first time: a cord, a kick, a motor, a crank',
      bearings: BEARINGS, cool: COOL, oil: OIL,
    },
    targets: 'power (a cordless drill makes 0.5 kW, a scooter 3, a small car 60), speed, how long it runs, weight',
    sums: 'engine_power engine_cycles compressor turbine steam_piston stirling squeezed rotary_chamber',
  },
  push_with_liquid: {
    jobs: {
      shut_in: 'walls all round the liquid that stand its pressure',
      seal: 'rings or packings where something slides or turns through them',
      press: 'what gives it pressure: a pump, a plunger, a foot, or height',
      steer_flow: 'valves that send it where it is wanted and stop it running back',
      relief: 'what lets it off before something bursts',
      store: 'the tank it comes from and goes back to', pipes: 'pipes or drillings between them',
    },
    targets: 'force and travel, or flow and height; how fast; the pressure (3 to 6 bar water, 100 to 250 bar oil)',
    sums: 'displacement pump_power pipe_loss shut_in hole lever',
  },
  pass_on_turning: {
    jobs: {
      take_in: 'where the turning comes in, and how it is fixed to its shaft: key, splines, clamp',
      change: 'what changes its speed, its way or its place: gears, belt, chain, shaft',
      give_out: 'where it goes out, fixed to what it turns',
      keep_mesh: 'what holds gears at their distance, or a belt or chain tight',
      let_go: 'what lets the drive slip or part: a clutch, a freewheel, a loose belt (needed when the source must turn before the load, or the load may run ahead)',
      bearings: BEARINGS, hold_along: 'collars, circlips or shoulders that stop each shaft sliding along', oil: OIL,
    },
    targets: 'torque and speed at each end; how many hours',
    sums: 'gears gear_pair planet_gears worm_gear chain belt_grip turning twist bearing_life disc_clutch cone_clutch',
  },
  move_in_a_pattern: {
    jobs: {
      take_in: 'what drives it, and where', guide: 'links, slides or cams that force the path', pivots: 'a pin or slide at every joint, with an eye on both parts',
      bring_back: 'what takes it back to the start: a spring, its weight, or the other half of the turn', stops: 'what ends its travel before something hits',
    },
    targets: 'the path, how far, how often, and how hard it pushes there',
    sums: 'slider_crank four_bar geneva lever pin_in_eye coil_spring',
  },
  hold_up_a_load: {
    jobs: {
      take_load: 'where the load sits or hangs', carry_down: 'the members that take it to the ground', brace: 'what stops it leaning over sideways', stand: 'feet, anchors or a base wide enough',
    },
    targets: 'the load and where it sits, twice that if it can be dropped on; how far it may bend (length / 300)',
    sums: 'beam_rests beam_held_end beam_rests_spread beam_held_end_spread beam_fixed beam_fixed_spread buckling tipping sling footing',
  },
  hold_pressure: {
    jobs: { shut_in: 'the wall and both ends', seal: 'what seals every lid, window and pipe', way_in: 'how it is filled and emptied', relief: 'what lets it off before it bursts', stand: 'what it stands or hangs on' },
    targets: 'the pressure, how much it holds, hot or cold', sums: 'thin_wall ball_wall thick_wall dished_end tube_collapse ball_collapse',
  },
  fly: {
    jobs: {
      lift: 'wings, rotors or a bag of light gas big enough for the weight', steady: 'what turns it back into the wind: a tail plane and a fin, or a controller',
      roll: 'what tips it left and right: ailerons, or one side made to lift more', pitch: 'what puts its nose up and down: an elevator', yaw: 'what swings its nose: a rudder',
      push: 'what drives it through the air: propeller or jet, and the engine or motor behind it', energy: 'the fuel tank or battery, near its balance',
      land: 'wheels, skids, floats or a parachute that take the landing', carry: 'the body: seats, load, doors, a view out', controls: 'what the pilot moves and how that reaches the surfaces: stick, pedals, cables or rods',
    },
    targets: 'what it carries, speed, slowest speed, how far, how high, field length',
    sums: 'wing hover drag flies_far floating falls_through',
  },
  push_by_jet: {
    jobs: { jet: 'the chamber and nozzle', store: 'tanks for what it throws out', feed: 'what brings it to the chamber at pressure', carry_push: 'the frame that takes the push up through it', steady: 'what keeps it pointing: fins, or its weight ahead', shut_in: 'the skin and ends', come_down: 'how it comes back, or why it does not' },
    targets: 'thrust against its weight (1.2 to 1.6), what it carries, the speed it must gain', sums: 'jet_nozzle rocket choked jet_engine',
  },
  float_or_dive: {
    jobs: { float: 'a hull or floats that push away enough water', upright: 'width or a keel that keep it upright', push: 'propeller, sail, oars or a line', turn: 'a rudder or a second propeller', dry: 'a deck, bulkheads or a pump that keep water out', carry: 'where the load or the crew goes' },
    targets: 'what it carries, speed, the waves it must stand', sums: 'floating hull depth',
  },
  roll_along: {
    jobs: {
      carry: 'the deck, seat or bed the load or rider is on, and what holds them there', wheels: 'wheels and tyres for the ground it meets', bearings: BEARINGS,
      drive: 'what turns the wheels, and how that gets to them', steer: 'how it turns, and what the rider does for that',
      stop: 'brakes that stop it from full speed, and what works them', soften: 'springs or tyres that take the bumps', controls: 'the throttle, brake and steering within reach of hands or feet',
    },
    targets: 'rider or load (75 kg an average adult, 95 a big one with a bag), top speed, steepest slope (8% a hill, 15% a steep one), stopping distance, how far on one fill',
    sums: 'driving braking disc_brake round_a_bend tipping',
  },
  worked_by_a_person: {
    jobs: {
      push_on: 'what each hand or foot works: pedals, a bar, a handle, and room for it all the way round', body: 'where the body is held against its own push: a seat, a deck, a strap, feet on the ground',
      pass_on: 'how that push becomes the motion it is for', dead_points: 'what carries it past the points where the push does nothing: weight, a second push at another angle, or a spring',
      let_run: 'what lets hands or feet rest while it runs on: a freewheel or a ratchet (or why it may drive them)', fit_people: 'what moves to fit a small user and a big one', guard: 'what keeps fingers, hair and clothes out of it',
    },
    targets: 'who (75 kg, 1.55 to 1.90 m), how long at a stretch, the power (75 W all day, 150 for an hour), the pace',
    sums: 'person_power hand_or_foot body_sizes',
  },
  keep_time_or_measure: {
    jobs: { beat: 'what swings, or what moves with the thing measured', keep_going: 'what gives back what each swing loses', store: 'the spring, weight or battery', count: 'the wheels between them', show: 'hands, a dial, a pointer or a scale', set: 'how it is wound, set and zeroed', shut_in: 'the case and the glass' },
    targets: 'how exact, how long on one winding, how big', sums: 'balance_wheel pendulum clock_train strain_gauge spring_and_weight lever',
  },
  shed_heat: {
    jobs: { source: 'what makes the heat, or gives it', path: 'the metal, paste or liquid it goes through', skin: 'fins, a radiator or a surface big enough', move_air: 'what moves the air or the water past it', keep_in: 'what keeps the heat in where it is wanted' },
    targets: 'the watts, the hottest it may get, the warmest day', sums: 'wall_heat film_heat fin heat_exchanger chip glow warming heat_pump cools_in_time',
  },
  run_on_electricity: {
    jobs: {
      supply: 'the battery, mains or panel, with room for it', protect: 'a fuse or breaker by the supply', switch: 'what turns it on and off',
      use: 'the motor, heater, lamp or magnet that does the work', wires: 'wires thick enough, and the way they run',
      think: 'the board that decides, and the sensors it reads (needed when it must react, regulate or be steered from afar)', drive_it: 'what lets a small signal switch a big current: a motor driver, relay or transistor',
      charge: 'how the battery is filled again', house: 'the box that keeps fingers and water off it',
    },
    targets: 'the watts it gives and for how long, the voltage, what it must react to', sums: 'dc_motor motor_size battery wire_ohms current electromagnet',
  },
  go_fast_or_shake: {
    jobs: { balance: 'its weight even about its axis, and how that is put right', guard: 'what stops the pieces if it bursts', mount: 'what keeps its shaking out of the rest', bearings: BEARINGS },
    targets: 'top speed, how smooth, how loud', sums: 'spin_disc spin_ring out_of_balance shaft_whirl shaken spring_and_weight',
  },
};

/** A kind's jobs, and those every machine has. */
export const jobsOf = (kinds: string[]): Record<string, string> => Object.assign({}, ALWAYS, ...kinds.map((k) => NEEDS[k]?.jobs ?? {}));
