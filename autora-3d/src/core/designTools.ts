/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CALCS } from '../calc';
import { EXAMPLES } from '../project/examples';
import { MAKERS, PLACING } from '../project/makers';
import type { ToolSpec } from './tools';

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description: string) => ({ type: 'string', description });

/** The agent's tools for a model as a design: its files, and what is checked, tested, tried, kept and said about it. What they do is project/desk.ts. */
export const DESIGN_SPECS: ToolSpec[] = [
  {
    name: 'design_get',
    description:
      'The model as design files: text that says what it is, so measured things (a bracket, a mechanism, an enclosure) can be written, changed and checked by the numbers. Without file: the list of files with the parts, joints, params and what can be run (checks, saved tests, scenes). With file: that file\'s text. A model that was only modelled is written out whole. Read the files before you write any with design_set. With example: all the files of a machine that really runs, to learn the format from before writing one of your own: "winch" first (the shortest that has everything: a plan, parts, joints, a scene, a test), "control" for electronics (a sensor, a motor and the program between them), "rotary" for a whole engine all in formulas, "engine" for a four-stroke of many parts. With electronics, file "program.ino" (or "program.py", "remote.ino") gives its program written out for the real board.',
    inputSchema: obj({ file: text('One of its files, e.g. "design.json" or "parts/lever.json".'), example: { type: 'string', enum: Object.keys(EXAMPLES), description: 'A working design to read; the model is left alone.' } }),
    readOnly: true,
  },
  {
    name: 'design_set',
    description:
      'Write design files and make the model from them; the rest of the files stay as they are. Nothing changes if they do not compile: the reply says everything that is wrong, and keeps what you sent, so send only the files you put right. Near misses are read the way they were meant and told under "read". ' +
      'A small one, whole: {"design.json":{"format":"autora-3d/1","title":"Flap","assembly":"main.asm.json"},"main.asm.json":{"assembly":"Flap","use":[{"name":"base","part":"parts/base.json"},{"name":"flap","part":"parts/flap.json"}],"joints":[{"name":"hinge","kind":"revolute","a":"base","b":"flap","point":[0,0,20],"axis":[0,1,0],"limit":["0 deg","90 deg"]}]},"parts/base.json":{"material":"6061-T6","fixed":true,"shapes":[{"kind":"box","name":"base","x":30,"y":0,"width":80,"depth":40,"height":14,"elevation":0}]},"parts/flap.json":{"material":"abs","shapes":[{"make":"bar","name":"flap","width":38,"height":4,"from":[0,0,20],"to":[60,0,20]}]},"run.tab.json":{"format":"autora-3d/1","title":"Run","scenes":[{"title":"Open","duration":2,"steps":[{"t":0,"for":1,"drive":"hinge","to":"60 deg","most":"1 N·m"}],"expect":["no stalls","no overlaps"]}]}}. ' +
      'plan.json comes first for any machine: what it must do and have, held against the model at every change. { what, real (a thing that exists: its name) and facts: [{ what, is, from }] that were looked up, kinds: [...], targets: { speed: "30 km/h" }, jobs: { stop: { how, parts: ["disc"] }, soften: "none: why" }, sums: [{ name, laws, given, equations, find, check: ["stress < steel.strength / 2"] }] }; design_calculate { what: "plan" } gives one to fill in. ' +
      'design.json: { format: "autora-3d/1", title, params: { wall: { value: 3, unit: "mm", min, max } }, assembly: "main.asm.json" }. ' +
      'main.asm.json: { assembly, use: [{ name, part: "parts/x.json", at: [x, y, z], turn }], joints: [{ name, kind: "revolute" | "slider" | "ball" | "fixed", a: the holder ("part", "part.frame" or "ground"), b: what moves, point: [x, y, z], axis: [x, y, z], limit: [from, to], close, follows, ratio, bearing: { kind: "dry" | "greased" | "oiled" | "ball", across } }] }. ' +
      'parts/x.json: { part, material: "6061-T6" (any from design_calculate materials), friction, bounce, pressure (its tyre\'s, "80 psi"), madeBy: ["print"], fixed, soft (a flat sheet is then cloth, a long thin thing a rope; what it is drawn into holds it), shapes: [shape_add arguments with a name, { draw: shape_draw arguments }, or a ready-made { make, name, ... }], features: [{ tool: "shape_cut", args: { target: "@name", ... } }], frames: { pivot: { origin: [x, y, z] } }, checks: ["min_wall(2 mm)", "fits(220 mm, 220 mm, 250 mm)", "no_collisions(sweep: [lever])"] }. ' +
      'electronics.json, when it senses, decides or is steered: { does, power: { cells: "10s2p 18650" or adapter: "12 V", bms, charger, at: part }, board (left out: picked), controls: [{ name, kind, range, on: "remote" }], remote: { by: "esp-now" }, sensors: [{ name, is: "hall_switch", reads: a formula of the machine ("wheel.speed", "body.pitch"), per_turn }], outputs: [{ name, turns: joint, volts, speed or kv, torque or ohms, most, driver, by: "duty" | "amps", from: where its figures are from }], program: { every: "10 ms", keeps: { push: 0 }, does: ["off = want - speed", "motor = clamp(...)"] } }. You say what it must do; the circuit, pins, fuse, wires and shopping list are worked out. In a scene, hands: { throttle: "if(time > 1 s, 1, 0)" } works its controls and radio: "time < 5 s" cuts the remote. ' +
      'x.test.json: { title, target: 2, body: part, clamps: [{ name, faces: [[[x, y, z], ...]] }], forces: [{ name, faces: [[[x, y, z]]], force: [x, y, z] in N, or from: { scene: "run.tab.json", joint } for the hardest that joint pushes on it there }] }. ' +
      'x.tab.json: { format: "autora-3d/1", title, scenes: [{ title, duration, steps: [{ t, for, drive: joint, to, most, starter }, { t, release: joint }], expect: ["no stalls", "no overlaps", "turns of crank over 2", "settled_speed of crank over 1000 rpm", "load of big_end under 9 kN"], loads: [{ joint, steady, viscous, square }], chambers, forces, engine, outside, step }] }. ' +
      'chambers are the general way for any gas or liquid that is shut in and pushes (rotary, vane, scroll and air motors, compressors, pumps, rams, bellows, steam): [{ name, times, volume: a formula of the joints, gas or liquid, pressure, at, openings: [{ area: a formula, to: "outside" | another chamber | { pressure, at }, way: "in" | "out" }], burn: { fuel, lights: a condition, by: joint, lasts }, walls, heat }]; the push on every joint follows from the volume alone. ' +
      'forces are any other push (thrust, lift, a magnet, a kick): [{ on: part, at, push: [x, y, z], turn: [x, y, z], along: "part" | "world" } or { joint, effort }], each a formula of time, the joints (name, name.speed), the parts (name.x, .y, .z, .vx, .vy, .vz, .speed, .mass), the chambers (name.pressure) and the sums\' functions (air_density(body.z), open_between, if...). times: n writes one n times over with i = 0, 1, 2... "let" holds names of your own. ' +
      'Also to expect: "power of chambers", "peak_pressure of a", "least_pressure of a", "temperature of a", "flow of a", "period of joint", "inertia of joint", "speed of part", "value of", "highest of" and "lowest of" a sensor or anything its program works out. ' +
      'engine is the short way for a four-stroke of pistons only, petrol burning in its cylinders: { crank, bore, stroke, compression, cylinders: [{ piston: a slider, top: its reading at the top, fires: crank degrees, intake, exhaust: valve sliders }], valves: { intake, exhaust } (their size), manifold, spark, octane, from }, and then "power of engine", "efficiency of engine", "peak_pressure of engine", "knock of engine" can be expected. ' +
      `Ready-made shapes (make, and what each takes): ${Object.entries(MAKERS).map(([k, m]) => `${k} { ${m.takes} }`).join('; ')}. ${PLACING}. ` +
      'Give joints that follow each other for gears; a part on a gear, cam or shaft stays one solid (no bore) when the shaft is the same part, meeting it face to face. ' +
      'Any size may be a formula of the params ("wall * 2 + 1 mm"), and any outline a curve: { x: "r * cos(t)", y: "r * sin(t)", t: ["0 deg", "360 deg"] }, never points worked out by hand.',
    inputSchema: obj(
      {
        files: { type: 'object', description: 'By file name: the file as an object (or its text), or null to take it away.' },
        replace: { type: 'boolean', description: 'Start over: only these files, and a model made from nothing else.' },
      },
      ['files']
    ),
  },
  {
    name: 'design_run',
    description:
      'Run what the design says must hold, and report PASS or FAIL with figures: its plan (what is MISSING or WRONG against what it must do and have: not finished while either stands), its electronics (pins, wires, fuse, what to buy, and what would not work), a review of what was forgotten (parts drawn into each other, joints that do nothing, loose parts, no material, weight counted twice, gears that fight, what nothing proves), its checks (the thinnest wall, whether a part fits a size, whether parts run into each other anywhere in a joint\'s range), its saved strength tests, its scenes (joints driven, with what is expected of them), its build list with the parts laid out on a print bed, and make: the cut list worked out from the shapes (count, material, size, holes, weight), the sheets and lengths to cut them from, and the order it goes together in (export svg or dxf gives the cut files). One that cannot be worked out fails and says why. Changes nothing.',
    inputSchema: obj({
      what: { type: 'array', items: { type: 'string', enum: ['plan', 'electronics', 'review', 'checks', 'tests', 'scenes', 'build', 'make'] }, description: 'Default: all but build and make.' },
      only: text('Only the tests or scenes whose file or title has this in it.'),
      bed: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'The printer\'s bed and height, mm (default 220, 220, 250).' },
      sheet: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'make: the sheets to cut from, mm (default: the smallest usual size all fit on).' },
      length: { type: 'number', description: 'make: how long a board or bar is bought, mm (default 2400).' },
      cut: { type: 'number', description: 'make: what a cut takes, mm (default 3).' },
    }),
    readOnly: true,
  },
  {
    name: 'design_calculate',
    description:
      'Engineering worked out for you, with the physics, materials and units built in: use it instead of working anything out or remembering a figure. Start a machine with { what: "guide", with: { for: "what it is or has to do" } }: which laws, in what order, and what to watch, for anything from a watch to a rocket. what: "plan", with the same, gives plan.json to fill in: every job such a machine has to have done, so that nothing is forgotten. what: "mechanism", with: { from: "turning", to: "to and fro" } gives the ways to get from one motion to another, for a thing nobody has built before. ' +
      'what: "work_out" is one sum for the whole chain: { given: { power: "5 kW ± 0.2 kW", spin: "1500 rpm", steel: { material: "4140" } }, laws: ["turning", "section_round", "twist"], equations: ["stress = steel.strength / 8"], find: ["diameter in mm"] }. Any name can be the unknown, laws share names ({ law, as: "b", with: { its name: another } } keeps two apart), units are checked, and it says OUTSIDE where a law stops holding and DISAGREES where figures clash. It also takes over_time (how something changes: a climb, warming up, a swing), table (over sizes or materials) and best (the lightest, smallest or strongest that holds). what: "find" looks a law up by words; a law\'s own name gives or works out that one. ' +
      `Also ready sums, with only what for what each takes: ${Object.keys(CALCS).join(', ')}. material gives everything known of one (melting point, strength hot and cold, stiffness, weight, heat, fatigue); materials lists them; choose_material finds those that stand a load, heat and wet. Nothing named: the list. Prove the sizes afterwards with design_run.`,
    inputSchema: obj({ what: text('"guide", "plan", "mechanism", "work_out", "find", a sum or a law by name.'), with: { type: 'object', description: 'Its figures, by name; they may carry units ("24 N·m", "3 mm", "200 °C").' } }),
    readOnly: true,
  },
  {
    name: 'design_versions',
    description: 'Named versions of the model, kept with it: list them, save the model as it is now, compare two (or one with the model now) by what was written differently, or restore one (the model becomes that version; undo takes it back). Save one before a big change the person may want to go back from.',
    inputSchema: obj({ do: { type: 'string', enum: ['list', 'save', 'compare', 'restore'] }, name: text('The version.'), with: text('compare: the other version (left out: the model now).'), note: text('save: a line on what it is.') }, ['do']),
  },
  {
    name: 'design_comments',
    description: 'Notes left on spots of the model, by the person or you: list them (each with its place in mm and whether it is done), add one, or mark one done with a line on what you changed. When the person says they left comments, list them and work through the open ones.',
    inputSchema: obj(
      {
        do: { type: 'string', enum: ['list', 'add', 'resolve'] },
        id: text('resolve: which.'),
        text: text('add: what should change there. resolve: what was done.'),
        at: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'add: the spot, [x, y, z] mm.' },
        part: text('add: the part it is on.'),
      },
      ['do']
    ),
  },
  {
    name: 'design_drawing',
    description: 'Bring in a 2D drawing (DXF or SVG) as a new part: its closed outlines pushed up to a height, circles kept round and holes cut. The reply gives its size and what was skipped.',
    inputSchema: obj({ file: text('The drawing: an artifact id (file_...) or a path on the host. The host reads it.'), height: { type: 'number', description: 'mm, default 6.' }, name: text('What to call the part.') }, ['file']),
  },
];
