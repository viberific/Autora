/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Point2D {
  x: number;
  y: number;
}

export type MaterialType = 'made' | 'matte' | 'metal' | 'glossy' | 'glass' | 'neon' | 'frosted' | 'velvet' | 'skin' | 'rubber';

/** A finish to start from: the numbers a shape's surface has until it sets its own (`Body3D.surface`). */
export interface MaterialPreset {
  id: MaterialType;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  emissiveIntensity?: number;
  transmission?: number;
  ior?: number;
  /** How far light travels into a see-through solid, mm. */
  thickness?: number;
  clearcoat?: number;
  /** The soft rim light of cloth and fuzz (velvet, felt, peach skin), 0 to 1. */
  sheen?: number;
  /** Light glowing through from under the surface (skin, wax, leaves, marble), 0 to 1. */
  subsurface?: number;
  opacity?: number;
}

/** A pattern drawn on a surface by the modeller itself (no image file needed). */
export type PatternKind = 'none' | 'wood' | 'marble' | 'noise' | 'weave' | 'scales' | 'checker' | 'brushed' | 'dots';

export interface SurfacePattern {
  kind: PatternKind;
  /** The pattern's second colour (the shape's colour is the first), #rrggbb. */
  color2: string;
  /** How big one repeat is, mm. */
  scale: number;
  /** How much it stands out from the surface as relief, 0 to 1. */
  bump: number;
  /** Turns the pattern on the surface, degrees. */
  angle?: number;
}

/** An image laid on a surface as its colour: a picture, a scan, a hand-painted texture. */
export interface SurfaceImage {
  /** The picture as a data URL (PNG or JPEG). */
  data: string;
  /** How big one repeat is, mm. Absent on a mesh that brought its own layout (UVs) from its file: it fits once. */
  scale?: number;
  name?: string;
  /** A relief picture only: how far its light parts stand out, 0 to 1. */
  strength?: number;
}

/** The pictures a surface can have: its colour, its relief (light stands out, dark sinks in) and its roughness (light is rough). */
export type PictureSlot = 'image' | 'reliefImage' | 'roughnessImage';
export const PICTURE_SLOTS: PictureSlot[] = ['image', 'reliefImage', 'roughnessImage'];

/**
 * A shape's own surface: every number a finish has, each overriding its preset (`materialType`) when set. A preset chosen
 * again clears these, so a preset is a place to start and these are the person's own choices on top of it.
 */
export type Clarity = 'solid' | 'clear' | 'tinted' | 'smoked' | 'frosted' | 'milky';

export interface Surface {
  roughness?: number;
  metalness?: number;
  /** 1 is solid, 0 is invisible. */
  opacity?: number;
  /** Clear like glass, 0 to 1. */
  transmission?: number;
  /** Index of refraction: 1.33 water, 1.5 glass, 2.4 diamond. */
  ior?: number;
  thickness?: number;
  clearcoat?: number;
  sheen?: number;
  sheenColor?: string;
  /** How brightly it glows, and in what colour (its own when absent). */
  glow?: number;
  glowColor?: string;
  /** How light goes through it (utils/surface.ts CLARITIES); its numbers are set with it and may be changed after. */
  clarity?: Clarity;
  subsurface?: number;
  pattern?: SurfacePattern;
  image?: SurfaceImage;
  /** A grey picture of the surface's relief: light parts stand out, dark parts sink in (a bump map). */
  reliefImage?: SurfaceImage;
  /** A grey picture of where it is rough (light) and smooth (dark), times its roughness. */
  roughnessImage?: SurfaceImage;
}

/** One stroke of the person's grooming brush on a shape's hair, kept so the hair can be grown again with it. */
export interface GroomStroke {
  /** comb: lays the hair along the stroke; cut: shortens; lengthen: grows; puff: lifts it off the surface. */
  tool: 'comb' | 'cut' | 'lengthen' | 'puff';
  /** The path the brush took, `[x, y, height]` triples in mm in the shape's own numbers (as `MeshData`). */
  path: number[];
  radius: number;
  /** 0 to 1. */
  strength: number;
}

/**
 * Hair or fur growing from a shape's surface. The strands are not kept: they are grown from these numbers (and the
 * person's grooming strokes) whenever the shape is drawn, so the shape can still be moved, resized and sculpted.
 */
export interface Hair {
  /** strands: separate hairs that curl and clump (a head of hair, a mane); fur: a dense short coat (an animal, a rug). */
  style: 'strands' | 'fur';
  /** Hairs per square centimetre of surface. */
  density: number;
  /** mm. */
  length: number;
  /** Width of a hair at its root, mm. */
  thickness: number;
  /** 0 straight to 1 tight curls. */
  curl: number;
  /** Random wander along each hair, 0 to 1. */
  frizz: number;
  /** How much neighbouring hairs gather into locks, 0 to 1. */
  clump: number;
  /** How much the hair falls under its own weight, 0 stiff to 1 limp. */
  droop: number;
  rootColor: string;
  tipColor: string;
  /** The highlight band along the hair, 0 to 1. */
  shine: number;
  seed: number;
  strokes?: GroomStroke[];
}

/** How the whole scene is lit: the surroundings that glass, metal and hair reflect. */
export interface SceneLook {
  environment: 'studio' | 'daylight' | 'sunset' | 'night';
  /** Overall brightness, 0.3 to 2. */
  exposure: number;
}

export type BevelStyle = 'chamfer' | 'round';

/** A bevel on one top or bottom edge loop of a body. `edge` is a side index of the body's base outline. */
export interface EdgeBevel {
  side: 'top' | 'bottom';
  edge: number;
  size: number;
  style: BevelStyle;
}

/**
 * A sharp edge that was rounded (or cut flat) on a shape without an outline: a mesh, or one drawn on a wall. It is known by its
 * middle, `[x, y, height]` in the shape's own numbers. Those of one `step` are cut together, and a later step goes by what is left.
 */
export interface RoundedEdge {
  at: [number, number, number];
  step: number;
  size: number;
  style: BevelStyle;
}

/** A rounded or flat bevel on a vertical corner, cut so it follows any bevel on the edges above and below it. */
export interface CornerBevel {
  vertex: number;
  size: number;
  style: BevelStyle;
}

/**
 * Where a shape that stands on a wall sits in the world. Its outline, height and bevels are ordinary (as if it stood on the ground),
 * but its "ground" is the wall plane and its "up" points out of the wall. Shapes drawn on the ground or a top face have no frame.
 */
export interface Frame {
  /** The wall point the outline's origin sits on: plan position and height above the ground. */
  x: number;
  y: number;
  h: number;
  /** Direction the shape grows out of the wall, as an angle in plan (radians, counter-clockwise from +X). */
  angle: number;
}

/**
 * A triangle mesh brought in from a file (GLB, OBJ or STL): the shape's solid is this, not its outline pushed up. Positions are
 * `[x, y, height]` triples in millimetres: x, y on the ground (moved and turned with the shape's outline), height above the
 * shape's underside (so `elevation` lifts it). `points` of such a shape is the box its footprint fills.
 */
export interface MeshData {
  positions: number[];
  /** Three vertex numbers for each triangle, counter-clockwise seen from outside. */
  indices: number[];
  /** Where each vertex sits on the surface's image (u, v pairs), when the file had a layout. Ignored once its count no longer matches. */
  uvs?: number[];
  /** A colour for each vertex (r, g, b, 0..1; -1 where it takes the shape's own colour): a form painted part by part. Ignored once its count no longer matches. */
  colors?: number[];
  /** How it takes the light: `smooth` all over (a body), or every triangle its own flat face in one colour (low poly, blocks). Absent: only sharp folds crease. */
  shade?: 'smooth' | 'flat';
}

/** What a shape is as a real thing. Its finish (`materialType`, `surface`) is only how it looks. */
export interface Physical {
  /** What it is made of: an id of physics/matter.ts, which gives its weight, grip and bounce. */
  madeOf?: string;
  /** kg/m³, instead of its material's. */
  density?: number;
  /** Grip, 0 (ice) to 1.5 (rubber), instead of its material's. */
  friction?: number;
  /** 0 (dead) to 0.95, instead of its material's. */
  bounce?: number;
  /** A tyre: the air in it over the air outside, bar. It then gives under a load as that air lets it. */
  pressure?: number;
  /** Heat it makes, W (a heater, a chip, a lamp): physics/warm.ts. */
  heat?: number;
  /** Kept at this temperature whatever happens, °C (a hot plate, ice water behind it). */
  heldC?: number;
  /** What takes the heat off its outside: still air when absent. */
  cooling?: 'still' | 'breeze' | 'wind' | 'water' | 'wrapped';
  /** Bolted to the world: it never moves. */
  fixed?: boolean;
  /** It bends: a flat sheet hangs and drapes as cloth, something long and thin as a rope (physics/soft.ts). */
  soft?: boolean;
  /** Air: whether this shape is a wing (makes lift), or only drags. Absent: it is one when it is flat enough. */
  wing?: boolean;
  /** Air: its reference (wing) area, cm², instead of the measured planform. */
  area?: number;
  /** Air: its most lift coefficient, instead of a flat wing's 1.2. */
  cl?: number;
  /** Air: its lift coefficient at zero angle of attack, instead of a flat plate's 0.1. */
  cl0?: number;
  /** Air: its drag coefficient with no lift, instead of 0.04. */
  cd?: number;
}

/** hinge: turns about its axis; slider: runs along it; ball: turns every way about its point; fixed: does not move at all. */
export type JointKind = 'hinge' | 'slider' | 'ball' | 'fixed';

/** What holds one shape to another (or to the ground) and lets it move only one way. A hinge counts in degrees, a slider in mm. */
export interface Joint {
  id: string;
  name: string;
  kind: JointKind;
  /** The shape that moves. */
  a: string;
  /** The shape it is held by; null is the ground. */
  b: string | null;
  /** A point on the joint, mm in the model: x right, y away, z up. */
  at: [number, number, number];
  /** Which way the axis points (a unit vector). A hinge turns counter-clockwise seen from its tip. */
  axis: [number, number, number];
  /** How far it goes from where it is drawn. */
  min?: number;
  max?: number;
  /** Drives it: speed in turns a minute (hinge) or mm a second (slider), strength in N·m or N. */
  motor?: { speed: number; strength: number };
  /** Pulls it back to where it is drawn: N·mm a degree (hinge) or N a mm (slider). */
  spring?: number;
  /** What it takes to get it moving: N·m (hinge) or N (slider). */
  resist?: number;
  /** What it runs on, and how wide its pin or shaft is (mm): it then rubs by the load on it. */
  bearing?: { kind: 'dry' | 'greased' | 'oiled' | 'ball'; across: number };
  /** Goes as another joint goes, `ratio` of its own degrees or mm for each one of the other's: gears, a belt, a rack. */
  follows?: { joint: string; ratio: number };
  /** Closes a loop of joints (a crank, a rod and a lever back to the frame): held by a constraint, never part of the tree. */
  close?: boolean;
  /** What the joint reads as it is drawn (degrees or mm), so a design can say "it is drawn at 50 deg" and its limits and drives are in its own numbers. */
  start?: number;
  /** Where a spring pulls it back to, in the joint's own reading (default: where it is drawn). */
  rest?: number;
  /** Where shape `a` stood when `at` was last true, so the joint goes along when the shape is moved, turned or resized. */
  ref?: number[];
}

/** One part of an electric circuit: what it is, what its ends are joined to, and which shape of the model it is. */
export interface CircuitPart {
  id: string;
  name: string;
  kind: 'battery' | 'supply' | 'pulses' | 'switch' | 'lamp' | 'led' | 'resistor' | 'heater' | 'motor' | 'wire' | 'fuse' | 'capacitor' | 'coil' | 'diode' | 'dial' | 'transistor' | 'relay' | 'driver' | 'regulator' | 'load';
  /** The net each of its ends is on, in the order of its kind (physics/circuit.ts): ends on the same net are joined. */
  nets: string[];
  values?: Record<string, number>;
  /** A switch that is on as it is drawn. */
  on?: boolean;
  /** The shape it is, which then shines, gets warm and is tapped. */
  shape?: string;
  /** The joint a motor turns. */
  joint?: string;
}

/** A named place and direction on a shape (`place(origin, z, x)`): where a joint goes, what a test holds. It goes along with its shape. */
export interface NamedFrame {
  id: string;
  /** The part's name and its own: "frame.steer". */
  name: string;
  /** The shape it sits on (null: the world). */
  on: string | null;
  origin: [number, number, number];
  /** The frame's z (a joint's axis) and x, unit vectors. */
  z: [number, number, number];
  x: [number, number, number];
  ref?: number[];
}

/** One part of a design that was written as files: which shapes it made and what it is as a thing to make. */
export interface DesignPart {
  name: string;
  file: string;
  shapes: string[];
  group?: string;
  material?: string;
  madeBy?: string[];
  color?: string;
  qty?: number;
  designation?: string;
  bought?: boolean;
  checks?: string[];
  /** Its params as they were worked out, in their own units. */
  params?: Record<string, number>;
  /** A short mark of its shapes right after it was made, to tell whether it was changed by hand since. */
  mark: string;
}

/** The text files a model was compiled from (design.json, parts, the assembly, tabs and tests), kept with it. */
export interface DesignState {
  files: Record<string, string>;
  /** A mark of the shapes and joints right after compiling. */
  built: string;
  parts: DesignPart[];
  /** The design's params as worked out, in their own units. */
  params: Record<string, number>;
  /** Joints by the design's names: joint id. */
  joints: Record<string, string>;
  /** A mark of the joints right after compiling. */
  jointMark?: string;
}

export interface Body3D {
  id: string;
  name: string;
  /** Final outline as drawn (base outline with corner radii applied). Always derived; edit via withOutline(). */
  points: Point2D[];
  /** Sharp outline the user edits. Defaults to `points` when absent. */
  basePoints?: Point2D[];
  /** Radius of the vertical edge at each base vertex, in mm (0 = sharp). */
  cornerRadii?: number[];
  holes?: Point2D[][];
  /** Sharp outlines of the holes, and the corner radius at each of their vertices, once a hole has been edited. `holes` is derived. */
  holeBases?: Point2D[][];
  holeRadii?: number[][];
  extrusionHeight: number;
  /** Height of the body's underside above the ground plane. */
  elevation?: number;
  /** Bevels on individual top/bottom edges. Nothing is beveled by default. */
  edgeBevels?: EdgeBevel[];
  cornerBevels?: CornerBevel[];
  /** The same for a mesh, and for a shape drawn on a wall: see RoundedEdge. */
  rounded?: RoundedEdge[];
  /** Set on a shape brought in as a mesh: its outline, bevels and holes are not used; `extrusionHeight` is the mesh's height. */
  mesh?: MeshData;
  color: string;
  materialType: MaterialType;
  /** The shape's own surface on top of its preset: see Surface. */
  surface?: Surface;
  /** Hair or fur growing from it: see Hair. */
  hair?: Hair;
  /** What it is really made of and how it takes part in Try it: see Physical. Absent: ordinary plastic, free to move. */
  physical?: Physical;
  visible: boolean;
  createdAt: string;
  groupId?: string;
  /** Set on a shape drawn on a wall: see Frame. Absent for everything standing upright. */
  frame?: Frame;
  /** Set on a derived copy made by a live repeat: the id of the shape it follows. Never edited directly. */
  repeatOf?: string;
  /** Set on a shape that belongs to a linked library object: the id of that placed object (a group). Derived from the library, rebuilt on every change. */
  instanceOf?: string;
}

/** A selectable edge of a body: a top or bottom edge loop, or a vertical corner edge. */
/** A tapped face of a shape: its top or bottom, or one of its walls (`index` = base side). */
export interface FaceSel {
  bodyId: string;
  kind: 'top' | 'bottom' | 'wall';
  index?: number;
}

export interface EdgeSel {
  bodyId: string;
  kind: 'top' | 'bottom' | 'corner';
  /** Canonical side index for top/bottom, base vertex index for corner. Holes use `1000 * (hole + 1) + n` (see outline.ts). */
  index: number;
}

/** Where a placed library object sits: its footprint centre, its underside, and a turn (radians, counter-clockwise from above). */
export interface Placement {
  x: number;
  y: number;
  z: number;
  angle: number;
}

/**
 * A reusable object kept in the project: a snapshot of a group (or one shape), centred on the ground at the origin.
 * Placed copies follow it. `bodies[].groupId === ROOT` means directly inside the object.
 */
export interface LibraryItem {
  id: string;
  name: string;
  /** Also kept in the app-wide library, so every project can place it. */
  shared?: boolean;
  /** When it was last changed (ms). The newer copy wins when a project and the app-wide library disagree. */
  rev?: number;
  bodies: Body3D[];
  /** The groups inside the object (not the object itself); their parentId may be ROOT. */
  groups: ShapeGroup[];
}

export const ROOT = '@root';

export interface ShapeGroup {
  id: string;
  name: string;
  /** Every shape inside, at any depth. Derived: see utils/groups.ts. */
  bodyIds: string[];
  /** The group this one sits inside, when groups nest (a "head" inside a "character"). */
  parentId?: string;
  /** A placed library object: the item it follows. With `place` it is linked (its shapes are derived); without, it is open for editing. */
  libraryId?: string;
  place?: Placement;
  /** On the inner groups of a placed object: the placed object they belong to. Derived with the shapes. */
  instanceOf?: string;
  /** Made by Join or Subtract: the pieces form one solid, so it is presented as a single shape. */
  joined?: boolean;
}

/** An open Repeat: the shape being copied and the path its copies follow, edited live until Done. */
export interface RepeatSession {
  bodyId: string;
  /** `path`: along a line (bent by `bend`). `around`: round the circle centred on `end` that passes through `start`. */
  kind: 'path' | 'around';
  /** Centre of the original shape. */
  start: Point2D;
  /** End of the path, or the centre of the circle. */
  end: Point2D;
  /** Control point of the curve; null keeps the path straight. */
  bend: Point2D | null;
  /** Number of shapes including the original. */
  count: number;
  /** Turn each copy to face along the path. */
  follow: boolean;
  /** Set once the repeat is kept: it then lives in the document and its copies follow the source. */
  linkId?: string;
}

/** A kept repeat. The copies it makes are derived: they are rebuilt whenever the source or the path changes. */
export type RepeatLink = RepeatSession & { linkId: string };

/** What the Draw tool is making. */
export type DrawForm = 'shape' | 'rectangle' | 'circle';

/** An open Draw: an outline being sketched on the ground or on the top of a shape. */
export interface DrawSession {
  form: DrawForm;
  /** Height of the surface being drawn on; null until the first tap picks the ground or a top face. */
  planeY: number | null;
  /** Corners placed so far (`shape`). */
  points: Point2D[];
  /** `bends[i]`: a point the side from corner i to the next passes through, making it a curve. Null = straight. */
  bends: (Point2D | null)[];
  /** Drawing on a wall: the wall the sketch lies on. Absent on the ground or a top face. */
  frame?: Frame;
  /** Drawing on the top of this shape. */
  hostId?: string;
  /** Cut the sketch out of that shape (a hole straight through) instead of adding a new shape. */
  cut?: boolean;
}

export const MATERIAL_PRESETS: MaterialPreset[] = [
  {
    // What it is made of decides (utils/made.ts); these numbers stand until something says what that is.
    id: 'made',
    name: 'As made: the look of its own material',
    color: '#d5d8dc',
    roughness: 0.46,
    metalness: 0
  },
  {
    id: 'matte',
    name: 'Matte Polymer',
    color: '#3b82f6', // blue
    roughness: 0.8,
    metalness: 0.1
  },
  {
    id: 'metal',
    name: 'Anodized Steel',
    color: '#94a3b8', // slate/gray
    roughness: 0.2,
    metalness: 0.95
  },
  {
    id: 'glossy',
    name: 'Polished Lacquer',
    color: '#ef4444', // red
    roughness: 0.05,
    metalness: 0.0
  },
  {
    id: 'glass',
    name: 'Translucent Acrylic',
    color: '#10b981', // green
    roughness: 0.1,
    metalness: 0.0,
    transmission: 0.8,
    ior: 1.5
  },
  {
    id: 'neon',
    name: 'Emissive Lasing',
    color: '#eab308', // yellow
    roughness: 0.5,
    metalness: 0.0,
    emissiveIntensity: 1.5
  },
  {
    id: 'frosted',
    name: 'Frosted Glass',
    color: '#dbeafe',
    roughness: 0.45,
    metalness: 0.0,
    transmission: 0.9,
    ior: 1.5,
    thickness: 10
  },
  {
    id: 'velvet',
    name: 'Velvet Cloth',
    color: '#7c3aed',
    roughness: 0.9,
    metalness: 0.0,
    sheen: 1
  },
  {
    id: 'skin',
    name: 'Soft Skin',
    color: '#e0a98a',
    roughness: 0.55,
    metalness: 0.0,
    subsurface: 0.6,
    sheen: 0.2
  },
  {
    id: 'rubber',
    name: 'Rubber',
    color: '#1f2937',
    roughness: 0.95,
    metalness: 0.0
  }
];

export const GRID_SPACING = 20; // grid snap interval in pixels

export interface ColorSwatch {
  name: string;
  value: string;
}

export const SWATCHES: ColorSwatch[] = [
  { name: 'Cobalt Blue', value: '#3b82f6' },
  { name: 'Lead Gray', value: '#475569' },
  { name: 'Crimson Red', value: '#ef4444' },
  { name: 'Teal Forest', value: '#0d9488' },
  { name: 'Neon Amber', value: '#f59e0b' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Hot Pink', value: '#db2777' },
  { name: 'Brass Gold', value: '#b45309' },
  { name: 'Royal Violet', value: '#6d28d9' },
  { name: 'Snow Pearl', value: '#f1f5f9' },
];


/** One bone of a skeleton. Positions are scene space (Y up), millimetres: x right, y up, z toward the viewer. */
export interface Bone {
  /** Stable, e.g. "bone-1". */
  id: string;
  /** A bip29 name when the template made it. */
  name: string;
  parentId: string | null;
  head: [number, number, number];
  /** Points down the bone. */
  tail: [number, number, number];
}

/** Where a shape's generated triangles are tied to the bones: four bone numbers and four weights for each vertex, flattened. */
export interface RigBind {
  /** Indices into `rig.bones`, four per vertex. */
  joints: number[];
  /** Four per vertex; each vertex's four add up to 1. */
  weights: number[];
  vertexCount: number;
  /** The shape's outline, height, bevels or place changed since this was made: bind again. */
  stale?: boolean;
  /** A fingerprint of the geometry that was bound, so an edit is noticed. */
  sig?: string;
}

/** A skeleton for the model. Absent on a model that has none (and then nothing about it changes). */
export interface Rig {
  template: 'bip29' | 'custom';
  bones: Bone[];
  /** Per visible body (by id): the weights of its generated mesh. */
  bind?: Record<string, RigBind>;
  /** A preview pose: degrees about each bone's local x, y, z, by bone id. Exports always leave in the rest pose. */
  pose?: Record<string, [number, number, number]>;
}
