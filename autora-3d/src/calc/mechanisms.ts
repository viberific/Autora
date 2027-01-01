/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalcError } from './calc';
import { isObject, list } from './sheet';

/**
 * Ways to turn one motion, or one form of energy, into another: what a designer runs through before drawing something that does not
 * exist yet. Each says what goes in and what comes out, what it is good at, where it lets you down, and the laws that size it. They
 * are elements, never machines: a new machine is a chain of them from what drives it to what it has to do.
 */
interface Way { from: string; to: string; good: string; watch: string; laws: string }

/** The motions and powers a chain is made of. */
export const ENDS: Record<string, string> = {
  turning: 'going round, on and on', one_way: 'going round one way only', rocking: 'to and fro about a pin', sliding: 'to and fro in a line', steps: 'moving, then standing still, over and over',
  push: 'a steady push in a line', path: 'a path of its own shape', gas: 'gas under pressure', liquid: 'liquid under pressure', current: 'electric current', fuel: 'fuel to burn', heat: 'heat',
  hands: 'somebody\'s hands and arms', feet: 'somebody\'s legs', wind: 'moving air', water: 'moving or falling water', weight: 'something heavy let down', spring: 'a wound or squeezed spring', signal: 'a small signal', air_thrust: 'a push on the air', rolling: 'rolling along the ground', stopped: 'stopped, its energy gone as heat', held: 'held where it is with no effort',
};

export const WAYS: Record<string, Way> = {
  crank_and_rod: { from: 'sliding rocking', to: 'turning', good: 'simple, strong, goes either way round', watch: 'two dead points each turn with no turning force: a flywheel, a second crank at 90°, or legs that carry it over', laws: 'slider_crank four_bar flywheel_energy' },
  crank_backwards: { from: 'turning', to: 'sliding rocking', good: 'smooth, any stroke', watch: 'speed is fastest in the middle and the push without end at the ends', laws: 'slider_crank four_bar' },
  one_way_clutch: { from: 'rocking', to: 'one_way steps', good: 'every stroke of any length drives; two worked in turn drive all the time; no dead points', watch: 'it drives in pulses, slips a few degrees before it bites, and takes the peak torque on a few rollers or teeth', laws: 'lever turning press_roller spring_and_weight' },
  freewheel: { from: 'turning', to: 'one_way', good: 'lets the wheel run ahead of what drives it', watch: 'no engine braking and no reverse through it', laws: 'turning press_roller' },
  strap_on_a_drum: { from: 'sliding hands', to: 'rocking one_way', good: 'light, any length of pull, winds itself back with a flat spring', watch: 'pulls only: something must take it back, and it wants a one-way clutch to go on', laws: 'belt_grip flat_spiral_spring turning' },
  lever: { from: 'hands feet push rocking', to: 'rocking push', good: 'force for distance, whichever is wanted', watch: 'hands give 150 N for hours and 300 N for a few pulls, over 0.3 to 0.4 m', laws: 'lever beam_held_end' },
  pedals: { from: 'feet', to: 'turning', good: '75 to 150 W for hours, 300 W for minutes, at 60 to 90 turns a minute', watch: 'legs push down and hardly up: feet held on, or two cranks opposite', laws: 'turning' },
  hand_crank: { from: 'hands', to: 'turning', good: '50 to 100 W, both arms', watch: 'arms tire in minutes above that', laws: 'turning' },
  rack_and_pinion: { from: 'turning', to: 'sliding', good: 'exact, any length, works backwards', watch: 'nothing holds it when you let go', laws: 'gears' },
  pinion_on_rack: { from: 'sliding', to: 'rocking turning', good: 'exact, the same force all the way', watch: 'as long as the stroke', laws: 'gears' },
  screw: { from: 'turning', to: 'push sliding held', good: 'great force from a small torque, and it can hold by itself', watch: 'slow, and loses half to three quarters to rubbing', laws: 'lift_screw' },
  cam: { from: 'turning', to: 'sliding rocking path', good: 'any motion you like, timed to the turn', watch: 'pushes one way: a spring must follow it, and it wears at the nose', laws: 'coil_spring press_roller' },
  geneva_wheel: { from: 'turning', to: 'steps', good: 'exact steps, locked in between', watch: 'jerks at speed', laws: 'geneva' },
  ratchet: { from: 'rocking sliding', to: 'steps held', good: 'holds what it has won', watch: 'moves on only by whole teeth; noisy', laws: 'lever pin_in_eye' },
  linkage: { from: 'rocking turning', to: 'path rocking', good: 'pins only: strong, dirt does not stop it', watch: 'the path is only nearly what you want; keep push angles over 40°', laws: 'four_bar pin_in_eye' },
  gears: { from: 'turning', to: 'turning', good: 'exact ratio, small, 97% a pair', watch: 'must be held at their distance to a tenth of a tooth, and oiled', laws: 'gears gear_pair bearing_life' },
  planet_gears: { from: 'turning', to: 'turning', good: 'big ratio in line, small, strong', watch: 'which of the three is held decides everything', laws: 'planet_gears' },
  worm: { from: 'turning', to: 'turning held', good: '5 to 60 to 1 round a corner, holds by itself when slow', watch: 'loses 20 to 60% as heat', laws: 'worm_gear' },
  bevel: { from: 'turning', to: 'turning', good: 'round a corner', watch: 'pushes along both shafts', laws: 'bevel_gears' },
  chain: { from: 'turning', to: 'turning', good: 'no slip, any distance, 97%, cheap', watch: 'wants tightening, a line within a degree, and a guard', laws: 'chain belt_length' },
  toothed_belt: { from: 'turning', to: 'turning', good: 'quiet, dry, no slip', watch: 'needs width at low speed: torque decides', laws: 'belt_grip belt_length turning' },
  smooth_belt: { from: 'turning', to: 'turning', good: 'slips before something breaks; loosened, it is a clutch', watch: 'grip is all it has: wrap over 150° on the small wheel', laws: 'belt_grip belt_length' },
  roller_on_tyre: { from: 'turning', to: 'rolling turning', good: 'nothing to line up', watch: 'slips when wet, wears the tyre', laws: 'rubbing turning' },
  thrown_out_clutch: { from: 'turning', to: 'turning', good: 'lets an engine idle and takes up by itself as it speeds up', watch: 'the speed it bites at must lie between idling and the engine\'s best torque', laws: 'spin_mass disc_clutch coil_spring' },
  plate_clutch: { from: 'turning', to: 'turning', good: 'lets go when told to, much torque in little room', watch: 'heat each time it slips: count the starts', laws: 'disc_clutch warming' },
  hollow_shaft_joint: { from: 'turning', to: 'turning', good: 'turning between shafts out of line', watch: 'one alone does not run evenly: two, in step', laws: 'twist pin_in_eye' },
  piston_engine: { from: 'fuel', to: 'turning', good: 'most power for its weight and hours on a tank', watch: 'cannot start under load or turn slowly: a clutch and a ratio', laws: 'engine_power engine_cycles slider_crank burning' },
  piston: { from: 'gas liquid', to: 'sliding push', good: 'force is pressure times area', watch: 'must be sealed, guided and let off', laws: 'shut_in thick_wall squeezed' },
  pump: { from: 'turning sliding', to: 'liquid gas', good: 'force carried round corners in a pipe', watch: 'every one leaks; needs a relief valve', laws: 'displacement pump_power compressor' },
  turbine_wheel: { from: 'water wind gas', to: 'turning', good: 'one moving part', watch: 'best at one speed only', laws: 'water_wheel wind_wheel turbine' },
  motor: { from: 'current', to: 'turning', good: 'full torque from standing, quiet, either way round', watch: 'sized by torque, not power: gear it to run fast; standing under load it burns', laws: 'dc_motor motor_size geared_load' },
  generator: { from: 'turning', to: 'current', good: 'a motor turned round', watch: 'holds back as hard as it gives', laws: 'dc_motor wire_in_field' },
  magnet_and_coil: { from: 'current', to: 'push sliding', good: 'quick, short strokes', watch: 'the pull goes with the square of the gap: a few millimetres at most', laws: 'electromagnet coil' },
  spring_store: { from: 'push turning', to: 'spring', good: 'gives back at once what was put in', watch: 'holds little: 100 J a kilogram', laws: 'coil_spring twist_spring spring_barrel' },
  spring_drive: { from: 'spring weight', to: 'turning push', good: 'needs nothing but winding', watch: 'gets weaker as it runs down; a weight does not', laws: 'spring_barrel pendulum lever' },
  flywheel: { from: 'turning', to: 'turning', good: 'evens out what comes in pushes', watch: 'heavy, slow to start, bursts at speed', laws: 'flywheel_energy spin_disc spinning_up' },
  driven_wheel: { from: 'turning one_way', to: 'rolling', good: 'the least effort on hard ground', watch: 'pushes no harder than grip times the weight on it', laws: 'driving braking' },
  propeller: { from: 'turning', to: 'air_thrust', good: 'big and slow wastes least', watch: 'tip under 0.7 of the speed of sound; keep people out of it', laws: 'hover wing' },
  rubbing_brake: { from: 'turning rolling one_way', to: 'stopped', good: 'any speed, any time', watch: 'all of it goes to heat in the disc or drum; wet it holds half', laws: 'disc_brake braking warming' },
  toggle: { from: 'push hands', to: 'push held', good: 'force without end near straight, and stays there', watch: 'travel goes to nothing where the force is', laws: 'lever sling' },
  over_centre_spring: { from: 'rocking', to: 'held steps', good: 'clicks between two places and stays', watch: 'snaps: soften the ends', laws: 'coil_spring lever' },
  servo: { from: 'signal current', to: 'rocking held', good: 'goes to an angle and holds it', watch: 'jitters under a load near its limit; takes current holding', laws: 'motor_size lever' },
  controller: { from: 'signal', to: 'current', good: 'decides, regulates, times, is changed without tools', watch: 'does what the program says, also when a sensor fails: say what it does then', laws: 'current wire_ohms chip' },
  heat_engine_outside: { from: 'heat', to: 'turning', good: 'burns anything, quiet', watch: 'heavy for its power, slow to start', laws: 'stirling steam_piston' },
};

/** Other words for them, the closest first: what somebody writes who has not seen the list. */
const SAID: [RegExp, string][] = [
  [/one.?way|freewheel|only forward/, 'one_way'], [/back.and.forth|to.and.fro|backwards and forwards|up.and.down|in.and.out|reciprocat|oscillat/, 'sliding rocking'],
  [/leg|foot|feet|pedal/, 'feet'], [/hand|arm|pull|row|grip|person|human/, 'hands'], [/petrol|gasoline|diesel|fuel|combust|propane/, 'fuel'], [/batter|electric|current|solar|mains/, 'current'],
  [/steam|air.press|compressed|gas|pneumat/, 'gas'], [/hydraul|oil|liquid/, 'liquid'], [/heat|hot|sun/, 'heat'], [/wind|breeze/, 'wind'], [/river|stream|wave|tide|water/, 'water'], [/weight|gravity|falling/, 'weight'], [/spring|clockwork|wound/, 'spring'],
  [/thrust|lift|propel|fly/, 'air_thrust'], [/roll|driv(e|ing) along|road|ground|move along|forward/, 'rolling'], [/stop|brake/, 'stopped'], [/hold|held|lock|latch/, 'held'], [/step|index|click/, 'steps'],
  [/swing|rock|tilt|flap|lever/, 'rocking'], [/slid|linear|straight|stroke/, 'sliding'], [/turn|spin|rotat|revol|wheel|shaft|round/, 'turning'], [/push|press|squeez|force|clamp/, 'push'], [/path|curve|walk/, 'path'], [/signal|sensor|button|switch/, 'signal'],
];
const meant = (words: string) => SAID.find(([like]) => like.test(words))?.[1].split(' ') ?? [];

/** The chains of up to three that get from one motion to another, shortest first. */
export function mechanism(given: unknown): unknown {
  const read: string[] = [];
  const ends = `from and to are among: ${Object.entries(ENDS).map(([k, v]) => `${k} (${v})`).join('; ')}.`;
  const split = typeof given === 'string' ? given.split(/\s+(?:in)?to\s+(?!and fro)/) : [];
  const asked: Record<string, unknown> = isObject(given) ? given : split.length === 2 ? { from: split[0], to: split[1] } : {};
  const say = (k: 'from' | 'to') => {
    const all = list(asked[k]).flatMap((t) => t.toLowerCase().split(/[\s,]+or[\s,]+|,\s*/)).map((t) => t.trim()).filter(Boolean).flatMap((t) => {
      const id = t.replace(/[\s-]+/g, '_');
      const near = Object.hasOwn(ENDS, id) ? [id] : meant(t.replaceAll('_', ' '));
      if (near.length && near[0] !== id) read.push(`${k} "${t}" read as ${near.join(' or ')}`);
      return near.length ? near : [id];
    });
    const odd = all.filter((t) => !Object.hasOwn(ENDS, t));
    if (odd.length) throw new CalcError(`No motion or power is called ${odd.map((o) => `"${o}"`).join(', ')}.`, ends);
    return all;
  };
  const [from, to] = [say('from'), say('to')];
  if (!from.length && !to.length) return { ways: Object.fromEntries(Object.entries(WAYS).map(([id, w]) => [id, `${w.from.replaceAll(' ', ' or ')} to ${w.to.replaceAll(' ', ' or ')}`])), ends: ENDS, use: 'mechanism { from: "rocking", to: "one_way" }: the ways, alone and in chains, with what sizes each.' };
  const goes = (w: Way, x: string) => w.from.split(' ').includes(x);
  const gives = (w: Way) => w.to.split(' ');
  const all = Object.entries(WAYS);
  if (!from.length || !to.length) return { ways: Object.fromEntries(all.filter(([, w]) => (from.length ? from.some((f) => goes(w, f)) : to.some((t) => gives(w).includes(t)))).map(([id, w]) => [id, w])) };
  const chains: string[][] = [];
  const direct = all.filter(([, w]) => from.some((f) => goes(w, f)) && to.some((t) => gives(w).includes(t))).map(([id]) => id);
  for (const [a, x] of all.filter(([, w]) => from.some((f) => goes(w, f)))) for (const [b, y] of all) {
    if (a === b || direct.includes(a) || direct.includes(b) || !gives(x).some((g) => goes(y, g))) continue;
    if (to.some((t) => gives(y).includes(t))) { chains.push([a, b]); continue; }
    for (const [c, z] of all) if (c !== a && c !== b && !direct.includes(c) && gives(y).some((g) => goes(z, g)) && to.some((t) => gives(z).includes(t))) chains.push([a, b, c]);
  }
  chains.sort((p, q) => p.length - q.length);
  const shown = chains.slice(0, direct.length ? 6 : 12);
  const used = [...new Set([...direct, ...shown.flat()])];
  if (!used.length) return { ways: {}, note: `Nothing here goes from ${from.join(' or ')} to ${to.join(' or ')} in three steps: name a motion in between.` };
  return {
    ...(read.length ? { read } : {}), ...(direct.length ? { directly: direct } : {}), ...(shown.length ? { in_steps: shown.map((c) => c.join(' -> ')) } : {}),
    ways: Object.fromEntries(used.map((id) => { const { good, watch, laws } = WAYS[id]; return [id, { good, watch, laws }]; })),
    then: 'Weigh two or three against the targets (weight, losses, whether it can start, hold and run back), choose one, say in the plan why, and size it with its laws.',
  };
}
