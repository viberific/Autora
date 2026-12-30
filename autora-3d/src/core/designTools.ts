/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ToolSpec } from './tools';

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description: string) => ({ type: 'string', description });

/** The agent's tools for a model as a design: its files, and what is checked, tested, tried, kept and said about it. What they do is project/desk.ts. */
export const DESIGN_SPECS: ToolSpec[] = [
  {
    name: 'design_get',
    description:
      'The model as design files: text that says what it is, so measured things (a bracket, a mechanism, an enclosure) can be written, changed and checked by the numbers. Without file: the list of files with the parts, joints, params and what can be run (checks, saved tests, scenes). With file: that file\'s text. A model that was only modelled is written out whole. Read the files before you write any with design_set.',
    inputSchema: obj({ file: text('One of its files, e.g. "design.json" or "parts/lever.json".') }),
    readOnly: true,
  },
  {
    name: 'design_set',
    description:
      'Write design files and make the model from them; the rest of the files stay as they are. Nothing changes if they do not compile, and the reply says which file is wrong and why. ' +
      'design.json: { format: "autora-3d/1", title, params: { wall: { value: 3, unit: "mm", min, max } }, assembly: "main.asm.json" }. ' +
      'main.asm.json: { assembly, use: [{ name, part: "parts/x.json", at: [x, y, z], turn }], joints: [{ name, kind: "revolute" | "slider" | "ball" | "fixed", a: the holder ("part", "part.frame" or "ground"), b: what moves, point: [x, y, z], axis: [x, y, z], limit: [from, to], close, follows, ratio }] }. ' +
      'parts/x.json: { part, material: "6061-T6", madeBy: ["print"], fixed, shapes: [shape_add arguments with a name, or { draw: shape_draw arguments }], features: [{ tool: "shape_cut", args: { target: "@name", ... } }], frames: { pivot: { origin: [x, y, z] } }, checks: ["min_wall(2 mm)", "fits(220 mm, 220 mm, 250 mm)", "no_collisions(sweep: [lever])"] }. ' +
      'x.test.json: { title, target: 2, body: part, clamps: [{ name, faces: [[[x, y, z], ...]] }], forces: [{ name, faces: [[[x, y, z]]], force: [x, y, z] in N }] }. ' +
      'Any size may be a formula of the params ("wall * 2 + 1 mm").',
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
      'Run what the design says must hold, and report PASS or FAIL with figures: its checks (the thinnest wall, whether a part fits a size, whether parts run into each other anywhere in a joint\'s range), its saved strength tests, its scenes (joints driven, with what is expected of them), and its build list with the parts laid out on a print bed. One that cannot be worked out fails and says why. Changes nothing.',
    inputSchema: obj({
      what: { type: 'array', items: { type: 'string', enum: ['checks', 'tests', 'scenes', 'build'] }, description: 'Default: checks, tests and scenes.' },
      only: text('Only the tests or scenes whose file or title has this in it.'),
      bed: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'The printer\'s bed and height, mm (default 220, 220, 250).' },
    }),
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
