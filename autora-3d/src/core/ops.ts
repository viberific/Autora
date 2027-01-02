/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { fine } from '../utils/fine';
import { Body3D, Clarity, DrawSession, EdgeSel, FaceSel, Frame, GroomStroke, Hair, LibraryItem, MATERIAL_PRESETS, MaterialType, PICTURE_SLOTS, PatternKind, PictureSlot, Point2D, RepeatLink, RepeatSession, SceneLook, ShapeGroup, Surface, SWATCHES } from '../types';
import { CLARITIES, CLARITY_KINDS, DEFAULT_PATTERN, MAX_IMAGE_BYTES, PATTERN_KINDS, SURFACE_NUMBERS, SURFACE_RANGES, imageBytes, presetOf, resolveSurface as finishOf, type ResolvedSurface } from '../utils/surface';
import { DEFAULT_HAIR, FUR_START, HAIR_NUMBERS, HAIR_RANGES, MAX_STROKES, mirrorStroke, settleHair } from '../utils/hair';
import { BodyTransform, resizeBody, scaleMeshHeight, selectionBounds, transformBody } from '../utils/transform';
import { MeshError, meshFormatOf, placeMesh, readMesh, type MeshFormat, type RawMesh } from '../utils/meshImport';
import { boundsOf } from '../utils/sculpt';
import { FigureError, figure, type FigureArgs, type FigurePart } from '../utils/figures';
import { bounds } from '../form/mesh';
import { DETAILS as DETAIL_KINDS, STYLES as STYLE_KINDS, detailed, styled, type DetailKind, type StyleKind } from '../form/style';
import { BlendPart, MAX_DETAIL, OrganicError, Section, Vec, blendMesh, facingOut, loftMesh, mirrored, smoothMesh, subdivide } from '../utils/organic';
import { crossing, cutShape, getPolygonSignedArea } from '../utils/geometry';
import { joinBodies } from '../utils/join';
import { buildBodyGeometry } from '../utils/bodyGeometry';
import { byCreases, withRoundings } from '../utils/creases';
import { CombineError, combineSolids } from '../utils/manifoldBoolean';
import { SHAPE_LABELS, ShapeKind, primitiveOutline } from '../utils/primitives';
import { getBase, outwardNormal, wallEnds, withOutline } from '../utils/outline';
import { MAX_HEIGHT, MIN_GIVEN_HEIGHT, extrudeFace, faceMeasure, setFaceMeasure } from '../utils/faces';
import { EdgeGroup, applyEdgeChange, edgesAroundFace, edgesOfKind, edgeSize, edgeStyle, listEdges, maxBevelSize } from '../utils/edges';
import { DRAWN_HEIGHT, DrawnOutline, MIN_GIVEN_SIZE, circleOutline, drawnBody, rectangleOutline, shapeOutline } from '../utils/draw';
import { frameMatrix, wallFrame } from '../utils/frame';
import { descendantGroups, groupChain } from '../utils/groups';
import { movePlace, templateOf } from '../utils/library';
import { bendThrough, defaultSession, spacing, toAround, transformLink, withCount, withSpacing } from '../utils/repeat';
import { Doc, IdGen, settle } from './doc';
import { reassign } from '../physics/joints';
import { fail } from './errors';

const MATERIALS: MaterialType[] = MATERIAL_PRESETS.map((p) => p.id);
/** The tallest a shape may be through the agent API (the sliders in the app stop at 600). */
export const API_MAX_HEIGHT = 5000;

export interface OpResult<T = unknown> {
  doc: Doc;
  result: T;
}

// ---- Lookups ------------------------------------------------------------------------------------

export function need(doc: Doc, id: unknown): Body3D {
  if (typeof id !== 'string') return fail('A shape id (a string) is required.', 'Call scene_get to list the ids.');
  const b = doc.bodies.find((x) => x.id === id);
  if (!b) {
    const near = doc.bodies.filter((x) => !x.repeatOf).slice(0, 12).map((x) => `${x.id} (${x.name})`);
    return fail(`No shape with id "${id}".`, near.length ? `Shapes: ${near.join(', ')}` : 'The scene is empty.');
  }
  return b;
}

/** A repeat's copies are derived: asking to edit one means editing the shape it follows. */
export function editable(doc: Doc, id: unknown): Body3D {
  const b = need(doc, id);
  if (b.instanceOf) {
    const g = doc.groups.find((x) => x.id === b.instanceOf);
    return fail(`"${b.id}" is part of the linked library object "${g?.name ?? b.instanceOf}", so it cannot be edited on its own.`, `Move, turn or delete the whole object (${b.instanceOf}). To change the object itself call object_unlink on ${b.instanceOf}, edit the shapes, then library_save it (every copy follows); object_unlink with forget:true makes it separate shapes instead.`);
  }
  if (b.repeatOf) return fail(`"${b.id}" is a copy made by a live repeat, so it cannot be edited directly.`, `Edit its source "${b.repeatOf}" (every copy follows), or call repeat_remove first to make the copies separate shapes.`);
  return b;
}

/** Like editable, for the edits that need an outline to push up (faces, bevels, cuts, repeats): a mesh from a file has none. */
export function solid(doc: Doc, id: unknown): Body3D {
  const b = editable(doc, id);
  if (b.mesh) return fail(`"${b.id}" is a mesh brought in from a file, so it has no outline, faces or edges to edit.`, 'Move, turn, resize (shape_resize scales it whole), recolour, group or delete it.');
  return b;
}

function idList(doc: Doc, ids: unknown, what = 'ids', whole = false): Body3D[] {
  if (!Array.isArray(ids) || !ids.length) return fail(`${what} must be a non-empty list of shape ids.`);
  // `whole`: the operation acts on a linked object as a unit (move, turn, delete, group), so its shapes are fine.
  return [...new Set(ids as string[])].map((id) => (whole ? need(doc, id) : editable(doc, id)));
}

/** The shapes plus everything grouped with them (in the outermost group they belong to): a group moves, turns and is deleted together. */
function withGroupMates(doc: Doc, bodies: Body3D[]): Body3D[] {
  const inGroup = new Set<string>();
  bodies.forEach((b) => {
    const top = groupChain(doc.groups, b.groupId)[0];
    if (top) top.bodyIds.forEach((id) => inGroup.add(id));
  });
  if (!inGroup.size) return bodies;
  const all = new Map(bodies.map((b) => [b.id, b]));
  doc.bodies.forEach((b) => {
    if (inGroup.has(b.id) && !b.repeatOf) all.set(b.id, b);
  });
  return [...all.values()];
}

const num = (v: unknown, name: string, fallback?: number): number => {
  if (v === undefined || v === null) {
    if (fallback !== undefined) return fallback;
    return fail(`${name} is required.`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return fail(`${name} must be a number, got ${JSON.stringify(v)}.`);
  return n;
};

const point = (v: unknown, name: string): Point2D => {
  const p = v as Partial<Point2D> | undefined;
  if (!p || typeof p !== 'object') return fail(`${name} must be a point like {"x": 0, "y": 0}.`);
  return { x: num(p.x, `${name}.x`), y: num(p.y, `${name}.y`) };
};

const replace = (doc: Doc, id: string, patch: Partial<Body3D>): Doc => ({ ...doc, bodies: doc.bodies.map((b) => (b.id === id ? { ...b, ...patch } : b)) });

const colorOf = (v: unknown, fallback: string): string => {
  if (v === undefined) return fallback;
  if (typeof v !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return fail(`color must be a hex string like "#3b82f6", got ${JSON.stringify(v)}.`);
  return v;
};

const materialOf = (v: unknown, fallback: MaterialType): MaterialType => {
  if (v === undefined) return fallback;
  if (!MATERIALS.includes(v as MaterialType)) return fail(`material must be one of ${MATERIALS.join(', ')}.`);
  return v as MaterialType;
};

const heightOf = (v: unknown, fallback: number): number => {
  const h = num(v, 'height', fallback);
  if (h < MIN_GIVEN_HEIGHT || h > API_MAX_HEIGHT) return fail(`height must be between ${MIN_GIVEN_HEIGHT} and ${API_MAX_HEIGHT} mm.`);
  return fine(h);
};

// ---- Adding shapes -------------------------------------------------------------------------------

export interface AddShapeArgs {
  kind: ShapeKind;
  x?: number;
  y?: number;
  width?: number;
  depth?: number;
  height?: number;
  elevation?: number;
  onTopOf?: string;
  name?: string;
  color?: string;
  material?: MaterialType;
}

const BASE_SIZE = 60; // the footprint stock shapes are drawn at (see primitives.ts)

export function addShape(doc: Doc, ids: IdGen, a: AddShapeArgs): OpResult<{ id: string }> {
  if (!(a.kind in SHAPE_LABELS)) return fail(`kind must be one of ${Object.keys(SHAPE_LABELS).join(', ')}.`);
  const count = doc.bodies.filter((b) => !b.repeatOf).length + 1;
  const host = a.onTopOf ? need(doc, a.onTopOf) : null;
  if (host?.frame) return fail('Shapes cannot be placed on top of a shape that is on a wall yet.');
  let cx = 0;
  let cy = 0;
  let elevation = a.elevation !== undefined ? num(a.elevation, 'elevation') : 0;
  if (host) {
    const b = selectionBounds([host])!;
    cx = b.centerX;
    cy = b.centerY;
    elevation = fine((host.elevation ?? 0) + host.extrusionHeight);
  } else if (a.x === undefined && a.y === undefined) {
    const b = selectionBounds(doc.bodies.filter((x) => x.visible && !x.frame));
    if (b) {
      cx = Math.round(b.maxX + 50);
      cy = Math.round(b.centerY);
    }
  }
  if (a.x !== undefined) cx = num(a.x, 'x');
  if (a.y !== undefined) cy = num(a.y, 'y');
  if (elevation < 0) return fail('elevation cannot be below the ground (0).');

  if (a.kind === 'sphere') {
    // A ball is a smooth mesh, not an outline pushed up: width is its diameter, and it stands on its elevation like the rest.
    const diameter = a.width !== undefined ? num(a.width, 'width') : BASE_SIZE;
    if (!(diameter >= 1)) return fail('width (a sphere\'s diameter) must be at least 1 mm.');
    const r = diameter / 2;
    try {
      return addSurface(doc, ids, blendMesh([{ kind: 'sphere', a: { x: cx, y: cy, z: elevation + r }, radius: r }], { smooth: 0, detail: 48 }), { name: a.name, color: a.color, material: a.material }, 'Sphere');
    } catch (e) {
      if (e instanceof OrganicError) return fail(e.message);
      throw e;
    }
  }

  const width = a.width !== undefined ? num(a.width, 'width') : BASE_SIZE;
  const depth = a.depth !== undefined ? num(a.depth, 'depth') : a.width !== undefined && ['cylinder', 'box', 'roundedBox', 'octagon', 'hexagon', 'pentagon', 'star'].includes(a.kind) && a.depth === undefined ? width : BASE_SIZE;
  if (width < 0.1 || depth < 0.1) return fail('width and depth must be at least 0.1 mm.');
  const outline = primitiveOutline(a.kind, 0, 0);
  const sx = width / BASE_SIZE;
  const sy = depth / BASE_SIZE;
  const scale = (p: Point2D): Point2D => ({ x: fine(cx + p.x * sx), y: fine(cy + p.y * sy) });
  const basePoints = outline.basePoints.map(scale);
  const id = ids('body');
  const body: Body3D = {
    id,
    name: a.name ?? `${SHAPE_LABELS[a.kind]} ${count}`,
    points: basePoints,
    basePoints,
    extrusionHeight: heightOf(a.height, 40),
    elevation: fine(elevation),
    color: colorOf(a.color, SWATCHES[(count - 1) % SWATCHES.length].value),
    materialType: materialOf(a.material, 'matte'),
    visible: true,
    createdAt: new Date().toISOString(),
  };
  if (outline.cornerRadii) {
    // A cylinder is a square rounded all the way, whatever its size; a rounded box keeps its rounding in proportion.
    const r = a.kind === 'cylinder' ? Math.max(width, depth) / 2 : (outline.cornerRadii[0] ?? 0) * Math.min(sx, sy);
    body.points = withOutline(body, { basePoints, cornerRadii: basePoints.map(() => fine(r)) }).points;
    body.cornerRadii = basePoints.map(() => fine(r));
  }
  return { doc: { ...doc, bodies: [...doc.bodies, body] }, result: { id } };
}

// ---- Meshes from files --------------------------------------------------------------------------

export interface ImportMeshArgs {
  /** The file, base64. (The server fills this from `file` before the model sees the call.) */
  data?: string;
  file?: string;
  format?: MeshFormat;
  name?: string;
  /** The longest side the shape gets, mm. */
  size?: number;
  up?: 'y' | 'z';
  x?: number;
  y?: number;
  elevation?: number;
  color?: string;
  material?: MaterialType;
}

const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Brings a triangle mesh (GLB, OBJ or STL) in as one shape, standing on the ground, scaled and placed as asked. */
export function importMesh(doc: Doc, ids: IdGen, a: ImportMeshArgs): OpResult<{ id: string; triangles: number; size: { width: number; depth: number; height: number }; scale: number; note?: string }> {
  if (typeof a.data !== 'string' || !a.data) {
    return fail(a.file ? 'This host cannot read files by itself, so the mesh was not given.' : 'Give the mesh file (file: an artifact id or path; the model host reads it).');
  }
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(a.data);
  } catch {
    return fail('data is not base64.');
  }
  const format = a.format ?? meshFormatOf(a.name ?? a.file ?? '', bytes);
  if (!format) return fail('Autora 3D reads GLB (or glTF), OBJ and STL. Say which with format, or give the file with its extension.');
  if (a.up !== undefined && a.up !== 'y' && a.up !== 'z') return fail('up must be "y" or "z".');
  const count = doc.bodies.filter((b) => !b.repeatOf).length + 1;
  const around = selectionBounds(doc.bodies.filter((b) => b.visible && !b.frame));
  const elevation = a.elevation !== undefined ? num(a.elevation, 'elevation') : 0;
  if (elevation < 0) return fail('elevation cannot be below the ground (0).');
  let placed;
  try {
    placed = placeMesh(readMesh(bytes, format), format, {
      up: a.up,
      size: a.size !== undefined ? num(a.size, 'size') : undefined,
      x: a.x !== undefined ? num(a.x, 'x') : undefined,
      y: a.y !== undefined ? num(a.y, 'y') : undefined,
      beside: around ? { maxX: around.maxX, centerY: around.centerY } : undefined,
    });
  } catch (e) {
    if (e instanceof MeshError) return fail(e.message);
    throw e;
  }
  const id = ids('body');
  const body: Body3D = {
    id,
    name: a.name ? String(a.name).replace(/\.(glb|gltf|obj|stl)$/i, '') : `Mesh ${count}`,
    points: placed.points,
    basePoints: placed.points,
    mesh: placed.mesh,
    extrusionHeight: placed.height,
    elevation: fine(elevation),
    // A file that brought its own picture shows it as it is: its colour is white, so nothing tints it.
    color: colorOf(a.color ?? (placed.image ? '#ffffff' : placed.color), SWATCHES[(count - 1) % SWATCHES.length].value),
    materialType: materialOf(a.material, 'matte'),
    ...(placed.image ? { surface: { image: { data: placed.image, name: 'from the file' } } } : {}),
    visible: true,
    createdAt: new Date().toISOString(),
  };
  const xs = placed.points.map((p) => p.x);
  const ys = placed.points.map((p) => p.y);
  const notes = [
    placed.from ? `The file had ${placed.from} triangles; it was simplified to ${placed.triangles} to stay light.` : '',
    placed.image ? 'Its picture (texture) came with it and is laid on as the file had it.' : '',
    a.size === undefined ? `Scaled by ${fine(placed.scale)} to millimetres (the file's own units); pass size to set its longest side.` : '',
  ].filter(Boolean);
  return {
    doc: { ...doc, bodies: [...doc.bodies, body] },
    result: {
      id,
      triangles: placed.triangles,
      size: { width: fine(Math.max(...xs) - Math.min(...xs)), depth: fine(Math.max(...ys) - Math.min(...ys)), height: placed.height },
      scale: fine(placed.scale),
      ...(notes.length ? { note: notes.join(' ') } : {}),
    },
  };
}

// ---- Drawing ------------------------------------------------------------------------------------

export type SurfaceSpec =
  | 'ground'
  | { topOf: string }
  | { z: number }
  | { wallOf: string; wall: number; along?: number; up?: number };

export interface DrawArgs {
  form: 'polygon' | 'rectangle' | 'circle';
  surface?: SurfaceSpec;
  /** polygon: corners in order. */
  points?: Point2D[];
  /** polygon: for each side (corner i to the next), a point it passes through to make it a curve, or null. */
  bends?: (Point2D | null)[];
  /** rectangle: two opposite corners. */
  from?: Point2D;
  to?: Point2D;
  /** circle: centre and radius. */
  center?: Point2D;
  radius?: number;
  height?: number;
  name?: string;
  color?: string;
  material?: MaterialType;
}

/** Where a sketch lies: the ground, a height, the top of a shape, or one of a shape's walls. */
export function resolveSurface(doc: Doc, spec: SurfaceSpec | undefined): { elevation: number; frame?: Frame; label: string } {
  if (spec === undefined || spec === 'ground') return { elevation: 0, label: 'the ground' };
  if (typeof spec !== 'object') return fail(`surface must be "ground", {"topOf": id}, {"z": height} or {"wallOf": id, "wall": index}.`);
  if ('z' in spec) return { elevation: fine(num(spec.z, 'surface.z')), label: `height ${spec.z}` };
  if ('topOf' in spec) {
    const host = need(doc, spec.topOf);
    if (host.frame) return fail('Drawing on a shape that is itself on a wall is not supported yet.');
    return { elevation: fine((host.elevation ?? 0) + host.extrusionHeight), label: `the top of "${host.name}"` };
  }
  if ('wallOf' in spec) {
    const host = need(doc, spec.wallOf);
    if (host.frame) return fail('Drawing on a shape that is itself on a wall is not supported yet.');
    const index = num(spec.wall, 'surface.wall');
    const ends = wallEnds(host, index);
    if (!ends) return fail(`"${host.id}" has no wall ${index}.`, 'Call shape_faces to list its walls.');
    const n = outwardNormal(ends.a, ends.b, ends.winding);
    const along = num(spec.along, 'surface.along', 0);
    const up = num(spec.up, 'surface.up', 0);
    // Sketch coordinates start at the middle of the wall at half its height: x runs to the right as you face it, y up.
    const t = { x: -n.y, y: n.x };
    const mid = { x: (ends.a.x + ends.b.x) / 2 + t.x * along, y: (ends.a.y + ends.b.y) / 2 + t.y * along };
    const frame = { ...wallFrame(mid, n), h: fine((host.elevation ?? 0) + host.extrusionHeight / 2 + up) };
    return { elevation: 0, frame, label: `wall ${index} of "${host.name}"` };
  }
  return fail('surface not understood.');
}

/** Refuses an outline whose sides run through each other: it has no one inside to fill. */
function uncrossed(points: Point2D[], what: string): void {
  const at = crossing(points);
  if (at) fail(`The sides after ${what}[${at[0]}] and ${what}[${at[1]}] cross each other, so the outline has no one inside.`, 'Give the corners in order, going once round the shape.');
}

function sketchOutline(a: DrawArgs): DrawnOutline {
  if (a.form === 'rectangle') {
    const o = rectangleOutline(point(a.from, 'from'), point(a.to, 'to'), MIN_GIVEN_SIZE);
    return o ?? fail('That rectangle is too small (each side must be at least 0.1 mm).');
  }
  if (a.form === 'circle') {
    const c = point(a.center, 'center');
    const r = num(a.radius, 'radius');
    const o = circleOutline(c, { x: c.x + r, y: c.y }, MIN_GIVEN_SIZE);
    return o ?? fail('That circle is too small (at least 0.1 mm across).');
  }
  if (a.form !== 'polygon') return fail('form must be "polygon", "rectangle" or "circle".');
  if (!Array.isArray(a.points) || a.points.length < 3) return fail('A polygon needs at least 3 points.');
  const points = a.points.map((p, i) => point(p, `points[${i}]`));
  const bends = (a.bends ?? []).map((b, i) => (b ? point(b, `bends[${i}]`) : null));
  uncrossed(points, 'points');
  const o = shapeOutline({ points, bends }, MIN_GIVEN_SIZE);
  return o ?? fail('Those points do not enclose one area (they are in a line, too small, or a curved side runs through another).');
}

export function drawShape(doc: Doc, ids: IdGen, a: DrawArgs): OpResult<{ id: string; surface: string }> {
  const surface = resolveSurface(doc, a.surface);
  const outline = sketchOutline(a);
  const count = doc.bodies.filter((b) => !b.repeatOf).length + 1;
  const id = ids('body');
  const body = drawnBody(outline, surface.elevation, id, a.name ?? `${outline.name} ${count}`, colorOf(a.color, SWATCHES[(count - 1) % SWATCHES.length].value), surface.frame);
  body.extrusionHeight = heightOf(a.height, DRAWN_HEIGHT);
  body.materialType = materialOf(a.material, 'matte');
  return { doc: { ...doc, bodies: [...doc.bodies, body] }, result: { id, surface: surface.label } };
}

/** Where a drawn session would start, for the app: kept here so the app and agents share one rule. */
export function drawSessionFor(doc: Doc, spec: SurfaceSpec | undefined): DrawSession {
  const s = resolveSurface(doc, spec);
  return { form: 'shape', planeY: s.frame ? 0 : s.elevation, points: [], bends: [], ...(s.frame ? { frame: s.frame } : {}) };
}

// ---- Editing ------------------------------------------------------------------------------------

export interface SetArgs {
  id: string;
  name?: string;
  color?: string;
  material?: MaterialType;
  visible?: boolean;
  height?: number;
  elevation?: number;
  /** One radius for every vertical corner. */
  cornerRadius?: number;
  /** Replace the outline: the sharp corner points, and optionally a radius for each. */
  outline?: { points: Point2D[]; cornerRadii?: number[] };
}

export function setShape(doc: Doc, a: SetArgs): OpResult<{ id: string }> {
  const b = editable(doc, a.id);
  let patch: Partial<Body3D> = {};
  if (a.name !== undefined) patch.name = String(a.name);
  if (a.color !== undefined) patch.color = colorOf(a.color, b.color);
  if (a.material !== undefined) patch.materialType = materialOf(a.material, b.materialType);
  if (a.visible !== undefined) patch.visible = !!a.visible;
  if (a.height !== undefined) patch = { ...patch, ...scaleMeshHeight(b, heightOf(a.height, b.extrusionHeight)) };
  if (a.elevation !== undefined) {
    if (b.frame) return fail('A shape on a wall has no elevation: move it with shape_move.');
    const e = num(a.elevation, 'elevation');
    if (e < 0) return fail('elevation cannot be below the ground (0).');
    patch.elevation = fine(e);
  }
  if (a.outline && b.mesh) return fail(`"${b.id}" is a mesh brought in from a file: it has no outline to replace.`, 'Use shape_resize to scale it.');
  if (a.cornerRadius !== undefined && b.mesh) return fail(`"${b.id}" is a mesh brought in from a file: it has no corners to round.`);
  if (a.outline) {
    const pts = (a.outline.points ?? []).map((p, i) => point(p, `outline.points[${i}]`));
    if (pts.length < 3) return fail('outline.points needs at least 3 points.');
    uncrossed(pts, 'outline.points');
    if (Math.abs(getPolygonSignedArea(pts)) < 4) return fail('outline.points enclose no area.');
    patch = { ...patch, ...withOutline(b, { basePoints: pts, cornerRadii: a.outline.cornerRadii ?? pts.map(() => 0) }), holes: undefined, holeBases: undefined, holeRadii: undefined, edgeBevels: undefined, cornerBevels: undefined };
  }
  if (a.cornerRadius !== undefined) {
    // Never more than the shape can take anyway: what is kept is a size, whatever was asked.
    const r = Math.min(num(a.cornerRadius, 'cornerRadius'), 1e5);
    if (r < 0) return fail('cornerRadius cannot be negative.');
    const base = (patch.basePoints ?? getBase(b)) as Point2D[];
    patch = { ...patch, ...withOutline({ points: patch.points ?? b.points, basePoints: base, cornerRadii: patch.cornerRadii ?? b.cornerRadii }, { cornerRadii: base.map(() => r) }) };
  }
  return { doc: replace(doc, b.id, patch), result: { id: b.id } };
}

export interface MoveArgs {
  ids: string[];
  /** Move by this much. */
  by?: { x?: number; y?: number; z?: number };
  /** Or place the group's footprint centre at x, y and its underside at z (give any of them). */
  to?: { x?: number; y?: number; z?: number };
}

export interface TurnArgs {
  ids: string[];
  degrees: number;
  /** The point to turn about; the centre of the shapes by default. */
  about?: Point2D;
}

/** Rigid move/turn of shapes and the live repeats they carry: the same rule the app uses. */
export function applyTransform(doc: Doc, ids: string[], t: BodyTransform): Doc {
  const set = new Set(ids);
  // A linked library object is rebuilt from its item: only its placement travels.
  const placed = new Set(doc.bodies.filter((b) => set.has(b.id) && b.instanceOf).map((b) => b.instanceOf));
  return {
    ...doc,
    groups: placed.size ? doc.groups.map((g) => (placed.has(g.id) && g.place ? { ...g, place: movePlace(g.place, t) } : g)) : doc.groups,
    bodies: doc.bodies.map((b) => (set.has(b.id) && !b.repeatOf && !b.instanceOf ? { ...b, ...transformBody(b, t) } : b)),
    // A repeat's path lives in its shape's own space; for a shape on a wall the frame moves and the path stays put.
    repeats: doc.repeats.map((l) => (set.has(l.bodyId) && !doc.bodies.find((b) => b.id === l.bodyId)?.frame ? transformLink(l, t) : l)),
  };
}

export function moveShapes(doc: Doc, a: MoveArgs): OpResult<{ moved: string[] }> {
  const bodies = withGroupMates(doc, idList(doc, a.ids, 'ids', true));
  if (!a.by && !a.to) return fail('Give "by" ({"x","y","z"} to move by) or "to" (where to put them).');
  let d = { x: 0, y: 0, z: 0 };
  if (a.by) d = { x: num(a.by.x, 'by.x', 0), y: num(a.by.y, 'by.y', 0), z: num(a.by.z, 'by.z', 0) };
  else if (a.to) {
    if (bodies.some((b) => b.frame)) return fail('"to" does not work for shapes on a wall; use "by".');
    const b = selectionBounds(bodies)!;
    d = {
      x: a.to.x !== undefined ? num(a.to.x, 'to.x') - b.centerX : 0,
      y: a.to.y !== undefined ? num(a.to.y, 'to.y') - b.centerY : 0,
      z: a.to.z !== undefined ? num(a.to.z, 'to.z') - b.minElevation : 0,
    };
  }
  const minLift = Math.min(...bodies.filter((b) => !b.frame).map((b) => b.elevation ?? 0), Infinity);
  if (d.z < 0 && Number.isFinite(minLift) && minLift + d.z < -1e-6) return fail('That would put the shape below the ground (z < 0).', `Lowest allowed z move here is ${fine(-minLift)}.`);
  const t: BodyTransform = { dx: fine(d.x), dy: fine(d.y), dz: fine(d.z), angle: 0, cx: 0, cy: 0 };
  // Already there (or "by" zero): the model is the same one, and says so, rather than counting as a change.
  if (t.dx === 0 && t.dy === 0 && t.dz === 0) return { doc, result: { moved: [] } };
  return { doc: applyTransform(doc, bodies.map((b) => b.id), t), result: { moved: bodies.map((b) => b.id) } };
}

export function turnShapes(doc: Doc, a: TurnArgs): OpResult<{ turned: string[] }> {
  const bodies = withGroupMates(doc, idList(doc, a.ids, 'ids', true));
  const angle = (num(a.degrees, 'degrees') * Math.PI) / 180;
  const upright = bodies.filter((b) => !b.frame);
  const b = upright.length ? selectionBounds(upright)! : null;
  const pivot = a.about ? point(a.about, 'about') : b ? { x: b.centerX, y: b.centerY } : { x: bodies[0].frame!.x, y: bodies[0].frame!.y };
  const t: BodyTransform = { dx: 0, dy: 0, dz: 0, angle, cx: pivot.x, cy: pivot.y };
  if (Math.abs(angle) < 1e-9) return { doc, result: { turned: [] } };
  return { doc: applyTransform(doc, bodies.map((x) => x.id), t), result: { turned: bodies.map((x) => x.id) } };
}

export function resizeShape(doc: Doc, a: { id: string; width?: number; depth?: number; height?: number }): OpResult<{ id: string }> {
  const b = editable(doc, a.id);
  const bb = selectionBounds([b])!;
  let next = doc;
  if (a.width !== undefined || a.depth !== undefined) {
    const w = a.width !== undefined ? num(a.width, 'width') : bb.maxX - bb.minX;
    const d = a.depth !== undefined ? num(a.depth, 'depth') : bb.maxY - bb.minY;
    if (w < 0.1 || d < 0.1) return fail('width and depth must be at least 0.1 mm.');
    next = replace(next, b.id, resizeBody(b, w, d));
  }
  if (a.height !== undefined) next = replace(next, b.id, scaleMeshHeight(b, heightOf(a.height, b.extrusionHeight)));
  return { doc: next, result: { id: b.id } };
}

// ---- Faces and edges -----------------------------------------------------------------------------

export type FaceSpec = 'top' | 'bottom' | { kind: 'top' | 'bottom' | 'wall'; index?: number } | string;

export function parseFace(id: string, spec: FaceSpec): FaceSel {
  if (spec === 'top' || spec === 'bottom') return { bodyId: id, kind: spec };
  if (typeof spec === 'string') {
    const m = spec.match(/^wall[:\s#-]*(\d+)$/i);
    if (m) return { bodyId: id, kind: 'wall', index: Number(m[1]) };
    return fail(`face "${spec}" not understood.`, 'Use "top", "bottom", or {"kind":"wall","index":n}. shape_faces lists them.');
  }
  if (spec && typeof spec === 'object' && (spec.kind === 'top' || spec.kind === 'bottom')) return { bodyId: id, kind: spec.kind };
  if (spec && typeof spec === 'object' && spec.kind === 'wall' && spec.index !== undefined) return { bodyId: id, kind: 'wall', index: num(spec.index, 'face.index') };
  return fail('face must be "top", "bottom", or {"kind":"wall","index":n}.');
}

export function setFace(doc: Doc, a: { id: string; face: FaceSpec; value: number }): OpResult<{ id: string; measure: { label: string; value: number } | null }> {
  const b = solid(doc, a.id);
  const face = parseFace(b.id, a.face);
  if (face.kind === 'wall' && (face.index === undefined || !wallEnds(b, face.index))) return fail(`"${b.id}" has no wall ${face.index}.`, 'shape_faces lists its walls.');
  const value = num(a.value, 'value');
  if (value <= 0) return fail('value must be positive.');
  const patch = setFaceMeasure(b, face, value);
  if (!patch) return fail('That face has no number to set.');
  const next = replace(doc, b.id, patch);
  return { doc: next, result: { id: b.id, measure: faceMeasure(next.bodies.find((x) => x.id === b.id)!, face) } };
}

export function pushFace(doc: Doc, a: { id: string; face: FaceSpec; by: number }): OpResult<{ id: string }> {
  const b = solid(doc, a.id);
  const face = parseFace(b.id, a.face);
  if (face.kind === 'wall' && (face.index === undefined || !wallEnds(b, face.index))) return fail(`"${b.id}" has no wall ${face.index}.`, 'shape_faces lists its walls.');
  const patch = extrudeFace(b, face, num(a.by, 'by'), true);
  if (!patch) return fail('That face cannot be pushed or pulled.');
  return { doc: replace(doc, b.id, patch), result: { id: b.id } };
}

export interface BevelArgs {
  id: string;
  /** Specific edges, as listed by shape_edges. */
  edges?: { kind: 'top' | 'bottom' | 'corner'; index: number }[];
  /** Or a whole set: every top edge, every bottom edge, every vertical corner, or all of them. */
  group?: EdgeGroup;
  /** Or every edge around a face. */
  aroundFace?: FaceSpec;
  /** mm. 0 removes the bevel. For a vertical corner this is its radius. */
  size: number;
  /** "round" for a curved edge, "chamfer" for a flat bevel. */
  style?: 'round' | 'chamfer';
}

export function bevelEdges(doc: Doc, a: BevelArgs): OpResult<{ id: string; size: number; style: string | null; edges: number }> {
  const b = editable(doc, a.id);
  let sels: EdgeSel[] = [];
  if (a.edges) sels = a.edges.map((e) => ({ bodyId: b.id, kind: e.kind, index: num(e.index, 'edges[].index') }));
  else if (a.group) {
    if (!['top', 'bottom', 'corner', 'all'].includes(a.group)) return fail('group must be "top", "bottom", "corner" or "all".');
    sels = edgesOfKind(b, a.group);
  } else if (a.aroundFace !== undefined && byCreases(b)) return fail('This shape has no flat outline, so its faces have no list of edges.', 'Give "edges" from shape_edges, or a "group".');
  else if (a.aroundFace !== undefined) sels = edgesAroundFace(b, parseFace(b.id, a.aroundFace));
  else return fail('Say which edges: "edges", "group" or "aroundFace".', 'shape_edges lists the edges of a shape.');
  if (byCreases(b)) { const there = new Set(listEdges(b).map((e) => e.index)); sels = sels.filter((s) => there.has(s.index)); }
  if (!sels.length) return fail('No edges matched.', byCreases(b) ? 'shape_edges lists its sharp edges. A surface that is smooth all over, or is not closed, has none.' : undefined);
  const size = num(a.size, 'size');
  if (size < 0) return fail('size cannot be negative.');
  if (a.style !== undefined && a.style !== 'round' && a.style !== 'chamfer') return fail('style must be "round" (curved) or "chamfer" (flat).');
  const patch = applyEdgeChange(b, sels, { size, style: a.style });
  const next = replace(doc, b.id, patch);
  const after = next.bodies.find((x) => x.id === b.id)!;
  const rim = sels.find((s) => s.kind !== 'corner');
  return {
    doc: next,
    result: {
      id: b.id,
      size: edgeSize(after, rim ?? sels[0]),
      style: edgeStyle(after, rim ?? sels[0]) ?? null,
      edges: sels.length,
    },
  };
}

/** The largest bevel an edge selection can take, for agents that want to ask first. */
export const bevelRoom = (b: Body3D, sels: EdgeSel[]) => maxBevelSize(b, sels);

// ---- Structure ------------------------------------------------------------------------------------

export function deleteShapes(doc: Doc, a: { ids: string[] }): OpResult<{ deleted: string[] }> {
  const bodies = withGroupMates(doc, idList(doc, a.ids, 'ids', true));
  const gone = new Set(bodies.map((b) => b.id));
  const deleted = bodies.map((b) => b.id);
  // A linked object goes as a whole: its group has to go too, or it would rebuild its shapes.
  const placed = new Set(bodies.map((b) => b.instanceOf).filter(Boolean));
  const next: Doc = {
    ...doc,
    bodies: doc.bodies.filter((b) => !gone.has(b.id) && !(b.repeatOf && gone.has(b.repeatOf))),
    repeats: doc.repeats.filter((l) => !gone.has(l.bodyId)),
    groups: doc.groups.filter((g) => !placed.has(g.id) && !(g.instanceOf && placed.has(g.instanceOf))).map((g) => ({ ...g, bodyIds: g.bodyIds.filter((id) => !gone.has(id)) })),
  };
  return { doc: next, result: { deleted } };
}

export function duplicateShapes(doc: Doc, ids: IdGen, a: { ids: string[]; by?: { x?: number; y?: number } }): OpResult<{ created: string[] }> {
  const bodies = idList(doc, a.ids);
  const dx = num(a.by?.x, 'by.x', 35);
  const dy = num(a.by?.y, 'by.y', -35);
  const clones = bodies.map((b) => {
    const id = ids('body');
    return { ...b, ...transformBody(b, { dx, dy, dz: 0, angle: 0, cx: 0, cy: 0 }), id, name: `${b.name} copy`, groupId: undefined, createdAt: new Date().toISOString() } as Body3D;
  });
  // A joint between two of the shapes copied is copied with them, so a wheel's copy still turns on its axle's copy.
  const copy = new Map(bodies.map((b, i) => [b.id, clones[i].id]));
  const inside = (doc.joints ?? []).filter((j) => copy.has(j.a) && (j.b === null || copy.has(j.b)));
  const renamed = new Map(inside.map((j) => [j.id, ids('joint')]));
  const joints = inside.map((j) => {
    const { ref: _ref, follows, ...rest } = j;
    const led = follows && { ...follows, joint: renamed.get(follows.joint) ?? follows.joint };
    return { ...rest, ...(led ? { follows: led } : {}), id: renamed.get(j.id)!, name: `${j.name} copy`, a: copy.get(j.a)!, b: j.b === null ? null : copy.get(j.b)!, at: [j.at[0] + dx, j.at[1] + dy, j.at[2]] as [number, number, number] };
  });
  return { doc: { ...doc, bodies: [...doc.bodies, ...clones], ...(joints.length ? { joints: [...doc.joints!, ...joints] } : {}) }, result: { created: clones.map((c) => c.id) } };
}

/**
 * Groups shapes. A group that is wholly inside the selection is nested (it keeps its name and shape), so grouping
 * "head" and "body" makes one "character" that contains both; the rest become direct members.
 */
export function groupShapes(doc: Doc, ids: IdGen, a: { ids: string[]; name?: string }): OpResult<{ group: string }> {
  const bodies = idList(doc, a.ids, 'ids', true);
  if (bodies.length < 2) return fail('A group needs at least two shapes.');
  const partial = bodies.find((b) => b.instanceOf && doc.bodies.some((x) => x.instanceOf === b.instanceOf && !bodies.includes(x)));
  if (partial) return fail('A linked library object can only be grouped as a whole.', `Select every shape of ${partial.instanceOf}, or tap it once to pick the whole object.`);
  const gid = ids('group');
  const picked = new Set(bodies.map((b) => b.id));
  // The outermost existing groups that are fully inside the selection become children; a partly selected group is split.
  const whole = (g: ShapeGroup) => g.bodyIds.every((id) => picked.has(id));
  const nested = doc.groups.filter((g) => whole(g) && !(g.parentId && whole(doc.groups.find((x) => x.id === g.parentId)!)));
  const covered = new Set(nested.flatMap((g) => g.bodyIds));
  const parentOfNew = groupChain(doc.groups, bodies[0].groupId).filter((g) => !whole(g)).pop()?.id;
  const group: ShapeGroup = { id: gid, name: a.name ?? `Group ${doc.groups.length + 1}`, bodyIds: [...picked], parentId: parentOfNew };
  const next: Doc = {
    ...doc,
    groups: [...doc.groups.map((g) => (nested.includes(g) ? { ...g, parentId: gid } : g)), group],
    bodies: doc.bodies.map((b) => (picked.has(b.id) && !covered.has(b.id) ? { ...b, groupId: gid } : b)),
  };
  return { doc: next, result: { group: gid } };
}

export function renameGroup(doc: Doc, a: { group: string; name: string }): OpResult<{ group: string; name: string }> {
  const g = doc.groups.find((x) => x.id === a.group);
  if (!g) return fail(`No group "${a.group}".`, `Groups: ${doc.groups.map((x) => `${x.id} (${x.name})`).join(', ') || 'none'}`);
  const name = String(a.name ?? '').trim();
  if (!name) return fail('name must not be empty.');
  return { doc: { ...doc, groups: doc.groups.map((x) => (x.id === g.id ? { ...x, name } : x)) }, result: { group: g.id, name } };
}

/** Dissolves one level: its shapes and groups move up into whatever group was around it. */
export function ungroupShapes(doc: Doc, ids: IdGen, a: { group: string }): OpResult<{ released: string[] }> {
  const g = doc.groups.find((x) => x.id === a.group);
  if (!g) return fail(`No group "${a.group}".`, `Groups: ${doc.groups.map((x) => x.id).join(', ') || 'none'}`);
  // A linked object cannot be dissolved into loose members: that is making it separate.
  if (g.place) return { doc: unlinkObject(doc, ids, { group: g.id, forget: true }).doc, result: { released: g.bodyIds } };
  return {
    doc: {
      ...doc,
      groups: doc.groups.filter((x) => x.id !== g.id).map((x) => (x.parentId === g.id ? { ...x, parentId: g.parentId } : x)),
      bodies: doc.bodies.map((b) => (b.groupId === g.id ? { ...b, groupId: g.parentId } : b)),
    },
    result: { released: g.bodyIds },
  };
}

/** Whether shapes stand on walls that face the same way: laid down together, they join and cut like any others. */
const sameWay = (bodies: Body3D[]) => bodies.every((b) => b.frame && Math.abs(Math.sin((b.frame.angle - bodies[0].frame!.angle) / 2)) < 1e-6);

/** Shapes on walls that face the same way, laid down as if the first one's wall were the ground. */
function laidDown(bodies: Body3D[], on: Frame): Map<string, Body3D> {
  const [cos, sin] = [Math.cos(on.angle), Math.sin(on.angle)];
  return new Map(bodies.map((b) => {
    const f = b.frame!;
    const [dx, dy] = [f.x - on.x, f.y - on.y];
    const move = (ps: Point2D[]) => ps.map((p) => ({ ...p, x: fine(p.x + dy * cos - dx * sin), y: fine(p.y + f.h - on.h) }));
    return [b.id, {
      ...b,
      frame: undefined,
      points: move(b.points),
      ...(b.basePoints ? { basePoints: move(b.basePoints) } : {}),
      ...(b.holes ? { holes: b.holes.map(move) } : {}),
      ...(b.holeBases ? { holeBases: b.holeBases.map(move) } : {}),
      elevation: fine((b.elevation ?? 0) + dx * cos + dy * sin),
    }];
  }));
}

/** Does something to shapes on one wall with that wall laid down as the ground, and stands what came of it back up. */
function onItsWall<T extends { created: string[] }>(doc: Doc, bodies: Body3D[], act: (doc: Doc) => OpResult<T>): OpResult<T> {
  const on = bodies[0].frame!;
  const flat = laidDown(bodies, on);
  const { doc: out, result } = act({ ...doc, joints: undefined, bodies: doc.bodies.map((b) => flat.get(b.id) ?? b) });
  const made = new Set([...result.created, ...bodies.map((b) => b.id)]);
  const next = out.bodies.map((b) => (made.has(b.id) && !b.mesh ? { ...b, frame: on } : b));
  const there = new Set(next.map((b) => b.id));
  const pieces = next.filter((b) => result.created.includes(b.id));
  return { doc: { ...out, bodies: next, joints: reassign(doc.joints, (id, at) => (flat.has(id) && !there.has(id) ? nearestTo(pieces, at) : undefined)) }, result };
}

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.length === 4 ? hex.slice(1).split('').map((x) => x + x).join('') : hex.slice(1);
  const v = parseInt(h, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

/**
 * Shapes as solids for the solid engine, in the model's own space (mm, z up): a mesh as it is, an outline pushed up with its
 * bevels. Each point carries the colour it shows (its paint, else its shape's colour), so a combined shape keeps them.
 */
function solidsOf(bodies: Body3D[]) {
  return bodies.map((b) => {
    const g = buildBodyGeometry(b);
    if (!g) return fail(`"${b.name}" has no solid to join or cut.`);
    if (b.frame) g.applyMatrix4(frameMatrix(b.frame));
    const pos = g.getAttribute('position');
    const col = g.getAttribute('color');
    const own = hexToRgb(b.color);
    const positions: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      // The viewer's Y-up back to the model's z-up (meshGeometry's turn, undone).
      positions.push(pos.getX(i), -pos.getZ(i), pos.getY(i));
      if (b.mesh?.colors && b.mesh.colors.length === b.mesh.positions.length) {
        // The geometry's colours are in linear light; the stored paint is as written.
        const lin = [col.getX(i), col.getY(i), col.getZ(i)];
        colors.push(...lin.map((c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)));
      } else colors.push(...own);
    }
    const index = g.getIndex();
    g.dispose();
    return { name: b.name, positions, colors, ...(index ? { indices: Array.from(index.array as ArrayLike<number>) } : {}) };
  });
}

/** Each point of a combined surface takes the colour of the nearest point of the shapes it came from. */
function carryColours(out: { positions: number[] }, from: { positions: number[]; colors: number[] }[], cell: number): number[] {
  const grid = new Map<string, number[]>();
  const all = from.flatMap((f) => f.positions.map((_, i) => i).filter((i) => i % 3 === 0).map((i) => ({ p: [f.positions[i], f.positions[i + 1], f.positions[i + 2]], c: f.colors.slice(i, i + 3) })));
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  all.forEach((v, n) => {
    const k = key(v.p[0], v.p[1], v.p[2]);
    const list = grid.get(k);
    if (list) list.push(n);
    else grid.set(k, [n]);
  });
  const colors: number[] = [];
  for (let i = 0; i < out.positions.length; i += 3) {
    const [x, y, z] = [out.positions[i], out.positions[i + 1], out.positions[i + 2]];
    let best = -1;
    let near = Infinity;
    for (let r = 1; best < 0 && r < 64; r *= 2) {
      const [cx, cy, cz] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)];
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        for (const n of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
          const d = (all[n].p[0] - x) ** 2 + (all[n].p[1] - y) ** 2 + (all[n].p[2] - z) ** 2;
          if (d < near) {
            near = d;
            best = n;
          }
        }
      }
    }
    colors.push(...(best >= 0 ? all[best].c : [-1, -1, -1]));
  }
  return colors;
}

/** Shapes where a mesh is involved, combined by the solid engine into one mesh shape (joined, or the first with the rest cut out). */
function combineMeshes(doc: Doc, ids: IdGen, bodies: Body3D[], mode: 'union' | 'subtract', label: string): { doc: Doc; body: Body3D } {
  const solids = solidsOf(bodies);
  let out;
  try {
    out = combineSolids(solids, mode);
  } catch (e) {
    if (e instanceof CombineError) return fail(e.message, 'Group them instead (group_create), or rebuild the open one as a closed form (sculpt_blend).');
    throw e;
  }
  if (out.indices.length < 3) return fail(mode === 'union' ? 'Nothing came out of that join.' : 'Nothing is left once the cutters are taken out.');
  const keep = bodies[0];
  // One colour for all and no paint: the result is plain. Otherwise the colours each part showed go with it as paint.
  const plain = bodies.every((b) => b.color === keep.color && !b.mesh?.colors);
  // The size of the whole (a loop: spreading hundreds of thousands of numbers into Math.max overflows the stack).
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const sol of solids) for (let i = 0; i < sol.positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], sol.positions[i]);
    hi[i % 3] = Math.max(hi[i % 3], sol.positions[i]);
  }
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const raw: RawMesh = { positions: out.positions, indices: out.indices, ...(plain ? {} : { colors: carryColours(out, solids, Math.max(span / 64, 0.5)) }) };
  const made = addSurface(doc, ids, raw, { name: label, color: keep.color, material: keep.materialType }, label);
  const id = made.result.id;
  const body = { ...(made.doc.bodies.find((b) => b.id === id) as Body3D), ...(keep.surface ? { surface: keep.surface } : {}), ...(keep.physical ? { physical: keep.physical } : {}) };
  return { doc: made.doc, body };
}

/** The shape whose box is nearest a point: where a joint goes when the shape it held came out in pieces. */
function nearestTo(pieces: Body3D[], at: [number, number, number]): string | undefined {
  const off = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi);
  const away = (b: Body3D) => {
    const s = selectionBounds([b])!;
    return Math.hypot(off(at[0], s.minX, s.maxX), off(at[1], s.minY, s.maxY), off(at[2], s.minElevation, s.maxTop));
  };
  return pieces.length ? pieces.reduce((a, b) => (away(b) < away(a) ? b : a)).id : undefined;
}

export function joinShapes(doc: Doc, ids: IdGen, a: { ids: string[] }): OpResult<{ created: string[] }> {
  const targets = idList(doc, a.ids);
  if (targets.length < 2) return fail('Joining needs at least two shapes.');
  const walls = targets.some((b) => b.frame);
  if (walls && sameWay(targets)) return onItsWall(doc, targets, (d) => joinShapes(d, ids, a));
  if (walls || targets.some((b) => b.mesh)) {
    // A mesh has no outline to merge: the solids are joined instead, into one mesh shape (seams where they met can be smoothed).
    const { doc: made, body } = combineMeshes(doc, ids, targets, 'union', targets[0].name);
    const gone = new Set(targets.map((b) => b.id));
    return {
      doc: {
        ...made,
        bodies: [...made.bodies.filter((b) => !gone.has(b.id) && b.id !== body.id), body],
        groups: made.groups.map((g) => ({ ...g, bodyIds: g.bodyIds.filter((x) => !gone.has(x)) })).filter((g) => g.bodyIds.length > 1),
        joints: reassign(made.joints, (id) => (gone.has(id) ? body.id : undefined)),
      },
      result: { created: [body.id] },
    };
  }
  const stamp = ids('join');
  const merged = joinBodies(targets, stamp);
  if (!merged.length) return fail('Nothing came out of that join.');
  // Several pieces (steps, or parts that do not touch) are grouped so they still act as one shape.
  const groupId = merged.length > 1 ? ids('group') : undefined;
  const pieces = merged.map((b) => ({ ...b, groupId }));
  const gone = new Set(targets.map((b) => b.id));
  const next: Doc = {
    ...doc,
    bodies: [...doc.bodies.filter((b) => !gone.has(b.id)), ...pieces],
    groups: [
      ...doc.groups.map((g) => ({ ...g, bodyIds: g.bodyIds.filter((id) => !gone.has(id)) })).filter((g) => g.bodyIds.length > 1),
      ...(groupId ? [{ id: groupId, name: `${targets[0].name} (joined)`, bodyIds: pieces.map((b) => b.id), joined: true }] : []),
    ],
    joints: reassign(doc.joints, (id, at) => (gone.has(id) ? nearestTo(pieces, at) : undefined)),
  };
  return { doc: next, result: { created: pieces.map((p) => p.id) } };
}

/**
 * Subtract: the cutters are cut out of the targets, where they overlap in height, and used up. A short cutter leaves
 * slabs above and below it (kept as one group). Returns what the targets became.
 */
export function subtractShapes(doc: Doc, ids: IdGen, a: { from: string[]; cutters: string[] }): OpResult<{ created: string[]; changed: boolean }> {
  const targets0 = idList(doc, a.from, 'from');
  const cutters0 = withGroupMates(doc, idList(doc, a.cutters, 'cutters'));
  const cutterIds = new Set(cutters0.map((c) => c.id));
  const targets = targets0.filter((t) => !cutterIds.has(t.id));
  if (!targets.length) return fail('Nothing to cut from: "from" and "cutters" are the same shapes.');
  const walls = [...targets, ...cutters0].some((b) => b.frame);
  if (walls && sameWay([...targets, ...cutters0])) return onItsWall(doc, [...targets, ...cutters0], (d) => subtractShapes(d, ids, a));
  if (walls || [...targets, ...cutters0].some((b) => b.mesh)) {
    // With a mesh involved each target is cut as a solid: it becomes a mesh shape in its place, and the cutters are used up.
    let next = doc;
    const created: string[] = [];
    for (const t of targets) {
      const { doc: made, body } = combineMeshes(next, ids, [t, ...cutters0], 'subtract', t.name);
      next = { ...made, bodies: made.bodies.filter((b) => b.id !== body.id).map((b) => (b.id === t.id ? { ...body, id: t.id, groupId: t.groupId } : b)) };
      created.push(t.id);
    }
    const used = new Set(cutters0.map((c) => c.id));
    next = {
      ...next,
      bodies: next.bodies.filter((b) => !used.has(b.id)),
      groups: next.groups.map((g) => ({ ...g, bodyIds: g.bodyIds.filter((x) => !used.has(x)) })).filter((g) => g.bodyIds.length > 1),
    };
    return { doc: next, result: { created, changed: true } };
  }

  const area = (r: { points: Point2D[]; holes?: Point2D[][] }) =>
    Math.abs(getPolygonSignedArea(r.points)) - (r.holes ?? []).reduce((sum, h) => sum + Math.abs(getPolygonSignedArea(h)), 0);
  const stamp = ids('cut');
  let counter = 0;
  let changed = false;

  const cutOne = (piece: Body3D, cutter: Body3D): Body3D[] => {
    const tLo = piece.elevation ?? 0;
    const tHi = tLo + piece.extrusionHeight;
    const lo = Math.max(tLo, cutter.elevation ?? 0);
    const hi = Math.min(tHi, (cutter.elevation ?? 0) + cutter.extrusionHeight);
    if (hi <= lo) return [piece];
    const results = cutShape(piece.points, piece.holes, cutter.points, cutter.holes);
    if (results.length === 1 && Math.abs(area(results[0]) - area(piece)) < 1e-6) return [piece]; // footprints do not touch
    changed = true;

    const full = lo <= tLo && hi >= tHi;
    const clean = { edgeBevels: undefined, cornerBevels: undefined, cornerRadii: undefined };
    const out: Body3D[] = [];
    if (!full && lo > tLo) out.push({ ...piece, ...clean, basePoints: piece.points, id: `${stamp}_${counter++}`, name: `${piece.name} (base)`, elevation: tLo, extrusionHeight: lo - tLo });
    results.forEach((r, i) => {
      out.push({
        ...piece,
        ...clean,
        points: r.points,
        basePoints: r.points,
        holes: r.holes,
        elevation: lo,
        extrusionHeight: hi - lo,
        id: i === 0 && full ? piece.id : `${stamp}_${counter++}`,
        name: i === 0 ? piece.name : `${piece.name} (part ${i + 1})`,
      });
    });
    if (!full && hi < tHi) out.push({ ...piece, ...clean, basePoints: piece.points, id: `${stamp}_${counter++}`, name: `${piece.name} (top)`, elevation: hi, extrusionHeight: tHi - hi });
    return out;
  };

  const replaced = new Map<string, Body3D[]>();
  targets.forEach((t) => {
    let pieces: Body3D[] = [t];
    cutters0.forEach((c) => {
      pieces = pieces.flatMap((p) => cutOne(p, c));
    });
    replaced.set(t.id, pieces);
  });
  if (!changed) return { doc, result: { created: [], changed: false } };

  const newGroups: ShapeGroup[] = [];
  const next: Body3D[] = doc.bodies
    .filter((b) => !cutterIds.has(b.id))
    .flatMap((b) => {
      const pieces = replaced.get(b.id);
      if (!pieces) return [b];
      if (pieces.length > 1) {
        const gid = b.groupId ?? ids('group');
        if (!b.groupId) newGroups.push({ id: gid, name: `${b.name}`, bodyIds: [], joined: true });
        return pieces.map((p) => ({ ...p, groupId: gid }));
      }
      return pieces;
    });
  const allGroups = [...doc.groups, ...newGroups]
    .map((g) => ({ ...g, bodyIds: next.filter((b) => b.groupId === g.id).map((b) => b.id) }))
    .filter((g) => g.bodyIds.length > 1);
  return {
    doc: { ...doc, bodies: next, groups: allGroups, joints: reassign(doc.joints, (id, at) => { const pieces = replaced.get(id); return pieces && !pieces.some((p) => p.id === id) ? nearestTo(pieces, at) : undefined; }) },
    result: { created: targets.flatMap((t) => (replaced.get(t.id) ?? []).map((p) => p.id)), changed: true },
  };
}

export interface CutArgs {
  /** The shape to cut into. */
  target: string;
  form: 'polygon' | 'rectangle' | 'circle';
  /** Where to cut from: the top of the target by default. */
  surface?: SurfaceSpec;
  points?: Point2D[];
  bends?: (Point2D | null)[];
  from?: Point2D;
  to?: Point2D;
  center?: Point2D;
  radius?: number;
  /** How deep to cut, mm. Omit to cut all the way through. */
  depth?: number;
}

/** Cuts a pocket or a hole: draws the outline on the top of the target and subtracts it downwards. */
export function cutInto(doc: Doc, ids: IdGen, a: CutArgs): OpResult<{ created: string[]; changed: boolean }> {
  const target = solid(doc, a.target);
  if (target.frame && a.surface) return fail('A shape drawn on a wall is cut from its own face: leave surface out.');
  const surface = target.frame ? { elevation: fine((target.elevation ?? 0) + target.extrusionHeight) } : resolveSurface(doc, a.surface ?? { topOf: target.id });
  if ('frame' in surface && surface.frame) return fail('Cutting from a wall is not supported yet.', 'Draw the cutter on that wall (shape_draw), move it in, and take it out with shapes_subtract.');
  const depth = a.depth === undefined ? target.extrusionHeight + 2 : num(a.depth, 'depth');
  if (depth <= 0) return fail('depth must be positive.');
  return cutWithOutline(doc, ids, { target: target.id, outline: sketchOutline(a as DrawArgs), from: surface.elevation, depth });
}

/** Cuts a drawn outline down into a shape from the height `from` (the top of the shape, by default) by `depth` mm. */
export function cutWithOutline(doc: Doc, ids: IdGen, a: { target: string; outline: DrawnOutline; from?: number; depth?: number }): OpResult<{ created: string[]; changed: boolean }> {
  const target = solid(doc, a.target);
  const surface = { elevation: a.from ?? fine((target.elevation ?? 0) + target.extrusionHeight) };
  const depth = a.depth ?? target.extrusionHeight + 2;
  const outline = a.outline;
  const cutterId = ids('body');
  const lo = target.frame ? fine(surface.elevation - depth) : Math.max(0, fine(surface.elevation - depth));
  const cutter = { ...drawnBody(outline, lo, cutterId, 'cutter', '#ef4444'), frame: target.frame, extrusionHeight: fine(Math.max(MIN_GIVEN_HEIGHT, surface.elevation - lo + 1)) };
  const withCutter: Doc = { ...doc, bodies: [...doc.bodies, cutter] };
  const out = subtractShapes(withCutter, ids, { from: [target.id], cutters: [cutterId] });
  if (!out.result.changed) return fail(`That does not meet "${target.name}", so nothing was cut.`, 'Draw it over the shape: shape_get says where the shape is.');
  return out;
}

// ---- Repeats ------------------------------------------------------------------------------------

export interface RepeatArgs {
  id: string;
  kind?: 'path' | 'around';
  /** Number of shapes including the original. */
  count?: number;
  /** Distance between neighbours along the path, mm (stretches the path). */
  gap?: number;
  /** Path: where the last copy goes. Or give a direction instead. */
  end?: Point2D;
  /** Path: direction in degrees (0 = +x, 90 = +y) used when `end` is not given. */
  direction?: number;
  /** Path: a point the middle of the path passes through, to curve it; null for straight. */
  bend?: Point2D | null;
  /** Around: the centre of the circle. */
  center?: Point2D;
  /** Turn each copy to follow the path. */
  follow?: boolean;
}

export function setRepeat(doc: Doc, ids: IdGen, a: RepeatArgs): OpResult<{ id: string; copies: string[]; gap: number }> {
  const b = solid(doc, a.id);
  const existing = doc.repeats.find((l) => l.bodyId === b.id);
  let s: RepeatSession = existing ? { ...existing } : defaultSession(b);
  // The path is anchored to the shape's centre.
  const c = selectionBounds([b])!;
  s = { ...s, start: { x: fine(c.centerX), y: fine(c.centerY) } };
  const wasKind = s.kind;
  if (a.kind !== undefined) {
    if (a.kind !== 'path' && a.kind !== 'around') return fail('kind must be "path" or "around".');
    s = a.kind === 'around' && wasKind !== 'around' ? toAround(s) : { ...s, kind: a.kind };
  }
  if (a.count !== undefined) {
    const n = Math.round(num(a.count, 'count'));
    if (n < 2 || n > 200) return fail('count must be between 2 and 200 (it includes the original).');
    s = withCount(s, n);
  }
  if (s.kind === 'path') {
    if (a.end) s = { ...s, end: point(a.end, 'end'), bend: s.bend };
    else if (a.direction !== undefined) {
      const g = a.gap !== undefined ? num(a.gap, 'gap') : spacing(s);
      const rad = (num(a.direction, 'direction') * Math.PI) / 180;
      const len = g * (s.count - 1);
      s = { ...s, end: { x: fine(s.start.x + Math.cos(rad) * len), y: fine(s.start.y + Math.sin(rad) * len) } };
    }
    if (a.bend !== undefined) s = { ...s, bend: a.bend === null ? null : bendThrough(s, point(a.bend, 'bend')) };
  } else if (a.center) {
    s = { ...s, end: point(a.center, 'center') };
  }
  if (a.gap !== undefined && !(s.kind === 'path' && a.direction !== undefined && !a.end)) s = withSpacing(s, num(a.gap, 'gap'));
  if (a.follow !== undefined) s = { ...s, follow: !!a.follow };
  if (s.kind === 'path' && Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y) < 1) return fail('The path has no length: give "end", or "direction" with "gap".');
  const link: RepeatLink = { ...s, linkId: existing?.linkId ?? ids('repeat') };
  const next = settle({ ...doc, repeats: [...doc.repeats.filter((l) => l.linkId !== link.linkId), link] });
  return { doc: next, result: { id: b.id, copies: next.bodies.filter((x) => x.repeatOf === b.id).map((x) => x.id), gap: fine(spacing(link)) } };
}

export function removeRepeat(doc: Doc, a: { id: string }): OpResult<{ id: string; keptAsShapes: string[] }> {
  const link = doc.repeats.find((l) => l.bodyId === a.id);
  if (!link) return fail(`"${a.id}" has no repeat.`);
  const copies = doc.bodies.filter((b) => b.repeatOf === a.id).map((b) => b.id);
  return { doc: settle({ ...doc, repeats: doc.repeats.filter((l) => l !== link) }), result: { id: a.id, keptAsShapes: copies } };
}

// ---- Library: reusable objects, placed as linked copies -------------------------------------------

const itemOf = (doc: Doc, id: unknown): LibraryItem => {
  const item = doc.library.find((i) => i.id === id);
  if (!item) return fail(`No library object "${String(id)}".`, `Library: ${doc.library.map((i) => `${i.id} (${i.name})`).join(', ') || 'empty (save a group with library_save)'}`);
  return item;
};
const groupOf = (doc: Doc, id: unknown): ShapeGroup => {
  const g = doc.groups.find((x) => x.id === id);
  if (!g) return fail(`No group "${String(id)}".`, `Groups: ${doc.groups.map((x) => `${x.id} (${x.name})`).join(', ') || 'none'}`);
  return g;
};

/**
 * Saves a group (or one shape) to the library, and makes it the first placed copy. A group that was opened for editing
 * (`object_unlink`) updates its item instead, so every copy follows.
 */
export function saveToLibrary(doc: Doc, ids: IdGen, a: { group?: string; id?: string; name?: string; linked?: boolean }): OpResult<{ item: string; group: string; updated: boolean }> {
  let group: ShapeGroup | null = null;
  let single: Body3D | undefined;
  if (a.group !== undefined) {
    group = groupOf(doc, a.group);
    if (group.place) return fail(`"${group.name}" is already a linked library object.`, 'To change it: object_unlink it, edit, then library_save again.');
    if (group.instanceOf) return fail('That group is inside a linked library object.');
  } else {
    single = editable(doc, a.id);
    if (single.groupId && a.linked) return fail(`"${single.id}" is in a group.`, `Save the group (${single.groupId}) instead, or ungroup it first.`);
  }
  const made = templateOf(doc.bodies, doc.groups, group, single);
  if (typeof made === 'string') return fail(made);
  const existing = group?.libraryId ? doc.library.find((i) => i.id === group!.libraryId) : undefined;
  const name = (a.name ?? existing?.name ?? group?.name ?? single?.name ?? 'Object').trim() || 'Object';
  const item: LibraryItem = { id: existing?.id ?? ids('item'), name, shared: existing?.shared, rev: Date.now(), ...made.item };
  if (!a.linked && !existing) {
    // Independent (the default): the library keeps its own copy and the shapes stay exactly as they are.
    return { doc: { ...doc, library: [...doc.library, item] }, result: { item: item.id, group: group?.id ?? single!.id, updated: false } };
  }
  const gone = new Set((group ? group.bodyIds : [single!.id]));
  const innerGroups = new Set(group ? descendantGroups(doc.groups, group.id).map((g) => g.id) : []);
  const gid = group?.id ?? ids('group');
  const instance: ShapeGroup = { ...(group ?? { id: gid, name, bodyIds: [] }), libraryId: item.id, place: made.place, name: group?.name ?? name };
  const next: Doc = {
    ...doc,
    library: existing ? doc.library.map((i) => (i.id === item.id ? item : i)) : [...doc.library, item],
    bodies: doc.bodies.filter((b) => !gone.has(b.id)),
    groups: [...doc.groups.filter((g) => g.id !== gid && !innerGroups.has(g.id)), instance],
  };
  return { doc: next, result: { item: item.id, group: gid, updated: !!existing } };
}

export interface PlaceArgs {
  item: string;
  x?: number;
  y?: number;
  z?: number;
  /** Degrees, counter-clockwise from above. */
  angle?: number;
  /** Put it on the top of this shape. */
  onTopOf?: string;
  name?: string;
  /** Keep the copy following its library object. Default: an independent copy, ordinary shapes that nothing follows. */
  linked?: boolean;
}

/** Places a linked copy of a library object: beside what is there by default, or on top of a shape. */
export function placeFromLibrary(doc: Doc, ids: IdGen, a: PlaceArgs): OpResult<{ group: string; shapes: string[] }> {
  const item = itemOf(doc, a.item);
  let x = 0;
  let y = 0;
  let z = a.z !== undefined ? num(a.z, 'z') : 0;
  const box = selectionBounds(item.bodies)!;
  const width = box.maxX - box.minX;
  if (a.onTopOf) {
    const host = need(doc, a.onTopOf);
    if (host.frame) return fail('Objects cannot be placed on a shape that is on a wall yet.');
    const hb = selectionBounds([host])!;
    x = hb.centerX;
    y = hb.centerY;
    z = fine((host.elevation ?? 0) + host.extrusionHeight);
  } else if (a.x === undefined && a.y === undefined) {
    const there = selectionBounds(doc.bodies.filter((b) => b.visible && !b.frame));
    if (there) {
      x = Math.round(there.maxX + 30 + width / 2);
      y = Math.round(there.centerY);
    }
  }
  if (a.x !== undefined) x = num(a.x, 'x');
  if (a.y !== undefined) y = num(a.y, 'y');
  if (z < 0) return fail('z cannot be below the ground (0).');
  const gid = ids('group');
  const group: ShapeGroup = { id: gid, name: a.name ?? item.name, bodyIds: [], libraryId: item.id, place: { x: fine(x), y: fine(y), z: fine(z), angle: (num(a.angle, 'angle', 0) * Math.PI) / 180 } };
  const next = settle({ ...doc, groups: [...doc.groups, group] });
  const placed = { doc: next, result: { group: gid, shapes: next.bodies.filter((b) => b.instanceOf === gid).map((b) => b.id) } };
  if (a.linked) return placed;
  // Independent: let it go at once, so the copy is plain shapes in a plain group.
  const loose = unlinkObject(next, ids, { group: gid, forget: true });
  return { doc: settle(loose.doc), result: { group: gid, shapes: loose.result.shapes } };
}

/**
 * Lets a placed object go. By default it opens for editing: its shapes become ordinary ones, and library_save on the
 * group updates the library object so every copy follows. With `forget` it is simply separate from then on.
 */
export function unlinkObject(doc: Doc, ids: IdGen, a: { group: string; forget?: boolean }): OpResult<{ group: string; shapes: string[]; editing: boolean }> {
  const g = groupOf(doc, a.group);
  if (!g.place) return fail(`"${g.name}" is not a linked library object.`, 'Linked objects show "library" in scene_get groups.');
  const inside = (x: { instanceOf?: string }) => x.instanceOf === g.id;
  // The derived shapes get ordinary ids again.
  const fresh = new Map<string, string>();
  doc.bodies.filter(inside).forEach((b) => fresh.set(b.id, ids('body')));
  doc.groups.filter(inside).forEach((x) => fresh.set(x.id, ids('group')));
  const re = (id: string | undefined) => (id ? fresh.get(id) ?? id : id);
  const next: Doc = {
    ...doc,
    bodies: doc.bodies.map((b) => (inside(b) ? { ...b, id: re(b.id)!, groupId: re(b.groupId), instanceOf: undefined } : b)),
    groups: doc.groups.map((x) => (inside(x) ? { ...x, id: re(x.id)!, parentId: re(x.parentId), instanceOf: undefined } : x.id === g.id ? { ...x, place: undefined, libraryId: a.forget ? undefined : x.libraryId } : x)),
  };
  return { doc: next, result: { group: g.id, shapes: [...fresh.entries()].filter(([k]) => doc.bodies.some((b) => b.id === k)).map(([, v]) => v), editing: !a.forget } };
}

/**
 * Opening a group for editing from the inside is something the person's window shows, not part of the model: the model
 * does not change. This only checks the group can be opened, and says what the window does with it.
 */
export function enterGroup(doc: Doc, a: { group: string }): OpResult<{ group: string; name: string; note: string }> {
  const g = groupOf(doc, a.group);
  if (g.joined) return fail(`"${g.name}" is a joined shape, one solid: there is nothing inside it to edit.`);
  if (g.place || g.instanceOf) return fail(`"${g.name}" is a linked library object, one piece.`, 'Open it for editing with object_unlink, or make it separate.');
  return { doc, result: { group: g.id, name: g.name, note: 'Editing inside is a view in the person\'s window: with Visible work on the window opens the group (only its shapes show, each picked on its own); otherwise nothing is shown. The model is the same either way.' } };
}

export function renameLibraryItem(doc: Doc, a: { item: string; name: string }): OpResult<{ item: string; name: string }> {
  const item = itemOf(doc, a.item);
  const name = String(a.name ?? '').trim();
  if (!name) return fail('name must not be empty.');
  return { doc: { ...doc, library: doc.library.map((i) => (i.id === item.id ? { ...i, name, rev: Date.now() } : i)) }, result: { item: item.id, name } };
}

/** Removes a library object. Placed copies stay in the scene as ordinary shapes. */
export function removeLibraryItem(doc: Doc, a: { item: string }): OpResult<{ item: string; keptAsShapes: number }> {
  const item = itemOf(doc, a.item);
  const kept = doc.groups.filter((g) => g.libraryId === item.id).length;
  return { doc: settle({ ...doc, library: doc.library.filter((i) => i.id !== item.id) }), result: { item: item.id, keptAsShapes: kept } };
}

/** Keeps a library object in the app-wide library too (every project can then place it), or stops doing so. */
export function shareLibraryItem(doc: Doc, a: { item: string; shared?: boolean }): OpResult<{ item: string; shared: boolean }> {
  const item = itemOf(doc, a.item);
  const shared = a.shared !== false;
  return { doc: { ...doc, library: doc.library.map((i) => (i.id === item.id ? { ...i, shared, rev: shared ? i.rev ?? Date.now() : i.rev } : i)) }, result: { item: item.id, shared } };
}

const isItem = (x: any): x is LibraryItem => !!x && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.bodies) && x.bodies.length > 0 && Array.isArray(x.groups ?? []);

/** Adds library objects (from the app-wide library, a file, or another project). A newer copy of an object already here replaces it, and its linked copies follow. */
export function importLibrary(doc: Doc, a: { items: unknown }): OpResult<{ added: string[]; updated: string[]; skipped: number }> {
  if (!Array.isArray(a.items)) return fail('items must be a list of library objects (from library_export).');
  const added: string[] = [];
  const updated: string[] = [];
  let skipped = 0;
  let library = doc.library;
  for (const raw of a.items) {
    if (!isItem(raw)) {
      skipped++;
      continue;
    }
    const item: LibraryItem = { ...raw, groups: raw.groups ?? [] };
    const have = library.find((i) => i.id === item.id);
    if (!have) {
      library = [...library, item];
      added.push(item.id);
    } else if ((item.rev ?? 0) > (have.rev ?? 0)) {
      library = library.map((i) => (i.id === item.id ? { ...item, shared: item.shared ?? have.shared } : i));
      updated.push(item.id);
    }
  }
  return { doc: library === doc.library ? doc : settle({ ...doc, library }), result: { added, updated, skipped } };
}

// ---- Organic forms: blend, loft, smooth ---------------------------------------------------------

const vec = (v: unknown, name: string): Vec => {
  const p = v as Partial<Vec> | undefined;
  if (!p || typeof p !== 'object') return fail(`${name} must be a point like {"x": 0, "y": 0, "z": 0}.`);
  return { x: num(p.x, `${name}.x`), y: num(p.y, `${name}.y`), z: num(p.z, `${name}.z`, 0) };
};

const positive = (v: unknown, name: string): number => {
  const n = num(v, name);
  return n > 0 ? n : fail(`${name} must be above 0.`);
};

/** Adds a generated surface (millimetres, z up, where it is in the model) as one mesh shape. */
export function addSurface(doc: Doc, ids: IdGen, raw: RawMesh, a: { name?: string; color?: string; material?: MaterialType }, label: string): OpResult<{ id: string; triangles: number; size: { width: number; depth: number; height: number }; note?: string }> {
  if (raw.indices.length < 3) return fail('The form came out empty.', 'Make the parts bigger or closer together.');
  const p = raw.positions;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) {
    lo[c] = Math.min(lo[c], p[i + c]);
    hi[c] = Math.max(hi[c], p[i + c]);
  }
  let placed;
  try {
    // Scale 1 (the longest side is its own size): the numbers already are millimetres, and the footprint centre stays where it is.
    placed = placeMesh(raw, 'stl', { up: 'z', size: Math.max(...hi.map((h, c) => h - lo[c])), x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2 });
  } catch (e) {
    if (e instanceof MeshError) return fail(e.message);
    throw e;
  }
  const count = doc.bodies.filter((b) => !b.repeatOf).length + 1;
  const id = ids('body');
  const body: Body3D = {
    id,
    name: a.name ? String(a.name) : `${label} ${count}`,
    points: placed.points,
    basePoints: placed.points,
    mesh: placed.mesh,
    extrusionHeight: placed.height,
    elevation: fine(Math.max(0, lo[2])),
    color: colorOf(a.color, SWATCHES[(count - 1) % SWATCHES.length].value),
    materialType: materialOf(a.material, 'matte'),
    visible: true,
    createdAt: new Date().toISOString(),
  };
  return {
    doc: { ...doc, bodies: [...doc.bodies, body] },
    result: {
      id,
      triangles: placed.triangles,
      size: { width: fine(hi[0] - lo[0]), depth: fine(hi[1] - lo[1]), height: placed.height },
      ...(lo[2] < 0 ? { note: `Part of it is below the ground (${fine(lo[2])} mm); it was lifted to stand on it.` } : {}),
    },
  };
}

export interface BlendArgs {
  parts: { kind: 'sphere' | 'capsule' | 'ellipsoid' | 'box'; at: Vec; to?: Vec; radius?: number; radius2?: number; radii?: Vec; round?: number; turn?: Partial<Vec>; carve?: boolean; color?: string; smooth?: number; wide?: number; wide2?: number }[];
  /** How wide the soft joins between parts are, mm. */
  smooth?: number;
  /** Grid cells along the longest side. */
  detail?: number;
  mirror?: { axis: 'x' | 'y' | 'z'; at?: number };
  name?: string;
  color?: string;
  material?: MaterialType;
  /** A mesh shape to make again from these parts, in place (its id, name, colour, finish and group stay). */
  replace?: string;
}

/** The parts of a blend, checked: what sculpt_blend and the body-part shapes both build from. */
export function blendParts(given: BlendArgs['parts']): BlendPart[] {
  return given.map((p, i) => {
    const w = `parts[${i}]`;
    const extra: Partial<BlendPart> = {};
    if (p.carve !== undefined) extra.carve = !!p.carve;
    if (p.color !== undefined) extra.color = colorOf(p.color, '#000000');
    if (p.smooth !== undefined) {
      extra.smooth = num(p.smooth, `${w}.smooth`);
      if (extra.smooth < 0) return fail(`${w}.smooth cannot be negative.`);
    }
    if (p.kind === 'sphere') return { kind: 'sphere', a: vec(p.at, `${w}.at`), radius: positive(p.radius, `${w}.radius`), ...extra };
    if (p.kind === 'capsule') {
      const radius = positive(p.radius, `${w}.radius`);
      if (p.wide !== undefined) extra.wide = positive(p.wide, `${w}.wide`);
      if (p.wide2 !== undefined) { extra.wide2 = positive(p.wide2, `${w}.wide2`); extra.wide ??= 1; }
      if (Math.max(extra.wide ?? 1, extra.wide2 ?? 1) > 4 || Math.min(extra.wide ?? 1, extra.wide2 ?? 1) < 0.2) return fail(`${w}.wide must be 0.2 to 4.`);
      return { kind: 'capsule', a: vec(p.at, `${w}.at`), b: vec(p.to, `${w}.to`), radius, radius2: p.radius2 === undefined ? radius : positive(p.radius2, `${w}.radius2`), ...extra };
    }
    if (p.kind === 'ellipsoid' || p.kind === 'box') {
      const r = vec(p.radii, `${w}.radii`);
      if (!(r.x > 0 && r.y > 0 && r.z > 0)) return fail(`${w}.radii must all be above 0.`);
      if (p.turn !== undefined) {
        if (typeof p.turn !== 'object' || p.turn === null) return fail(`${w}.turn must be {x, y, z} in degrees.`);
        extra.turn = { x: num(p.turn.x ?? 0, `${w}.turn.x`), y: num(p.turn.y ?? 0, `${w}.turn.y`), z: num(p.turn.z ?? 0, `${w}.turn.z`) };
      }
      if (p.kind === 'box' && p.round !== undefined) {
        extra.round = num(p.round, `${w}.round`);
        if (extra.round < 0) return fail(`${w}.round cannot be negative.`);
      }
      return { kind: p.kind, a: vec(p.at, `${w}.at`), radii: r, ...extra };
    }
    return fail(`${w}.kind must be sphere, capsule, ellipsoid or box.`);
  });
}

/** One soft surface from spheres, tapered capsules, ellipsoids and rounded boxes, less any carved parts (an animal, a face, a hand). */
export function sculptBlend(doc: Doc, ids: IdGen, a: BlendArgs) {
  if (!Array.isArray(a.parts) || !a.parts.length) return fail('parts is required: a list of {kind, at, ...}.', 'kind is sphere (radius), capsule (at, to, radius, radius2), ellipsoid (radii) or box (radii, round).');
  const parts = blendParts(a.parts);
  let all = parts;
  if (a.mirror) {
    if (!['x', 'y', 'z'].includes(a.mirror.axis)) return fail('mirror.axis must be x, y or z.');
    const axis = a.mirror.axis;
    const centre = a.mirror.at !== undefined ? num(a.mirror.at, 'mirror.at') : (Math.min(...parts.map((p) => p.a[axis])) + Math.max(...parts.map((p) => p.a[axis]))) / 2;
    all = mirrored(parts, axis, centre);
  }
  const added = parts.filter((p) => !p.carve);
  if (!added.length) return fail('Every part is carved: give at least one that adds.');
  const smallest = Math.min(...added.map((p) => (p.radii ? Math.min(p.radii.x, p.radii.y, p.radii.z) : (p.radius as number))));
  const smooth = a.smooth === undefined ? smallest * 0.6 : num(a.smooth, 'smooth');
  if (smooth < 0) return fail('smooth cannot be negative.');
  try {
    const asked = a.detail === undefined ? 144 : num(a.detail, 'detail');
    const form = blendMesh(all, { smooth, detail: asked });
    const made = a.replace !== undefined ? remadeSurface(doc, ids, form, a, a.replace) : addSurface(doc, ids, form, a, 'Form');
    // A grid too big to work out in good time is made coarser: say so, so a finer part is made as its own shape instead.
    if (form.detail < Math.min(asked, MAX_DETAIL) && 'result' in made && made.result) {
      made.result.note = [made.result.note, `detail ${asked} would take too long for ${all.length} parts this size; it was made at ${form.detail}. For fine features (fingers, a face) make that part as its own blend and join them.`].filter(Boolean).join(' ');
    }
    return made;
  } catch (e) {
    if (e instanceof OrganicError) return fail(e.message);
    throw e;
  }
}

/** A form made again in the place of an existing mesh shape: the new surface, the old shape's identity and look. */
function remadeSurface(doc: Doc, ids: IdGen, raw: RawMesh, a: { name?: string; color?: string; material?: MaterialType }, id: string): ReturnType<typeof addSurface> {
  const old = need(doc, id);
  if (!old.mesh) return fail(`${old.name} (${id}) is not a mesh shape, so it cannot be made again from parts.`, 'Leave out replace to make a new shape.');
  const made = addSurface(doc, ids, raw, a, 'Form');
  if (!('result' in made) || !made.result) return made;
  const fresh = made.doc.bodies[made.doc.bodies.length - 1];
  const body: Body3D = {
    ...old,
    points: fresh.points,
    basePoints: fresh.basePoints,
    mesh: fresh.mesh,
    rounded: undefined,
    extrusionHeight: fresh.extrusionHeight,
    elevation: fresh.elevation,
    ...(a.name ? { name: fresh.name } : {}),
    ...(a.color ? { color: fresh.color } : {}),
    ...(a.material ? { materialType: fresh.materialType } : {}),
  };
  return {
    doc: { ...doc, bodies: doc.bodies.map((b) => (b.id === id ? body : b)) },
    result: { ...made.result, id, note: [made.result.note, 'Made again in place: hand sculpting on the old surface is gone.'].filter(Boolean).join(' ') },
  };
}

export interface FigureOpArgs extends FigureArgs {
  /** Where the figure stands, mm (default x 0, y 0). */
  x?: number;
  y?: number;
  detail?: number;
  name?: string;
  color?: string;
  material?: MaterialType;
  replace?: string;
}

/** A figure blocked out from a body plan, as one blend: the shape, and the named parts it was made from to change and make again. */
export function sculptFigure(doc: Doc, ids: IdGen, a: FigureOpArgs) {
  let made;
  try {
    made = figure(a);
  } catch (e) {
    if (e instanceof FigureError) return fail(e.message);
    throw e;
  }
  const dx = a.x === undefined ? 0 : num(a.x, 'x');
  const dy = a.y === undefined ? 0 : num(a.y, 'y');
  const shift = (p: Vec) => ({ x: Math.round((p.x + dx) * 100) / 100, y: Math.round((p.y + dy) * 100) / 100, z: p.z });
  const parts: FigurePart[] = made.parts.map((p) => ({ ...p, at: shift(p.at), ...(p.to ? { to: shift(p.to) } : {}) }));
  const detail = a.detail === undefined ? made.detail : num(a.detail, 'detail');
  const name = a.name ?? `${a.plan[0].toUpperCase()}${a.plan.slice(1)}`;
  const r = sculptBlend(doc, ids, { parts, smooth: made.smooth, detail, name, color: a.color, material: a.material, replace: a.replace });
  if (!('result' in r) || !r.result) return r;
  return {
    doc: r.doc,
    result: {
      ...r.result,
      landmarks: made.landmarks + (dx || dy ? ` (then moved by x ${dx}, y ${dy}).` : ''),
      smooth: made.smooth,
      detail,
      parts,
      next: 'Look at it with scene_view. To change it, edit these parts (by label) and make it again with sculpt_blend {parts, smooth, detail, replace: id}; add parts for what the plan does not have (a mane, a crest, armour, clothes), or carve.',
    },
  };
}

export interface LoftArgs {
  sections: { at: Vec; radius: number; radius2?: number }[];
  sides?: number;
  steps?: number;
  name?: string;
  color?: string;
  material?: MaterialType;
}

/** A tube along a smooth path through changing cross-sections (a leg, a neck, a tail). */
export function sculptLoft(doc: Doc, ids: IdGen, a: LoftArgs) {
  if (!Array.isArray(a.sections) || a.sections.length < 2) return fail('sections needs at least two: [{at: {x,y,z}, radius, radius2?}, ...].');
  const sections: Section[] = a.sections.map((s, i) => ({
    at: vec(s.at, `sections[${i}].at`),
    radius: positive(s.radius, `sections[${i}].radius`),
    ...(s.radius2 === undefined ? {} : { radius2: positive(s.radius2, `sections[${i}].radius2`) }),
  }));
  try {
    return addSurface(doc, ids, loftMesh(sections, { sides: a.sides === undefined ? 24 : num(a.sides, 'sides'), steps: a.steps === undefined ? 4 : num(a.steps, 'steps') }), a, 'Loft');
  } catch (e) {
    if (e instanceof OrganicError) return fail(e.message);
    throw e;
  }
}

export interface BuildMeshArgs {
  vertices: number[][];
  triangles: number[][];
  uvs?: number[][];
  colors?: (string | null)[];
  name?: string;
  color?: string;
  material?: MaterialType;
}

/** The most points and triangles a mesh written out in one call may have (a bigger form is sculpt_blend's or a file's). */
export const BUILD_LIMITS = { vertices: 20000, triangles: 40000 };

/** A mesh written out point by point and triangle by triangle: a low-poly form, a gem, a terrain, anything the parts cannot make. */
export function buildMesh(doc: Doc, ids: IdGen, a: BuildMeshArgs) {
  if (!Array.isArray(a.vertices) || a.vertices.length < 3) return fail('vertices is required: at least three [x, y, z] points in mm (z up).');
  if (!Array.isArray(a.triangles) || !a.triangles.length) return fail('triangles is required: [a, b, c] triples of vertex numbers (from 0), counter-clockwise seen from outside.');
  if (a.vertices.length > BUILD_LIMITS.vertices) return fail(`At most ${BUILD_LIMITS.vertices} vertices in one call.`, 'For a big organic form use sculpt_blend; for a ready model, mesh_import.');
  if (a.triangles.length > BUILD_LIMITS.triangles) return fail(`At most ${BUILD_LIMITS.triangles} triangles in one call.`, 'Make it in pieces and join them (shapes_join), or use sculpt_blend.');
  const n = a.vertices.length;
  const positions: number[] = [];
  a.vertices.forEach((v, i) => {
    if (!Array.isArray(v) || v.length !== 3 || !v.every((c) => typeof c === 'number' && Number.isFinite(c))) fail(`vertices[${i}] must be [x, y, z], three numbers.`);
    positions.push(v[0], v[1], v[2]);
  });
  const indices: number[] = [];
  let flat = 0;
  a.triangles.forEach((t, i) => {
    if (!Array.isArray(t) || t.length !== 3 || !t.every((c) => Number.isInteger(c) && c >= 0 && c < n)) fail(`triangles[${i}] must be three vertex numbers from 0 to ${n - 1}.`);
    if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) {
      flat++;
      return;
    }
    indices.push(t[0], t[1], t[2]);
  });
  if (!indices.length) return fail('Every triangle uses the same vertex twice: there is no surface.');
  const raw: RawMesh = { positions, indices };
  if (a.uvs !== undefined) {
    if (!Array.isArray(a.uvs) || a.uvs.length !== n) return fail(`uvs needs one [u, v] for each of the ${n} vertices.`);
    raw.uvs = a.uvs.flatMap((uv, i) => (Array.isArray(uv) && uv.length === 2 && uv.every((c) => typeof c === 'number' && Number.isFinite(c)) ? uv : fail(`uvs[${i}] must be [u, v].`)));
  }
  if (a.colors !== undefined) {
    if (!Array.isArray(a.colors) || a.colors.length !== n) return fail(`colors needs one entry for each of the ${n} vertices: a hex colour, or null for the shape's colour.`);
    raw.colors = a.colors.flatMap((c, i) => {
      if (c === null) return [-1, -1, -1];
      const hex = colorOf(c, '#000000');
      const h = hex.length === 4 ? hex.slice(1).split('').map((x) => x + x).join('') : hex.slice(1);
      const v = parseInt(h, 16);
      if (Number.isNaN(v)) return fail(`colors[${i}] must be a hex colour or null.`);
      return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    });
  }
  // How many edges have only one triangle: a closed solid has none (it prints, joins and cuts); an open sheet is still shown.
  const edges = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const [p, q] = [indices[t + e], indices[t + (e + 1) % 3]];
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  const open = [...edges.values()].filter((c) => c === 1).length;
  // Inside-out (clockwise) winding is the common slip: turned round, so it is lit and printed the right way.
  const turned = facingOut(raw);
  const flipped = turned !== raw;
  const made = addSurface(doc, ids, turned, a, 'Mesh');
  if ('result' in made && made.result) {
    const notes = [
      made.result.note,
      flipped ? 'Its triangles were wound inside out (clockwise seen from outside); they were turned round.' : '',
      flat ? `${flat} triangle${flat === 1 ? '' : 's'} used a vertex twice and were left out.` : '',
      open ? `It is open: ${open} edge${open === 1 ? ' has' : 's have'} a triangle on one side only, so it is a surface, not a solid (fine to look at; to print it or join it, close it).` : '',
    ].filter(Boolean);
    if (notes.length) made.result.note = notes.join(' ');
  }
  return made;
}

export interface SmoothArgs {
  id: string;
  /** Rounds of smoothing (default 2). */
  passes?: number;
  /** 0..1, how far each round moves points (default 0.5). */
  strength?: number;
  /** Splits every triangle in four first, this many times (0 to 2), so there is more surface to smooth. */
  subdivide?: number;
}

/** Evens out a mesh shape's surface, optionally giving it finer triangles first. */
export function smoothShape(doc: Doc, a: SmoothArgs) {
  const b = editable(doc, a.id);
  if (!b.mesh) return fail(`"${b.id}" has no mesh surface to smooth.`, 'Shapes from sculpt_blend, sculpt_loft and mesh_import do.');
  const passes = Math.round(num(a.passes, 'passes', 2));
  const strength = num(a.strength, 'strength', 0.5);
  const split = Math.round(num(a.subdivide, 'subdivide', 0));
  if (passes < 0 || passes > 20) return fail('passes must be 0 to 20.');
  if (strength < 0 || strength > 1) return fail('strength must be 0 to 1.');
  if (split < 0 || split > 2) return fail('subdivide must be 0, 1 or 2.');
  const own = withRoundings(b).mesh!;
  let mesh: RawMesh = { positions: own.positions, indices: own.indices, ...(own.colors ? { colors: own.colors } : {}) };
  for (let i = 0; i < split; i++) {
    if (mesh.indices.length / 3 * 4 > 200000) return fail('That would make more than 200000 triangles.', 'Use a lower subdivide.');
    mesh = subdivide(mesh);
  }
  mesh = smoothMesh(mesh, passes, strength);
  const p = mesh.positions;
  // A loop, not Math.min(...all): a subdivided form has more points than a spread call can take.
  const lo = { x: Infinity, y: Infinity };
  const hi = { x: -Infinity, y: -Infinity };
  let top = 0;
  for (let i = 0; i < p.length; i += 3) {
    lo.x = Math.min(lo.x, p[i]);
    hi.x = Math.max(hi.x, p[i]);
    lo.y = Math.min(lo.y, p[i + 1]);
    hi.y = Math.max(hi.y, p[i + 1]);
    top = Math.max(top, p[i + 2]);
  }
  const points = [{ x: lo.x, y: lo.y }, { x: hi.x, y: lo.y }, { x: hi.x, y: hi.y }, { x: lo.x, y: hi.y }].map((q) => ({ x: fine(q.x), y: fine(q.y) }));
  const positions = p.map((n) => Math.round(n * 1000) / 1000);
  return {
    // Smoothing alone keeps every vertex, so a picture's layout still fits; splitting triangles makes new ones, and it goes.
    doc: replace(doc, b.id, { rounded: undefined, mesh: { positions, indices: mesh.indices, ...(split === 0 && own.uvs ? { uvs: own.uvs } : {}), ...(mesh.colors ? { colors: mesh.colors } : {}) }, points, basePoints: points, extrusionHeight: Math.max(1, fine(top)) }),
    result: { id: b.id, triangles: mesh.indices.length / 3 },
  };
}

export interface StyleArgs { id: string; style: StyleKind; amount?: number }
/** A whole form drawn another way: flat low-poly faces, blocks, clay, carved wood, or evened out smooth. */
export function styleShape(doc: Doc, a: StyleArgs) {
  const b = editable(doc, a.id);
  if (!b.mesh) return fail(`"${b.id}" has no mesh surface to style.`, 'Shapes from sculpt_blend, sculpt_loft, mesh_build and mesh_import do.');
  if (!STYLE_KINDS.includes(a.style)) return fail(`style must be ${STYLE_KINDS.join(', ')}.`);
  const amount = num(a.amount, 'amount', 0.5);
  if (amount < 0 || amount > 1) return fail('amount must be 0 to 1.');
  const made = styled(withRoundings(b).mesh!, a.style, amount);
  return resurfaced(doc, b, made, made.shade);
}

export interface DetailArgs { id: string; kind: DetailKind; amount?: number; scale?: number; at?: Vec; radius?: number; along?: Vec }
/** Skin, hide, bark: real relief on a form, all over or in one place. */
export function detailShape(doc: Doc, a: DetailArgs) {
  const b = editable(doc, a.id);
  if (!b.mesh) return fail(`"${b.id}" has no mesh surface to work.`, 'Shapes from sculpt_blend, sculpt_loft, mesh_build and mesh_import do.');
  if (!DETAIL_KINDS.includes(a.kind)) return fail(`kind must be ${DETAIL_KINDS.join(', ')}.`);
  const amount = num(a.amount, 'amount', 1);
  if (amount <= 0 || amount > 2) return fail('amount must be above 0, up to 2.');
  const size = Math.max(...bounds(b.mesh.positions).size);
  const scale = a.scale === undefined ? size * (a.at ? 0.02 : 0.03) : positive(a.scale, 'scale');
  if (scale < size / 200) return fail(`scale ${scale} is too fine for a form ${Math.round(size)} mm long.`, `Use ${fine(size / 200)} or more, or work on a smaller part.`);
  const radius = a.at ? positive(a.radius ?? size * 0.15, 'radius') : 0;
  const l = a.along ? vec(a.along, 'along') : undefined;
  const long = l ? Math.hypot(l.x, l.y, l.z) : 0;
  if (l && !long) return fail('along must point somewhere.');
  // The surface's heights are from its own foot, and the place is given in the model.
  const at = a.at ? vec(a.at, 'at') : undefined;
  const made = detailed(withRoundings(b).mesh!, { kind: a.kind, amount, scale, ...(at ? { at: { x: at.x, y: at.y, z: at.z - (b.elevation ?? 0), radius } } : {}), ...(l ? { along: [l.x / long, l.y / long, l.z / long] as [number, number, number] } : {}) });
  return resurfaced(doc, b, made, b.mesh.shade ?? 'smooth');
}

/** A shape with another surface in the same place. */
function resurfaced(doc: Doc, b: Body3D, mesh: { positions: number[]; indices: number[]; colors?: number[] }, shade: 'smooth' | 'flat') {
  const { lo, size } = bounds(mesh.positions);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const positions = mesh.positions.map((n, i) => round(i % 3 === 2 ? n - lo[2] : n));
  const points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ x: fine(lo[0] + i * size[0]), y: fine(lo[1] + j * size[1]) }));
  return {
    doc: replace(doc, b.id, { rounded: undefined, mesh: { positions, indices: mesh.indices, ...(mesh.colors ? { colors: mesh.colors } : {}), shade }, points, basePoints: points, extrusionHeight: Math.max(1, fine(size[2])), elevation: fine(Math.max(0, (b.elevation ?? 0) + lo[2])) }),
    result: { id: b.id, triangles: mesh.indices.length / 3, size: { width: fine(size[0]), depth: fine(size[1]), height: fine(size[2]) } },
  };
}

export interface ApplySculptArgs {
  id: string;
  /** Every surface point after the stroke, `[x, y, height]` triples (mm), in the order the shape keeps them. */
  positions: number[];
}

/** The person's brush stroke: puts the sculpted surface into a mesh shape and keeps its footprint and height true to it. */
export function applySculpt(doc: Doc, a: ApplySculptArgs) {
  const b = editable(doc, a.id);
  if (!b.mesh) return fail(`"${b.id}" has no mesh surface to sculpt.`);
  if (!Array.isArray(a.positions) || a.positions.length !== b.mesh.positions.length) return fail('positions must hold one [x, y, height] triple for every point the surface already has.');
  if (a.positions.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return fail('positions must all be finite numbers.');
  const { points, height } = boundsOf(a.positions);
  return {
    doc: replace(doc, b.id, { mesh: { ...b.mesh, positions: a.positions }, points, basePoints: points, extrusionHeight: height }),
    result: { id: b.id },
  };
}

// ---- Surfaces ------------------------------------------------------------------------------------

export interface SurfaceArgs {
  ids?: string[];
  id?: string;
  /** Start from a preset: it clears the shape's own numbers. */
  preset?: MaterialType;
  color?: string;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  transmission?: number;
  ior?: number;
  thickness?: number;
  clearcoat?: number;
  sheen?: number;
  sheenColor?: string;
  glow?: number;
  glowColor?: string | null;
  /** Clear, tinted, smoked, frosted, milky or solid: sets opacity, roughness and how it scatters; numbers given beside it win. */
  clarity?: Clarity;
  subsurface?: number;
  /** A pattern drawn on it ("none" takes it off); its fields are kept from the last one when not given. */
  pattern?: PatternKind | { kind?: PatternKind; color2?: string; scale?: number; bump?: number; angle?: number };
  /** A picture laid on it: a data URL (the host reads a file into one), or null to take it off. */
  image?: string | null;
  imageScale?: number;
  /** A grey relief picture (light stands out), or null; its repeat in mm (default: the colour picture's) and how far it stands out. */
  reliefImage?: string | null;
  reliefScale?: number;
  reliefStrength?: number;
  /** A grey roughness picture (light is rough), or null; its repeat in mm (default: the colour picture's). */
  roughnessImage?: string | null;
  roughnessScale?: number;
  /** Put every number back to the preset's. */
  reset?: boolean;
}

/** What a surface has besides its finish's numbers (its pattern and pictures), copied onto a surface starting afresh. */
function keepTexture(from: Surface | undefined, to: Surface): void {
  if (from?.pattern) to.pattern = from.pattern;
  for (const k of PICTURE_SLOTS) if (from?.[k]) to[k] = from[k];
}

const idsOf = (a: { ids?: unknown; id?: unknown }): string[] => {
  const list = Array.isArray(a.ids) ? a.ids : a.id !== undefined ? [a.id] : [];
  if (!list.length) return fail('Give the shape (id) or shapes (ids).');
  return list.map((x) => String(x));
};

const inRange = (v: unknown, name: string, [lo, hi]: readonly [number, number]) => {
  const n = num(v, name);
  if (n < lo || n > hi) return fail(`${name} must be between ${lo} and ${hi}, got ${n}.`);
  return Math.round(n * 1000) / 1000;
};

/** Changes what shapes are made of: a preset to start from, then any of its numbers, a pattern, or a picture. */
export function setSurface(doc: Doc, a: SurfaceArgs): OpResult<{ ids: string[]; surface: ResolvedSurface }> {
  const list = idsOf(a);
  const bodies = list.map((id) => editable(doc, id));
  let next = doc;
  for (const b of bodies) {
    const patch: Partial<Body3D> = {};
    let surface: Surface = a.preset !== undefined || a.reset ? {} : { ...(b.surface ?? {}) };
    if (a.preset !== undefined) {
      patch.materialType = materialOf(a.preset, b.materialType);
      // A preset is a place to start: its pattern and pictures are not numbers of the finish, so they stay.
      keepTexture(b.surface, surface);
      // Chosen, and not only never changed: said in numbers, so that its material does not decide (utils/made.ts wearMatter).
      if (patch.materialType === 'matte' && b.physical?.madeOf) Object.assign(surface, { roughness: presetOf(patch as Body3D).roughness, metalness: presetOf(patch as Body3D).metalness });
    } else if (a.reset) {
      keepTexture(b.surface, surface);
    }
    if (a.color !== undefined) patch.color = colorOf(a.color, b.color);
    if (a.clarity !== undefined) {
      if (!CLARITY_KINDS.includes(a.clarity)) return fail(`clarity must be one of ${CLARITY_KINDS.join(', ')}.`);
      const c = CLARITIES[a.clarity];
      const was = surface.clarity;
      Object.assign(surface, { clarity: a.clarity, opacity: c.opacity, roughness: c.roughness, transmission: 0, metalness: 0 });
      // Smoked glass is dark: a pale shape gets the usual grey, one with a colour of its own keeps it.
      if (a.clarity === 'smoked' && a.color === undefined && parseInt(b.color.slice(1, 3), 16) + parseInt(b.color.slice(3, 5), 16) + parseInt(b.color.slice(5, 7), 16) > 480) patch.color = '#3d4248';
      if (a.clarity === 'solid') { delete surface.clarity; if (was) delete surface.roughness; }
    }
    for (const k of SURFACE_NUMBERS) {
      const v = (a as Record<string, unknown>)[k];
      if (v !== undefined) surface[k] = inRange(v, k, SURFACE_RANGES[k]);
    }
    if (a.glowColor === null) delete surface.glowColor;
    else if (a.glowColor !== undefined) surface.glowColor = colorOf(a.glowColor, surface.glowColor ?? '#ffffff');
    if (a.sheenColor !== undefined) surface.sheenColor = colorOf(a.sheenColor, surface.sheenColor ?? '#ffffff');
    if (a.pattern !== undefined) {
      const given = typeof a.pattern === 'string' ? { kind: a.pattern } : a.pattern ?? {};
      const kind = (given.kind ?? surface.pattern?.kind ?? 'wood') as PatternKind;
      if (!PATTERN_KINDS.includes(kind)) return fail(`pattern must be one of ${PATTERN_KINDS.join(', ')}.`);
      if (kind === 'none') delete surface.pattern;
      else {
        const was = surface.pattern ?? { kind, ...DEFAULT_PATTERN };
        const scale = given.scale !== undefined ? inRange(given.scale, 'pattern.scale', [2, 2000]) : was.scale;
        const bump = given.bump !== undefined ? inRange(given.bump, 'pattern.bump', [0, 1]) : was.bump;
        const angle = given.angle !== undefined ? ((num(given.angle, 'pattern.angle') % 360) + 360) % 360 : was.angle ?? 0;
        surface.pattern = { kind, color2: colorOf(given.color2, was.color2), scale, bump, angle };
      }
    }
    const slots: Array<[PictureSlot, unknown, unknown, string]> = [
      ['image', a.image, a.imageScale, 'imageScale'],
      ['reliefImage', a.reliefImage, a.reliefScale, 'reliefScale'],
      ['roughnessImage', a.roughnessImage, a.roughnessScale, 'roughnessScale'],
    ];
    for (const [slot, given, scale, scaleName] of slots) {
      if (given === null) delete surface[slot];
      else if (given !== undefined) {
        if (typeof given !== 'string') return fail(`${slot} must be the picture (the host reads a file into it), or null to take it off.`);
        const pic = imageBytes(given);
        if (!pic) return fail(`The ${slot} must be a PNG or a JPEG.`);
        if (pic.bytes.length > MAX_IMAGE_BYTES) return fail(`The ${slot} is ${Math.round(pic.bytes.length / 1024)} KB; the most a surface keeps is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`, 'Make it smaller first (2048 pixels across is plenty).');
        surface[slot] = { data: given, ...(scale !== undefined ? { scale: inRange(scale, scaleName, [2, 5000]) } : {}), ...(slot === 'reliefImage' ? { strength: surface.reliefImage?.strength ?? 0.5 } : {}) };
      } else if (scale !== undefined) {
        const held = surface[slot];
        if (!held) return fail(`"${b.id}" has no ${slot} to size.`, `Give ${slot} first.`);
        surface[slot] = { ...held, scale: inRange(scale, scaleName, [2, 5000]) };
      }
    }
    if (a.reliefStrength !== undefined) {
      if (!surface.reliefImage) return fail(`"${b.id}" has no relief picture.`, 'Give reliefImage first.');
      surface.reliefImage = { ...surface.reliefImage, strength: inRange(a.reliefStrength, 'reliefStrength', [0, 1]) };
    }
    patch.surface = Object.keys(surface).length ? surface : undefined;
    next = replace(next, b.id, patch);
  }
  const first = next.bodies.find((b) => b.id === bodies[0].id)!;
  // The pictures are said, not sent back: a few MB each.
  const said = Object.fromEntries(PICTURE_SLOTS.filter((k) => first.surface?.[k]).map((k) => [k, { data: '(picture)', scale: first.surface![k]!.scale, ...(first.surface![k]!.strength !== undefined ? { strength: first.surface![k]!.strength } : {}) }]));
  return { doc: next, result: { ids: list, surface: { ...finishOf(first), ...said } } };
}

// ---- Hair ----------------------------------------------------------------------------------------

export type HairArgs = { ids?: string[]; id?: string; remove?: boolean } & Partial<Omit<Hair, 'strokes'>> & { clearGrooming?: boolean };

/** Grows hair or fur on shapes, or changes it (only what is given), or takes it off. The grooming the person did stays. */
export function setHair(doc: Doc, a: HairArgs): OpResult<{ ids: string[]; hair?: Hair }> {
  const list = idsOf(a);
  const bodies = list.map((id) => editable(doc, id));
  let next = doc;
  for (const b of bodies) {
    if (a.remove) {
      next = replace(next, b.id, { hair: undefined });
      continue;
    }
    if (b.frame) return fail(`"${b.id}" stands on a wall; hair grows on shapes that stand upright.`);
    const style = a.style ?? b.hair?.style ?? 'strands';
    if (style !== 'strands' && style !== 'fur') return fail('style must be "strands" or "fur".');
    // Changing to fur from nothing (or from hair) starts from a coat's numbers; anything given still wins.
    const base: Hair = b.hair && b.hair.style === style ? b.hair : { ...DEFAULT_HAIR, ...(style === 'fur' ? FUR_START : {}), seed: b.hair?.seed ?? DEFAULT_HAIR.seed, ...(b.hair?.strokes ? { strokes: b.hair.strokes } : {}) };
    const hair: Hair = { ...base, style };
    for (const k of HAIR_NUMBERS) {
      const v = (a as Record<string, unknown>)[k];
      if (v !== undefined) hair[k] = inRange(v, k, HAIR_RANGES[k]);
    }
    if (a.rootColor !== undefined) hair.rootColor = colorOf(a.rootColor, hair.rootColor);
    if (a.tipColor !== undefined) hair.tipColor = colorOf(a.tipColor, hair.tipColor);
    if (a.seed !== undefined) hair.seed = Math.round(num(a.seed, 'seed'));
    if (a.clearGrooming) delete hair.strokes;
    next = replace(next, b.id, { hair: settleHair(hair) });
  }
  const first = next.bodies.find((b) => b.id === bodies[0].id)!;
  return { doc: next, result: { ids: list, ...(first.hair ? { hair: { ...first.hair, ...(first.hair.strokes ? { strokes: [] as GroomStroke[] } : {}) } } : {}) } };
}

export interface GroomArgs {
  id: string;
  stroke: GroomStroke;
  /** Also make the stroke on the other side of the shape: across its middle left to right (x) or front to back (y). */
  mirror?: 'x' | 'y';
}

/** The person's grooming stroke on a shape's hair: kept with the hair, so it is grown again the same way. */
export function groomHair(doc: Doc, a: GroomArgs): OpResult<{ id: string; strokes: number }> {
  const b = editable(doc, a.id);
  if (!b.hair) return fail(`"${b.id}" has no hair to groom.`);
  const s = a.stroke;
  if (!s || !['comb', 'cut', 'lengthen', 'puff'].includes(s.tool)) return fail('stroke.tool must be comb, cut, lengthen or puff.');
  if (!Array.isArray(s.path) || s.path.length < 3 || s.path.length % 3 || s.path.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return fail('stroke.path must be [x, y, height] triples of numbers.');
  const stroke: GroomStroke = { tool: s.tool, path: s.path.slice(0, 600).map((n) => Math.round(n * 100) / 100), radius: inRange(s.radius, 'stroke.radius', [0.5, 500]), strength: inRange(s.strength, 'stroke.strength', [0, 1]) };
  if (a.mirror !== undefined && a.mirror !== 'x' && a.mirror !== 'y') return fail('mirror must be "x" or "y".');
  const xs = b.points.map((p) => p.x);
  const ys = b.points.map((p) => p.y);
  const made = a.mirror ? [stroke, mirrorStroke(stroke, a.mirror, { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) })] : [stroke];
  const strokes = [...(b.hair.strokes ?? []), ...made].slice(-MAX_STROKES);
  return { doc: replace(doc, b.id, { hair: { ...b.hair, strokes } }), result: { id: b.id, strokes: strokes.length } };
}

// ---- The scene's light ---------------------------------------------------------------------------

export const ENVIRONMENTS: SceneLook['environment'][] = ['studio', 'daylight', 'sunset', 'night'];
export const DEFAULT_LOOK: SceneLook = { environment: 'studio', exposure: 1 };

/** The surroundings the scene is lit by and reflects, and how bright it is. Saved with the model; exported files do not carry it. */
export function setLook(doc: Doc, a: Partial<SceneLook>): OpResult<SceneLook> {
  const was = doc.look ?? DEFAULT_LOOK;
  if (a.environment !== undefined && !ENVIRONMENTS.includes(a.environment)) return fail(`environment must be one of ${ENVIRONMENTS.join(', ')}.`);
  const look: SceneLook = {
    environment: a.environment ?? was.environment,
    exposure: a.exposure !== undefined ? inRange(a.exposure, 'exposure', [0.3, 2]) : was.exposure,
  };
  return { doc: { ...doc, look }, result: look };
}
