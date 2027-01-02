/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Body3D, MATERIAL_PRESETS } from '../types';
import { CLARITY_KINDS, PATTERN_KINDS } from '../utils/surface';
import { Doc, IdGen } from './doc';
import { fail } from './errors';
import { AgentError } from './errors';
import { thumbnailSvg } from '../utils/thumbnail';
import { makePNG, PICTURE_VIEWS } from '../project/png';
import { personIn } from '../project/picture';
import { toBase64 } from '../utils/serialize';
import { lookAt, VIEW_NAMES, type RegionBox, type ViewName } from '../utils/look';
import { PLANS, STYLES } from '../utils/figures';
import { describeEdgesOf, describeFaces, libraryItems, meshReport, sceneSummary, summarize } from './inspect';
import * as ops from './ops';
import { DETAILS as FORM_DETAILS, STYLES as FORM_STYLES } from '../form/style';
import * as rigOps from './rigOps';
import * as physicsOps from './physicsOps';
import { DESIGN_SPECS } from './designTools';
import { MATTER } from '../physics/matter';
import { COOLING, warmth } from '../physics/warm';
import { fillVessel, type FillArgs } from './fillOps';
import { circuitHeat, CIRCUIT_KINDS, KIND_IDS } from '../physics/circuit';
import { heatOf } from '../physics/heatReport';
import { circuitGet, setCircuit, type CircuitArgs } from './circuitOps';

/** A JSON-Schema-described command an agent can call. These specs are what MCP and LLM tool-use want. */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** True when it only reads: it never changes the model. */
  readOnly?: boolean;
  /** True when only the live app can do it (it needs a screen). */
  uiOnly?: boolean;
  /** Who may make this command: `agent` (the default) or `person`, the person's own hand, which the agent is never given. */
  authority?: 'agent' | 'person';
}

const point = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'], description: 'A point on the ground plane, mm.' };
const point3 = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number', description: 'Height above the ground (default 0).' } }, required: ['x', 'y'], description: 'A point in the model, mm: x, y on the ground and z up.' };
const ids = { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Shape ids.' };
const face = {
  description: 'A face: "top", "bottom", or {"kind":"wall","index":n}. shape_faces lists them with their indices.',
  oneOf: [{ type: 'string', enum: ['top', 'bottom'] }, { type: 'object', properties: { kind: { const: 'wall' }, index: { type: 'integer' } }, required: ['kind', 'index'] }],
};
const surface = {
  description:
    'Where to draw. "ground" (default); {"topOf": id} the top face of a shape; {"z": mm} a horizontal plane at a height; or {"wallOf": id, "wall": index, "along"?: mm, "up"?: mm} one of its walls (the sketch then lies in the wall: x runs to the right as you face it, y runs up, both from the middle of the wall; "along"/"up" shift that origin).',
  oneOf: [
    { type: 'string', enum: ['ground'] },
    { type: 'object', properties: { topOf: { type: 'string' } }, required: ['topOf'] },
    { type: 'object', properties: { z: { type: 'number' } }, required: ['z'] },
    { type: 'object', properties: { wallOf: { type: 'string' }, wall: { type: 'integer' }, along: { type: 'number' }, up: { type: 'number' } }, required: ['wallOf', 'wall'] },
  ],
};
const sketch = {
  form: { type: 'string', enum: ['polygon', 'rectangle', 'circle'] },
  points: { type: 'array', items: point, minItems: 3, description: 'polygon: the corners in order.' },
  bends: { type: 'array', items: { oneOf: [point, { type: 'null' }] }, description: 'polygon: for each side (corner i to corner i+1, the last closes the shape) a point the side passes through, making it a curve; null keeps it straight.' },
  from: { ...point, description: 'rectangle: one corner.' },
  to: { ...point, description: 'rectangle: the opposite corner.' },
  center: { ...point, description: 'circle: its centre.' },
  radius: { type: 'number', description: 'circle: radius, mm.' },
};
const material = { type: 'string', enum: MATERIAL_PRESETS.map((p) => p.id), description: 'A finish to start from: made (looks like what it is made of, physics_set madeOf; what a shape gets when that is set), matte, metal, glossy, glass, neon, frosted (frosted glass), velvet (cloth with a soft sheen), skin (soft, light glows through) or rubber. surface_set fine-tunes it.' };
const unit = (what: string) => ({ type: 'number', minimum: 0, maximum: 1, description: what });
const color = { type: 'string', description: 'Hex colour such as "#3b82f6".' };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'scene_get',
    description:
      'List every shape in the model with its id, name, size, position, material, bevels, group and repeat, plus groups and the overall bounding box. Start here. Axes: x to the right, y away from the front, z up; all in millimetres. A shape stands on its "bottom" z and rises to its "top".',
    inputSchema: obj({ includeCopies: { type: 'boolean', description: 'Also list the copies a live repeat makes (hidden by default; they follow their source).' } }),
    readOnly: true,
  },
  {
    name: 'scene_view',
    description:
      'Look at the model: it is drawn as text from the front, the side and above (or the views you name), at one scale so the views compare, each cell shaded by how near it is (@ near, # + - farther) or lettered by shape, with heights down the left. Cells are square (a column and a row cover the same millimetres). It also says what a glance would catch: a shape that came apart into pieces, a part that floats with nothing touching it, a model that does not reach the ground, and how alike the left and right are. Islands lists the separate pieces of the visible surface (welded where triangles share a corner) with each one\'s size and bounds, and how many separate outlines each view shows, so you can tell whether two nearby parts merged or came off as a lump. Look after every few changes to a form and fix what is wrong before going on: proportions (is the head the right size for the body?), silhouette, what is missing. from and to show only a slice of heights (the legs from above: top view, from 0 to the knees). For a close look at a small part (a wingtip, an eye), pass region: a box {min:{x,y,z}, max:{x,y,z}} or {center:{x,y,z}, size:{x,y,z}} or per-axis x/y/z [min,max]; only what lies in it is drawn, clipped to it, at full resolution. mmPerCell is the simple zoom (millimetres per cell); it is capped so the view stays within width columns, and the reply says when it was.',
      inputSchema: obj({
        views: { type: 'array', items: { type: 'string', enum: VIEW_NAMES }, description: 'Default front, right, top.' },
        ids: { ...ids, description: 'Only these shapes (default: every visible shape).' },
        width: { type: 'number', description: 'Columns for the longest side, 24 to 160 (default 60). More shows finer detail and costs more to read.' },
        byShape: { type: 'boolean', description: 'Letter each cell by the shape nearest there instead of shading by depth.' },
        from: { type: 'number', description: 'Only what lies above this height, mm.' },
        to: { type: 'number', description: 'Only what lies below this height, mm.' },
        region: {
          type: 'object',
          description: 'Look at just this box of the model (mm), at full resolution: a wingtip, an eye, the gap between two parts. Anything outside it is cut away and the views frame the box. Give min and max corners, or center and size, or per-axis x/y/z [min, max]; an axis left out keeps the model\'s own extent.',
          properties: {
            min: { ...point3, description: 'One corner of the box, mm.' },
            max: { ...point3, description: 'The opposite corner, mm.' },
            center: { ...point3, description: 'The middle of the box, mm (with size).' },
            size: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, description: 'How big the box is, mm (with center).' },
            x: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[min, max] along x, mm.' },
            y: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[min, max] along y, mm.' },
            z: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[min, max] along z, mm.' },
          },
        },
        mmPerCell: { type: 'number', description: 'Millimetres per cell: the simple zoom. Capped so the view stays within width columns; the reply says if it was, and a region gives a finer look.' },
      }),
    readOnly: true,
  },
  { name: 'shape_get', description: 'Everything about one shape: its summary, raw outline, faces and edges.', inputSchema: obj({ id: { type: 'string' } }, ['id']), readOnly: true },
  { name: 'shape_faces', description: 'The faces of a shape (top, bottom, each wall) with how to name them in commands, which way each wall faces, and its measurement.', inputSchema: obj({ id: { type: 'string' } }, ['id']), readOnly: true },
  { name: 'shape_edges', description: 'The edges of a shape that can be rounded or chamfered with edge_bevel (top and bottom rims, vertical corners; on a joined, cut, imported or wall shape its sharp edges, found on the surface), with their length and any bevel.', inputSchema: obj({ id: { type: 'string' } }, ['id']), readOnly: true },
  {
    name: 'shape_measure',
    description: 'Build the real solid (bevels and all) and report its volume (mm³), surface area, triangle count and whether it is watertight (printable). Slower than the others.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    readOnly: true,
  },
  {
    name: 'shape_add',
    description:
      'Add a stock shape: box, roundedBox, sphere (a true ball: width is its diameter), cylinder, triangle, wedge, pentagon, hexagon, octagon or star. It is centred at x,y (default: beside the existing shapes), stands on elevation (default 0, the ground) and rises height mm. With onTopOf it sits on top of that shape.',
    inputSchema: obj(
      {
        kind: { type: 'string', enum: ['box', 'roundedBox', 'sphere', 'cylinder', 'triangle', 'wedge', 'pentagon', 'hexagon', 'octagon', 'star'] },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', description: 'Size along x, mm (default 60).' },
        depth: { type: 'number', description: 'Size along y, mm (default: same as width for round and regular shapes, else 60).' },
        height: { type: 'number', description: 'Default 40.' },
        elevation: { type: 'number', description: 'Height of its underside above the ground.' },
        onTopOf: { type: 'string', description: 'Id of a shape to sit on.' },
        name: { type: 'string' },
        color,
        material,
      },
      ['kind']
    ),
  },
  {
    name: 'shape_draw',
    description:
      'Sketch an outline (polygon with optional curved sides, rectangle or circle) on a surface and extrude it into a new shape (default 20 mm). On a wall the shape grows out of the wall.',
    inputSchema: obj({ ...sketch, surface, height: { type: 'number', description: 'How far it extrudes, mm (default 20). On a wall: out from the wall.' }, name: { type: 'string' }, color, material }, ['form']),
  },
  {
    name: 'shape_cut',
    description:
      'Cut a hole or pocket into a shape: sketch an outline on its top face and cut it down by depth mm (or all the way through when depth is omitted). A shape drawn on a wall is cut from its outer face: leave surface out and sketch in the numbers it was drawn in (x along the wall, y up, from the point it was drawn from).',
    inputSchema: obj({ target: { type: 'string' }, ...sketch, surface, depth: { type: 'number' } }, ['target', 'form']),
  },
  {
    name: 'shape_set',
    description:
      'Change a shape: name, colour, material, visibility, height, elevation (its underside), one radius for all vertical corners, or replace its outline with new corner points (this clears its holes and bevels).',
    inputSchema: obj(
      {
        id: { type: 'string' },
        name: { type: 'string' },
        color,
        material,
        visible: { type: 'boolean' },
        height: { type: 'number' },
        elevation: { type: 'number' },
        cornerRadius: { type: 'number' },
        outline: obj({ points: { type: 'array', items: point, minItems: 3 }, cornerRadii: { type: 'array', items: { type: 'number' } } }, ['points']),
      },
      ['id']
    ),
  },
  {
    name: 'shape_move',
    description: 'Move shapes (and their group-mates; a live repeat\'s path goes with its shape). Either by an offset, or to a place: footprint centre x,y and underside z.',
    inputSchema: obj(
      {
        ids,
        by: obj({ x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }),
        to: obj({ x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }),
      },
      ['ids']
    ),
  },
  {
    name: 'shape_turn',
    description: 'Turn shapes about the vertical axis. Positive degrees turn counter-clockwise seen from above. Default pivot: the centre of the shapes.',
    inputSchema: obj({ ids, degrees: { type: 'number' }, about: point }, ['ids', 'degrees']),
  },
  {
    name: 'mesh_import',
    description:
      'Bring in a triangle mesh from a file as ONE shape: .glb/.gltf, .obj or .stl (a free CC0 model from Poly Pizza, Quaternius or Sketchfab, or one made in Blender). It arrives as the real surface, so organic forms (an animal, a face, a scan) are possible, which stock shapes and extruded outlines cannot give. It stands on the ground; size sets its longest side in mm (without it a GLB is read in metres, STL and OBJ in mm, and a result that is a speck or a building is fitted to 100 mm). Very large meshes are simplified to 60000 triangles. Move, turn, resize (shape_resize scales it whole), recolour, group and export work on it; it has no outline, faces, bevels or holes; shapes_join and shapes_subtract work on it as a solid when it is closed. A GLB\'s base colour picture (texture) comes with it when it is inside the file and every part has a layout (UVs); otherwise colour it with color, material or surface_set.',
    inputSchema: obj({
      file: { type: 'string', description: 'The mesh file: an artifact id (file_...) or a path on the host. The host reads it.' },
      format: { type: 'string', enum: ['glb', 'obj', 'stl'], description: 'Only if the file name does not say (glTF counts as glb).' },
      size: { type: 'number', description: 'The longest side of the result, mm.' },
      up: { type: 'string', enum: ['y', 'z'], description: 'Which axis is up in the file. Default: y for GLB and OBJ, z for STL. Use it when the model arrives lying down.' },
      x: { type: 'number' },
      y: { type: 'number' },
      elevation: { type: 'number', description: 'Height of its underside above the ground.' },
      name: { type: 'string' },
      color: color,
      material,
    }),
  },
  {
    name: 'sculpt_blend',
    description:
      'Make ONE smooth, organic shape by blending simple parts into a soft surface: the way to model a person, an animal, a creature, a hand, a bottle, a cloud. Give parts: spheres, tapered capsules (a limb, neck or finger: at, to, radius at each end), ellipsoids (a body or head: radii along x, y, z) and boxes (a palm, a foot, a chest: radii, round for soft corners). An ellipsoid or box can be turned ({x, y, z} degrees). A part with carve:true is taken OUT of the form instead (an eye socket, a mouth, nostrils, the gap under a jaw); parts apply in order, so a carve removes what came before it and a part listed after it fills back in (the eyeball in its socket). A part with a color paints the surface where it is the nearest part (a black mane, white socks, red lips); the rest is the shape\'s colour. Where parts overlap they melt together over `smooth` mm. Positions are in mm on the ground (x, y) and up (z); parts may overlap and may sit anywhere. Give half of a symmetric creature and set mirror ({axis, at}) to reflect it. Build the big masses first (body, chest, hips, head), then limbs overlapping into them; look with scene_view (it also says what floats or came apart), adjust the numbers and make it again with replace, or use sculpt_smooth. For a person, an animal, a bird or a fish, sculpt_figure gives a well-proportioned start to change, if you have it. Fine features need fine detail: detail is spread over the whole form, so make hands or a face as their own blend at high detail and join them to the body (shapes_join). The result is a mesh shape: move, turn, resize, recolour and export work; it has no outline, faces or holes. A person can refine it by hand in the window.',
    inputSchema: obj(
      {
        parts: {
          type: 'array',
          description: 'The parts to blend (1 to 96 counting the mirrored copies).',
          items: obj(
            {
              kind: { type: 'string', enum: ['sphere', 'capsule', 'ellipsoid', 'box'] },
              at: { ...point3, description: 'Sphere, ellipsoid or box centre, or a capsule\'s first end, mm.' },
              to: { ...point3, description: 'A capsule\'s other end.' },
              radius: { type: 'number', description: 'Sphere radius, or a capsule\'s radius at `at`.' },
              radius2: { type: 'number', description: 'A capsule\'s radius at `to` (default: the same).' },
              radii: { ...point3, description: 'An ellipsoid\'s or box\'s half-sizes along x, y and z.' },
              wide: { type: 'number', description: 'How wide a capsule is from side to side (along x) for its height, at `at`: 0.6 is a deep narrow chest or a flat limb, 1.5 a broad back. Default 1, round.' },
              wide2: { type: 'number', description: 'The same at `to` (default: as at `at`).' },
              round: { type: 'number', description: 'A box\'s corner rounding, mm (default 0, sharp).' },
              turn: { ...point3, description: 'An ellipsoid or box turned about x, then y, then z, in degrees (a tilted head, a foot pointing out).' },
              carve: { type: 'boolean', description: 'Take this part out of the form instead of adding it, its edge softened by smooth.' },
              color: { ...color, description: 'Paint the surface where this part is nearest (hex, e.g. "#1a1a1a" for a mane). Others take the shape\'s colour.' },
              smooth: { type: 'number', description: 'How softly THIS part joins (or carves) what came before it, mm, instead of the blend\'s smooth: small (1 to 3) for eyelids, lips and creases, large for cheeks and muscle.' },
              label: { type: 'string', description: 'A name for the part ("left thigh"), so a list can be read and changed; it does not change the form.' },
            },
            ['kind', 'at']
          ),
        },
        smooth: { type: 'number', description: 'How wide the soft joins are, mm. Default: 0.6 x the smallest part radius. 0 leaves creases.' },
        detail: { type: 'number', description: 'Fineness: grid cells along the longest side (8 to 256, default 144). Higher is smoother and slower; with many parts it is lowered to keep the call quick, and the reply says so.' },
        mirror: obj({ axis: { type: 'string', enum: ['x', 'y', 'z'] }, at: { type: 'number', description: 'Where the mirror plane is on that axis. Default: the middle of the parts.' } }, ['axis']),
        replace: { type: 'string', description: 'The id of a mesh shape to make again from these parts, in place: it keeps its id, name, colour, finish and group, and the parts say where it is (hand sculpting on the old surface is lost). The way to refine a form step by step without piling up shapes.' },
        name: { type: 'string' },
        color: color,
        material,
      },
      ['parts']
    ),
  },
  {
    name: 'sculpt_figure',
    description:
      'Block out a whole figure from a body plan, with real proportions, as ONE blend: biped (a person, an elf, a robot, a bear on two legs: measured in head heights), quadruped (a dog, a horse, a cat, a dragon on four legs), bird, or fish. It stands on the ground facing the front (-y), centred on x, its left side at +x. Set size and change proportions by multiplying them (head, neck, body, girth, legs, arms, tail, wings: 1 is the plan\'s; a horse is quadruped legs 1.5, neck 1.6, snout long, ears pointed, tailKind long; a chibi is style chibi). The reply gives the named parts it was made from and where its landmarks are: look with scene_view, then edit parts by label (move, resize, add a mane, a crest, a hat, clothes, carve a mouth) and make it again with sculpt_blend {parts, smooth, detail, replace: id}. Start every person, animal, bird and fish here rather than from scratch.',
    inputSchema: obj({
      plan: { type: 'string', enum: PLANS },
      size: { type: 'number', description: 'Standing height (biped, bird) or nose-to-rump length (quadruped, fish), mm. Defaults: 180, 300, 150, 300.' },
      style: { type: 'string', enum: STYLES, description: 'realistic (a person 7.5 heads tall), stylized (5.5 heads, rounder) or chibi (3 heads, big head and eyes). Default realistic.' },
      head: { type: 'number', description: 'Head size, times the plan\'s (0.4 to 2.5).' },
      neck: { type: 'number', description: 'Neck length, times the plan\'s.' },
      body: { type: 'number', description: 'Body length, times the plan\'s.' },
      girth: { type: 'number', description: 'How thick the body and limbs are, times the plan\'s (0.7 lean, 1.4 stocky).' },
      legs: { type: 'number', description: 'Leg length, times the plan\'s.' },
      arms: { type: 'number', description: 'Arm length (biped), times the plan\'s.' },
      tail: { type: 'number', description: 'Tail length, times the plan\'s.' },
      wings: { type: 'number', description: 'Wing size (bird), times the plan\'s.' },
      ears: { type: 'string', enum: ['none', 'round', 'pointed', 'long'], description: 'Default: round on a biped, pointed on a quadruped; birds and fish have none.' },
      snout: { type: 'string', enum: ['none', 'short', 'long'], description: 'A muzzle or a beak. Default: none on a biped, short otherwise.' },
      tailKind: { type: 'string', enum: ['none', 'short', 'long', 'bushy'], description: 'Default: long on a quadruped, none on a biped.' },
      horns: { type: 'string', enum: ['none', 'small', 'long'] },
      eyes: { type: 'boolean', description: 'Dark eyes set into the head (default true).' },
      x: { type: 'number', description: 'Where it stands, mm (default 0).' },
      y: { type: 'number', description: 'Where it stands, mm (default 0).' },
      detail: { type: 'number', description: 'Fineness, as sculpt_blend (default 128).' },
      replace: { type: 'string', description: 'A mesh shape to make again as this figure, in place.' },
      name: { type: 'string' },
      color: color,
      material,
    }, ['plan']),
  },
  {
    name: 'sculpt_loft',
    description:
      'Make ONE smooth tube along a path through cross-sections that change size: a leg, a neck, a tail, a horn, a tentacle, a vase. Each section is a centre (mm) and an elliptical size; the path is a smooth curve through the centres and the ends are closed. radius is the half-size in the first direction (up for a path that runs sideways; along x for one that runs up or down) and radius2 the other (default: the same, a round tube). Result is a mesh shape, like sculpt_blend.',
    inputSchema: obj(
      {
        sections: {
          type: 'array',
          description: 'Two to 48 sections in order along the path.',
          items: obj({ at: point3, radius: { type: 'number' }, radius2: { type: 'number' } }, ['at', 'radius']),
        },
        sides: { type: 'number', description: 'Points round each section (6 to 64, default 24).' },
        steps: { type: 'number', description: 'Extra smooth steps between sections (1 to 12, default 4).' },
        name: { type: 'string' },
        color: color,
        material,
      },
      ['sections']
    ),
  },
  {
    name: 'mesh_build',
    description:
      'Make ONE shape from triangles you write out: vertices ([x, y, z] in mm, z up, where it goes in the model) and triangles ([a, b, c] vertex numbers from 0, counter-clockwise seen from outside; clockwise ones are turned round for you). For a low-poly character or animal, a gem, a rock, a terrain or any surface the stock shapes and blends cannot make. Optional uvs ([u, v] per vertex) lay a surface_set picture on by your own layout; optional colors (a hex colour or null per vertex) paint it. Up to 20000 vertices and 40000 triangles; a closed surface is a solid (it can be printed, joined and cut), an open one is shown as a sheet and the reply says how many edges are open. For a smooth organic form sculpt_blend is usually easier; this is for exact control.',
    inputSchema: obj(
      {
        vertices: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, description: '[x, y, z] for each point, mm.' },
        triangles: { type: 'array', items: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3 }, description: '[a, b, c] vertex numbers for each triangle.' },
        uvs: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, description: 'Optional [u, v] (0 to 1 across a picture) for each vertex.' },
        colors: { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'null' }] }, description: 'Optional colour for each vertex: hex, or null for the shape\'s colour.' },
        name: { type: 'string' },
        color: color,
        material,
      },
      ['vertices', 'triangles']
    ),
  },
  {
    name: 'sculpt_smooth',
    description:
      'Smooth a mesh shape (from sculpt_blend, sculpt_loft or mesh_import): evens out lumps and stair-steps without shrinking it. subdivide splits every triangle in four first (0 to 2) so a coarse mesh has more to work with. A gentle pass or two; it softens detail, so do it before adding fine features.',
    inputSchema: obj(
      {
        id: { type: 'string' },
        passes: { type: 'number', description: 'Rounds of smoothing, 0 to 20 (default 2).' },
        strength: { type: 'number', description: '0 to 1, how far each round moves points (default 0.5).' },
        subdivide: { type: 'number', description: '0, 1 or 2 (default 0).' },
      },
      ['id']
    ),
  },
  {
    name: 'sculpt_style',
    description:
      'Draw a finished mesh form another way, keeping its silhouette, colours and eyes: lowpoly (flat faces; amount 0 is about 6000 triangles, 1 about 260), voxel (blocks), clay (soft, with thumb marks), carved (flat tool cuts, as in wood), smooth (evened out, more with amount), realistic (one smooth skin). Get the form right first, as a smooth blend, then style it. It works on the surface as it is now, so undo before trying another style.',
    inputSchema: obj({ id: { type: 'string' }, style: { type: 'string', enum: [...FORM_STYLES] }, amount: { type: 'number', description: '0 to 1, how far it goes (default 0.5).' } }, ['id', 'style']),
  },
  {
    name: 'sculpt_detail',
    description:
      'Work the skin of a mesh form as real relief: scales, feathers, fur (combed clumps; hair_set grows strands), wrinkles, bark, bumps, pores, cracks, or muscles (deepens the swells and grooves the form already has). All over, or only round a place (at, radius): wrinkles at the knuckles, scales down the back. The last step but style, after the form is right. Eyes and teeth that are separate pieces stay smooth.',
    inputSchema: obj({
      id: { type: 'string' },
      kind: { type: 'string', enum: [...FORM_DETAILS] },
      amount: { type: 'number', description: 'How deep, up to 2 (default 1, natural).' },
      scale: { type: 'number', description: 'How big one scale, wrinkle or bump is, mm. Default: 3% of the form\'s length.' },
      at: { ...point3, description: 'Only round here, mm in the model.' },
      radius: { type: 'number', description: 'How far round `at`, fading out, mm.' },
      along: { ...point3, description: 'The way scales, feathers, fur, bark or wrinkles lie, from head to tail. Default: down, or backwards on a long form.' },
    }, ['id', 'kind']),
  },
  {
    name: 'sculpt_apply',
    description: 'The person\'s brush stroke on a mesh shape: its surface points after the stroke. Not for the agent: shaping a form by hand is the person\'s.',
    inputSchema: obj({ id: { type: 'string' }, positions: { type: 'array', items: { type: 'number' }, description: 'Every surface point after the stroke, [x, y, height] triples in mm.' } }, ['id', 'positions']),
    authority: 'person',
  },
  {
    name: 'surface_set',
    description:
      'Change what shapes are made of, beyond the material presets: start from a preset (it clears earlier fine-tuning) and/or set any number of the finish, a pattern the modeller draws itself, or a picture laid on it. Glass and clear plastics: clarity (clear, tinted, smoked, frosted, milky, solid) is quick to draw and what a machine\'s windows, tubes and covers want; for one showpiece that bends what is behind it, transmission 1, roughness 0 (clear) to 0.5 (frosted), ior 1.33 water / 1.5 glass / 2.4 diamond, thickness in mm. Cloth and fuzz: sheen. Skin, wax, leaves, marble: subsurface. Light: glow with glowColor; what glows lights what is near it, seen best with scene_look night. A pattern is in the shape\'s colour and color2, repeating every scale mm, with bump for relief. A picture: image (an artifact id or path; the host reads it, PNG or JPEG), repeating every imageScale mm (a mesh whose file had a layout fits it once); a grey reliefImage gives it relief and a grey roughnessImage rough and polished patches. A GLB carries the colour and (on a non-metal) the roughness picture; relief shows in Autora only, as glTF has no relief picture. Several shapes at once with ids.',
    inputSchema: obj({
      id: { type: 'string' },
      ids,
      preset: material,
      color,
      roughness: unit('0 mirror-smooth to 1 fully matte.'),
      metalness: unit('0 non-metal to 1 metal.'),
      opacity: { type: 'number', minimum: 0.05, maximum: 1, description: 'How solid it is: 1 solid, lower fades it out (not glass: use transmission).' },
      transmission: unit('How clear it is, like glass or water.'),
      ior: { type: 'number', minimum: 1, maximum: 2.5, description: 'How much a clear surface bends light.' },
      thickness: { type: 'number', minimum: 0, maximum: 200, description: 'How thick a clear or glowing-through solid is, mm: thicker tints and bends more.' },
      clearcoat: unit('A clear lacquer layer on top (car paint, varnish).'),
      sheen: unit('The soft rim light of cloth, velvet, felt and fuzz.'),
      sheenColor: color,
      clarity: { type: 'string', enum: CLARITY_KINDS, description: 'How light goes through it. frosted and milky let light through but not shapes; colour tints them.' },
      glow: { type: 'number', minimum: 0, maximum: 20, description: 'How brightly it glows: 1 a screen, 3 a lamp shade, 8 and more a bare bulb.' },
      glowColor: { ...color, description: 'The colour of its light (default: its own colour). A filament bulb #ffb469, daylight #eaf0ff.' },
      subsurface: unit('Light glowing through from under the surface: skin, wax, jade, leaves.'),
      pattern: {
        description: 'A pattern drawn on it: a kind, or the kind with its settings. "none" takes it off.',
        oneOf: [
          { type: 'string', enum: PATTERN_KINDS },
          obj({ kind: { type: 'string', enum: PATTERN_KINDS }, color2: { ...color, description: 'The second colour of the pattern (the first is the shape\'s colour).' }, scale: { type: 'number', description: 'How big one repeat is, mm (default 60).' }, bump: unit('Relief: how much it stands out from the surface.'), angle: { type: 'number', description: 'Turns the pattern, degrees.' } }),
        ],
      },
      image: { oneOf: [{ type: 'string' }, { type: 'null' }], description: 'A picture to lay on it: an artifact id (file_...) or a path; the host reads it. null takes it off.' },
      imageScale: { type: 'number', description: 'How big one repeat of the picture is, mm (default 100).' },
      reliefImage: { oneOf: [{ type: 'string' }, { type: 'null' }], description: 'A grey relief picture (a bump map: light parts stand out, dark sink in), an artifact id or path the host reads; null takes it off. It lies like the colour picture unless reliefScale says otherwise.' },
      reliefScale: { type: 'number', description: 'How big one repeat of the relief picture is, mm.' },
      reliefStrength: unit('How far the relief picture stands out (default 0.5).'),
      roughnessImage: { oneOf: [{ type: 'string' }, { type: 'null' }], description: 'A grey roughness picture (light is rough, dark is polished), times roughness; an artifact id or path; null takes it off.' },
      roughnessScale: { type: 'number', description: 'How big one repeat of the roughness picture is, mm.' },
      reset: { type: 'boolean', description: 'Put every number back to the material preset\'s (keeps the pattern and picture).' },
    }),
  },
  {
    name: 'hair_set',
    description:
      'Grow hair or fur on shapes, change it, or take it off (remove: true). style "strands" is separate hairs that fall, curl and gather into locks (a head of hair, a mane, a tail, grass); "fur" is a dense short coat (an animal, a teddy, a rug, moss). Give only what should change; the rest keeps its value. Lengths in mm, density in hairs per cm². Grooming (combing, cutting and puffing where the hair goes) is the person\'s, with the brush in the window\'s Hair card; their strokes stay when you change the numbers. Suggest settings and explain them, but the look is theirs to decide.',
    inputSchema: obj({
      id: { type: 'string' },
      ids,
      style: { type: 'string', enum: ['strands', 'fur'] },
      length: { type: 'number', minimum: 1, maximum: 400, description: 'mm (default 40 for strands, 8 for fur).' },
      density: { type: 'number', minimum: 0.2, maximum: 80, description: 'Hairs per cm² (default 30 strands, 40 fur).' },
      thickness: { type: 'number', minimum: 0.05, maximum: 3, description: 'Width of a hair at its root, mm.' },
      curl: unit('0 straight, 0.3 wavy, 1 tight curls.'),
      frizz: unit('Random wander along each hair.'),
      clump: unit('How much neighbouring hairs gather into locks.'),
      droop: unit('How much it falls under its own weight: 0 stiff, 1 limp.'),
      shine: unit('The highlight band along the hair.'),
      rootColor: color,
      tipColor: color,
      seed: { type: 'integer', description: 'Another number grows another, equally good, head of hair.' },
      clearGrooming: { type: 'boolean', description: 'Forget the person\'s grooming strokes. Only when they ask.' },
      remove: { type: 'boolean', description: 'Take the hair off.' },
    }),
  },
  {
    name: 'hair_groom',
    description: 'The person\'s grooming stroke on a shape\'s hair (comb, cut, lengthen, puff). Not for the agent: styling hair by hand is the person\'s.',
    inputSchema: obj({ id: { type: 'string' }, stroke: obj({ tool: { type: 'string', enum: ['comb', 'cut', 'lengthen', 'puff'] }, path: { type: 'array', items: { type: 'number' } }, radius: { type: 'number' }, strength: { type: 'number' } }, ['tool', 'path', 'radius', 'strength']), mirror: { type: 'string', enum: ['x', 'y'] } }, ['id', 'stroke']),
    authority: 'person',
  },
  {
    name: 'scene_look',
    description: 'How the whole scene is lit: the surroundings glass, metal and hair reflect ("studio" soft and even, "daylight" sky and sun, "sunset" warm and low, "night" dark and blue) and exposure (overall brightness, 0.3 to 2, default 1). Saved with the model; exported files do not carry it.',
    inputSchema: obj({ environment: { type: 'string', enum: ['studio', 'daylight', 'sunset', 'night'] }, exposure: { type: 'number', minimum: 0.3, maximum: 2 } }),
  },
  {
    name: 'shape_resize',
    description: 'Set a shape\'s overall width (x), depth (y) and/or height (z). Corners and bevels stay valid. A mesh from a file is scaled to match.',
    inputSchema: obj({ id: { type: 'string' }, width: { type: 'number' }, depth: { type: 'number' }, height: { type: 'number' } }, ['id']),
  },
  {
    name: 'face_set',
    description: 'Type a number for a face, as a person would: set the height (top/bottom) or the size across a wall. The shape grows or shrinks to match.',
    inputSchema: obj({ id: { type: 'string' }, face, value: { type: 'number' } }, ['id', 'face', 'value']),
  },
  {
    name: 'face_push',
    description: 'Push or pull a face by a distance (positive pulls it outward, negative pushes it in).',
    inputSchema: obj({ id: { type: 'string' }, face, by: { type: 'number' } }, ['id', 'face', 'by']),
  },
  {
    name: 'edge_bevel',
    description:
      'Bevel edges: curved ("round") or flat ("chamfer"). Choose edges by list, by group (top, bottom, corner = vertical corners, all) or every edge around a face. size 0 removes the bevel; for vertical corners size is the corner radius. Sizes are held to what the shape allows; the result reports the size you got.',
    inputSchema: obj(
      {
        id: { type: 'string' },
        edges: { type: 'array', items: obj({ kind: { type: 'string', enum: ['top', 'bottom', 'corner'] }, index: { type: 'integer' } }, ['kind', 'index']) },
        group: { type: 'string', enum: ['top', 'bottom', 'corner', 'all'] },
        aroundFace: face,
        size: { type: 'number' },
        style: { type: 'string', enum: ['round', 'chamfer'] },
      },
      ['id', 'size']
    ),
  },
  { name: 'shape_delete', description: 'Delete shapes (and their group-mates, and the copies of their live repeats).', inputSchema: obj({ ids }, ['ids']) },
  {
    name: 'shape_duplicate',
    description: 'Duplicate shapes, offset by (35, −35) mm unless by is given.',
    inputSchema: obj({ ids, by: obj({ x: { type: 'number' }, y: { type: 'number' } }) }, ['ids']),
  },
  { name: 'group_create', description: 'Group shapes so they select, move and turn together, and give the group a name (it becomes the object name in GLB export). Groups nest: a group that is wholly inside the ids is put inside the new one, so group "head" + "body" makes one "character".', inputSchema: obj({ ids, name: { type: 'string' } }, ['ids']) },
  { name: 'group_enter', description: 'Open a group for editing from the inside, as the person does with Edit inside: the window shows only its shapes, and each is picked on its own. It changes nothing in the model and is only a view, shown when Visible work is on. Leave with group_exit.', inputSchema: obj({ group: { type: 'string' } }, ['group']) },
  { name: 'group_exit', description: 'Leave the group opened with group_enter (a view in the person\'s window; the model does not change).', inputSchema: obj({}) },
  { name: 'group_rename', description: 'Rename a group (e.g. "head"). Find group ids with scene_get.', inputSchema: obj({ group: { type: 'string' }, name: { type: 'string' } }, ['group', 'name']) },
  {
    name: 'library_list',
    description: 'The project library: reusable objects with their size and how many linked copies are placed.',
    inputSchema: obj({}),
    readOnly: true,
  },
  {
    name: 'library_save',
    description: 'Save a group (or one ungrouped shape) to the project library under its name. The library keeps its own copy and the shapes stay as they are. With linked:true the group instead becomes the first linked copy. If the group was opened with object_unlink it updates its library object instead, and every linked copy follows.',
    inputSchema: obj({ group: { type: 'string' }, id: { type: 'string', description: 'A single ungrouped shape, when there is no group.' }, name: { type: 'string' }, linked: { type: 'boolean', description: 'Make the saved group a linked copy. Default false.' } }),
  },
  {
    name: 'library_place',
    description: 'Place a copy of a library object (default: beside the scene; or on top of a shape). The copy is independent: ordinary shapes in a group that nothing follows, free to edit. With linked:true it is a linked copy instead: it moves, turns and deletes as one piece and follows its library object (to change the object use object_unlink then library_save).',
    inputSchema: obj({ item: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' }, angle: { type: 'number', description: 'Degrees, counter-clockwise from above.' }, onTopOf: { type: 'string' }, name: { type: 'string' }, linked: { type: 'boolean' } }, ['item']),
  },
  {
    name: 'object_unlink',
    description: 'Open a linked copy for editing: its shapes become ordinary, you edit them, then library_save the group to update the library object (all copies follow). With forget:true it becomes separate shapes for good.',
    inputSchema: obj({ group: { type: 'string' }, forget: { type: 'boolean' } }, ['group']),
  },
  { name: 'library_thumbnail', description: 'A small picture of a library object (or of a shape group in the scene via `shapes`) as SVG text: isometric, coloured, no GL needed.', inputSchema: obj({ item: { type: 'string' }, shapes: { type: 'array', items: { type: 'string' } }, size: { type: 'number', description: 'Pixels, default 96.' } }), readOnly: true },
  { name: 'library_share', description: 'Keep a library object in the app-wide library too, so every project can place it (shared:false stops that; placed copies stay). Only the live app has an app-wide library; elsewhere use library_export / library_import to carry objects between projects.', inputSchema: obj({ item: { type: 'string' }, shared: { type: 'boolean', description: 'Default true.' } }, ['item']) },
  { name: 'library_export', description: 'The library objects as JSON (all, or the ones in `items`), to keep or to hand to library_import in another project.', inputSchema: obj({ items: { type: 'array', items: { type: 'string' } } }), readOnly: true },
  { name: 'library_import', description: 'Add library objects from library_export. An object already here is replaced only by a newer one (its linked copies follow).', inputSchema: obj({ items: { type: 'array', items: { type: 'object' } } }, ['items']) },
  { name: 'library_rename', description: 'Rename a library object.', inputSchema: obj({ item: { type: 'string' }, name: { type: 'string' } }, ['item', 'name']) },
  { name: 'library_remove', description: 'Remove a library object. Its placed copies stay as ordinary shapes.', inputSchema: obj({ item: { type: 'string' } }, ['item']) },
  { name: 'group_remove', description: 'Dissolve one group (its shapes and inner groups stay, moving up into the group around it).', inputSchema: obj({ group: { type: 'string' } }, ['group']) },
  {
    name: 'shapes_join',
    description: 'Join shapes into one solid: outlines are united wherever they overlap or touch, each keeping its own height and elevation. Bevels on the inputs are not kept. With a mesh among them (a blend, a built or imported mesh) they are joined as solids into ONE mesh shape, each part keeping the colour it showed as paint (sculpt_smooth then softens the seams); every one must be closed.',
    inputSchema: obj({ ids }, ['ids']),
  },
  {
    name: 'shapes_subtract',
    description: 'Cut the cutters out of the "from" shapes where they overlap in height (the cutters are used up). A short cutter leaves a slab above and below. With a mesh among them each "from" shape is cut as a solid and becomes a mesh shape in its place (the exact shape of the cutter is taken out, at any height or angle).',
    inputSchema: obj({ from: ids, cutters: ids }, ['from', 'cutters']),
  },
  {
    name: 'repeat_set',
    description:
      'Make (or change) a live repeat: copies of a shape equally spaced along a straight or curved path, or around a circle. The copies follow the shape: edit the source and all of them update. count includes the original. Path: give "end", or "direction" (degrees) and "gap"; "bend" curves it. Around: "center" of the circle. Call again with the same id to change the repeat.',
    inputSchema: obj(
      {
        id: { type: 'string', description: 'The shape to repeat.' },
        kind: { type: 'string', enum: ['path', 'around'] },
        count: { type: 'integer' },
        gap: { type: 'number', description: 'Distance between neighbours along the path, mm.' },
        end: point,
        direction: { type: 'number' },
        bend: { oneOf: [point, { type: 'null' }] },
        center: point,
        follow: { type: 'boolean', description: 'Turn each copy to face along the path.' },
      },
      ['id']
    ),
  },
  { name: 'repeat_remove', description: 'Let go of a live repeat: its copies stay as ordinary shapes you can edit one by one.', inputSchema: obj({ id: { type: 'string' } }, ['id']) },
  {
    name: 'physics_get',
    description: 'What the model is as real things: the pieces that move as one (a group is one piece unless a joint works inside it; shapes that overlap are one piece too), what each is made of, its weight and point of balance, every joint, and the materials there are. Look before physics_try.',
    inputSchema: obj({}),
    readOnly: true,
  },
  {
    name: 'physics_set',
    description: 'What shapes are really made of, which gives their weight, grip and bounce, and whether they are bolted in place. This is separate from how they look (surface_set). Shapes start as plastic, free to move. A new material clears figures set by hand; reset puts everything back.',
    inputSchema: obj(
      {
        ids: { ...ids, description: 'Shape or group ids.' },
        madeOf: { type: 'string', enum: MATTER.map((m) => m.id) },
        density: { type: 'number', description: 'kg/m³, instead of the material\'s.' },
        friction: { type: 'number', description: 'Grip, 0 (ice) to 1.5 (rubber on rubber), instead of the material\'s.' },
        bounce: { type: 'number', description: '0 (dead) to 0.95, instead of the material\'s.' },
        pressure: { type: 'string', description: 'The air in a tyre (one round shape), such as "80 psi" or "2.2 bar": it then squashes and springs under the weight on it when tried. "0" is a solid tyre. How much it wants: design_calculate tyre.' },
        heat: { type: ['number', 'null'], description: 'Heat it makes, W: a heater, a chip, a lamp, a motor\'s losses. physics_heat then says how hot everything gets.' },
        heldC: { type: ['number', 'null'], description: 'Kept at this temperature, °C, whatever happens: a hot plate, a wall with cooling water behind it.' },
        cooling: { type: 'string', enum: Object.keys(COOLING), description: 'What takes heat off its outside: still air (as it starts), breeze (3 m/s), wind (15 m/s), water flowing past, or wrapped (lagged).' },
        fixed: { type: 'boolean', description: 'Bolted to the world: it never moves. For a base, a wall, a workbench.' },
        soft: { type: 'boolean', description: 'It bends when tried: a flat thin sheet hangs and drapes as cloth (flag, sail, net, belt strap), something long and thin is a rope, cable or chain. What it is drawn into holds it; so does a fixed joint at a spot.' },
        wing: { type: 'boolean', description: 'Air: whether it makes lift as a wing, or only drags. Absent: it is one when it is flat enough (thinnest side under half its middle side).' },
        area: { type: 'number', description: 'Air: its reference (wing) area, cm², instead of the measured planform.' },
        cl: { type: 'number', description: 'Air: its most lift coefficient, instead of its material\'s (a flat wing\'s 1.2).' },
        cl0: { type: 'number', description: 'Air: its lift coefficient at zero angle of attack, instead of its material\'s (a flat plate\'s 0.1).' },
        cd: { type: 'number', description: 'Air: its drag coefficient with no lift, instead of its material\'s (0.04).' },
        reset: { type: 'boolean' },
      },
      ['ids']
    ),
  },
  {
    name: 'joint_set',
    description:
      'Hold one shape to another so it can only move one way: hinge (also "revolute": turns: a door, a wheel, a lever), slider (runs along a line: a drawer, a piston), ball (turns every way about a point) or fixed (does not move). a is the shape that moves, b what holds it (null: the ground). Left out, the place and axis are worked out: on a round shape\'s own axis, else where the two meet; at may also name a frame (frame_set), whose origin and z are then the point and axis. Give id to change a joint; null clears a setting. min and max are how far it goes from where it is drawn (degrees or mm; min is 0 or less, max 0 or more); with start (what it reads as drawn: "the crank is drawn at 50 degrees") min, max and rest are in its own reading instead. A loop of joints (a crank, a rod and a lever back to the frame) works: mark the joint that closes it with close, and drive or limit another joint of the loop. A joint goes along when its shape is moved, turned or resized.',
    inputSchema: obj({
      id: { type: 'string', description: 'Only to change a joint that is there.' },
      name: { type: 'string' },
      kind: { type: 'string', enum: ['hinge', 'revolute', 'slider', 'ball', 'fixed'] },
      a: { type: 'string', description: 'The shape (or group) that moves.' },
      b: { type: ['string', 'null'], description: 'The shape (or group) it is held by; null is the ground.' },
      at: { description: 'A point on the joint, mm: x, y on the ground and z up; or the name of a frame (frame_set).', oneOf: [{ ...point3, required: [] }, { type: 'string' }] },
      axis: { description: 'What it turns about or runs along: "x" (left to right), "y" (front to back), "z" (up), or a direction {x, y, z}. A hinge turns counter-clockwise seen from the tip of its axis.', oneOf: [{ type: 'string', enum: ['x', 'y', 'z'] }, { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } }] },
      min: { type: ['number', 'null'] },
      max: { type: ['number', 'null'], description: 'For a ball joint: how far it leans, degrees.' },
      motor: { description: 'Drives it: speed in turns a minute (hinge) or mm a second (slider), negative the other way; strength in N·m or N, the most it can push.', oneOf: [{ type: 'object', properties: { speed: { type: 'number' }, strength: { type: 'number' } } }, { type: 'null' }] },
      spring: { type: ['number', 'null'], description: 'Pulls it back to where it is drawn: N·mm a degree (hinge) or N a mm (slider).' },
      resist: { type: ['number', 'null'], description: 'What it takes to get it moving, so it holds where it is put: N·m (hinge) or N (slider).' },
      bearing: { type: ['object', 'null'], description: 'What it runs on: it then rubs by the load on it, more to get going than to keep going, and far less with oil once it is up to speed.', properties: { kind: { type: 'string', enum: ['dry', 'greased', 'oiled', 'ball'] }, across: { type: 'number', description: 'Across its pin or shaft, mm.' } } },
      follows: { description: 'Goes as another joint goes: ratio of its own degrees (or mm) for each one of the other\'s. Two meshing gears of 20 and 40 teeth: the big one follows the small one with ratio -0.5. A belt: a positive ratio.', oneOf: [{ type: 'object', properties: { joint: { type: 'string' }, ratio: { type: 'number' } } }, { type: 'null' }] },
      close: { type: ['boolean', 'null'], description: 'This joint closes a loop of joints: it is held by a constraint, so its motor and stops are not used.' },
      start: { type: ['number', 'null'], description: 'What the joint reads as it is drawn (degrees or mm). min, max and rest are then in the same reading.' },
      rest: { type: ['number', 'null'], description: 'Where the spring pulls it back to, in its reading (default: as drawn).' },
    }),
  },
  {
    name: 'frame_set',
    description: 'Name a place and a direction on a shape, as place(origin, z, x): "frame.steer" where the fork turns, "crank.pin" where the rod goes on. A joint can then be put there (joint_set at: the frame\'s name, its z the axis), and a design file can name it. It goes along when its shape is moved, turned or resized. Setting a name again changes that frame.',
    inputSchema: obj({
      name: { type: 'string', description: 'Usually the part\'s name and its own: "frame.steer".' },
      on: { type: ['string', 'null'], description: 'The shape or group it is on (null: the world).' },
      origin: { ...point3, required: [], description: 'Where it is, mm.' },
      z: { description: 'Its z: the axis a joint there turns about or runs along. Default up.', oneOf: [{ type: 'string', enum: ['x', 'y', 'z'] }, { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } }] },
      x: { description: 'Its x, square to z (it is made square).', oneOf: [{ type: 'string', enum: ['x', 'y', 'z'] }, { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } }] },
    }, ['name', 'origin']),
  },
  { name: 'frame_remove', description: 'Take a named frame away. Joints already put there stay where they are.', inputSchema: obj({ name: { type: 'string' } }, ['name']) },
  { name: 'joint_remove', description: 'Take a joint away. The shapes stay.', inputSchema: obj({ id: { type: 'string' } }, ['id']) },
  {
    name: 'physics_try',
    description:
      'Let go of the model for some seconds with real weight, grip and joints, and report what happened: whether it settled, how far each piece moved, turned or tipped over, how far each joint went and how many newtons it carried, and which of your checks passed. With air: true, still air blows on it too: lift and drag from each part\'s wing (measured from its shape, its material\'s figures, or set with physics_set), with a tail that turns it to face the airflow; launch throws it, and each flying part reports how far it went, its glide ratio, and the best glide its wing can make (best lift over drag, the speed it flies at, its sink rate and the range from the height it was let go at). Air is an estimate from handbook figures, not a wind tunnel: no wind, no ground effect, no stall. ambientC is the temperature it is tried at, °C (default 20): warmth is a threshold against each material\'s softening point, not a thermal simulation, and a part at or past it is reported as soft. Nothing in the model changes. Try it standing first, then with what it is for: a load on the shelf, a push, a tilted table, its motors running; a wing with air: true and launch to throw it. Give expect so the answer is a plain pass or fail. It is a good estimate, not a safety test; whether a part would break is for physics_load to say.',
    inputSchema: obj({
      seconds: { type: 'number', description: 'How long, 0.1 to 20 (default 3).' },
      gravity: { type: 'number', description: 'm/s²: the Earth 9.81 (default), the Moon 1.62, 0 for none.' },
      tilt: { type: 'object', description: 'The ground leans this many degrees, down towards a side.', properties: { degrees: { type: 'number' }, towards: { type: 'number', description: 'Degrees round from x: 0 right, 90 away, 180 left, 270 to the front.' } }, required: ['degrees'] },
      drop: { type: 'number', description: 'Everything loose starts this many mm off the ground.' },
      motors: { type: 'boolean', description: 'Whether motors run (default true).' },
      wind: { type: 'object', description: 'Wind on what bends (physics_set soft): a flag, a sail, a curtain.', properties: { speed: { type: 'number', description: 'm/s: 2 a breeze, 8 a fresh wind.' }, towards: { type: 'number', description: 'Which way it blows, degrees round from x (default 0).' } } },
      air: { type: 'boolean', description: 'Still air blows on the model: lift and drag on each part. Off by default.' },
      airDensity: { type: 'number', description: 'kg/m³, instead of sea level\'s 1.225.' },
      ambientC: { type: 'number', description: 'The temperature it is tried at, °C (default 20: room temperature). Warmth is a threshold against each material\'s softening point, not a thermal simulation: a part at or past its material\'s softening point is reported as soft.' },
      launch: {
        type: 'object',
        description: 'Let every loose part go with a throw: a speed and a direction.',
        properties: {
          speed: { type: 'number', description: 'm/s.' },
          towards: { type: 'number', description: 'Degrees round from x: 0 right, 90 away, 180 left, 270 to the front.' },
          climb: { type: 'number', description: 'Degrees above level, negative downwards.' },
        },
      },
      aero: {
        type: 'object',
        description: 'Figures for this try alone, over the material\'s and the shape\'s own: a flat plate or paper wing is assumed unless given.',
        properties: {
          wing: { type: 'boolean' },
          clMax: { type: 'number', description: 'Most lift coefficient (a flat wing\'s is about 1.2).' },
          cl0: { type: 'number', description: 'Lift coefficient at zero angle of attack (a flat plate\'s is about 0.1).' },
          cd0: { type: 'number', description: 'Drag coefficient with no lift (a thin plate\'s is about 0.04).' },
          area: { type: 'number', description: 'Reference (wing) area, cm², instead of the measured planform.' },
          span: { type: 'number', description: 'Wing span, m, instead of the measured one.' },
        },
      },
      person: { type: 'string', enum: ['adult', 'child'], description: 'Somebody uses it: 75 kg, or 28 for a child. They work out how from the thing itself: sit on its seat (a shape named seat, saddle, chair or cockpit), stand on its deck, or stand behind or beside it; then pedal, row, kick off, push, swing, turn its crank, or start its engine. The answer says what they do and how far it carried them.' },
      upright: { type: 'boolean', description: 'Something holds it from falling over, as a rider holds a bicycle.' },
      loads: { type: 'array', description: 'Weights set on top of shapes.', items: obj({ on: { type: 'string' }, kg: { type: 'number' } }, ['on', 'kg']) },
      pushes: { type: 'array', description: 'Pushes on shapes, through their middle.', items: obj({ on: { type: 'string' }, newtons: { type: 'number' }, towards: { description: 'Degrees round from x (0 right, 90 away, 180 left, 270 to the front), or "up" or "down".', oneOf: [{ type: 'number' }, { type: 'string', enum: ['up', 'down'] }] }, from: { type: 'number', description: 'Seconds after the start (default 0).' }, seconds: { type: 'number', description: 'For how long (default 0.5).' } }, ['on', 'newtons', 'towards']) },
      expect: {
        type: 'array',
        description: 'What should be true. stands: the shape has not tipped over. stays: it ends within value mm of where it is drawn (default 2). moves: it goes at least value mm (default 1). reaches: the joint gets to value (degrees or mm).',
        items: obj({ what: { type: 'string', enum: ['stands', 'stays', 'moves', 'reaches'] }, shape: { type: 'string' }, joint: { type: 'string' }, value: { type: 'number' } }, ['what']),
      },
    }),
    readOnly: true,
  },
  {
    name: 'physics_check',
    description:
      'Whether what you built works as the real thing does. It finds wheels, doors, propellers and levers that are welded to the rest, held by nothing or off their axle; a vehicle bolted to the ground; an axle or a truck that is missing; parts hanging in the air. Then it moves every joint to see whether it jams, and puts somebody on it, or behind it, or at its handle, who uses it as a person would (pedals, kicks off, rows, pushes, starts it). fix: true puts right what has only one answer (a hinge on each wheel\'s own axle, a vehicle let go of) and checks again. Call it on everything you build that has a part that moves, and do not say it is done while works is false.',
    inputSchema: obj({ fix: { type: 'boolean', description: 'Put right what has only one answer. Your own build; on the person\'s model, ask first.' } }),
  },
  {
    name: 'physics_load',
    description:
      'Put a load on the model and find out whether it holds: how much it takes before it gives way (bends for good or breaks), whether it tips over first, how far it bends, how many times the load can come and go before it cracks, and which shape is weakest and where. Something long or thin that is squeezed is also checked for buckling (bowing sideways and folding), which can happen at a small part of what its material would take. What is tested is one glued piece in the materials set with physics_set, so set those first. Use it for anything that carries weight: a shelf, a hook, a bracket, a chair. Aim to hold 3 times what it is for, more where a person leans or sits on it; if it falls short, thicken or brace the weakest shape, or change its material, and test again. Nothing in the model changes.',
    inputSchema: obj({
      from_joint: { type: 'string', description: 'Instead of kg or newtons: the hardest this joint pushes on what is tested while the model runs by itself for some seconds (as physics_try), put where the joint is. For a rod, a crank, an axle.' },
      seconds: { type: 'number', description: 'With from_joint: how long it runs first (default 3).' },
      person: { type: 'string', enum: ['adult', 'child'], description: 'With from_joint: with somebody in its seat.' },
      ids: { type: 'array', items: { type: 'string' }, description: 'The shapes or groups to test, which must touch. Leave out for the whole model. What else is there holds it up.' },
      kg: { type: 'number', description: 'The load, as a weight (or give newtons).' },
      newtons: { type: 'number' },
      load_on: { type: 'string', description: 'The shape or group the load is on: the middle of its top. Without it, the middle of the top of what is tested.' },
      at: { ...point3, description: 'Or exactly where, in mm. Test the worst place too: the end of a shelf, the front edge of a seat.' },
      over: { type: 'string', enum: ['spot', 'face'], description: 'Pressing on a spot (default), or shared out over the whole flat face there.' },
      towards: { description: '"down" (default), "up", or degrees round from x (0 right, 90 away, 180 left, 270 to the front).', oneOf: [{ type: 'number' }, { type: 'string', enum: ['up', 'down'] }] },
      held: { type: 'string', enum: ['stands', 'left', 'right', 'front', 'back', 'top', 'bottom', 'joints'], description: '"stands": it rests on the ground or on what is under it. Or the end of it that is bolted to something: a wall hook is held at its back. "joints": where it is joined to what stands, for a crank, a lever or a lid (the default for a part up in the air on its joints).' },
      ambientC: { type: 'number', description: 'The temperature it is tested at, °C (default 20: room temperature). Warmth is a threshold against each material\'s softening point, not a thermal simulation: as it approaches the softening point the material loses stiffness and strength, and at or past it, almost all of both.' },
      heated: { type: 'boolean', description: 'Each part at the hottest it settles at from what makes heat here (physics_heat), with ambientC the air round it.' },
    }),
    readOnly: true,
  },
  {
    name: 'physics_heat',
    description:
      'How hot every shape gets: heat goes in where something makes it (heat or heldC in physics_set, and what the circuit loses), through the parts by how well each conducts, across where they touch, and off into the air and by radiation. Settled, or after some seconds. Says for each its hottest and coolest, what melts, softens or is too hot to touch, how much it grows and how much of its strength is left there. render as: "heat" shows it; physics_load ambientC tests a part at its temperature.',
    inputSchema: obj({
      after: { type: 'number', description: 'Seconds from cold. Leave out for how it settles in the end.' },
      ambientC: { type: 'number', description: 'The air round it, °C (default 20).' },
      extra: { type: 'object', description: 'Heat for this run alone, W by shape id, over what the shapes have.', additionalProperties: { type: 'number' } },
    }),
    readOnly: true,
  },
  {
    name: 'physics_fill',
    description:
      'Fills a vessel: finds the hollow, its brim and how much it holds, and adds a shape of water, petrol, oil, milk or another liquid that fits it, grouped with the vessel. Says the volume and the weight; tried out (physics_try, Play, physics_load) it weighs down what it is in. It does not flow, slosh or spill. Filling one that holds a liquid already puts the new one on top.',
    inputSchema: obj({
      in: { type: 'array', items: { type: 'string' }, description: 'The vessel: shape or group ids that hold it together.' },
      with: { type: 'string', description: 'water (default), sea-water, coolant, milk, coffee, petrol, diesel, alcohol, oil-engine, oil-cooking, glycerine, honey, mercury.' },
      full: { type: 'number', description: '1 is to the brim (default 0.8).' },
      level: { type: 'number', description: 'Instead: how high it stands, mm above the ground.' },
      millilitres: { type: 'number', description: 'Instead: how much.' },
      name: { type: 'string' },
    }, ['in']),
  },
  {
    name: 'circuit_get',
    description: 'The electric circuit: its parts, their nets and values, what is wired wrong, and every kind of part there is with its ends and values.',
    inputSchema: obj({}),
    readOnly: true,
  },
  {
    name: 'circuit_set',
    description:
      `Make or change the model's electric circuit. Each part has a name, a kind and the net each of its ends is on, in order: ends on the same net are joined ("live", "after switch", "ground"). Kinds: ${KIND_IDS.map((k) => `${k} [${CIRCUIT_KINDS[k].ends.join(', ')}]${Object.keys(CIRCUIT_KINDS[k].values).length ? ` {${Object.entries(CIRCUIT_KINDS[k].values).map(([n, x]) => `${n}${x.unit ? ` ${x.unit}` : ''}`).join(', ')}}` : ''}`).join('; ')}. A motor's speed is rpm free (mm/s on a slider) and its strength N·m (N) held still, both at its joint. Give shape so that it shines, warms and can be tapped, and a motor the joint it drives. Then circuit_run.`,
    inputSchema: obj({
      parts: {
        type: 'array',
        description: 'Added, or changed when one of that name is there; only what is given changes.',
        items: obj({
          name: { type: 'string' },
          kind: { type: 'string', enum: [...KIND_IDS] },
          nets: { type: 'array', items: { type: 'string' }, description: 'One name for each end, in the order of its kind.' },
          values: { type: 'object', description: 'Its numbers, e.g. {"volts": 9, "ampHours": 0.5}; what is left out is usual for its kind.', additionalProperties: { type: 'number' } },
          on: { type: 'boolean', description: 'A switch: on as it is drawn.' },
          shape: { type: ['string', 'null'], description: 'The shape it is: id or name.' },
          joint: { type: ['string', 'null'], description: 'The joint a motor turns: id or name.' },
        }, ['name']),
      },
      remove: { type: 'array', items: { type: 'string' }, description: 'Names of parts to take out.' },
      clear: { type: 'boolean', description: 'Start again from nothing.' },
    }),
  },
  {
    name: 'circuit_run',
    description: 'Switch the circuit on and say what every part does: volts, amps, watts, what is lit and how brightly, how fast each motor turns what it turns against its real weight and friction, how long the battery lasts, and what goes wrong (a short, a blown fuse, a burnt LED, too thin a wire).',
    inputSchema: obj({ seconds: { type: 'number', description: 'How long it is left on, up to 20 (default 2).' }, switches: { type: 'object', description: 'Switches put on or off for this run, by name.', additionalProperties: { type: 'boolean' } } }),
    readOnly: true,
  },
  { name: 'rig_get', description: 'The skeleton, or null when there is none: each bone with its id, name, parent, head and tail (mm; x right, y away, z up), which shapes are bound to it (and whether an edit made that stale), and the preview pose.', inputSchema: obj({}), readOnly: true },
  {
    name: 'rig_add',
    description: 'Give the model a skeleton. "bip29" is the 29-bone biped (bip Pelvis, Spine, Neck, Head, both arms with fingers, both legs), standing on the ground as tall as the model, arms out in a T, character facing the front. Its names match Little-Farm\'s characters. "custom" starts with one root bone to build on with rig_bone_set. Then rig_bind ties the shapes to it.',
    inputSchema: obj({ template: { type: 'string', enum: ['bip29', 'custom'] }, replace: { type: 'boolean', description: 'Start over when a skeleton already exists (its weights are lost).' } }),
  },
  {
    name: 'rig_bone_set',
    description: 'Move or rename a bone: head and tail are points in mm (x right, y away, z up). Moving a head carries the end of the bone before it along, and with move_children:true the whole branch beyond. Without id it adds a new bone (head, tail, optional parent and name). Weights are not recomputed: call rig_bind again.',
    inputSchema: obj({ id: { type: 'string' }, name: { type: 'string' }, head: point3, tail: point3, parent: { type: 'string', description: 'A new bone only: the bone it hangs from.' }, move_children: { type: 'boolean' } }),
  },
  {
    name: 'rig_bind',
    description: 'Tie every visible shape to the skeleton automatically: each point of the shape\'s surface follows its nearest bones (up to four, nearer pulls harder), the head and hair follow the head alone, and below the pelvis each side follows its own leg. Changing a bound shape afterwards marks its weights stale: bind again. Returns how many shapes and points were bound.',
    inputSchema: obj({}),
  },
  {
    name: 'rig_pose',
    description: 'Preview a pose: turn one bone by x, y, z degrees about its own axes (its branch follows), or reset one bone or all. It is a preview in the window only: cad_export always leaves in the rest pose.',
    inputSchema: obj({ bone: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' }, reset: { type: 'boolean', description: 'Clear the pose of this bone, or of all when no bone is given.' } }),
  },
  { name: 'doc_get', description: 'The whole document as JSON (shapes, groups, repeats): save it, or hand it back to doc_set later.', inputSchema: obj({}), readOnly: true },
  { name: 'doc_set', description: 'Replace the whole model with a document from doc_get.', inputSchema: obj({ doc: { type: 'object' } }, ['doc']) },
  { name: 'doc_clear', description: 'Remove every shape.', inputSchema: obj({}) },
  {
    name: 'history_log',
    description: 'What has been done to the model, oldest first: each command with who made it (you, or the person in the window), a short account and the revision after it. Use since_revision (the revision you last saw) to see what the person changed while you were not looking.',
    inputSchema: obj({ last: { type: 'integer', description: 'How many of the latest commands (default 20, at most 100).' }, since_revision: { type: 'integer', description: 'Only commands after this revision.' } }),
    readOnly: true,
  },
  { name: 'history_undo', description: 'Undo the last change.', inputSchema: obj({}) },
  { name: 'history_redo', description: 'Redo the last undone change.', inputSchema: obj({}) },
  {
    name: 'export',
    description: 'Export the visible shapes. format "stl" (binary, Z-up, returned as base64), "3mf" (for printing: millimetres, each part an object of its own with its name, returned as base64), "glb" (binary glTF for game engines: metres, Y-up, keeps colours, materials, textures and hair, returned as base64), "obj" (text), "svg" or "dxf" (cut files at true size for a laser, knife or router: everything flat laid out on sheets by material and thickness, one file a sheet, in a zip when there are several; sheet sets the sheet, cut the room between parts), "csv" (the cut list, for a spreadsheet) or "json" (the document). glb options: scale (output metres per scene mm, default 0.001), pivot ("scene" as placed, "asset" centred on the ground, "shape" one pivot per shape at the centre of its base), rig (true writes the skeleton: one skin, bone nodes and weights for the shapes rig_bind tied to it, in the rest pose; shapes with stale weights are refused until bound again) and hair (false leaves hair and fur out; with it each shape\'s hair is thinned to a size an engine takes). STL and OBJ never carry hair.',
    inputSchema: obj({ format: { type: 'string', enum: ['stl', '3mf', 'glb', 'obj', 'svg', 'dxf', 'csv', 'json'] }, sheet: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'mm' }, cut: { type: 'number', description: 'mm' }, scale: { type: 'number' }, pivot: { type: 'string', enum: ['scene', 'asset', 'shape'] }, hair: { type: 'boolean' }, rig: { type: 'boolean' } }, ['format']),
    readOnly: true,
  },
  {
    name: 'render',
    description: 'A shaded PNG picture of the model that comes back to you as a picture: LOOK at it to judge the form -- shape, silhouette, proportions, what is missing -- rather than reading only the text view. width and height in pixels (default 720 x 540). views renders several angles in one call, one picture each in the same reply: front, back, left, right, top, corner (three-quarter, the default). from is a single camera direction instead ([x, y, z] from the model to the eye). It is also saved as an artifact for the person to open from the thread.',
    inputSchema: obj({ width: { type: 'number' }, height: { type: 'number' }, name: { type: 'string', description: 'File name, without or with the extension.' }, from: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'Direction from the model to the eye, e.g. [1, -1, 0.6].' }, views: { type: 'array', items: { type: 'string', enum: ['front', 'back', 'left', 'right', 'top', 'corner'] }, description: 'The angles to render, one picture each (default corner, once).' }, person: { type: 'string', enum: ['adult', 'child'], description: 'Puts somebody in its seat, or on its deck, drawn in grey (beside it when it has no shape named seat, saddle, chair, cockpit, deck or footboard), and says whether they reach what is named handlebar, grip, steering wheel, stick or pedal.' }, hand: { type: 'string', description: 'A part or shape by name: a grown-up\'s hand holds it, as in the window, so that its size and grip can be judged.' }, as: { type: 'string', enum: ['looks', 'xray', 'xray_materials', 'heat'], description: 'xray: as on X-ray film, the thicker and heavier the brighter, to see what is inside; xray_materials: the same coloured by kind (plastic and wood orange, light metal and glass green, heavy metal blue); heat: the settled temperatures of physics_heat in colours.' } }),
    readOnly: true,
  },
  {
    name: 'batch',
    description: 'Run several commands in order. By default all-or-nothing: if one fails nothing is changed and you are told which. Later commands can use ids returned earlier only by calling again, so give shapes explicit names and look them up with scene_get, or use ids from the response.',
    inputSchema: obj({ commands: { type: 'array', items: obj({ tool: { type: 'string' }, args: { type: 'object' } }, ['tool']) }, atomic: { type: 'boolean' } }, ['commands']),
  },
  ...DESIGN_SPECS,
  // Only the live app can do these: they need a screen.
  { name: 'ui_select', description: 'Select shapes in the live app, so the person sees what you mean.', inputSchema: obj({ ids: { type: 'array', items: { type: 'string' } } }, ['ids']), uiOnly: true },
  {
    name: 'ui_view',
    description: 'Turn the live app\'s camera: iso, top, bottom, front, back, left or right; "fit" frames everything.',
    inputSchema: obj({ view: { type: 'string', enum: ['iso', 'top', 'bottom', 'front', 'back', 'left', 'right', 'fit'] } }, ['view']),
    uiOnly: true,
  },
  {
    name: 'ui_try',
    description: 'Start or stop Try it in the live app (the shapes come alive on the canvas; stopping puts every one back). Says where each part is now (its centre, mm) and how far each joint has gone.',
    inputSchema: obj({
      on: { type: 'boolean', description: 'Leave out to only look' },
      around: { type: 'string', enum: ['auto', 'road', 'water', 'room', 'bench', 'park', 'moon', 'space', 'none'], description: 'What is drawn round it; "auto" suits it to the model.' },
      run: { type: 'string', description: 'Id of a shape: runs what drives it (its motor, or the shaft it turns), or stops it.' },
      person: { type: 'string', enum: ['adult', 'child', 'none'], description: 'Puts somebody in its seat (beside it when it has none), and says how they fit.' },
      eyes: { type: 'boolean', description: 'Looks through their eyes.' },
      wind: { type: 'number', description: 'Wind on cloth and rope, m/s, from the left: 0 to 20.' },
      scene: { type: 'string', description: 'Plays this one of the design\'s scenes, by its title.' },
      graph: { type: 'string', description: 'Follows one of the reply\'s graphs in the menu, by its id or label; "" follows none.' },
    }),
    uiOnly: true,
  },
  {
    name: 'ui_apart',
    description: 'Take the model apart in the live app, or put it back: every part slides out the way it comes off, to show how it goes together. Nothing in the model changes. Says where each piece has gone (mm).',
    inputSchema: obj({
      on: { type: 'boolean', description: 'Leave out to only look' },
      amount: { type: 'number', description: 'How far, 0 to 1.' },
      into: { type: 'string', enum: ['parts', 'shapes'], description: 'The parts that move, or every shape.' },
    }),
    uiOnly: true,
  },
  {
    name: 'ui_strength',
    description: 'Start or stop the strength test in the live app. Says what it has found so far.',
    inputSchema: obj({ on: { type: 'boolean', description: 'Leave out to only look' } }),
    uiOnly: true,
  },
  { name: 'ui_xray', description: 'Turn See through mode on or off in the live app; as film: a true X-ray, as heat: the heat map.', inputSchema: obj({ on: { type: 'boolean' }, as: { type: 'string', enum: ['glass', 'film', 'heat'] } }, ['on']), uiOnly: true },
  { name: 'ui_screenshot', description: 'A PNG of the live app\'s 3D view, as a data URL.', inputSchema: obj({}), readOnly: true, uiOnly: true },
];

export const toolByName = (name: string) => TOOL_SPECS.find((t) => t.name === name);

export interface ToolContext {
  doc: Doc;
  ids: IdGen;
}

export interface ToolOutcome {
  doc: Doc;
  result: unknown;
}

const asArgs = (args: unknown): Record<string, any> => (args && typeof args === 'object' ? (args as Record<string, any>) : {});

/** Runs one document tool against a document: pure, no history, no side effects. Throws AgentError on a bad request. */
export function runDocTool(ctx: ToolContext, name: string, rawArgs: unknown): ToolOutcome {
  const a = asArgs(rawArgs);
  const { doc, ids } = ctx;
  const done = <T>(r: ops.OpResult<T>): ToolOutcome => ({ doc: r.doc, result: r.result });
  switch (name) {
    case 'scene_get':
      return { doc, result: sceneSummary(doc, { includeCopies: !!a.includeCopies }) };
    case 'render': {
      const w = Math.max(64, Math.min(1600, Math.round(Number(a.width) || 720)));
      const h = Math.max(64, Math.min(1600, Math.round(Number(a.height) || 540)));
      const from = Array.isArray(a.from) && a.from.length === 3 && a.from.every((v: unknown) => typeof v === 'number' && Number.isFinite(v)) ? (a.from as [number, number, number]) : undefined;
      // Named angles, one picture each; a bare `from` is one picture of its own.
      const named = (Array.isArray(a.views) ? a.views : []).filter((v: unknown): v is string => typeof v === 'string' && v in PICTURE_VIEWS).slice(0, 6);
      const shots: Array<{ view: string; from?: [number, number, number] }> = named.length
        ? named.map((view) => ({ view, from: PICTURE_VIEWS[view] }))
        : [{ view: from ? 'custom' : 'corner', ...(from ? { from } : {}) }];
      const person = a.person === 'adult' || a.person === 'child' ? a.person : undefined;
      const warm = a.as === 'heat' ? warmth(doc.bodies, { extra: circuitHeat(doc) }) : null;
      const as = warm ? ({ kind: 'heat', warm } as const) : a.as === 'xray' || a.as === 'xray_materials' ? ({ kind: 'xray', inks: a.as === 'xray' ? 'film' : 'kinds' } as const) : undefined;
      const pictures = shots.map((s) => {
        const png = makePNG(doc, { ...(as ? { as } : {}), width: w, height: h, ...(s.from ? { from: s.from } : {}), ...(person ? { person } : {}), ...(typeof a.hand === 'string' ? { hand: a.hand } : {}) });
        return { view: s.view, bytes: png.length, data: toBase64(png) };
      });
      return { doc, result: { format: 'png', filename: 'model.png', encoding: 'base64', width: w, height: h, ...(warm ? { heat: `Dark is ${Math.round(warm.coolest)} °C, palest ${Math.round(warm.hottest)} °C.` } : {}), ...(person ? { person: personIn(doc, person)?.says } : {}), pictures } };
    }
    case 'scene_view': {
      const wanted = Array.isArray(a.ids) ? a.ids.map((id: string) => ops.need(doc, id)) : doc.bodies.filter((b) => b.visible);
      const views = Array.isArray(a.views) ? (a.views.filter((v: unknown) => VIEW_NAMES.includes(v as ViewName)) as ViewName[]) : undefined;
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const region = a.region && typeof a.region === 'object' ? (a.region as RegionBox) : undefined;
      return { doc, result: lookAt(wanted, { views, width: num(a.width), from: num(a.from), to: num(a.to), byShape: !!a.byShape, region, mmPerCell: num(a.mmPerCell) }) };
    }
    case 'shape_get': {
      const b = ops.need(doc, a.id);
      if (b.mesh) return { doc, result: { summary: summarize(doc, b), note: 'A mesh from a file: a triangle surface with no outline, faces or edges to edit.' } };
      return { doc, result: { summary: summarize(doc, b), outline: { points: b.points, basePoints: b.basePoints, cornerRadii: b.cornerRadii, holes: b.holes }, faces: describeFaces(b), edges: describeEdgesOf(b) } };
    }
    case 'shape_faces':
      return { doc, result: describeFaces(ops.need(doc, a.id)) };
    case 'shape_edges':
      return { doc, result: describeEdgesOf(ops.need(doc, a.id)) };
    case 'shape_measure': {
      const b = ops.need(doc, a.id);
      const report = meshReport(b);
      return { doc, result: report ?? fail('That shape has no solid (its outline is degenerate).') };
    }
    case 'shape_add':
      return done(ops.addShape(doc, ids, a as ops.AddShapeArgs));
    case 'shape_draw':
      return done(ops.drawShape(doc, ids, a as ops.DrawArgs));
    case 'shape_cut':
      return done(ops.cutInto(doc, ids, a as ops.CutArgs));
    case 'shape_set':
      return done(ops.setShape(doc, a as ops.SetArgs));
    case 'shape_move':
      return done(ops.moveShapes(doc, a as ops.MoveArgs));
    case 'shape_turn':
      return done(ops.turnShapes(doc, a as ops.TurnArgs));
    case 'mesh_import':
      return done(ops.importMesh(doc, ids, a as ops.ImportMeshArgs));
    case 'sculpt_apply':
      return done(ops.applySculpt(doc, a as unknown as ops.ApplySculptArgs));
    case 'sculpt_blend':
      return done(ops.sculptBlend(doc, ids, a as unknown as ops.BlendArgs));
    case 'sculpt_figure':
      return done(ops.sculptFigure(doc, ids, a as unknown as ops.FigureOpArgs));
    case 'sculpt_loft':
      return done(ops.sculptLoft(doc, ids, a as unknown as ops.LoftArgs));
    case 'mesh_build':
      return done(ops.buildMesh(doc, ids, a as unknown as ops.BuildMeshArgs));
    case 'sculpt_smooth':
      return done(ops.smoothShape(doc, a as unknown as ops.SmoothArgs));
    case 'sculpt_style':
      return done(ops.styleShape(doc, a as unknown as ops.StyleArgs));
    case 'sculpt_detail':
      return done(ops.detailShape(doc, a as unknown as ops.DetailArgs));
    case 'surface_set':
      return done(ops.setSurface(doc, a as ops.SurfaceArgs));
    case 'hair_set':
      return done(ops.setHair(doc, a as ops.HairArgs));
    case 'hair_groom':
      return done(ops.groomHair(doc, a as unknown as ops.GroomArgs));
    case 'scene_look':
      return done(ops.setLook(doc, a));
    case 'shape_resize':
      return done(ops.resizeShape(doc, a as { id: string }));
    case 'face_set':
      return done(ops.setFace(doc, a as { id: string; face: ops.FaceSpec; value: number }));
    case 'face_push':
      return done(ops.pushFace(doc, a as { id: string; face: ops.FaceSpec; by: number }));
    case 'edge_bevel':
      return done(ops.bevelEdges(doc, a as ops.BevelArgs));
    case 'shape_delete':
      return done(ops.deleteShapes(doc, a as { ids: string[] }));
    case 'shape_duplicate':
      return done(ops.duplicateShapes(doc, ids, a as { ids: string[] }));
    case 'group_create':
      return done(ops.groupShapes(doc, ids, a as { ids: string[] }));
    case 'group_rename':
      return done(ops.renameGroup(doc, a as { group: string; name: string }));
    case 'group_enter':
      return done(ops.enterGroup(doc, a as { group: string }));
    case 'group_exit':
      return { doc: ctx.doc, result: { note: 'Back out of the group in the person\'s window (a view only; the model did not change).' } };
    case 'library_list':
      return { doc: ctx.doc, result: { items: libraryItems(doc) } };
    case 'library_save':
      return done(ops.saveToLibrary(doc, ids, a as { group?: string; id?: string; name?: string; linked?: boolean }));
    case 'library_place':
      return done(ops.placeFromLibrary(doc, ids, a as ops.PlaceArgs));
    case 'object_unlink':
      return done(ops.unlinkObject(doc, ids, a as { group: string; forget?: boolean }));
    case 'library_thumbnail': {
      const size = Math.max(16, Math.min(512, Number(a.size) || 96));
      if (Array.isArray(a.shapes)) return { doc, result: { svg: thumbnailSvg(a.shapes.map((id: string) => ops.need(doc, id)), size) } };
      const item = doc.library.find((i) => i.id === a.item);
      if (!item) throw new AgentError(`No library object "${String(a.item)}".`, `Library: ${doc.library.map((i) => i.id).join(', ') || 'empty'}`);
      return { doc, result: { item: item.id, svg: thumbnailSvg(item.bodies, size) } };
    }
    case 'library_share':
      return done(ops.shareLibraryItem(doc, a as { item: string; shared?: boolean }));
    case 'library_export': {
      const want = Array.isArray(a.items) ? new Set<string>(a.items) : null;
      return { doc, result: { items: doc.library.filter((i) => !want || want.has(i.id)) } };
    }
    case 'library_import':
      return done(ops.importLibrary(doc, a as { items: unknown }));
    case 'library_rename':
      return done(ops.renameLibraryItem(doc, a as { item: string; name: string }));
    case 'library_remove':
      return done(ops.removeLibraryItem(doc, a as { item: string }));
    case 'group_remove':
      return done(ops.ungroupShapes(doc, ids, a as { group: string }));
    case 'shapes_join':
      return done(ops.joinShapes(doc, ids, a as { ids: string[] }));
    case 'shapes_subtract':
      return done(ops.subtractShapes(doc, ids, { from: a.from, cutters: a.cutters }));
    case 'repeat_set':
      return done(ops.setRepeat(doc, ids, a as ops.RepeatArgs));
    case 'repeat_remove':
      return done(ops.removeRepeat(doc, a as { id: string }));
    case 'physics_get':
      return { doc, result: physicsOps.physicsGet(doc) };
    case 'physics_set':
      return done(physicsOps.setPhysics(doc, a as physicsOps.PhysicsArgs));
    case 'joint_set':
      return done(physicsOps.setJoint(doc, ids, a as physicsOps.JointArgs));
    case 'joint_remove':
      return done(physicsOps.removeJoint(doc, a as { id: string }));
    case 'frame_set':
      return done(physicsOps.setFrame(doc, ids, a as physicsOps.FrameArgs));
    case 'frame_remove':
      return done(physicsOps.removeFrame(doc, a as { name: string }));
    case 'design_get':
    case 'design_set':
    case 'design_run':
    case 'design_calculate':
    case 'design_versions':
    case 'design_comments':
    case 'design_drawing':
      return fail(`${name} cannot be part of a batch.`, 'Call it by itself.');
    case 'physics_load':
      return fail('physics_load cannot be part of a batch.', 'Make the changes first, then call it by itself.');
    case 'circuit_run':
      return fail('circuit_run cannot be part of a batch.', 'Make the changes first, then call it by itself.');
    case 'circuit_get':
      return { doc, result: circuitGet(doc) };
    case 'circuit_set':
      return done(setCircuit(doc, ids, a as CircuitArgs));
    case 'physics_fill':
      return done(fillVessel(doc, ids, a as FillArgs));
    case 'physics_heat':
      return { doc, result: heatOf(doc, a) };
    case 'physics_check':
      return fail('physics_check cannot be part of a batch.', 'Make the changes first, then call it by itself.');
    case 'physics_try':
      return fail('physics_try cannot be part of a batch.', 'Make the changes first, then call it by itself.');
    case 'rig_get':
      return { doc, result: rigOps.rigGet(doc) };
    case 'rig_add':
      return rigOps.rigAdd(doc, a);
    case 'rig_bone_set':
      return rigOps.rigBoneSet(doc, a);
    case 'rig_bind':
      return rigOps.rigBind(doc);
    case 'rig_pose':
      return rigOps.rigPose(doc, a);
    default:
      return fail(`Unknown tool "${name}".`, `Tools: ${TOOL_SPECS.map((t) => t.name).join(', ')}`);
  }
}

/** The ids of real shapes mentioned anywhere in a result, so a response can describe them without another call. */
export function mentionedShapes(doc: Doc, result: unknown): Body3D[] {
  const found = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 4 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      if (doc.bodies.some((b) => b.id === v && !b.repeatOf)) found.add(v);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') Object.values(v as Record<string, unknown>).forEach((x) => walk(x, depth + 1));
  };
  walk(result, 0);
  return [...found].map((id) => doc.bodies.find((b) => b.id === id)!).filter(Boolean).slice(0, 12);
}
