/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { fine } from '../utils/fine';
import type { Body3D, DesignPart, DesignState, Joint, NamedFrame, Point2D } from '../types';
import { Doc, IdGen, counterIds, emptyDoc, savedDoc, settle } from '../core/doc';
import { AgentError } from '../core/errors';
import { runDocTool } from '../core/tools';
import { setFrame, setJoint, setPhysics } from '../core/physicsOps';
import { solidOf } from '../physics/solid';
import { wearMatter } from '../utils/made';
import { matterById, matterNamed } from '../physics/matter';
import type { CircuitPartArgs } from '../core/circuitOps';
import { MADE, electronicsOf } from './electronics';
import { DesignError, faults, said } from './fault';
import { makeShapes } from './makers';
import { DEG, FormulaError, MM, Quantity, Scope, amount, evaluate, unitOf } from './quantity';

/**
 * A design written as text files, and the model it makes. The files are the source: `design.json` (title, params, which
 * parts, the assembly, tabs and tests), one file per part (`parts/frame.json`: material, colour, how it is made, params, its
 * shapes and the features that change them, named frames, checks) and the assembly (`main.asm.json`: which parts are used
 * where, named frames and the joints). Compiling makes an ordinary model with the engine's own tools, so everything a person
 * can do to it in the window still works; the files are kept with the model, and the model can be written back out as files.
 */

export const FORMAT = 'autora-3d/1';

/** A design's files: path in the project, and the text of the file. */
export type Files = Record<string, string>;

export interface ParamSpec { value: number | string; min?: number | string; max?: number | string; unit?: string; label?: string }

export interface DesignFile {
  format?: string;
  title?: string;
  units?: 'metric' | 'imperial' | 'engineering' | 'everyday';
  params?: Record<string, ParamSpec | number | string>;
  parts?: { name: string; file: string }[];
  assembly?: string;
  tabs?: string[];
  tests?: string[];
  risks?: string[];
  notes?: string[];
  couldInjure?: boolean;
  /** What a model kept that is not parts: its light, its library, live repeats and a skeleton (written back out as they are). */
  keep?: Partial<Pick<Doc, 'look' | 'way' | 'library' | 'repeats' | 'rig'>>;
}

type V3 = [number, number, number];
type Num = number | string;

export interface FrameSpec { origin: [Num, Num, Num]; z?: [number, number, number]; x?: [number, number, number]; on?: string }

export interface PartFile {
  part?: string;
  material?: string;
  color?: string;
  madeBy?: string[];
  params?: Record<string, ParamSpec | number | string>;
  /** Stock shapes (shape_add), outlines (`draw`: shape_draw) or a model's own shapes as they are (`body`). */
  shapes?: Record<string, unknown>[];
  /** A model's own shapes as they are, and the groups inside the part (written by design_get). */
  bodies?: Body3D[];
  groups?: Doc['groups'];
  /** Tools run in order on the part's shapes ("@name" is the shape of that name): shape_cut, edge_bevel, face_push… */
  features?: { tool: string; args?: Record<string, unknown> }[];
  frames?: Record<string, FrameSpec>;
  checks?: string[];
  mass?: Num;
  com?: [Num, Num, Num];
  /** Bolted to the world. */
  fixed?: boolean;
  /** It bends when it is tried: a flat sheet as cloth, something long and thin as a rope. */
  soft?: boolean;
  /** How it grips and bounces, over its material's: oiled metal grips at about 0.05. */
  friction?: number;
  bounce?: number;
  /** The air in the part's tyre (its shape named tyre or tire): "80 psi". */
  pressure?: number | string;
  qty?: number;
  bought?: boolean;
  designation?: string;
}

export interface UseSpec { name: string; part: string; at?: [Num, Num, Num]; turn?: Num }

export interface JointSpec {
  name: string;
  kind: 'revolute' | 'hinge' | 'slider' | 'ball' | 'fixed' | 'free';
  /** What holds it ("frame.steer", "ground") and what moves ("fork.steer"). */
  a: string;
  b: string;
  /** A point and an axis given outright, when no frame says them. */
  point?: [Num, Num, Num];
  axis?: [number, number, number];
  /** From and to, in what the joint reads (null: no stop that way); a ball joint's is how far it leans. */
  limit?: [Num | null, Num | null] | Num;
  at?: Num;
  rest?: Num;
  sameWay?: boolean;
  free?: boolean;
  follows?: string;
  ratio?: Num;
  close?: boolean;
  /** Moves the moving part so its frame sits on the holder's (with `offset`, in the holder frame's axes). */
  mate?: boolean;
  offset?: [Num, Num, Num];
  motor?: { speed: Num; strength: Num };
  spring?: Num;
  resist?: Num;
  /** What it runs on, and its pin or shaft across. */
  bearing?: { kind: string; across?: Num };
}

export interface AssemblyFile {
  assembly?: string;
  use?: UseSpec[];
  frames?: Record<string, FrameSpec>;
  joints?: JointSpec[];
  /** Its electric circuit: shape is a part's name, joint a joint's. */
  circuit?: CircuitPartArgs[];
}

export { DesignError };

const where = (file: string, what: string) => `${file}: ${what}`;

export function readJson<T>(files: Files, path: string): T {
  const text = files[path];
  if (text === undefined) throw new DesignError(`There is no file ${said(path)}.`, `Files: ${Object.keys(files).sort().join(', ') || 'none'}`);
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new DesignError(where(path, `not valid JSON (${e instanceof Error ? e.message : String(e)}).`));
  }
}

/** A short, stable mark of anything (FNV-1a over its JSON). */
export function markOf(value: unknown): string {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

export const partMark = (doc: Doc, ids: string[]) => markOf(ids.map((id) => doc.bodies.find((b) => b.id === id) ?? null).map((b) => (b ? { ...b, createdAt: undefined } : null)));
export const builtMark = (doc: Doc) => markOf({ b: doc.bodies.filter((b) => !b.repeatOf).map((b) => ({ ...b, createdAt: undefined })), j: (doc.joints ?? []).map(({ ref: _r, ...j }) => j), c: doc.circuit?.length ? doc.circuit : undefined });

// ------------------------------------------------------------------------------------------------- params --

export interface Params {
  /** Every param by its full name: "wheelbase" for the design's, "frame.wall" for a part's. */
  values: Map<string, Quantity>;
  specs: Map<string, { min?: number; max?: number; unit?: string; label?: string; file: string }>;
}

function paramQuantity(raw: ParamSpec | number | string, name: string, file: string, scope: Scope): { q: Quantity; spec: { min?: number; max?: number; unit?: string; label?: string } } {
  const spec: ParamSpec = typeof raw === 'object' && raw !== null ? raw : { value: raw as number | string };
  const u = typeof spec.unit === 'string' && spec.unit ? unitOf(spec.unit) : null;
  if (spec.unit && !u) throw new DesignError(where(file, `param ${name}: ${said(spec.unit)} is not a unit.`));
  const one = (v: Num, what: string) => {
    try {
      return evaluate(v, scope, u ?? undefined);
    } catch (e) {
      throw new DesignError(where(file, `param ${name} ${what}: ${e instanceof Error ? e.message : String(e)}`));
    }
  };
  const q = one(spec.value, 'value');
  const lo = spec.min !== undefined ? one(spec.min, 'min') : null;
  const hi = spec.max !== undefined ? one(spec.max, 'max') : null;
  const k = u?.value ?? 1;
  return { q, spec: { ...(lo ? { min: lo.value / k } : {}), ...(hi ? { max: hi.value / k } : {}), ...(spec.unit ? { unit: spec.unit } : {}), ...(spec.label ? { label: spec.label } : {}) } };
}

/** A param in its own unit (mm when it is a length and nobody said). */
export function inOwnUnit(q: Quantity, unit?: string): number {
  const u = unit ? unitOf(unit) : q.dims[0] === 1 && q.dims[1] === 0 && q.dims[2] === 0 ? MM : null;
  return u ? q.value / u.value : q.value;
}

// ------------------------------------------------------------------------------------------------ compile --

export interface CompileOptions {
  /** Params set from outside (a slider): by full name, a number in the param's own unit or a quantity in words. */
  set?: Record<string, number | string>;
}

export interface Compiled {
  doc: Doc;
  design: DesignFile;
  assembly: AssemblyFile;
  params: Params;
  /** Parts as files say them. */
  partFiles: Map<string, PartFile>;
  notes: string[];
  /** Parts the assembly uses that nobody has drawn yet. */
  blank: string[];
}

/** The scope a formula in a part sees: its own params, then the design's, then any part's by "part.param". */
export function scopeFor(params: Params, part?: string): Scope {
  return (name) => (part ? params.values.get(`${part}.${name}`) : undefined) ?? params.values.get(name);
}

const LENGTHS = new Set(['x', 'y', 'z', 'width', 'depth', 'height', 'elevation', 'length', 'radius', 'cornerRadius', 'size', 'along', 'up', 'thickness', 'distance', 'amount', 'by']);
const ANGLES = new Set(['degrees', 'turn', 'angle']);

/** A shape's or a feature's arguments with every formula worked out: lengths in mm, angles in degrees. */
function worked(value: unknown, scope: Scope, file: string, key = '', names?: Map<string, string>): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('@') && names) return names.get(value.slice(1)) ?? (() => { throw new DesignError(where(file, `no shape called "${value.slice(1)}" in this part.`), `Shapes: ${[...names.keys()].join(', ')}`); })();
    const unit = LENGTHS.has(key) ? 'mm' : ANGLES.has(key) ? 'deg' : null;
    if (!unit) return value;
    try {
      return amount(value, unit, key, scope);
    } catch (e) {
      throw new DesignError(where(file, `${key}: ${e instanceof Error ? e.message : String(e)}`));
    }
  }
  if (Array.isArray(value)) return value.map((v) => worked(v, scope, file, key === 'points' || key === 'bends' ? 'x' : key, names));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, worked(v, scope, file, LENGTHS.has(k) || ANGLES.has(k) ? k : k === 'points' || k === 'center' || k === 'from' || k === 'to' || k === 'about' || k === 'at' || k === 'origin' ? 'x' : k, names)]));
  return value;
}

const vec = (v: unknown, file: string, what: string, scope: Scope): V3 => {
  if (!Array.isArray(v) || v.length !== 3) throw new DesignError(where(file, `${what} must be [x, y, z].`));
  return v.map((n, k) => {
    try {
      return amount(n, 'mm', `${what}[${k}]`, scope);
    } catch (e) {
      throw new DesignError(where(file, e instanceof Error ? e.message : String(e)));
    }
  }) as V3;
};
const unitVec = (v: unknown, file: string, what: string): V3 => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) throw new DesignError(where(file, `${what} must be a direction [x, y, z].`));
  const len = Math.hypot(...(v as number[]));
  if (len < 1e-9) throw new DesignError(where(file, `${what} must not be [0, 0, 0].`));
  return (v as number[]).map((n) => n / len) as V3;
};

/** Which matter (for weight, grip and strength) a design's material name is, and whether its breaking strength is known. */
export function matterFor(material: string | undefined): { id: string; known: boolean } {
  if (typeof material !== 'string' || !material.trim()) return { id: 'plastic', known: true };
  // How much cloth and leather stand depends on the weave and the hide: no strength of theirs is vouched for.
  if (/leather|cloth|fabric|textile/i.test(material)) return { id: /leather/i.test(material) ? 'leather' : 'fabric', known: false };
  const hit = matterNamed(material);
  return hit ? { id: hit.id, known: true } : { id: 'plastic', known: false };
}

interface Built { doc: Doc; ids: IdGen }

/** Runs one of the engine's own tools while compiling; a refusal says which file asked for it. */
function tool(b: Built, file: string, name: string, args: unknown): unknown {
  try {
    const out = runDocTool({ doc: b.doc, ids: b.ids }, name, args);
    b.doc = settle(out.doc);
    return out.result;
  } catch (e) {
    if (e instanceof AgentError) throw new DesignError(where(file, `${name}: ${e.message}`), e.hint);
    throw e;
  }
}

/** Lays a stock shape on its side so its height runs along x or y; `z` is then the height of its middle. */
function layDown(body: Body3D, axis: 'x' | 'y', centre: V3): Body3D {
  const angle = axis === 'x' ? 0 : Math.PI / 2;
  const n = [Math.cos(angle), Math.sin(angle)];
  const L = body.extrusionHeight;
  const up = (p: Point2D): Point2D => ({ x: p.x, y: p.y + centre[2] });
  return {
    ...body,
    points: body.points.map(up),
    ...(body.basePoints ? { basePoints: body.basePoints.map(up) } : {}),
    ...(body.holes ? { holes: body.holes.map((h) => h.map(up)) } : {}),
    elevation: 0,
    frame: { x: Math.round((centre[0] - (n[0] * L) / 2) * 1000) / 1000, y: Math.round((centre[1] - (n[1] * L) / 2) * 1000) / 1000, h: 0, angle },
  };
}

const ALLOWED_FEATURES = new Set(['shape_cut', 'shape_set', 'shape_move', 'shape_turn', 'shape_resize', 'face_set', 'face_push', 'edge_bevel', 'shapes_join', 'shapes_subtract', 'shape_duplicate', 'surface_set', 'shape_delete', 'repeat_set', 'sculpt_blend', 'sculpt_loft', 'sculpt_smooth', 'mesh_build']);

/** What a joint reads like, for whoever wrote one wrong. */
export const JOINT_READS = 'A joint reads { "name": "rotor", "kind": "revolute", "a": "shaft", "b": "rotor", "point": [15, 0, 0], "axis": [0, 0, 1], "follows": "shaft", "ratio": -0.667 }: a holds, b moves, follows is another joint\'s name.';

const onGround = (s: string) => s === 'ground' || s === 'world' || s.startsWith('ground.') || s.startsWith('world.');

/** What is wrong with the joints as written, before anything is made: found with the parts' own faults, so all of it is told at once. */
function jointFaults(joints: JointSpec[] | undefined, parts: Set<string>, file: string): DesignError[] {
  if (joints === undefined) return [];
  if (!Array.isArray(joints)) return [new DesignError(where(file, 'joints must be a list.'), JOINT_READS)];
  const out: DesignError[] = [];
  const say = (text: string, hint = JOINT_READS) => out.push(new DesignError(where(file, text), hint));
  const names = new Set<string>();
  for (const j of joints) {
    if (!j || typeof j.name !== 'string' || !j.name.trim()) { say(`each joint needs a name${j ? `, not ${said(j.name)}` : ''}.`); continue; }
    if (names.has(j.name)) say(`two joints are called "${j.name}".`);
    names.add(j.name);
    if (!['revolute', 'hinge', 'slider', 'ball', 'fixed', 'free'].includes(j.kind)) say(`joint ${j.name}: kind must be revolute, slider, ball, fixed or free, not ${said(j.kind)}.`);
    for (const end of ['a', 'b'] as const) {
      const ref = j[end] as unknown;
      if (typeof ref !== 'string' || !ref) say(`joint ${j.name}: ${end} is ${said(ref)}. a (what holds) and b (what moves) name a part ("frame") or a part's frame ("frame.steer"), or "ground".`, `Parts: ${[...parts].join(', ')}`);
      else if (!onGround(ref) && !parts.has(ref.split('.')[0])) say(`joint ${j.name}: ${said(ref.split('.')[0])} is not a part.`, `Parts: ${[...parts].join(', ')}`);
    }
  }
  return out;
}

/** Compiles a design's files into a model. Throws a DesignError naming the file and what is wrong. */
export function compile(files: Files, options: CompileOptions = {}): Compiled {
  // The same files give the same model: a check, a scene and a test that follow each other do not build it again each time.
  const key = JSON.stringify([files, options.set ?? {}]);
  const made = lately.find((l) => l.key === key)?.made ?? build(files, options);
  lately = [{ key, made }, ...lately.filter((l) => l.key !== key)].slice(0, 3);
  return { ...made, notes: [...made.notes] };
}
let lately: { key: string; made: Compiled }[] = [];

function build(files: Files, options: CompileOptions): Compiled {
  const notes: string[] = [];
  const designPath = files['design.json'] !== undefined ? 'design.json' : null;
  const design: DesignFile = designPath ? readJson<DesignFile>(files, designPath) : {};
  if (design.format && design.format !== FORMAT) throw new DesignError(where('design.json', `format must be "${FORMAT}", not ${said(design.format)}.`));
  const asmPath = design.assembly ?? (files['main.asm.json'] !== undefined ? 'main.asm.json' : null);
  const assembly: AssemblyFile = asmPath ? readJson<AssemblyFile>(files, asmPath) : {};
  const asmFile = asmPath ?? 'design.json';
  if (!designPath && !asmPath) throw new DesignError('A design needs design.json (or main.asm.json).', 'Write design.json: { "format": "autora-3d/1", "title": …, "parts": [{ "name", "file" }], "assembly": "main.asm.json" }.');

  // 1. Which parts, and their files.
  const uses: UseSpec[] = assembly.use ?? (design.parts ?? []).map((p) => ({ name: p.name, part: p.file }));
  if (!uses.length) throw new DesignError(where(asmFile, 'no parts: say them in "use" (or design.json "parts").'));
  const seen = new Set<string>();
  for (const u of uses) {
    if (!u || typeof u.name !== 'string' || !u.name.trim() || typeof u.part !== 'string') throw new DesignError(where(asmFile, 'each part used needs a name and a part file.'));
    if (!/^[A-Za-z_][\w-]*$/.test(u.name)) throw new DesignError(where(asmFile, `"${u.name}" cannot be a part's name: use letters, digits and _.`));
    if (seen.has(u.name)) throw new DesignError(where(asmFile, `two parts are called "${u.name}".`));
    seen.add(u.name);
  }
  const wrong = faults();
  const partFiles = new Map<string, PartFile>();
  for (const u of uses) wrong.try(() => partFiles.set(u.name, readJson<PartFile>(files, u.part)));
  wrong.out();
  // A part used but not drawn yet is left out for now: a big machine is written a system at a time.
  const blank = new Set(uses.map((u) => u.name).filter((n) => { const f = partFiles.get(n)!; return !f.bodies?.length && Array.isArray(f.shapes) && !f.shapes.length; }));

  // 2. Params: the design's, then each part's (a part's may use the design's), then what is set from outside.
  const params: Params = { values: new Map(), specs: new Map() };
  const outside = options.set ?? {};
  const setFromOutside = (full: string, q: Quantity, unit?: string): Quantity => {
    if (!(full in outside)) return q;
    const v = outside[full];
    const u = unit ? unitOf(unit) ?? undefined : q.dims[0] === 1 && q.dims[1] === 0 && q.dims[2] === 0 ? MM : undefined;
    return evaluate(v, () => undefined, u);
  };
  const addParams = (raw: Record<string, ParamSpec | number | string> | undefined, prefix: string, file: string) => {
    for (const [name, spec] of Object.entries(raw ?? {})) {
      const full = prefix ? `${prefix}.${name}` : name;
      const { q, spec: s } = paramQuantity(spec, full, file, scopeFor(params, prefix || undefined));
      const v = setFromOutside(full, q, s.unit);
      const own = inOwnUnit(v, s.unit);
      if ((s.min !== undefined && own < s.min - 1e-9) || (s.max !== undefined && own > s.max + 1e-9)) throw new DesignError(where(file, `param ${full} is ${own}, outside ${s.min ?? '…'} to ${s.max ?? '…'}.`));
      params.values.set(full, v);
      params.specs.set(full, { ...s, file });
    }
  };
  addParams(design.params, '', 'design.json');
  for (const u of uses) addParams(partFiles.get(u.name)!.params, u.name, u.part);
  for (const key of Object.keys(outside)) if (!params.values.has(key)) throw new DesignError(`There is no param "${key}" to set.`, `Params: ${[...params.values.keys()].join(', ') || 'none'}`);

  // 3. The parts' shapes, made with the engine's own tools.
  const keep = design.keep ?? {};
  // Shapes written out whole keep their ids, so no new shape may be given one of those.
  const whole = [...partFiles.values()];
  const spoken: Doc = { ...emptyDoc(), bodies: whole.flatMap((f) => (Array.isArray(f.bodies) ? f.bodies : [])), groups: whole.flatMap((f) => (Array.isArray(f.groups) ? f.groups : [])) };
  const b: Built = { doc: { ...emptyDoc(), ...(keep.look ? { look: keep.look } : {}), ...(keep.way ? { way: keep.way } : {}), ...(keep.library ? { library: keep.library } : {}), ...(keep.repeats ? { repeats: keep.repeats } : {}), ...(keep.rig ? { rig: keep.rig } : {}) }, ids: counterIds(spoken) };
  const parts: DesignPart[] = [];
  const frameSpecs: { name: string; part: string | null; spec: FrameSpec; file: string; place?: { at: V3; turn: number } }[] = [];
  const placeOf = new Map<string, { at: V3; turn: number }>();
  for (const f of jointFaults(assembly.joints, seen, asmFile)) wrong.found.push(f);
  for (const u of uses) if (!blank.has(u.name)) wrong.try(() => {
    const pf = partFiles.get(u.name)!;
    const file = u.part;
    const scope = scopeFor(params, u.name);
    const before = new Set(b.doc.bodies.map((x) => x.id));
    const names = new Map<string, string>();
    if (pf.shapes !== undefined && !Array.isArray(pf.shapes)) throw new DesignError(where(file, 'shapes must be a list.'));
    // A model's own shapes, as design_get wrote them out.
    if (Array.isArray(pf.bodies) && pf.bodies.length) {
      const fresh = new Map<string, string>();
      const taken = new Set(b.doc.bodies.map((x) => x.id));
      const idFor = (id: string) => fresh.get(id) ?? (fresh.set(id, taken.has(id) ? b.ids('body') : id), fresh.get(id)!);
      const groups = (pf.groups ?? []).map((g) => ({ ...g, id: b.doc.groups.some((x) => x.id === g.id) ? b.ids('group') : g.id }));
      const gid = new Map((pf.groups ?? []).map((g, i) => [g.id, groups[i].id]));
      const raw = pf.bodies.filter((x) => !x.repeatOf && !x.instanceOf).map((x) => ({ ...wearMatter(x), id: idFor(x.id), groupId: x.groupId ? gid.get(x.groupId) : undefined }));
      for (const x of raw) taken.add(x.id);
      b.doc = settle({ ...b.doc, bodies: [...b.doc.bodies, ...raw], groups: [...b.doc.groups, ...groups.map((g) => ({ ...g, parentId: g.parentId ? gid.get(g.parentId) : undefined, bodyIds: g.bodyIds.map(idFor) }))] });
      for (const x of raw) names.set(x.name, x.id);
    }
    (pf.shapes ?? []).forEach((raw, i) => {
      const what = `${file} shape ${i + 1}`;
      if (!raw || typeof raw !== 'object') throw new DesignError(`${what}: must be an object.`);
      const s = raw as Record<string, unknown>;
      const local = typeof s.name === 'string' ? s.name : `${u.name}_${i + 1}`;
      let id: string;
      if (s.make !== undefined) {
        const color = s.color ?? pf.color;
        for (const m of makeShapes(s, local, what, scope)) {
          if (names.has(m.name)) throw new DesignError(`${what}: two shapes in ${u.name} are called "${m.name}".`);
          if ('flat' in m) {
            const plain = tool(b, what, 'shape_add', { kind: 'box', x: 0, y: 0, width: 1, depth: 1, height: 1, name: m.name, ...(color ? { color } : {}) }) as { id: string };
            id = plain.id;
            const { holes, ...flat } = m.flat;
            const { basePoints: _p, cornerRadii: _r, holes: _h, ...bare } = b.doc.bodies.find((x) => x.id === id)!;
            b.doc = settle({ ...b.doc, bodies: b.doc.bodies.map((x) => (x.id === id ? { ...bare, ...flat, ...(holes.length ? { holes } : {}) } : x)) });
          } else {
            id = (tool(b, what, 'mesh_build', { ...m.mesh, name: m.name, ...(color ? { color } : {}) }) as { id: string }).id;
            // A mesh is stood on the ground when it goes below it; here it stays where it was put.
            const low = m.mesh.vertices.reduce((z, q) => Math.min(z, q[2]), Infinity);
            if (low < 0) b.doc = settle({ ...b.doc, bodies: b.doc.bodies.map((x) => (x.id === id ? { ...x, elevation: fine(low) } : x)) });
          }
          names.set(m.name, id);
        }
        return;
      }
      if (s.body) {
        const body = { ...wearMatter(s.body as Body3D), id: b.ids('body'), name: local };
        b.doc = settle({ ...b.doc, bodies: [...b.doc.bodies, body] });
        id = body.id;
      } else if (s.draw) {
        const args = worked(s.draw, scope, what) as Record<string, unknown>;
        const r = tool(b, what, 'shape_draw', { ...args, name: local, ...(s.color ?? pf.color ? { color: s.color ?? pf.color } : {}), ...(s.material ? { material: s.material } : {}) }) as { id: string };
        id = r.id;
      } else {
        const { axis, turn, name: _n, z, center: _c, ...rest } = worked(s, scope, what) as Record<string, unknown>;
        if (typeof rest.kind !== 'string') throw new DesignError(`${what}: say its kind (box, cylinder, sphere, …), a machine shape to "make" (gear, cam, rod, tube, link, turned, spring, …), or draw an outline with "draw".`);
        const lying = axis === 'x' || axis === 'y' ? axis : null;
        if (axis !== undefined && axis !== 'z' && !lying) throw new DesignError(`${what}: axis must be "x", "y" or "z".`);
        const height = (rest.length ?? rest.height) as number | undefined;
        delete rest.length;
        const stands = Number(rest.elevation ?? z ?? 0);
        const args = { ...rest, x: lying ? 0 : rest.x ?? 0, y: lying ? 0 : rest.y ?? 0, ...(height !== undefined ? { height } : {}), elevation: lying ? 0 : Math.max(0, stands), name: local, ...(rest.color ?? pf.color ? { color: rest.color ?? pf.color } : {}) };
        const r = tool(b, what, 'shape_add', args) as { id: string };
        id = r.id;
        // Drawn by hand a shape stands on the ground; in a part's own numbers it may well lie below its 0.
        if (!lying && stands < 0) b.doc = settle({ ...b.doc, bodies: b.doc.bodies.map((x) => (x.id === id ? { ...x, elevation: stands } : x)) });
        if (lying) {
          const body = b.doc.bodies.find((x) => x.id === id)!;
          const centre: V3 = [Number(rest.x ?? 0), Number(rest.y ?? 0), Number(z ?? rest.elevation ?? 0)];
          b.doc = settle({ ...b.doc, bodies: b.doc.bodies.map((x) => (x.id === id ? layDown(body, lying, centre) : x)) });
        }
        if (typeof turn === 'number' && turn) tool(b, what, 'shape_turn', { ids: [id], degrees: turn });
      }
      if (names.has(local)) throw new DesignError(`${what}: two shapes in ${u.name} are called "${local}".`);
      names.set(local, id);
    });
    for (const [i, f] of (pf.features ?? []).entries()) {
      const what = `${file} feature ${i + 1}`;
      if (!f || typeof f.tool !== 'string') throw new DesignError(`${what}: say which tool.`);
      if (!ALLOWED_FEATURES.has(f.tool)) throw new DesignError(`${what}: ${f.tool} is not a feature.`, `Features: ${[...ALLOWED_FEATURES].join(', ')}`);
      const had = new Set(b.doc.bodies.map((x) => x.id));
      tool(b, what, f.tool, worked(f.args ?? {}, scope, what, '', names));
      // A feature may make a new shape (a join, a duplicate): it is the part's too.
      for (const x of b.doc.bodies) if (!had.has(x.id) && !before.has(x.id) && !x.repeatOf) names.set(x.name, x.id);
    }
    const shapes = b.doc.bodies.filter((x) => !before.has(x.id) && !x.repeatOf).map((x) => x.id);
    if (!shapes.length) throw new DesignError(where(file, `part ${u.name} has no shapes.`));
    // Joined or cut, a shape carries the colours of what it was made of; where the file gives none, those are only the ones it was handed.
    if (pf.features?.length && !pf.color && !(pf.shapes ?? []).some((x) => { const c = x as { color?: unknown; draw?: { color?: unknown } } | null; return c?.color ?? c?.draw?.color; })) b.doc = { ...b.doc, bodies: b.doc.bodies.map((x) => (x.mesh?.colors && shapes.includes(x.id) ? { ...x, mesh: { ...x.mesh, colors: undefined } } : x)) };

    // What it is made of, and how heavy when the file says.
    const matter = matterFor(pf.material);
    if (pf.material && !matter.known) notes.push(`${u.name}: "${pf.material}" has no known breaking strength here; it weighs and grips as ${matter.id}.`);
    // Shapes written out with figures of their own keep them; the rest are what the file says they are made of.
    const plain = shapes.filter((id) => !b.doc.bodies.find((x) => x.id === id)!.physical);
    if (plain.length) {
      const was = new Map(b.doc.bodies.map((x) => [x.id, x.color]));
      tool(b, file, 'physics_set', { ids: plain, madeOf: matter.id });
      // A colour the file gives stays (a colour on a metal is paint); with no material named, so does the one it was handed.
      const given = new Set([pf.color, ...(pf.shapes ?? []).flatMap((s) => { const x = s as { color?: string; draw?: { color?: string } } | null; return [x?.color, x?.draw?.color]; })].filter((c) => typeof c === 'string').map((c) => String(c).toLowerCase()));
      b.doc = { ...b.doc, bodies: b.doc.bodies.map((x) => { const own = was.get(x.id)!; return plain.includes(x.id) && x.color !== own && (!pf.material || given.has(own.toLowerCase())) ? { ...x, color: own } : x; }) };
    }
    if (pf.friction !== undefined || pf.bounce !== undefined) tool(b, file, 'physics_set', { ids: shapes, ...(pf.friction !== undefined ? { friction: pf.friction } : {}), ...(pf.bounce !== undefined ? { bounce: pf.bounce } : {}) });
    if (pf.pressure !== undefined) {
      const blown = shapes.filter((id) => /\bt[yi]re/i.test(b.doc.bodies.find((x) => x.id === id)!.name));
      if (!blown.length) throw new DesignError(`${file}: pressure is for a tyre, and no shape here has tyre in its name.`);
      tool(b, file, 'physics_set', { ids: blown, pressure: String(pf.pressure) });
    }
    if (pf.fixed) tool(b, file, 'physics_set', { ids: shapes, fixed: true });
    if (pf.soft) tool(b, file, 'physics_set', { ids: shapes, soft: true });
    if (pf.mass !== undefined) {
      const kg = amount(pf.mass, 'kg', `${file} mass`, scope);
      const volume = shapes.reduce((sum, id) => sum + (solidOf(b.doc.bodies.find((x) => x.id === id)!)?.volume ?? 0), 0);
      if (volume > 0 && kg > 0) {
        const r = setPhysics(b.doc, { ids: shapes, density: Math.max(1, Math.min(25000, (kg / volume) * 1e9)) });
        b.doc = settle(r.doc);
      }
    }
    if (pf.com) notes.push(`${u.name}: a centre of mass given by hand is not used yet; it is worked out from the shapes.`);

    // One part is one group (or one shape), named for the part.
    let group: string | undefined;
    if (shapes.length > 1) {
      const top = shapes.filter((id) => !b.doc.bodies.find((x) => x.id === id)!.groupId);
      const inner = [...new Set(shapes.map((id) => b.doc.bodies.find((x) => x.id === id)!.groupId).filter((g): g is string => !!g))];
      if (top.length || inner.length > 1) group = (tool(b, file, 'group_create', { ids: shapes, name: u.name }) as { group: string }).group;
      else {
        group = inner[0];
        tool(b, file, 'group_rename', { group, name: u.name });
      }
    } else b.doc = settle({ ...b.doc, bodies: b.doc.bodies.map((x) => (x.id === shapes[0] ? { ...x, name: u.name } : x)) });

    // Where it is used: turned about its own origin, then moved.
    const scopeAsm = scopeFor(params);
    const at = u.at ? vec(u.at, asmFile, `${u.name} at`, scopeAsm) : ([0, 0, 0] as V3);
    const turn = u.turn !== undefined ? amount(u.turn, 'deg', `${u.name} turn`, scopeAsm) : 0;
    if (turn) tool(b, asmFile, 'shape_turn', { ids: shapes, degrees: turn, about: { x: 0, y: 0 } });
    if (at.some((v) => v)) tool(b, asmFile, 'shape_move', { ids: shapes, by: { x: at[0], y: at[1], z: at[2] } });
    placeOf.set(u.name, { at, turn });
    for (const [name, spec] of Object.entries(pf.frames ?? {})) frameSpecs.push({ name: `${u.name}.${name}`, part: u.name, spec, file, place: { at, turn } });
    parts.push({
      name: u.name,
      file: u.part,
      shapes,
      ...(group ? { group } : {}),
      ...(pf.material ? { material: pf.material } : {}),
      ...(pf.madeBy ? { madeBy: pf.madeBy } : {}),
      ...(pf.color ? { color: pf.color } : {}),
      ...(pf.qty ? { qty: pf.qty } : {}),
      ...(pf.designation ? { designation: pf.designation } : {}),
      ...(pf.bought ? { bought: true } : {}),
      ...(pf.checks?.length ? { checks: pf.checks } : {}),
      ...(pf.params ? { params: Object.fromEntries(Object.keys(pf.params).map((k) => [k, inOwnUnit(params.values.get(`${u.name}.${k}`)!, params.specs.get(`${u.name}.${k}`)?.unit)])) } : {}),
      mark: '',
    });
  });
  wrong.out();

  // 4. Named frames: a part's own (in its numbers, so they go where it was used) and the assembly's.
  for (const [key, spec] of Object.entries(assembly.frames ?? {})) wrong.try(() => {
    const dot = key.indexOf('.');
    const on = spec.on ?? (dot > 0 && seen.has(key.slice(0, dot)) ? key.slice(0, dot) : null);
    if (on && !seen.has(on)) throw new DesignError(where(asmFile, `frame ${key} is on ${said(on)}, which is not a part.`));
    if (!on || !blank.has(on)) frameSpecs.push({ name: on && !key.startsWith(`${on}.`) ? `${on}.${key}` : key, part: on, spec, file: asmFile });
  });
  const partByName = new Map(parts.map((p) => [p.name, p]));
  const anchor = (part: string | null) => (part ? partByName.get(part)!.group ?? partByName.get(part)!.shapes[0] : null);
  for (const f of frameSpecs) wrong.try(() => {
    const scope = scopeFor(params, f.part ?? undefined);
    let origin = vec(f.spec.origin, f.file, `frame ${f.name} origin`, scope);
    let z = unitVec(f.spec.z ?? [0, 0, 1], f.file, `frame ${f.name} z`);
    let x = unitVec(f.spec.x ?? (Math.abs(z[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]), f.file, `frame ${f.name} x`);
    if (f.place) {
      const t = (f.place.turn * Math.PI) / 180;
      const spin = (v: V3): V3 => [v[0] * Math.cos(t) - v[1] * Math.sin(t), v[0] * Math.sin(t) + v[1] * Math.cos(t), v[2]];
      origin = spin(origin).map((v, k) => v + f.place!.at[k]) as V3;
      z = spin(z);
      x = spin(x);
    }
    tool(b, f.file, 'frame_set', { name: f.name, on: anchor(f.part), origin: { x: origin[0], y: origin[1], z: origin[2] }, z: { x: z[0], y: z[1], z: z[2] }, x: { x: x[0], y: x[1], z: x[2] } });
  });
  wrong.out();

  // 5. Joints. Fixed ones and mates first, since they move parts into place.
  const jointIds: Record<string, string> = {};
  const waits = new Set<string>();
  const specs = (assembly.joints ?? []).filter((j) => {
    const missing = [j.a, j.b].map((r) => r.split('.')[0]).filter((n) => blank.has(n));
    if (missing.length) waits.add(j.name);
    return !missing.length;
  });
  const end = (ref: string, joint: string): { part: string | null; frame: NamedFrame | null } => {
    if (typeof ref !== 'string' || !ref) throw new DesignError(where(asmFile, `joint ${joint}: a and b name a part ("frame") or a part's frame ("frame.steer"), or "ground".`));
    const frames = b.doc.frames ?? [];
    if (onGround(ref)) {
      const name = ref.includes('.') ? ref.slice(ref.indexOf('.') + 1) : null;
      return { part: null, frame: name ? frames.find((f) => f.name === name && f.on === null) ?? frames.find((f) => f.name === name) ?? (() => { throw new DesignError(where(asmFile, `joint ${joint}: no frame ${said(name)} on the ground.`)); })() : null };
    }
    const dot = ref.indexOf('.');
    const part = dot > 0 ? ref.slice(0, dot) : ref;
    if (!partByName.has(part)) throw new DesignError(where(asmFile, `joint ${joint}: "${part}" is not a part.`), `Parts: ${[...partByName.keys()].join(', ')}`);
    if (dot < 0) return { part, frame: null };
    const local = ref.slice(dot + 1);
    const frame = frames.find((f) => f.name === ref) ?? frames.find((f) => f.name === local && f.on === null);
    if (!frame) throw new DesignError(where(asmFile, `joint ${joint}: no frame "${ref}".`), `Frames: ${frames.map((f) => f.name).join(', ') || 'none'}; give the part file "frames": { "${local}": { "origin": [x, y, z], "z": [0, 0, 1] } }.`);
    return { part, frame };
  };
  const partShapes = (part: string) => partByName.get(part)!.shapes;
  const moveFirst = [...specs].sort((p, q) => Number(!(p.kind === 'fixed' || p.mate)) - Number(!(q.kind === 'fixed' || q.mate)));
  for (const j of moveFirst) wrong.try(() => {
    const holder = end(j.a, j.name);
    const mover = end(j.b, j.name);
    if (!mover.part && !holder.part) throw new DesignError(where(asmFile, `joint ${j.name} holds the ground to the ground.`));
    const [hold, move] = mover.part ? [holder, mover] : [mover, holder];
    if (j.kind === 'free') {
      if (move.part) notes.push(`${move.part} is free: it is held by nothing but what it rests on.`);
      return;
    }
    if ((j.kind === 'fixed' && (j.offset || j.mate !== false) && hold.frame && move.frame) || j.mate) {
      if (!hold.frame || !move.frame) throw new DesignError(where(asmFile, `joint ${j.name}: to put one part on the other, both ends need a frame.`));
      const turned = Math.abs(hold.frame.z[0] * move.frame.z[0] + hold.frame.z[1] * move.frame.z[1] + hold.frame.z[2] * move.frame.z[2]);
      if (turned < 0.9998) throw new DesignError(where(asmFile, `joint ${j.name}: ${j.a} and ${j.b} point different ways; only moving is done, not turning.`), 'Draw the part turned the way it is used, or give its frame the same z.');
      const off = j.offset ? vec(j.offset, asmFile, `joint ${j.name} offset`, scopeFor(params)) : ([0, 0, 0] as V3);
      const hf = hold.frame;
      const y: V3 = [hf.z[1] * hf.x[2] - hf.z[2] * hf.x[1], hf.z[2] * hf.x[0] - hf.z[0] * hf.x[2], hf.z[0] * hf.x[1] - hf.z[1] * hf.x[0]];
      const target = [0, 1, 2].map((k) => hf.origin[k] + off[0] * hf.x[k] + off[1] * y[k] + off[2] * hf.z[k]);
      const by = target.map((v, k) => v - move.frame!.origin[k]);
      if (Math.hypot(...by) > 1e-6) tool(b, asmFile, 'shape_move', { ids: partShapes(move.part!), by: { x: by[0], y: by[1], z: by[2] } });
      // The frame went with the part.
      move.frame = (b.doc.frames ?? []).find((f) => f.id === move.frame!.id)!;
    }
    const kind = j.kind === 'revolute' ? 'hinge' : j.kind;
    if (!['hinge', 'slider', 'ball', 'fixed'].includes(kind)) throw new DesignError(where(asmFile, `joint ${j.name}: kind must be revolute, slider, ball, fixed or free.`));
    if (hold.frame && move.frame) {
      const apart = Math.hypot(...hold.frame.origin.map((v, k) => v - move.frame!.origin[k]));
      if (apart > 0.5 && kind !== 'slider') throw new DesignError(where(asmFile, `joint ${j.name}: ${j.a} and ${j.b} are ${Math.round(apart * 10) / 10} mm apart, so they cannot be joined there.`), 'Move the part, fix the frames, or give "mate": true to put it there.');
    }
    if (kind === 'fixed' && !move.part) return;
    if (kind === 'fixed' && !hold.part) {
      tool(b, asmFile, 'physics_set', { ids: partShapes(move.part!), fixed: true });
      return;
    }
    const frame = hold.frame ?? move.frame;
    const point = j.point ? vec(j.point, asmFile, `joint ${j.name} point`, scopeFor(params)) : null;
    const axis = j.axis ? unitVec(j.axis, asmFile, `joint ${j.name} axis`) : null;
    const turns = kind === 'hinge';
    const own = turns ? 'deg' : 'mm';
    const scope = scopeFor(params);
    const reading = (v: Num, what: string) => amount(v, own, `joint ${j.name} ${what}`, scope);
    const args: Record<string, unknown> = {
      name: j.name,
      kind,
      a: anchor(move.part),
      b: hold.part ? anchor(hold.part) : null,
    };
    if (frame) args.at = frame.name;
    if (point) args.at = { x: point[0], y: point[1], z: point[2] };
    if (axis) args.axis = { x: axis[0], y: axis[1], z: axis[2] };
    if (j.at !== undefined && kind !== 'ball' && kind !== 'fixed') args.start = reading(j.at, 'at');
    if (j.limit !== undefined && !j.free) {
      if (kind === 'ball') args.max = amount(Array.isArray(j.limit) ? j.limit[1] : j.limit, 'deg', `joint ${j.name} limit`, scope);
      else if (Array.isArray(j.limit) && j.limit.length === 2) {
        const [lo, hi] = j.limit.map((v) => (v === null ? undefined : reading(v, 'limit')));
        if (lo !== undefined && hi !== undefined && hi < lo) throw new DesignError(where(asmFile, `joint ${j.name}: limit goes from ${lo} to ${hi}, the wrong way round.`));
        // A whole turn or more is no limit at all: it goes round and round.
        if (!(turns && lo !== undefined && hi !== undefined && hi - lo >= 360 - 1e-6)) Object.assign(args, { ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}) });
      } else throw new DesignError(where(asmFile, `joint ${j.name}: limit is [from, to].`));
    }
    if (j.rest !== undefined) args.rest = reading(j.rest, 'rest');
    if (j.close) args.close = true;
    if (j.motor) {
      const speed = turns ? amount(j.motor.speed, 'rpm', `joint ${j.name} motor speed`, scope) : amount(j.motor.speed, 'mm/s', `joint ${j.name} motor speed`, scope);
      const strength = turns ? amount(j.motor.strength, 'N·m', `joint ${j.name} motor strength`, scope) : amount(j.motor.strength, 'N', `joint ${j.name} motor strength`, scope);
      args.motor = { speed, strength };
    }
    if (j.spring !== undefined) args.spring = turns ? amount(j.spring, 'N·mm/deg', `joint ${j.name} spring`, scope) : amount(j.spring, 'N/mm', `joint ${j.name} spring`, scope);
    if (j.bearing) args.bearing = { kind: j.bearing.kind, ...(j.bearing.across !== undefined ? { across: amount(j.bearing.across, 'mm', `joint ${j.name} bearing`, scope) } : {}) };
    if (j.resist !== undefined) args.resist = turns ? amount(j.resist, 'N·m', `joint ${j.name} resist`, scope) : amount(j.resist, 'N', `joint ${j.name} resist`, scope);
    const r = tool(b, asmFile, 'joint_set', args) as { joint: { id: string }; note?: string };
    jointIds[j.name] = r.joint.id;
    if (r.note) notes.push(r.note);
  });
  wrong.out();
  // A joint follows another by its name: every joint is there by now.
  for (const j of specs) {
    if (!j.follows || waits.has(j.follows)) continue;
    const lead = jointIds[j.follows] ?? (() => { throw new DesignError(where(asmFile, `joint ${j.name} follows ${said(j.follows)}, which is not a joint that moves.`), `Joints that move: ${Object.keys(jointIds).filter((n) => n !== j.name).join(', ') || 'none'}. ${JOINT_READS}`); })();
    if (!jointIds[j.name]) throw new DesignError(where(asmFile, `joint ${j.name} cannot follow: it does not move.`));
    tool(b, asmFile, 'joint_set', { id: jointIds[j.name], follows: { joint: lead, ratio: j.ratio === undefined ? 1 : amount(j.ratio, 'rad', `joint ${j.name} ratio`, scopeFor(params)) } });
  }

  // Its circuit: the parts and joints it names are all there by now.
  if (assembly.circuit?.length) tool(b, asmFile, 'circuit_set', { parts: assembly.circuit.map((c) => ({
    ...c,
    ...(c.shape ? { shape: partByName.has(c.shape) ? anchor(c.shape) ?? undefined : blank.has(c.shape) ? undefined : c.shape } : {}),
    ...(c.joint ? { joint: waits.has(c.joint) ? undefined : jointIds[c.joint] ?? (() => { throw new DesignError(where(asmFile, `circuit ${c.name}: ${said(c.joint)} is not a joint that moves.`), `Joints that move: ${Object.keys(jointIds).join(', ') || 'none'}.`); })() } : {}),
  })) });

  // 6. Kept with the model: the files, and marks to tell later whether a part was changed by hand.
  const doc = settle(b.doc);
  for (const p of parts) p.mark = partMark(doc, p.shapes);
  const state: DesignState = {
    files: { ...files },
    built: '',
    parts,
    params: Object.fromEntries([...params.values].filter(([k]) => !k.includes('.')).map(([k, q]) => [k, inOwnUnit(q, params.specs.get(k)?.unit)])),
    joints: jointIds,
    jointMark: markOf((doc.joints ?? []).map(({ ref: _r, ...j }) => j)),
  };
  const finished: Doc = { ...doc, design: state };
  // What its electronics come to, worked out from what it has to do: a circuit like any other, but never written out again.
  const made = electronicsOf(finished, params)?.circuit;
  if (made?.length) finished.circuit = [...(finished.circuit ?? []), ...made];
  state.built = builtMark(finished);
  return { doc: finished, design, assembly, params, partFiles, notes, blank: [...blank] };
}

/** The params of a model compiled from a design, by full name, as a formula sees them. */
export function paramsOf(state: DesignState): Params {
  try {
    return compile(state.files).params;
  } catch {
    return { values: new Map(), specs: new Map() };
  }
}

// --------------------------------------------------------------------------------------------- decompile --

const KIND_OUT: Record<Joint['kind'], JointSpec['kind']> = { hinge: 'revolute', slider: 'slider', ball: 'ball', fixed: 'fixed' };

const pretty = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const fileName = (name: string) => `parts/${name.replace(/[^\w-]+/g, '_') || 'part'}.json`;

/**
 * The model as design files. A model compiled from files that nobody has changed since gives those files back exactly; one
 * changed by hand gives them back with each changed part (and the joints, if they changed) written out as the model has
 * them now; a model that was only modelled is written out whole: a part for each group and each shape on its own.
 */
export function decompile(doc: Doc): { files: Files; rewritten: string[]; asWritten: boolean } {
  const d = doc.design;
  if (d && builtMark(doc) === d.built) return { files: { ...d.files }, rewritten: [], asWritten: true };
  const files: Files = d ? { ...d.files } : {};
  const rewritten: string[] = [];
  const designOld: DesignFile = d && files['design.json'] ? (JSON.parse(files['design.json']) as DesignFile) : {};
  const asmPath = designOld.assembly ?? 'main.asm.json';
  const asmOld: AssemblyFile = d && files[asmPath] ? (JSON.parse(files[asmPath]) as AssemblyFile) : {};

  // The parts as the model has them: a design's parts that are still there, then any group or loose shape that is new.
  const visible = doc.bodies.filter((b) => !b.repeatOf && !b.instanceOf);
  const claimed = new Set<string>();
  type Out = { name: string; file: string; ids: string[]; group?: string; old?: DesignPart };
  const out: Out[] = [];
  for (const p of d?.parts ?? []) {
    const ids = p.shapes.filter((id) => visible.some((b) => b.id === id));
    const group = p.group && doc.groups.some((g) => g.id === p.group) ? p.group : undefined;
    const now = group ? doc.groups.find((g) => g.id === group)!.bodyIds.filter((id) => visible.some((b) => b.id === id)) : ids;
    if (!now.length) continue;
    now.forEach((id) => claimed.add(id));
    out.push({ name: p.name, file: p.file, ids: now, group, old: p });
  }
  const top = doc.groups.filter((g) => !g.parentId && !g.instanceOf);
  const taken = new Set(out.map((o) => o.name));
  const nameFor = (raw: string) => {
    let base = raw.replace(/[^\w-]+/g, '_').replace(/^[^A-Za-z_]+/, '') || 'part';
    if (taken.has(base)) { let n = 2; while (taken.has(`${base}_${n}`)) n++; base = `${base}_${n}`; }
    taken.add(base);
    return base;
  };
  for (const g of top) {
    const ids = g.bodyIds.filter((id) => visible.some((b) => b.id === id) && !claimed.has(id));
    if (!ids.length) continue;
    ids.forEach((id) => claimed.add(id));
    const name = nameFor(g.name);
    out.push({ name, file: fileName(name), ids, group: g.id });
  }
  for (const b of visible) {
    if (claimed.has(b.id)) continue;
    claimed.add(b.id);
    const name = nameFor(b.name);
    out.push({ name, file: fileName(name), ids: [b.id] });
  }

  // Each part that changed (or is new) is written as the model's own shapes.
  for (const o of out) {
    if (o.old && partMark(doc, o.old.shapes) === o.old.mark && o.ids.length === o.old.shapes.length) continue;
    const bodies = o.ids.map((id) => doc.bodies.find((b) => b.id === id)!);
    const inner = doc.groups.filter((g) => g.id !== o.group && g.bodyIds.every((id) => o.ids.includes(id)));
    const pf: PartFile = {
      part: o.name,
      ...(o.old?.material ? { material: o.old.material } : bodies[0].physical?.madeOf ? { material: bodies[0].physical.madeOf } : {}),
      ...(o.old?.madeBy ? { madeBy: o.old.madeBy } : {}),
      ...(o.old?.qty ? { qty: o.old.qty } : {}),
      ...(o.old?.designation ? { designation: o.old.designation } : {}),
      ...(o.old?.bought ? { bought: true } : {}),
      ...(o.old?.checks ? { checks: o.old.checks } : {}),
      ...(bodies.every((b) => b.physical?.fixed) ? { fixed: true } : {}),
      ...(bodies.every((b) => b.physical?.soft) ? { soft: true } : {}),
      bodies: bodies.map((b) => JSON.parse(JSON.stringify({ ...b, groupId: b.groupId && b.groupId !== o.group ? b.groupId : undefined, physical: b.physical ? { ...b.physical, fixed: undefined } : undefined })) as Body3D),
      ...(inner.length ? { groups: inner.map((g) => ({ ...g, parentId: g.parentId === o.group ? undefined : g.parentId })) } : {}),
    };
    // A part used twice from one file is written to a file of its own when it changed.
    const shared = out.filter((x) => x.file === o.file).length > 1;
    const file = shared ? fileName(o.name) : o.file;
    o.file = file;
    files[file] = pretty(pf);
    rewritten.push(file);
  }

  // The assembly: as it was when its joints are as they were; written out from the model when not.
  const jointsNow = (doc.joints ?? []).map(({ ref: _r, ...j }) => j);
  const sameJoints = !!d && markOf(jointsNow) === d.jointMark;
  const partOfShape = new Map(out.flatMap((o) => o.ids.map((id) => [id, o.name] as const)));
  const byName = (id: string | null) => (id === null ? 'ground' : partOfShape.get(id) ?? partOfShape.get(doc.groups.find((g) => g.id === id)?.bodyIds[0] ?? '') ?? 'ground');
  const asm: AssemblyFile = {
    assembly: asmOld.assembly ?? designOld.title ?? 'Assembly',
    use: [
      ...out.map((o) => {
        const old = asmOld.use?.find((u) => u.name === o.name);
        return old && old.part === o.file && !rewritten.includes(o.file) ? old : { name: o.name, part: o.file };
      }),
      // Still to be drawn: it has no shapes to have been changed.
      ...(asmOld.use ?? []).filter((u) => !d?.parts.some((p) => p.name === u.name) && !out.some((o) => o.name === u.name) && files[u.part] !== undefined),
    ],
    ...(sameJoints && asmOld.frames ? { frames: asmOld.frames } : {}),
    joints: sameJoints && asmOld.joints
      ? asmOld.joints
      : (doc.joints ?? []).map((j): JointSpec => {
          const lead = j.follows ? (doc.joints ?? []).find((x) => x.id === j.follows!.joint) : undefined;
          const s = j.start ?? 0;
          return {
            name: j.name,
            kind: KIND_OUT[j.kind],
            a: byName(j.b),
            b: byName(j.a),
            point: j.at,
            axis: j.axis,
            ...(j.kind === 'ball' ? (j.max !== undefined ? { limit: j.max } : {}) : j.min !== undefined || j.max !== undefined ? { limit: [j.min === undefined ? null : j.min + s, j.max === undefined ? null : j.max + s] as [number | null, number | null] } : {}),
            ...(j.start !== undefined ? { at: j.start } : {}),
            ...(j.rest !== undefined ? { rest: j.rest } : {}),
            ...(lead ? { follows: lead.name, ratio: j.follows!.ratio } : {}),
            ...(j.close ? { close: true } : {}),
            ...(j.motor ? { motor: { speed: `${j.motor.speed} ${j.kind === 'slider' ? 'mm/s' : 'rpm'}`, strength: `${j.motor.strength} ${j.kind === 'slider' ? 'N' : 'N·m'}` } } : {}),
            ...(j.spring ? { spring: `${j.spring} ${j.kind === 'slider' ? 'N/mm' : 'N·mm/deg'}` } : {}),
            ...(j.bearing ? { bearing: { kind: j.bearing.kind, across: `${j.bearing.across} mm` } } : {}),
            ...(j.resist ? { resist: `${j.resist} ${j.kind === 'slider' ? 'N' : 'N·m'}` } : {}),
          };
        }),
    ...(doc.circuit?.some((c) => !c.id.startsWith(MADE)) ? { circuit: doc.circuit.filter((c) => !c.id.startsWith(MADE)).map(({ id: _id, shape, joint, ...c }) => ({ ...c, ...(shape && byName(shape) !== 'ground' ? { shape: byName(shape) } : {}), ...(joint ? { joint: doc.joints?.find((j) => j.id === joint)?.name } : {}) })) } : {}),
  };
  // Parts bolted to the ground that no joint names stay bolted by their file's "fixed".
  if (!sameJoints || JSON.stringify(asm.circuit) !== JSON.stringify(asmOld.circuit) || out.some((o) => rewritten.includes(o.file)) || !files[asmPath]) {
    files[asmPath] = pretty(asm);
    if (!rewritten.includes(asmPath)) rewritten.push(asmPath);
  }
  const keep: DesignFile['keep'] = {
    ...(doc.look ? { look: doc.look } : {}),
    ...(doc.way ? { way: doc.way } : {}),
    ...(doc.library.length ? { library: doc.library } : {}),
    ...(doc.repeats.length ? { repeats: doc.repeats } : {}),
    ...(doc.rig ? { rig: doc.rig } : {}),
  };
  const design: DesignFile = {
    format: FORMAT,
    title: designOld.title ?? 'Untitled',
    units: designOld.units ?? 'metric',
    ...(designOld.params ? { params: designOld.params } : {}),
    assembly: asmPath,
    ...(designOld.couldInjure ? { couldInjure: true } : {}),
    ...(designOld.tabs ? { tabs: designOld.tabs } : {}),
    ...(designOld.tests ? { tests: designOld.tests } : {}),
    ...(designOld.risks ? { risks: designOld.risks } : {}),
    ...(designOld.notes ? { notes: designOld.notes } : {}),
    ...(Object.keys(keep).length ? { keep } : {}),
  };
  if (!d || files['design.json'] !== pretty(design)) {
    files['design.json'] = pretty(design);
    if (!rewritten.includes('design.json')) rewritten.push('design.json');
  }
  // Files of parts that are gone are dropped.
  for (const p of d?.parts ?? []) if (!out.some((o) => o.file === p.file) && files[p.file] !== undefined) delete files[p.file];
  return { files, rewritten, asWritten: false };
}

/** The model's saved form with its design (what export json writes). */
export const withDesign = (doc: Doc) => savedDoc(doc);

/** A short account of a compiled model, for the agent and the command line. */
export function summary(c: Compiled) {
  const { doc } = c;
  const parts = doc.design!.parts.map((p) => {
    const bodies = p.shapes.map((id) => doc.bodies.find((b) => b.id === id)!).filter(Boolean);
    let kg = 0;
    for (const b of bodies) {
      const s = solidOf(b);
      if (s) kg += (s.volume * (b.physical?.density ?? matterById(b.physical?.madeOf)?.density ?? 1240)) * 1e-9;
    }
    return { name: p.name, shapes: p.shapes.length, kg: Number(kg.toPrecision(3)), ...(p.material ? { material: p.material } : {}) };
  });
  return {
    title: c.design.title ?? 'Untitled',
    parts,
    joints: (doc.joints ?? []).map((j) => ({ name: j.name, kind: KIND_OUT[j.kind], ...(j.follows ? { follows: (doc.joints ?? []).find((x) => x.id === j.follows!.joint)?.name, ratio: j.follows.ratio } : {}), ...(j.close ? { close: true } : {}) })),
    frames: (doc.frames ?? []).map((f) => f.name),
    params: Object.fromEntries([...c.params.values].map(([k, q]) => [k, inOwnUnit(q, c.params.specs.get(k)?.unit)])),
    ...(c.notes.length ? { notes: c.notes } : {}),
  };
}

export { FormulaError, DEG };
