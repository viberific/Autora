/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Body3D, Joint } from '../types';
import type { Doc } from '../core/doc';
import { settle } from '../core/doc';
import { matterNamed } from '../physics/matter';
import { planOf, list, type Plan } from '../physics/plan';
import { circuitFor, hook, type Circuit } from '../physics/circuit';
import { circuitReport } from '../physics/circuitRun';
import { EARTH, PhysicsError, World, initPhysics } from '../physics/world';
import type { V3 } from '../physics/solid';
import { tied } from '../physics/tied';
import { counterIds, emptyDoc } from '../core/doc';
import { runDocTool } from '../core/tools';
import { Acting, type ChamberSpec, type ForceSpec } from './acting';
import { Clearance } from './clearance';
import { Machine, MachineError, type EngineSpec, type LoadSpec } from './machine';
import { compile, scopeFor, type Params } from './design';
import { planned } from './plan';
import { Brain, brainFor, electricOf } from './brain';
import { said } from './fault';
import { FormulaError, Quantity, Scope, amount, evaluate, figure, sameDims, show, unitOf } from './quantity';

/**
 * Try it: a written, playable scene. A tab file (`try_it.tab.json`) holds sliders wired to the design's params, formulas
 * (`let`) and readouts, props and actors, and scenes: a title, a duration, what should come true (`expect`), what the design
 * must be (`inputs`) and steps (drive a joint to a target with the most it may push, push or carry a part, change how a part
 * looks, move the camera). The page plays it on the model; with nobody watching the same scene runs to its end and says what
 * happened: readouts, drives that stalled and how hard they pushed, parts that met, reaches an actor had to lean for, and what
 * was not checked. A pass is an estimate, never a fact.
 */

export interface SliderSpec { name: string; id: string; range: [number | string, number | string]; value: number | string; step?: number | string; shownAs?: string }
export interface ReadoutSpec { name: string; text?: string; value?: string; as?: string }
export interface PropSpec {
  model?: string;
  shapes?: Record<string, unknown>[];
  material?: string;
  mass?: number | string;
  fixed?: boolean;
  at?: (number | string)[];
  turn?: number | string;
  color?: string;
}
export interface ActorSpec {
  model: string;
  /** [x, y, z], or [a part or frame, dx, dy, dz]. */
  at: (number | string)[];
  facing?: number | string;
  pose?: string;
  /** Frames or parts its hands must reach. */
  reach?: string[];
  /** Whether its weight bears on what it is on (default: when it sits or stands on a part). */
  weighs?: boolean;
}
export interface StepSpec {
  t?: number | string;
  for?: number | string;
  drive?: string;
  to?: number | string;
  most?: number | string;
  /** A starter: it pushes onward only, and lets the joint run ahead of it. */
  starter?: boolean;
  hand?: boolean;
  button?: string;
  release?: string;
  /** Puts a switch of the circuit on or off (on: false). */
  switch?: string;
  on?: boolean;
  push?: string;
  force?: (number | string)[];
  carry?: string;
  change?: string;
  opacity?: number;
  scale?: number;
  color?: string;
  glow?: boolean;
  camera?: Record<string, unknown>;
  actor?: string;
  pose?: string;
  sound?: unknown;
}
export interface SceneSpec {
  title: string;
  duration?: number | string;
  expect?: string[];
  inputs?: string[];
  actors?: Record<string, ActorSpec>;
  steps?: StepSpec[];
  /** Petrol burning in cylinders, and what joints work against (project/machine.ts). */
  engine?: EngineSpec;
  loads?: LoadSpec[];
  /** Gas or liquid in any space the joints change, and any other push, as formulas of how it all stands (project/acting.ts). */
  /** What the hands do with its controls while it plays, by name: a formula of time. And while what holds there is a radio: "time < 5 s". */
  hands?: Record<string, number | string>; radio?: string;
  chambers?: ChamberSpec[];
  forces?: ForceSpec[];
  /** The pressure round it all, and the longest step of time, for what goes very fast. */
  outside?: number | string;
  step?: number | string;
  camera?: Record<string, unknown>;
}
export interface TabFile {
  format?: string;
  title?: string;
  about?: string;
  physics?: number;
  place?: string;
  gravity?: number | string;
  design?: { fixed?: boolean | string; at?: (number | string)[]; flexible?: string[] };
  let?: Record<string, string>;
  sliders?: SliderSpec[];
  readouts?: ReadoutSpec[];
  props?: Record<string, PropSpec>;
  camera?: Record<string, unknown>;
  scenes?: SceneSpec[];
  joints?: Record<string, { spring?: number | string; rest?: number | string; damping?: number | string }>;
}

export class SceneError extends Error {}

const list3 = <T,>(v: T[] | undefined, what: string): T[] => { if (v !== undefined && !Array.isArray(v)) throw new MachineError(`${what} must be a list.`); return v ?? []; };
const sec = (v: number | string | undefined, what: string, fallback: number, scope?: Scope) => (v === undefined ? fallback : amount(v, 's', what, scope));

/** The people and animals a scene can have: how tall (m) and how heavy (kg). Only their weight and reach take part. */
export const ACTORS: Record<string, { tall: number; kg: number }> = {
  man: { tall: 1.78, kg: 80 }, woman: { tall: 1.65, kg: 65 }, boy: { tall: 1.4, kg: 35 }, girl: { tall: 1.38, kg: 33 }, teen: { tall: 1.65, kg: 55 },
  older_man: { tall: 1.72, kg: 78 }, older_woman: { tall: 1.6, kg: 63 }, heavy_man: { tall: 1.78, kg: 115 }, heavy_woman: { tall: 1.65, kg: 100 },
  worker: { tall: 1.8, kg: 85 }, scientist: { tall: 1.72, kg: 70 }, child: { tall: 1.15, kg: 22 }, toddler: { tall: 0.85, kg: 12 },
  cat: { tall: 0.25, kg: 4 }, dog: { tall: 0.6, kg: 25 }, horse: { tall: 1.6, kg: 500 },
};
const PEOPLE = new Set(Object.keys(ACTORS).filter((k) => !['cat', 'dog', 'horse'].includes(k)));
const SITTING = /sit|ride|seat/;

/** A few ready-made props: a size (mm, box w×d×h, or a cylinder/ball diameter) and a material. */
export const PROP_MODELS: Record<string, { shape: 'box' | 'cylinder' | 'sphere'; size: [number, number, number]; material: string; color: string }> = {
  block: { shape: 'box', size: [260, 150, 28], material: 'rubber', color: '#3b4044' },
  table: { shape: 'box', size: [1200, 700, 740], material: 'oak', color: '#8a6a4a' },
  box: { shape: 'box', size: [300, 300, 300], material: 'cardboard', color: '#b8925a' },
  brick: { shape: 'box', size: [215, 102, 65], material: 'concrete', color: '#a5462f' },
  ball: { shape: 'sphere', size: [220, 220, 220], material: 'rubber', color: '#d1482f' },
  mug: { shape: 'cylinder', size: [82, 82, 95], material: 'ceramic', color: '#e8e4dc' },
  bottle: { shape: 'cylinder', size: [70, 70, 240], material: 'glass', color: '#5d8f6f' },
  phone: { shape: 'box', size: [72, 150, 8], material: 'glass', color: '#222' },
  trainer: { shape: 'box', size: [500, 400, 300], material: 'steel', color: '#2b2f33' },
  step: { shape: 'box', size: [400, 300, 180], material: 'pine', color: '#b08d5c' },
};

// --------------------------------------------------------------------------------------------------- reading --

export function parseTab(text: string, path = 'tab'): TabFile {
  let tab: TabFile;
  try {
    tab = JSON.parse(text) as TabFile;
  } catch (e) {
    throw new SceneError(`${path}: not valid JSON (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (!tab || typeof tab !== 'object') throw new SceneError(`${path}: a tab is an object.`);
  if (tab.format && tab.format !== 'autora-3d/1') throw new SceneError(`${path}: format must be "autora-3d/1".`);
  if (tab.scenes !== undefined && !Array.isArray(tab.scenes)) throw new SceneError(`${path}: scenes must be a list.`);
  for (const [i, s] of (tab.scenes ?? []).entries()) if (!s || typeof s.title !== 'string') throw new SceneError(`${path}: scene ${i + 1} needs a title.`);
  for (const s of tab.scenes ?? []) for (const [i, l] of (s.expect ?? []).entries()) if (typeof l !== 'string') throw new SceneError(`${path}: ${s.title}: expect ${i + 1} is a line of text such as "no overlaps" or "turns of crank over 2", not ${said(l)}.`);
  for (const s of tab.sliders ?? []) if (!s || typeof s.id !== 'string' || !Array.isArray(s.range)) throw new SceneError(`${path}: each slider needs an id and a range.`);
  return tab;
}

const jointsOf = (doc: Doc) => ` (joints: ${(doc.joints ?? []).map((j) => j.name).join(', ') || 'none'})`;

/** Whether a tab is a Try it scene (it has scenes) rather than a build or a plain tab. */
export const isTryTab = (tab: TabFile) => Array.isArray(tab.scenes) && tab.scenes.length > 0;

/** What the sliders, the design's params and the `let` formulas stand for in a tab. */
export interface Values {
  sliders: Map<string, Quantity>;
  lets: Map<string, Quantity>;
  params: Params | null;
  scope: Scope;
}

/** A slider's value as it is set: its own, or one given from outside (a number in its unit, or a quantity). */
export function sliderValues(tab: TabFile, set: Record<string, number | string> = {}): Map<string, Quantity> {
  const out = new Map<string, Quantity>();
  for (const s of tab.sliders ?? []) {
    const unitText = /\(([^)]+)\)/.exec(s.shownAs ?? '')?.[1];
    const u = unitText ? unitOf(unitText) : null;
    const read = (v: number | string, what: string) => {
      try {
        return evaluate(v, () => undefined, u ?? undefined);
      } catch (e) {
        throw new SceneError(`slider ${s.id} ${what}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    const lo = read(s.range[0], 'range');
    const hi = read(s.range[1], 'range');
    // A plain 0 at one end of a range takes the other end's unit.
    if (!sameDims(lo.dims, hi.dims)) (lo.value === 0 ? (lo.dims = hi.dims) : hi.value === 0 ? (hi.dims = lo.dims) : null);
    const v = read(s.id in set ? set[s.id] : s.value, 'value');
    if (!sameDims(v.dims, hi.dims) && v.value !== 0) throw new SceneError(`slider ${s.id}: its value is not the same kind as its range.`);
    if (v.value < Math.min(lo.value, hi.value) - 1e-9 || v.value > Math.max(lo.value, hi.value) + 1e-9) throw new SceneError(`slider ${s.id}: ${show(v)} is outside its range ${show(lo)} to ${show(hi)}.`);
    out.set(s.id, { value: v.value, dims: hi.dims });
  }
  return out;
}

export function valuesOf(tab: TabFile, params: Params | null, sliders: Map<string, Quantity>, plan: Scope = () => undefined): Values {
  const lets = new Map<string, Quantity>();
  const base = params ? scopeFor(params) : () => undefined;
  const scope: Scope = (name) => sliders.get(name) ?? lets.get(name) ?? base(name) ?? plan(name);
  for (const [name, f] of Object.entries(tab.let ?? {})) {
    try {
      lets.set(name, evaluate(f, scope));
    } catch (e) {
      throw new SceneError(`let ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { sliders, lets, params, scope };
}

// ------------------------------------------------------------------------------------------------- the scene --

/** A scene ready to play: the model as the scene has it (props in, what is held held), the steps in seconds, what is driven. */
export interface Prepared {
  doc: Doc;
  plan: Plan;
  scene: SceneSpec;
  duration: number;
  steps: Step[];
  drives: { joint: string; most: number; pace?: number }[];
  joints: Map<string, Joint>;
  /** Readings of the design's joints by their names. */
  jointNames: Map<string, string>;
  actors: Actor[];
  /** Parts made for the scene, which are not the design's. */
  props: Set<string>;
  flexible: string[];
  notes: string[];
  values: Values;
  gravity: number;
  /** Pa round it all, and the step it is to be played in, s (null: as the design needs). */
  outside: number;
  step: number | null;
}

interface Actor { name: string; model: string; kg: number; tall: number; hips: V3; facing: number; pose: string; reach: { name: string; at: V3 }[]; on: number | null }

type Step =
  | { kind: 'drive'; t: number; for: number; joint: Joint; to: number; most: number; starter: boolean; label: string; button?: string }
  | { kind: 'release'; t: number; joint: Joint }
  | { kind: 'switch'; t: number; id: string; on: boolean }
  | { kind: 'push'; t: number; for: number; part: number; at: V3; force: V3; label: string }
  | { kind: 'carry'; t: number; for: number; part: number; to: V3; label: string }
  | { kind: 'look'; t: number; for: number; label: string; spec: StepSpec };

const v3 = (v: unknown, what: string, scope: Scope, unit = 'mm'): V3 => {
  if (!Array.isArray(v) || v.length !== 3) throw new SceneError(`${what} must be [x, y, z].`);
  return v.map((n, k) => amount(n, unit, `${what}[${k}]`, scope)) as V3;
};

/** Where a name points: a frame's origin, a part's top middle, or a prop's. */
function placeOf(doc: Doc, plan: Plan, name: string): V3 | null {
  const f = (doc.frames ?? []).find((x) => x.name === name || x.name.endsWith(`.${name}`));
  if (f) return f.origin;
  const part = partNamed(doc, plan, name);
  if (part === null) return null;
  const { min, max } = plan.parts[part].box;
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
}

/** A part by its design name, group name or shape name/id. */
export function partNamed(doc: Doc, plan: Plan, name: string): number | null {
  const dp = doc.design?.parts.find((p) => p.name === name);
  const ids = dp ? dp.shapes : doc.groups.find((g) => g.name === name || g.id === name)?.bodyIds ?? doc.bodies.filter((b) => b.name === name || b.id === name).map((b) => b.id);
  for (const id of ids) {
    const n = plan.partOf.get(id);
    if (n !== undefined) return n;
  }
  return null;
}

/** A joint by its design name, its own name or id. */
export function jointNamed(doc: Doc, name: string): Joint | null {
  const id = doc.design?.joints[name];
  return (doc.joints ?? []).find((j) => j.id === id || j.name === name || j.id === name) ?? null;
}

const bodyFromPropShape = (s: Record<string, unknown>, id: string, name: string, at: V3, scope: Scope, color: string): Body3D => {
  const pick = (k: string) => s[k] as (number | string)[] | number | string | undefined;
  const local = s.at ? v3(s.at, `${name} at`, scope) : ([0, 0, 0] as V3);
  const centre = [0, 1, 2].map((k) => at[k] + local[k]) as V3;
  let kind: 'box' | 'roundedBox' | 'cylinder' | 'sphere';
  let size: V3;
  if (pick('box')) {
    size = v3(pick('box'), `${name} box`, scope);
    kind = s.round ? 'roundedBox' : 'box';
  } else if (pick('cylinder')) {
    const c = pick('cylinder') as (number | string)[];
    const d = amount(c[0], 'mm', `${name} cylinder`, scope);
    size = [d, d, amount(c[1], 'mm', `${name} cylinder`, scope)];
    kind = 'cylinder';
  } else if (pick('ball') !== undefined) {
    const d = amount(pick('ball') as number | string, 'mm', `${name} ball`, scope);
    size = [d, d, d];
    kind = 'sphere';
  } else throw new SceneError(`prop ${name}: a shape is { "box": [w, d, h] }, { "cylinder": [d, h] } or { "ball": d }.`);
  // A box's "at" is the middle of it, as in a written scene; the model stands shapes on their underside.
  const made = runDocTool({ doc: emptyDoc(), ids: counterIds(emptyDoc()) }, 'shape_add', { kind, x: centre[0], y: centre[1], width: size[0], depth: size[1], height: size[2], elevation: centre[2] - size[2] / 2, name });
  return { ...made.doc.bodies[0], id, color: typeof s.color === 'string' ? s.color : color, visible: true };
};

/** Makes a scene ready to play, from a model and its tab. `set` gives sliders other values than their own. */
export function prepare(doc: Doc, tab: TabFile, sceneIndex: number, set: Record<string, number | string> = {}): Prepared {
  const scene = tab.scenes?.[sceneIndex];
  if (!scene) throw new SceneError(`There is no scene ${sceneIndex + 1}${tab.scenes?.length ? ` (it has ${tab.scenes.length})` : ''}.`);
  const notes: string[] = [];
  const sliders = sliderValues(tab, set);
  // A slider whose id is one of the design's params changes the design itself: it is compiled again with it.
  let model = doc;
  let params: Params | null = null;
  if (doc.design) {
    const known = compile(doc.design.files).params;
    const wired: Record<string, string> = {};
    for (const [id, q] of sliders) if (known.values.has(id)) wired[id] = String(q.value / (unitOf(known.specs.get(id)?.unit ?? '')?.value ?? (q.dims[0] === 1 ? 1e-3 : 1)));
    const c = compile(doc.design.files, { set: wired });
    params = c.params;
    // The model as the person has it, unless a slider changed the design.
    if (Object.keys(wired).length) model = c.doc;
  }
  const values = valuesOf(tab, params, sliders, params ? planned(model, params) : undefined);
  const scope = values.scope;

  // The design held still, lifted, and with its flexible parts out of the way.
  let bodies = model.bodies.map((b) => b);
  const plan0 = planOf(model);
  const fixedName = tab.design?.fixed;
  if (fixedName) {
    let part = typeof fixedName === 'string' ? partNamed(model, plan0, fixedName) : null;
    if (typeof fixedName === 'string' && part === null) throw new SceneError(`design.fixed: no part ${said(fixedName)}.`);
    if (part === null) {
      // The part everything else hangs on: held by joints, moved by none.
      const moved = new Set(plan0.joints.map((j) => j.a));
      const holders = plan0.parts.map((_, i) => i).filter((i) => !moved.has(i));
      part = (holders.length ? holders : plan0.parts.map((_, i) => i)).sort((x, y) => plan0.parts[y].mass - plan0.parts[x].mass)[0];
    }
    const ids = new Set(plan0.parts[part].bodies.map((b) => b.id));
    bodies = bodies.map((b) => (ids.has(b.id) ? { ...b, physical: { ...b.physical, fixed: true } } : b));
  }
  if (tab.design?.at) {
    const by = v3(tab.design.at, 'design.at', scope);
    bodies = bodies.map((b) => (b.frame ? { ...b, frame: { ...b.frame, x: b.frame.x + by[0], y: b.frame.y + by[1], h: b.frame.h + by[2] } } : { ...b, points: b.points.map((p) => ({ x: p.x + by[0], y: p.y + by[1] })), ...(b.basePoints ? { basePoints: b.basePoints.map((p) => ({ x: p.x + by[0], y: p.y + by[1] })) } : {}), ...(b.holes ? { holes: b.holes.map((h) => h.map((p) => ({ x: p.x + by[0], y: p.y + by[1] }))) } : {}), elevation: (b.elevation ?? 0) + by[2] }));
  }
  const flexible: string[] = [];
  for (const name of tab.design?.flexible ?? []) {
    const p = partNamed(model, plan0, name);
    if (p === null) throw new SceneError(`design.flexible: no part ${said(name)}.`);
    // One that is set to bend does so; the rest is out of the way.
    if (plan0.parts[p].bodies.every((b) => b.physical?.soft)) continue;
    const ids = new Set(plan0.parts[p].bodies.map((b) => b.id));
    bodies = bodies.map((b) => (ids.has(b.id) ? { ...b, visible: false } : b));
    flexible.push(name);
  }
  if (flexible.length) notes.push(`${list(flexible)} ${flexible.length > 1 ? 'are' : 'is'} flexible, so ${flexible.length > 1 ? 'they were' : 'it was'} left out of the simulation.`);

  // Props.
  const props = new Set<string>();
  const extra: Body3D[] = [];
  let n = 0;
  for (const [name, p] of Object.entries(tab.props ?? {})) {
    const at = p.at ? v3(p.at, `prop ${name} at`, scope) : ([0, 0, 0] as V3);
    const shapes = p.shapes ?? (p.model ? (() => {
      const m = PROP_MODELS[p.model!] ?? (() => { throw new SceneError(`prop ${name}: no model "${p.model}" (${Object.keys(PROP_MODELS).join(', ')}).`); })();
      const half = m.size[2] / 2;
      return [{ [m.shape === 'sphere' ? 'ball' : m.shape]: m.shape === 'box' ? m.size : m.shape === 'cylinder' ? [m.size[0], m.size[2]] : m.size[0], at: [0, 0, half], color: m.color }];
    })() : []);
    if (!shapes.length) throw new SceneError(`prop ${name}: give a model (${Object.keys(PROP_MODELS).join(', ')}) or shapes.`);
    const madeOf = p.material ? (p.material.toLowerCase() as string) : p.model ? PROP_MODELS[p.model].material : 'plastic';
    for (const s of shapes) {
      const id = `prop_${name}_${n++}`;
      const b = bodyFromPropShape(s, id, name, at, scope, p.color ?? '#7a7f87');
      extra.push({ ...b, physical: { madeOf: (matterNamed(madeOf) ?? (() => { throw new SceneError(`prop ${name}: no material like "${madeOf}".`); })()).id, ...(p.fixed ? { fixed: true } : {}) } });
      props.add(id);
    }
  }
  const groups = model.groups.slice();
  if (extra.length) {
    // Each prop is one piece.
    for (const name of Object.keys(tab.props ?? {})) {
      const ids = extra.filter((b) => b.name === name).map((b) => b.id);
      if (ids.length > 1) groups.push({ id: `prop_group_${name}`, name, bodyIds: ids });
    }
  }
  const sceneDoc = settle({ ...model, bodies: [...bodies, ...extra.map((b) => (groups.some((g) => g.bodyIds.includes(b.id)) ? { ...b, groupId: `prop_group_${b.name}` } : b))], groups });
  if (tab.props) for (const [name, p] of Object.entries(tab.props)) if (p.mass !== undefined) notes.push(`prop ${name}: its weight comes from its size and material; the mass given is not used.`);

  // Per-scene joint settings: a spring and where it rests, damping.
  let joints = sceneDoc.joints ?? [];
  for (const [name, set] of Object.entries(tab.joints ?? {})) {
    const j = jointNamed(sceneDoc, name) ?? (() => { throw new SceneError(`joints: no joint ${said(name)}${jointsOf(sceneDoc)}.`); })();
    const turns = j.kind === 'hinge';
    joints = joints.map((x) => (x.id === j.id ? { ...x, ...(set.spring !== undefined ? { spring: turns ? amount(set.spring, 'N·mm/deg', `joint ${name} spring`, scope) : amount(set.spring, 'N/mm', `joint ${name} spring`, scope) } : {}), ...(set.rest !== undefined ? { rest: amount(set.rest, turns ? 'deg' : 'mm', `joint ${name} rest`, scope) } : {}) } : x));
    if (set.damping !== undefined) notes.push(`joint ${name}: damping is the engine's own; the figure given is not used.`);
  }
  const finalDoc = { ...sceneDoc, joints };
  const plan = planOf(finalDoc, { bends: true });
  const jointById = new Map((finalDoc.joints ?? []).map((j) => [j.id, j]));
  const jointNames = new Map<string, string>(Object.entries(finalDoc.design?.joints ?? {}));
  for (const j of finalDoc.joints ?? []) if (![...jointNames.values()].includes(j.id)) jointNames.set(j.name, j.id);

  // The steps.
  const duration = sec(scene.duration, `${scene.title} duration`, 5, scope);
  if (duration <= 0 || duration > 120) throw new SceneError(`${scene.title}: duration must be more than 0 and at most 120 s.`);
  const steps: Step[] = [];
  const drives = new Map<string, number>();
  const paces = new Map<string, number>();
  for (const [i, s] of (scene.steps ?? []).entries()) {
    const what = `${scene.title} step ${i + 1}`;
    const t = sec(s.t, `${what} t`, 0, scope);
    const span = sec(s.for, `${what} for`, 0, scope);
    if (t < 0 || t > duration) throw new SceneError(`${what}: t is outside the scene (0 to ${figure(duration)} s).`);
    if (s.drive !== undefined) {
      const j = jointNamed(finalDoc, s.drive) ?? (() => { throw new SceneError(`${what}: no joint ${said(s.drive)}${jointsOf(finalDoc)}.`); })();
      if (j.kind === 'ball' || j.kind === 'fixed') throw new SceneError(`${what}: ${s.drive} is a ${j.kind === 'ball' ? 'ball joint' : 'fixed joint'}; only a hinge or a slider can be driven.`);
      if (s.to === undefined) throw new SceneError(`${what}: say what to drive it to ("to").`);
      const unit = j.kind === 'slider' ? 'mm' : 'deg';
      const to = amount(s.to, unit, `${what} to`, scope);
      const most = s.most === undefined ? (j.kind === 'slider' ? 200 : 20) : amount(s.most, j.kind === 'slider' ? 'N' : 'N·m', `${what} most`, scope);
      if (most <= 0) throw new SceneError(`${what}: most must be more than nothing.`);
      drives.set(j.id, Math.max(drives.get(j.id) ?? 0, most));
      const from = j.start ?? 0;
      const rate = span > 0 ? (Math.abs(to - from) / span) * (j.kind === 'slider' ? 1e-3 : Math.PI / 180) : 0;
      paces.set(j.id, Math.max(paces.get(j.id) ?? 0, rate));
      steps.push({ kind: 'drive', t, for: span, joint: j, to, most, starter: s.starter === true, label: `drive ${s.drive}`, ...(s.button ? { button: s.button } : {}) });
    } else if (s.release !== undefined) {
      const j = jointNamed(finalDoc, s.release) ?? (() => { throw new SceneError(`${what}: no joint ${said(s.release)}${jointsOf(finalDoc)}.`); })();
      steps.push({ kind: 'release', t, joint: j });
    } else if (s.switch !== undefined) {
      const all = (finalDoc.circuit ?? []).filter((c) => c.kind === 'switch');
      const it = all.find((c) => c.name === s.switch || c.id === s.switch) ?? (() => { throw new SceneError(`${what}: no switch "${s.switch}" (switches: ${all.map((c) => c.name).join(', ') || 'none'}).`); })();
      steps.push({ kind: 'switch', t, id: it.id, on: s.on !== false });
    } else if (s.push !== undefined) {
      const part = partNamed(finalDoc, plan, s.push);
      if (part === null) throw new SceneError(`${what}: no part ${said(s.push)} to push.`);
      const force = v3(s.force, `${what} force`, scope, 'N');
      steps.push({ kind: 'push', t, for: span || 0.5, part, at: plan.parts[part].centre, force, label: `push ${s.push}` });
    } else if (s.carry !== undefined) {
      const part = partNamed(finalDoc, plan, s.carry);
      if (part === null) throw new SceneError(`${what}: no part ${said(s.carry)} to carry.`);
      steps.push({ kind: 'carry', t, for: span || 1, part, to: v3(s.to, `${what} to`, scope), label: `carry ${s.carry}` });
    } else if (s.change !== undefined || s.camera !== undefined || s.actor !== undefined || s.sound !== undefined) {
      if (s.change !== undefined && partNamed(finalDoc, plan, s.change) === null) throw new SceneError(`${what}: no part ${said(s.change)} to change.`);
      steps.push({ kind: 'look', t, for: span, label: s.change !== undefined ? `change ${s.change}` : s.camera ? 'camera' : s.actor ? `actor ${s.actor}` : 'sound', spec: s });
    } else throw new SceneError(`${what}: a step drives, releases, pushes, carries or changes something, or moves the camera.`);
  }
  steps.sort((a, b) => a.t - b.t);

  // Actors: their weight on what they are on, and where their hands must reach.
  const actors: Actor[] = [];
  for (const [name, a] of Object.entries(scene.actors ?? {})) {
    const model = ACTORS[a.model] ?? (() => { throw new SceneError(`${scene.title}: no actor model "${a.model}" (${Object.keys(ACTORS).join(', ')}).`); })();
    if (!Array.isArray(a.at) || a.at.length < 3) throw new SceneError(`${scene.title}: actor ${name} at is [x, y, z] or [a part or frame, dx, dy, dz].`);
    let hips: V3;
    let on: number | null = null;
    if (typeof a.at[0] === 'string' && !/\d/.test(a.at[0][0]) && placeOf(finalDoc, plan, a.at[0]) && a.at.length === 4) {
      const base = placeOf(finalDoc, plan, a.at[0])!;
      on = partNamed(finalDoc, plan, a.at[0]) ?? partNamed(finalDoc, plan, a.at[0].split('.')[0]);
      hips = [0, 1, 2].map((k) => base[k] + amount(a.at[k + 1], 'mm', `actor ${name} at`, scope)) as V3;
    } else {
      hips = v3(a.at.slice(0, 3), `actor ${name} at`, scope);
      on = plan.parts.findIndex((p) => hips[0] >= p.box.min[0] && hips[0] <= p.box.max[0] && hips[1] >= p.box.min[1] && hips[1] <= p.box.max[1] && Math.abs(hips[2] - p.box.max[2]) < 80);
      if (on < 0) on = null;
    }
    const pose = a.pose ?? 'stand';
    // Standing, "at" is where the feet are: the hips are half the height above.
    if (!SITTING.test(pose)) hips = [hips[0], hips[1], hips[2] + model.tall * 530];
    const reach = (a.reach ?? []).map((r) => ({ name: r, at: placeOf(finalDoc, plan, r) ?? (() => { throw new SceneError(`actor ${name}: nothing called "${r}" to reach.`); })() }));
    actors.push({ name, model: a.model, kg: model.kg, tall: model.tall, hips, facing: a.facing === undefined ? 0 : amount(a.facing, 'deg', `actor ${name} facing`, scope), pose, reach, on: a.weighs === false ? null : on });
  }
  const gravity = tab.gravity === undefined ? EARTH : amount(tab.gravity, 'm/s^2', 'gravity', scope);
  const outside = scene.outside === undefined ? 101_325 : amount(scene.outside, 'Pa', `${scene.title} outside`, scope);
  const step = scene.step === undefined ? null : amount(scene.step, 's', `${scene.title} step`, scope);
  if (step !== null && (!(step > 0) || step > 0.001 || duration / step > 400_000)) throw new SceneError(`${scene.title}: step must be 1 ms or less, and no more than 400000 of them in the scene.`);
  return { outside, step, doc: finalDoc, plan, scene, duration, steps, drives: [...drives].map(([joint, most]) => ({ joint, most, pace: paces.get(joint) })), joints: jointById, jointNames, actors, props, flexible, notes, values, gravity };
}

// ------------------------------------------------------------------------------------------------ playing --

/** Parts drawn this far into each other, mm, are not just resting there. */
const DRAWN_IN = 0.3;

/** "no overlaps": the parts' real solids, looked at all through the scene. */
const OVERLAPS = /^no\s+overlaps?$/i;

/** A drive's progress: where it was going, the hardest it pushed, and how far it fell behind. */
interface DriveRun { step: Extract<Step, { kind: 'drive' }>; from: number; peak: number; behind: number; stuckAt: number | null; reached: number; done: boolean }

/**
 * Plays a prepared scene on a world: call `apply` before each stretch of time and `sample` after it. The page and the
 * command line both play scenes with this, so what the person sees is what the check reported.
 */
export class Player {
  readonly p: Prepared;
  private started = new Set<Step>();
  private drives = new Map<string, DriveRun>();
  private finishedDrives: DriveRun[] = [];
  /** For each joint: its reading at the start, lowest, highest and last, and how far it has gone all told. */
  readonly trace = new Map<string, { first: number; least: number; most: number; last: number; turned: number; prev: number; swings: { way: number; times: number[] } }>();
  readonly partStart: V3[];
  readonly partPeak: { rise: number; moved: number }[];
  readonly touches = new Map<string, { a: number; b: number; first: number; deepest: number; whileStalled: boolean }>();
  readonly atStart = new Set<string>();
  private carrying: { step: Extract<Step, { kind: 'carry' }>; from: V3 } | null = null;
  /** What a step changed in how things look, for the page: part name, and what. */
  readonly looks: { t: number; label: string; spec: StepSpec }[] = [];
  /** The gas and the loads, and what the scene's own formulas do. */
  readonly machine: Machine;
  readonly acting: Acting;
  /** Its batteries, switches and motors. */
  readonly circuit: Circuit | null;
  /** What its sensors and its program do. */
  readonly brain: Brain | null;
  /** Whether parts run through each other, when the scene asks ("no overlaps"). */
  readonly clearance: Clearance | null;
  /** The same for parts tied to each other by their joints, which no touch is felt between, whether asked or not. */
  readonly fits: Clearance | null;

  constructor(prepared: Prepared, world: World, untouched: [number, number][] = []) {
    this.p = prepared;
    this.partStart = prepared.plan.parts.map((_, i) => world.pose(i).at);
    this.partPeak = prepared.plan.parts.map(() => ({ rise: 0, moved: 0 }));
    for (const pj of prepared.plan.joints) {
      const v = this.reading(world, pj.joint);
      this.trace.set(pj.joint.id, { first: v, least: v, most: v, last: v, turned: 0, prev: v, swings: { way: 0, times: [] } });
    }
    for (const c of world.contacts()) this.atStart.add(`${c.a},${c.b}`);
    this.circuit = prepared.doc.circuit?.length ? circuitFor(prepared.doc.circuit, prepared.doc.joints) : null;
    try {
      const joint = (n: string) => jointNamed(prepared.doc, n);
      this.machine = new Machine(prepared.scene.engine, prepared.scene.loads ?? [], world, prepared.duration, joint, prepared.values.scope);
      this.acting = new Acting(list3(prepared.scene.chambers, 'chambers'), list3(prepared.scene.forces, 'forces'), { joint, part: (n) => partNamed(prepared.doc, prepared.plan, n), place: (n) => placeOf(prepared.doc, prepared.plan, n), scope: prepared.values.scope, world, outside: prepared.outside, electric: electricOf(() => this.circuit) }, prepared.duration);
    } catch (e) {
      throw e instanceof MachineError || e instanceof FormulaError ? new SceneError(`${prepared.scene.title}: ${e.message}`) : e;
    }
    // What pushes on one joint adds up, whoever it is.
    const pushes = new Map<string, number>();
    const push = (joint: string, effort: number) => void pushes.set(joint, (pushes.get(joint) ?? 0) + effort);
    world.before = (dt) => {
      for (const k of pushes.keys()) pushes.set(k, 0);
      this.machine.step(dt, push);
      this.acting.step(dt, push);
      for (const [joint, effort] of pushes) world.effortOn(joint, effort);
    };
    if (this.circuit) hook(world, this.circuit);
    try { this.brain = brainFor(prepared.doc, prepared.values.params, prepared.scene, this.acting, world, this.circuit); } catch (e) { throw new SceneError(`${prepared.scene.title}: ${e instanceof Error ? e.message : String(e)}`); }
    this.clearance = (prepared.scene.expect ?? []).some((l) => OVERLAPS.test(l.trim())) ? new Clearance(prepared.plan, prepared.duration, [...prepared.plan.passing, ...untouched]) : null;
    this.fits = !this.clearance && untouched.length ? new Clearance(prepared.plan, prepared.duration, untouched, 24, 6000) : null;
    // Actors' weight, for the whole scene.
    for (const a of prepared.actors) if (a.on !== null) world.push(a.on, a.hips, [0, 0, -a.kg * prepared.gravity]);
  }

  /** What a joint reads now, in its own numbers (it was drawn at `start`). */
  reading(world: World, j: Joint): number {
    return (j.start ?? 0) + (world.joint(j.id) ?? 0);
  }

  /** Puts in hand whatever is due by the world's time. */
  apply(world: World) {
    const t = world.time;
    for (const s of this.p.steps) {
      if (s.t > t + 1e-9) break;
      if (!this.started.has(s)) {
        this.started.add(s);
        if (s.kind === 'drive') {
          const old = this.drives.get(s.joint.id);
          if (old) this.finish(old, world);
          this.drives.set(s.joint.id, { step: s, from: this.reading(world, s.joint), peak: 0, behind: 0, stuckAt: null, reached: this.reading(world, s.joint), done: false });
        } else if (s.kind === 'release') {
          const old = this.drives.get(s.joint.id);
          if (old) this.finish(old, world);
          this.drives.delete(s.joint.id);
          world.drive(s.joint.id, null);
        } else if (s.kind === 'switch') this.circuit?.toggle(s.id, s.on);
        else if (s.kind === 'push') world.push(s.part, s.at, s.force, s.t, s.t + s.for);
        else if (s.kind === 'carry') {
          if (world.grab(s.part, world.pose(s.part).at, true)) this.carrying = { step: s, from: world.pose(s.part).at };
        } else this.looks.push({ t: s.t, label: s.label, spec: s.spec });
      }
    }
    for (const run of this.drives.values()) {
      const s = run.step;
      const k = s.for > 0 ? Math.min(1, (t - s.t) / s.for) : 1;
      const target = run.from + (s.to - run.from) * k;
      const rate = s.for > 0 && k < 1 ? (s.to - run.from) / s.for : 0;
      world.drive(s.joint.id, target - (s.joint.start ?? 0), s.most, rate, s.starter ? s.to - run.from : 0);
    }
    if (this.carrying) {
      const { step, from } = this.carrying;
      const k = Math.min(1, (t - step.t) / step.for);
      world.drag([0, 1, 2].map((i) => from[i] + (step.to[i] - from[i]) * k) as V3);
      if (k >= 1 && t > step.t + step.for + 0.3) {
        world.release();
        this.carrying = null;
      }
    }
  }

  /** Notes how things are after a stretch of time. */
  sample(world: World) {
    const t = world.time;
    for (const pj of this.p.plan.joints) {
      const tr = this.trace.get(pj.joint.id)!;
      const v = this.reading(world, pj.joint);
      this.machine.mark(pj.joint.id, v, t);
      tr.turned += Math.abs(v - tr.prev);
      // Where it turned back, for how long a swing takes.
      const way = Math.sign(v - tr.prev);
      if (way && tr.swings.way && way !== tr.swings.way) tr.swings.times.push(t);
      if (way) tr.swings.way = way;
      tr.prev = v;
      tr.last = v;
      tr.least = Math.min(tr.least, v);
      tr.most = Math.max(tr.most, v);
    }
    this.p.plan.parts.forEach((p, i) => {
      if (p.fixed) return;
      const at = world.pose(i).at;
      const s = this.partStart[i];
      this.partPeak[i].rise = Math.max(this.partPeak[i].rise, at[2] - s[2]);
      this.partPeak[i].moved = Math.max(this.partPeak[i].moved, Math.hypot(at[0] - s[0], at[1] - s[1], at[2] - s[2]));
    });
    (this.clearance ?? this.fits)?.sample(world);
    let stalledNow = false;
    for (const run of this.drives.values()) {
      const s = run.step;
      const e = Math.abs(world.effort(s.joint.id) ?? 0);
      run.peak = Math.max(run.peak, e);
      const k = s.for > 0 ? Math.min(1, (t - s.t) / s.for) : 1;
      const target = run.from + (s.to - run.from) * k;
      const now = this.reading(world, s.joint);
      run.reached = now;
      run.behind = Math.abs(target - now);
      const far = s.joint.kind === 'slider' ? 3 : 5;
      // Fallen well behind while pushing as hard as it may: it is stuck there.
      if (run.behind > Math.max(far, 0.03 * Math.abs(s.to - run.from)) && e >= 0.95 * s.most) {
        run.stuckAt ??= now;
        stalledNow = true;
      } else if (run.behind < far) run.stuckAt = null;
      if (!run.done && t >= s.t + s.for - 1e-9) run.done = true;
    }
    const jointed = new Set(this.p.plan.joints.map((j) => `${Math.min(j.a, j.b)},${Math.max(j.a, j.b)}`));
    for (const c of world.contacts()) {
      const key = `${c.a},${c.b}`;
      // What rested against something as drawn is no news, unless it is well into it while a drive is stuck.
      const drawn = this.atStart.has(key);
      // Two parts on one joint lie against each other as a rule; while a drive is stuck, or when they only meet as it turns, that may be what holds it.
      if ((jointed.has(key) && drawn && !stalledNow) || c.depth < (drawn ? DRAWN_IN : stalledNow ? 0.0002 : 0.02) || ((drawn || c.a < 0) && !stalledNow)) continue;
      const was = this.touches.get(key);
      if (was) {
        was.deepest = Math.max(was.deepest, c.depth);
        was.whileStalled ||= stalledNow;
      } else this.touches.set(key, { a: c.a, b: c.b, first: t, deepest: c.depth, whileStalled: stalledNow });
    }
  }

  private finish(run: DriveRun, world: World) {
    run.reached = this.reading(world, run.step.joint);
    this.finishedDrives.push(run);
  }

  /** Every drive, finished or still going. */
  allDrives(): DriveRun[] {
    return [...this.finishedDrives, ...this.drives.values()];
  }
}

// --------------------------------------------------------------------------------------------- the report --

/** A measure a scene can name: "turns of pedal", "travel of lever", "ratio of rear to pedal", "rise of saddle". */
export function measure(text: string, player: Player, world: World | null): Quantity | null {
  const m = /^\s*(turns|joint|travel|period|inertia|effort|load|speed|ratio|rise|tilt|moves|reach|settled_speed|power|fuel|efficiency|pressure|least_pressure|peak_pressure|temperature|peak_temperature|flow|knock|fires|volts|amps|watts|brightness|charge|value|highest|lowest)\s+of\s+([\w.-]+)(?:\s+to\s+([\w.-]+))?\s*$/i.exec(text);
  if (!m) return null;
  const [, what, name, other] = m;
  const p = player.p;
  const jointOf = (n: string) => {
    const j = jointNamed(p.doc, n);
    if (!j) throw new SceneError(`"${text}": no joint ${said(n)}${jointsOf(p.doc)}.`);
    const tr = player.trace.get(j.id);
    if (!tr) throw new SceneError(`"${text}": ${n} does not move in this scene.`);
    return { j, tr };
  };
  const angle = (j: Joint, v: number): Quantity => (j.kind === 'slider' ? { value: v / 1000, dims: [1, 0, 0] } : { value: (v * Math.PI) / 180, dims: [0, 0, 0], angle: true });
  switch (what.toLowerCase()) {
    case 'turns': {
      const { j, tr } = jointOf(name);
      return { value: Math.abs(tr.last - tr.first) / (j.kind === 'slider' ? 1 : 360), dims: [0, 0, 0] };
    }
    case 'joint': {
      const { j, tr } = jointOf(name);
      return angle(j, tr.last);
    }
    case 'travel': {
      const { j, tr } = jointOf(name);
      return angle(j, tr.most - tr.least);
    }
    case 'period': {
      const { times } = jointOf(name).tr.swings;
      if (times.length < 3) throw new SceneError(`"${text}": ${name} did not swing to and fro.`);
      return { value: (2 * (times[times.length - 1] - times[0])) / (times.length - 1), dims: [0, 0, 1] };
    }
    case 'inertia': {
      const { j } = jointOf(name);
      return { value: world?.heavy(j.id) ?? 0, dims: j.kind === 'slider' ? [0, 1, 0] : [2, 1, 0] };
    }
    case 'speed': {
      const moving = jointNamed(p.doc, name) ? null : partNamed(p.doc, p.plan, name);
      if (moving !== null && world) return { value: Math.hypot(...world.going(moving)), dims: [1, 0, -1] };
      const { j, tr } = jointOf(name);
      const t = Math.max(1e-6, world?.time ?? p.duration);
      return j.kind === 'slider' ? { value: (tr.last - tr.first) / 1000 / t, dims: [1, 0, -1] } : { value: ((tr.last - tr.first) * Math.PI) / 180 / t, dims: [0, 0, -1] };
    }
    case 'effort': {
      const { j } = jointOf(name);
      const peak = player.allDrives().filter((r) => r.step.joint.id === j.id).reduce((m, r) => Math.max(m, r.peak), 0);
      return { value: peak, dims: j.kind === 'slider' ? [1, 1, -2] : [2, 1, -2] };
    }
    case 'load': {
      const j = jointNamed(p.doc, name);
      const c = j && world?.bears(j.id);
      if (!c) throw new SceneError(`"${text}": no joint ${said(name)} that carries anything.`);
      return { value: c.peak, dims: [1, 1, -2] };
    }
    case 'ratio': {
      if (!other) throw new SceneError(`"${text}": a ratio is "ratio of follower to leader".`);
      const a = jointOf(name);
      const b = jointOf(other);
      const lead = b.tr.last - b.tr.first;
      if (Math.abs(lead) < 1e-6) throw new SceneError(`"${text}": ${other} did not move, so there is no ratio.`);
      return { value: (a.tr.last - a.tr.first) / lead, dims: [0, 0, 0] };
    }
    case 'rise':
    case 'moves': {
      const part = partNamed(p.doc, p.plan, name);
      if (part === null) throw new SceneError(`"${text}": no part ${said(name)}.`);
      const peak = player.partPeak[part];
      return { value: (what === 'rise' ? peak.rise : peak.moved) / 1000, dims: [1, 0, 0] };
    }
    case 'volts': case 'amps': case 'watts': case 'brightness': case 'charge': {
      const plain = (x: string) => x.replace(/[^\w]+/g, '_').toLowerCase();
      const s = player.circuit?.parts.find((x) => plain(x.part.name) === plain(name));
      if (!s) throw new SceneError(`"${text}": the circuit has no "${name}".`);
      const k = what.toLowerCase();
      return { value: k === 'volts' ? s.volts : k === 'amps' ? Math.abs(s.amps) : k === 'watts' ? Math.abs(s.watts) : k === 'charge' ? s.charge ?? 0 : s.lit, dims: [0, 0, 0] };
    }
    case 'tilt': {
      const part = partNamed(p.doc, p.plan, name);
      if (part === null || !world) throw new SceneError(`"${text}": no part ${said(name)}.`);
      const [w] = world.pose(part).turn;
      return { value: 2 * Math.acos(Math.min(1, Math.abs(w))), dims: [0, 0, 0], angle: true };
    }
    default: {
      const j = jointNamed(p.doc, name);
      const q = player.brain?.measure(what.toLowerCase(), name) ?? player.acting.measure(what.toLowerCase(), name) ?? player.machine.measure(what.toLowerCase(), name, j);
      if (!q) throw new SceneError(`"${text}": the scene has no engine, chamber or joint "${name}" to measure that of.`);
      return q;
    }
  }
}

/** A formula or a measure, worked out at the end of a scene. */
function valueOf(text: string, player: Player, world: World | null): Quantity {
  return measure(text, player, world) ?? evaluate(text, player.p.values.scope);
}

/** Checks one `expect` line: "turns of pedal over 5", "ratio of g2 to pedal near -0.5", "no stalls", "1060 mm <= frame.wheelbase <= 1120 mm". */
export function check(line: string, player: Player, world: World | null): { line: string; pass: boolean; got?: string } {
  const s = line.trim();
  if (/^no\s+stalls?$/i.test(s)) {
    const stalled = player.allDrives().filter((r) => r.stuckAt !== null);
    return { line, pass: !stalled.length, got: stalled.length ? `${stalled.map((r) => r.step.label).join(', ')} stalled` : 'none stalled' };
  }
  if (OVERLAPS.test(s) && player.clearance) return { line, ...player.clearance.result() };
  if (/^no\s+(contacts|clashes|collisions)$/i.test(s)) {
    const n = player.touches.size;
    return { line, pass: !n, got: n ? `${n} pair${n > 1 ? 's' : ''} met` : 'none met' };
  }
  const word = /^(.+?)\s+(over|under|near|above|below)\s+(.+)$/i.exec(s);
  if (word) {
    const got = valueOf(word[1], player, world);
    const want = evaluate(word[3], player.p.values.scope, sameDims(got.dims, [0, 0, 0]) ? undefined : undefined);
    if (!sameDims(got.dims, want.dims) && !(want.value === 0)) {
      // An angle measure checked against a plain number means degrees; a length against a plain number means mm, how hot it is °C.
      const plain = sameDims(want.dims, [0, 0, 0]);
      if (!plain) throw new SceneError(`"${line}": ${word[1]} and ${word[3]} are not the same kind.`);
      if (got.dims[3] === 1) want.value += 273.15;
      else want.value *= got.dims[0] === 1 ? 1e-3 : 1;
      want.dims = got.dims;
    }
    const warm = got.dims[3] === 1 && got.dims.every((d, i) => i === 3 || !d);
    const op = word[2].toLowerCase();
    const near = Math.max(Math.abs(want.value) * 0.05, got.angle ? Math.PI / 180 : sameDims(got.dims, [0, 0, 0]) ? 0.01 : 0);
    const pass = op === 'over' || op === 'above' ? got.value > want.value : op === 'under' || op === 'below' ? got.value < want.value : Math.abs(got.value - want.value) <= near;
    return { line, pass, got: warm ? `${figure(got.value - 273.15)} °C` : show(got) };
  }
  // Comparisons, chained: a <= b <= c.
  const parts = s.split(/(<=|>=|<|>)/).map((x) => x.trim());
  if (parts.length >= 3) {
    const vals = parts.filter((_, i) => i % 2 === 0).map((x) => valueOf(x, player, world));
    const ops = parts.filter((_, i) => i % 2 === 1);
    let pass = true;
    for (let i = 0; i < ops.length; i++) {
      const [a, b] = [vals[i], vals[i + 1]];
      if (!sameDims(a.dims, b.dims)) throw new SceneError(`"${line}": ${parts[i * 2]} and ${parts[i * 2 + 2]} are not the same kind.`);
      const ok = ops[i] === '<=' ? a.value <= b.value + 1e-12 : ops[i] === '>=' ? a.value >= b.value - 1e-12 : ops[i] === '<' ? a.value < b.value : a.value > b.value;
      pass &&= ok;
    }
    return { line, pass, got: vals.map((v) => show(v)).join(', ') };
  }
  throw new SceneError(`"${line}": an expectation is "<measure> over|under|near <value>", "no stalls", "no contacts", "no overlaps", or a comparison such as "1060 mm <= frame.wheelbase <= 1120 mm".`);
}

/** An actor's hands: how far it must lean to reach each thing, or that it cannot. */
function reachOf(a: Actor): string[] {
  if (!PEOPLE.has(a.model)) return [];
  const H = a.tall * 1000;
  const arm = 0.4 * H;
  const torso = 0.29 * H;
  const out: string[] = [];
  const f = (a.facing * Math.PI) / 180;
  const fwd = [Math.cos(f), Math.sin(f)];
  const left = [-fwd[1], fwd[0]];
  for (const r of a.reach) {
    // The shoulder on the side of what it reaches for.
    const rel = [r.at[0] - a.hips[0], r.at[1] - a.hips[1]];
    const side = rel[0] * left[0] + rel[1] * left[1] >= 0 ? 1 : -1;
    const shoulder = (lean: number): V3 => [
      a.hips[0] + fwd[0] * torso * Math.sin(lean) + left[0] * side * 0.13 * H,
      a.hips[1] + fwd[1] * torso * Math.sin(lean) + left[1] * side * 0.13 * H,
      a.hips[2] + torso * Math.cos(lean),
    ];
    const far = (lean: number) => Math.hypot(...shoulder(lean).map((v, k) => v - r.at[k]));
    const upright = far(0);
    let lean = 0;
    while (lean <= 60 && far((lean * Math.PI) / 180) > arm) lean += 1;
    const lengths = Math.round((upright / arm) * 10) / 10;
    if (lean > 60) out.push(`${a.name} cannot reach ${r.name}: ${lengths} arm's lengths away, too far even leaning 60°.`);
    else if (lean > 20) out.push(`${a.name} leans ${lean}° to reach ${r.name}, ${lengths} arm's lengths away.`);
  }
  return out;
}

export interface SceneReport {
  title: string;
  seconds: number;
  readouts: { name: string; value: string }[];
  drives: { joint: string; from: string; to: string; reached: string; peak: string; most: string; stalled: string | null }[];
  follows: { joint: string; leader: string; ratio: number; measured: number | null }[];
  checks: { line: string; pass: boolean; got?: string }[];
  inputs: { line: string; pass: boolean; got?: string }[];
  stopEachOther: string[];
  touch: string[];
  reach: string[];
  /** The hardest each joint pushed on its part `a`, N, and which way (as that part is drawn). */
  carries: { joint: string; id: string; peak: number; mean: number; way: V3 }[];
  /** What the gas and the loads did. */
  machine: string[];
  looks: string[];
  notChecked: string[];
  notes: string[];
  pass: boolean;
  result: string;
}

const unitText = (j: Joint) => (j.kind === 'slider' ? 'mm' : 'deg');
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Plays one scene to its end with nobody watching and says what happened. */
export async function runScene(prepared: Prepared, readouts: ReadoutSpec[] = [], tested: Set<string> = new Set(), pause?: () => Promise<void>): Promise<SceneReport> {
  await initPhysics();
  const p = prepared;
  const untouched = tied(p.plan);
  let world: World;
  try {
    world = new World(p.plan, { gravity: p.gravity, drives: p.drives, untouched, fine: p.step ?? !!(p.scene.engine || p.scene.chambers?.length) });
  } catch (e) {
    if (e instanceof PhysicsError) throw new SceneError(e.message);
    throw e;
  }
  try {
    const player = new Player(p, world, untouched);
    const STEP = 0.01;
    let last = Date.now();
    while (world.time < p.duration - 1e-9 && !world.broke) {
      player.apply(world);
      world.advance(Math.min(STEP, p.duration - world.time));
      player.sample(world);
      if (pause && Date.now() - last > 12) { await pause(); last = Date.now(); }
    }
    const name = (i: number) => (i < 0 ? 'the ground' : p.plan.parts[i].name);
    const drives = player.allDrives().map((r) => {
      const j = r.step.joint;
      const u = unitText(j);
      const stalled = r.stuckAt !== null ? `drive ${jointLabel(p, j)} STALLED at ${figure(r.reached)} ${u}, peak effort ${figure(r.peak)} ${j.kind === 'slider' ? 'N' : 'N·m'} (it may push ${figure(r.step.most)})` : null;
      return { joint: jointLabel(p, j), from: `${figure(r.from)} ${u}`, to: `${figure(r.step.to)} ${u}`, reached: `${figure(r.reached)} ${u}`, peak: `${figure(r.peak)} ${j.kind === 'slider' ? 'N' : 'N·m'}`, most: `${figure(r.step.most)} ${j.kind === 'slider' ? 'N' : 'N·m'}`, stalled };
    });
    const follows = p.plan.joints.flatMap(({ joint: j }) => {
      if (!j.follows) return [];
      const lead = p.joints.get(j.follows.joint);
      const [a, b] = [player.trace.get(j.id), lead && player.trace.get(lead.id)];
      const moved = a && b && Math.abs(b.last - b.first) > 1e-3 ? (a.last - a.first) / (b.last - b.first) : null;
      return [{ joint: jointLabel(p, j), leader: lead ? jointLabel(p, lead) : j.follows.joint, ratio: j.follows.ratio, measured: moved === null ? null : Math.round(moved * 1000) / 1000 }];
    });
    const shownReadouts = readouts.map((r) => {
      try {
        if (r.value) return { name: r.name, value: show(valueOf(r.value, player, world), r.as) };
        const text = (r.text ?? '').replace(/\{([^}]+)\}/g, (_, inner: string) => {
          const m = /^(.*?)(?:\s+(as\s+.+|in\s+.+))?$/.exec(inner.trim())!;
          return show(valueOf(m[1], player, world), m[2]);
        });
        return { name: r.name, value: text };
      } catch (e) {
        return { name: r.name, value: `cannot be worked out: ${e instanceof FormulaError || e instanceof SceneError ? e.message : String(e)}` };
      }
    });
    const checks = (p.scene.expect ?? []).map((line) => {
      try {
        return check(line, player, world);
      } catch (e) {
        return { line, pass: false, got: e instanceof Error ? e.message : String(e) };
      }
    });
    const inputs = (p.scene.inputs ?? []).map((line) => {
      try {
        return check(line, player, world);
      } catch (e) {
        return { line, pass: false, got: e instanceof Error ? e.message : String(e) };
      }
    });
    const stopEachOther = [...player.touches.values()].filter((t) => t.whileStalled).map((t) => `${name(t.a)} and ${name(t.b)}${player.atStart.has(`${t.a},${t.b}`) ? ` (drawn ${figure(t.deepest)} mm into each other)` : ''}`);
    const touch = [...player.touches.values()].filter((t) => !t.whileStalled && !(p.props.size && [t.a, t.b].some((i) => i >= 0 && p.plan.parts[i].bodies.some((b) => p.props.has(b.id))))).map((t) => `${name(t.a)} and ${name(t.b)} (from ${r1(t.first)} s, ${figure(t.deepest)} mm in)`);
    const reach = p.actors.flatMap(reachOf);
    // What this scene says nothing about.
    const designParts = (p.doc.design?.parts ?? []).map((x) => x.name);
    const untested = designParts.filter((n) => !tested.has(n));
    const loops = p.plan.joints.filter(({ joint }) => joint.close).map(({ joint }) => jointLabel(p, joint));
    const notChecked = [
      ...(untested.length ? [`Strength NOT CHECKED for ${list(untested)}: no stress test covers ${untested.length > 1 ? 'them' : 'it'}.`] : []),
      ...(p.flexible.length ? [`${list(p.flexible)} NOT CHECKED: flexible, left out of the simulation.`] : []),
      ...(loops.length ? [`Forces in the closed linkage (${list(loops)}) are estimates: a loop is held by a stiff spring, not a pin.`] : []),
      ...(p.actors.length ? ['Actors only add their weight and are checked for reach; they do not push or pull.'] : []),
      `${p.scene.engine ? 'How hot the parts get (physics_heat)' : 'Heat (physics_heat)'}, knocks, screws and welds are NOT CHECKED.`,
    ];
    const stalled = drives.filter((d) => d.stalled);
    const machine = player.machine.report((j) => jointLabel(p, j));
    const acting = player.acting.report();
    machine.lines.push(...acting.lines);
    machine.wrong.push(...acting.wrong);
    const thought = player.brain?.report();
    if (thought) { machine.lines.push(...thought.lines); machine.wrong.push(...thought.wrong); }
    const fits = player.fits?.result();
    if (fits && !fits.pass) machine.wrong.push(fits.got);
    const electric = player.circuit ? circuitReport(player.circuit, p.doc.joints) : null;
    machine.wrong.push(...(player.circuit?.parts.filter((s) => s.dead).map((s) => `${s.part.name} ${s.dead}`) ?? []));
    const failed = checks.filter((c) => !c.pass);
    const badInputs = inputs.filter((c) => !c.pass);
    const pass = !world.broke && !stalled.length && !failed.length && !badInputs.length && !machine.wrong.length;
    const result = world.broke
      ? 'FAIL: it flew apart (something is forced into the same place as something else, or a drive is far too strong).'
      : pass
        ? `PASS (estimated): ${checks.length ? `${checks.length} of ${checks.length} expectations met` : 'it ran to the end'}${stalled.length ? '' : ', no drive stalled'}.`
        : `FAIL: ${[...stalled.map((d) => d.stalled!), ...failed.map((c) => `expected ${c.line}, got ${c.got}`), ...badInputs.map((c) => `input ${c.line} does not hold (${c.got})`), ...machine.wrong].join('; ')}.`;
    return {
      title: p.scene.title,
      seconds: r1(world.time),
      readouts: shownReadouts,
      drives,
      follows,
      checks,
      inputs,
      stopEachOther,
      touch,
      reach,
      carries: p.plan.joints.flatMap(({ joint: j }) => { const c = world.bears(j.id); return c && c.peak > 0 ? [{ joint: jointLabel(p, j), id: j.id, peak: c.peak, mean: c.mean, way: c.way }] : []; }),
      machine: [...machine.lines, ...(electric ? [...Object.entries(electric.parts).map(([n, x]) => `${n}: ${x}`), ...(electric.lasts ?? []), ...(electric.wrong ?? [])] : [])],
      looks: player.looks.map((l) => `${figure(l.t)} s ${l.label} (shown in the page, not simulated)`),
      notChecked,
      notes: [...p.notes, ...world.notes],
      pass,
      result,
    };
  } finally {
    world.dispose();
  }
}

const jointLabel = (p: Prepared, j: Joint) => [...p.jointNames].find(([, id]) => id === j.id)?.[0] ?? j.name;

/** Every scene of a tab, played to its end. */
export async function runTab(doc: Doc, tabText: string, path: string, options: { scene?: number; set?: Record<string, number | string>; tested?: Set<string> } = {}) {
  const tab = parseTab(tabText, path);
  if (!isTryTab(tab)) throw new SceneError(`${path} has no scenes to try.`);
  const which = options.scene === undefined ? tab.scenes!.map((_, i) => i) : [options.scene];
  const scenes: SceneReport[] = [];
  for (const i of which) scenes.push(await runScene(prepare(doc, tab, i, options.set), tab.readouts, options.tested ?? new Set()));
  return { tab: tab.title ?? path, about: tab.about, scenes, pass: scenes.every((s) => s.pass) };
}

/** A scene's report as plain lines, for the command line and the agent. */
export function sceneText(r: SceneReport): string[] {
  const out = [`SCENE "${r.title}" (${r.seconds} s)`];
  for (const d of r.drives) out.push(d.stalled ? `  ${d.stalled}` : `  drive ${d.joint}: ${d.from} to ${d.to}, reached ${d.reached}, peak effort ${d.peak} (may push ${d.most})`);
  for (const f of r.follows) out.push(`  ${f.joint} follows ${f.leader} at ${figure(f.ratio)}: measured ${f.measured === null ? 'nothing (it did not move)' : f.measured}${f.measured !== null && Math.abs(f.measured - f.ratio) <= Math.max(0.01, Math.abs(f.ratio) * 0.02) ? ' (holds)' : f.measured === null ? '' : ' (DOES NOT HOLD)'}`);
  for (const ro of r.readouts) out.push(`  ${ro.name}: ${ro.value}`);
  for (const c of r.inputs) out.push(`  input ${c.pass ? 'ok' : 'FAILS'}: ${c.line}${c.got ? ` (${c.got})` : ''}`);
  for (const c of r.checks) out.push(`  expect ${c.pass ? 'PASS' : 'FAIL'}: ${c.line}${c.got ? ` (got ${c.got})` : ''}`);
  out.push(`  Parts that stop each other: ${r.stopEachOther.length ? r.stopEachOther.join('; ') : 'none'}`);
  if (r.touch.length) out.push(`  Parts that touch: ${r.touch.join('; ')}`);
  if (r.carries.length) out.push(`  Carried at the hardest (and on the whole): ${[...r.carries].sort((a, b) => b.peak - a.peak).slice(0, 12).map((c) => `${c.joint} ${figure(c.peak)} N (${figure(c.mean)})`).join(', ')}`);
  for (const x of r.machine) out.push(`  ${x}`);
  for (const x of r.reach) out.push(`  Reach: ${x}`);
  for (const x of r.looks) out.push(`  ${x}`);
  for (const x of r.notes) out.push(`  Note: ${x}`);
  for (const x of r.notChecked) out.push(`  ${x}`);
  out.push(`  Result: ${r.result}`);
  return out;
}


