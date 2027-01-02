/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Autora 3D as a Panacea piece (Autora's MD-6, docs/PANACEA-SPEC.md S-W1, S-M, S-X3): with `?piece=1` the app has no top bar,
 * parts pane, tool rail, All tools grid, settings cards or view cube. Every tool and setting is in the piece's right-click
 * menu, the shared one Autora draws around this frame (its CadWindow.tsx and BoardMenu), since a menu must reach past the
 * frame's edges and wear Autora's look (S-P6, S-M7).
 *
 * So this module only describes the menu, from the app's state at this moment:
 *   - `entries`: plain commands in groups (Add, Edit, Combine, View, Send to, File), each with an id the window sends back;
 *   - `panels`: settings as data (sliders, numbers, chips, swatches, colours, switches, buttons, a name, a picture, a list),
 *     which the window draws inside the menu and changes live (S-M3). Nothing here is drawn on the canvas;
 *   - `icons`: the ids for the row along the menu's top, chosen by what is picked (S-M2a), each with why it is there (S-M2b);
 *   - `status`: what the handle says ("2 shapes · 3 hidden"), in place of the status chips.
 * What does not apply now is left out, not greyed (S-M6). Every command the rail, its cards, the top bar and the parts pane
 * had is here (S-P7); `tests/ui-cad-piece.test.ts` in Autora holds that.
 */
import { fine } from '../utils/fine';
import type { Body3D, Rig, SceneLook, ShapeGroup } from '../types';
import { MATERIAL_PRESETS, SWATCHES } from '../types';
import type { RailProps } from '../components/Rail';
import { SHAPE_LABELS, type ShapeKind } from '../utils/primitives';
import { circuitTroubles, type CircuitArgs } from '../core/circuitOps';
import { circuitPanel } from './circuitMenu';
import { graphicsPanel, scanMenu } from './scanMenu';
import { sectionRange, sectionStart, type Section } from './section';
import type { ScanState } from './useScan';
import { CLARITIES, CLARITY_KINDS, DEFAULT_PATTERN, LIGHT_COLOURS, PATTERNS, clarityOf, SURFACE_RANGES, imageDataUrl, resolveSurface, type SurfaceNumber } from '../utils/surface';
import { GROOM_TOOLS, HAIR_RANGES, settleHair, type HairNumber } from '../utils/hair';
import { BRUSH_KINDS, MIN_RADIUS } from '../utils/sculpt';
import { describeEdges, edgesOfKind, isWholeGroup, listFeatures, type EdgeGroup } from '../utils/edges';
import { selectionBounds } from '../utils/transform';
import { bodyStats } from '../components/Sidebar';
import { sculptable } from '../components/TopBar';
import type { CubeFace } from '../components/ViewCube';
import { bendText, verdict, weightText, type StrengthFound, type StrengthOptions } from '../components/strengthView';
import type { ApartOptions } from '../components/apartView';
import type { Carried, TryOptions } from '../components/tryView';
import { CLAYS, READY, READY_SIZES, type Clay, type ReadyArgs } from '../core/starts';
import type { Way } from './way';
import type { JointArgs, PhysicsArgs } from '../core/physicsOps';
import type { FillArgs } from '../core/fillOps';
import { litres } from '../core/fillOps';
import type { CircuitPart, Joint, JointKind } from '../types';
import { MATTER, matterOf, type Matter } from '../physics/matter';
import { bendsAs } from '../physics/soft';
import { solidOf } from '../physics/solid';
import { BEARINGS, BEARING_KINDS } from '../physics/bearing';
import { couldBeTyre, drumsOf, tyreUnder } from '../physics/tyre';
import { groupChain } from '../utils/groups';
import type { Graph, Graphable } from '../components/tryTrail';
import type { SceneChoice } from '../project/live';
import type { Desk } from './useDesk';

/** One control of a panel, as data the window draws (Autora's components/panacea/MenuControls.tsx reads the same shape). */
export type Control =
  | { kind: 'slider'; id: string; label: string; value: number; min: number; max: number; step: number; unit?: string; percent?: boolean }
  | { kind: 'number'; id: string; label: string; value: number; min?: number; max?: number; unit?: string }
  | { kind: 'choice'; id: string; label: string; value: string; options: { value: string; label: string; hint?: string }[] }
  | { kind: 'swatches'; id: string; label: string; value: string; options: { value: string; name: string }[] }
  | { kind: 'colour'; id: string; label: string; value: string }
  | { kind: 'toggle'; id: string; label: string; value: boolean; hint?: string }
  | { kind: 'button'; id: string; label: string; danger?: boolean; hint?: string }
  | { kind: 'text'; id: string; label: string; value: string }
  | { kind: 'file'; id: string; label: string; accept: string }
  | { kind: 'list'; id: string; label: string; items: { value: string; label: string; detail?: string; thumb?: string; on?: boolean; depth?: number; actions?: { id: string; label: string; on?: boolean; danger?: boolean }[] }[] }
  /** A line over time: [seconds, value]. */
  | { kind: 'graph'; id: string; label: string; unit: string; points: [number, number][] }
  | { kind: 'note'; text: string }
  | { kind: 'heading'; text: string };

export interface PiecePanel { id: string; label: string; controls: Control[] }
export interface PieceEntry { id: string; label: string; group: string; on?: boolean; keys?: string; heading?: string }
/** An icon of the top row: an entry's id, or `panel:<id>` to open that panel. */
export interface PieceIcon { id: string; why: string }
export interface PieceMenu { entries: PieceEntry[]; panels: PiecePanel[]; icons: PieceIcon[]; status: string }

/** What the window sends back: an entry pressed, or a control of a panel changed. */
export interface PieceModel {
  menu: PieceMenu;
  run: (id: string) => void;
  set: (panel: string, id: string, value: unknown) => void;
}

/** Everything the menu reads and does: the rail's own props (one list, so the rail and the menu cannot drift), and what the
    top bar, the parts pane, the view cube and the export card held. */
export interface PieceState extends RailProps {
  /** Which way in the menu is for now (autora/way.ts); null: nothing says, so it holds both. */
  way: Way | null;
  /** What the person asked for; null: it follows the work. */
  wayChosen: Way | null;
  onWay: (way: Way | null) => void;
  onClay: (kind: Clay) => void;
  onToClay: (id: string) => void;
  /** The ready-made part being set, and adding it. */
  ready: ReadyArgs;
  onReady: (next: ReadyArgs) => void;
  onAddReady: () => void;
  bodies: Body3D[];
  groups: ShapeGroup[];
  selectedBodyIds: string[];
  enteredName: string | null;
  isolatedNames: string;
  xray: boolean;
  onXray: () => void;
  /** X-ray and heat map (autora/useScan.ts). */
  see: ScanState;
  /** Heat a circuit makes, W by shape; null without one. */
  circuitHeat: Map<string, number> | undefined;
  /** Section view: a cutting plane through the model, or null when off. */
  section: Section | null;
  onSection: (next: Section | null) => void;
  /** Leaving a comment: while true, a press on the model picks the point. */
  commentMode: boolean;
  onCommentMode: (on: boolean) => void;
  /** Checks, saved tests, versions, comments and drawings. */
  desk: Desk;
  onView: (face: CubeFace | 'fit') => void;
  onPickParts: (ids: string[], extend: boolean) => void;
  onRename: (kind: 'shape' | 'object' | 'item', id: string, name: string) => void;
  onPartSave: (kind: 'shape' | 'object', id: string) => void;
  onEnterGroupId: (id: string) => void;
  onClone: (id: string) => void;
  /** A finished picture from where the eye is, to keep. */
  onRender: () => void;
  onExport: (as: 'stl' | '3mf' | 'glb' | 'obj' | 'svg' | 'dxf' | 'csv' | 'json') => void;
  onSendToGame?: (physics: 'none' | 'falls' | 'fixed') => void;
  onClearAll: () => void;
  onStarter: () => void;
  onCornerRadius: (id: string, r: number) => void;
  onEditEdge: (sel: { bodyId: string; kind: 'top' | 'bottom' | 'corner'; index: number }) => void;
  onRemoveEdge: (sel: { bodyId: string; kind: 'top' | 'bottom' | 'corner'; index: number }) => void;
  phone: boolean;
  pickSeveral: boolean;
  onPickSeveral: (on: boolean) => void;
  sculptOn: boolean;
  onSculptOn: (on: boolean) => void;
  bonesShown: boolean;
  onBonesShown: (on: boolean) => void;
  rig: Rig | undefined;
  look: SceneLook | undefined;
  motion: Motion;
}

/** Which way a load pushes: x right, y away, z up. */
const WAYS: [id: string, label: string, way: StrengthOptions['way']][] = [
  ['down', 'Down', [0, 0, -1]], ['up', 'Up', [0, 0, 1]], ['left', 'Left', [-1, 0, 0]], ['right', 'Right', [1, 0, 0]], ['front', 'To the front', [0, -1, 0]], ['back', 'To the back', [0, 1, 0]],
];
const HOLDS: [id: StrengthOptions['held'], label: string, hint: string][] = [
  ['stands', 'Where it stands', 'It rests on the ground, or on what is under it'],
  ['back', 'Its back', 'Bolted there, as to a wall'], ['front', 'Its front', 'Bolted there'], ['left', 'Its left end', 'Bolted there'], ['right', 'Its right end', 'Bolted there'],
  ['top', 'Its top', 'It hangs from there'], ['bottom', 'Its foot', 'Bolted down'],
  ['joints', 'Its joints', 'Where it is joined to what stands: a crank, a lever, a lid'],
];
/** One part's flight while it is tried in air, as the Try it panel says it. */
export interface TryFlight {
  name: string;
  wing: boolean;
  area: number;
  span: number;
  from: 'auto' | 'set';
  distance: number;
  drop: number;
  sinkRate: number;
  peakSpeed: number;
  lifted: boolean;
  glided: boolean;
}

/** What can be round a model while it is tried. */
const PLACES: [id: TryOptions['place'], label: string][] = [['auto', 'Fits the model'], ['road', 'Road'], ['water', 'Water'], ['room', 'Room'], ['bench', 'Workbench'], ['park', 'Park'], ['moon', 'The Moon'], ['space', 'Space'], ['none', 'Nothing']];

/** One part's flight in a sentence: how far it went, how far it came down, and whether it glided. */
function flightText(f: TryFlight): string {
  const m = (v: number) => `${Number((v / 1000).toPrecision(2))} m`;
  const how = !f.wing ? 'drags, no lift' : f.glided ? 'glided' : f.lifted ? 'held up by lift' : 'fell';
  const glide = f.drop > 1 && f.distance > 1 ? `, ${Number((f.distance / f.drop).toPrecision(2))}:1` : '';
  return `${f.name}: ${how} -- ${m(f.distance)} across, ${m(f.drop)} down${glide}, sinking ${Number(f.sinkRate.toPrecision(2))} m/s.`;
}

/** What the model does when it is tried, and how its parts are joined. */
export interface Motion {
  /** What the picked part runs on while it is tried: its motor, or the shaft it turns. */
  runs: { id: string; name: string; motor: boolean; on: boolean } | null;
  /** What it has for somebody: a seat, a deck to stand on, or only the ground beside it. */
  seated: 'seat' | 'deck' | 'ground' | null;
  /** How the person in it fits, in a sentence. */
  fit: () => string | null;
  /** How many times slower than life it is shown, when it turns too fast to be seen. */
  slower: () => number;
  /** Goes in close on what is picked. */
  onCloser: () => void;
trying: boolean;
options: TryOptions;
/** While it is tried in air: how each part has flown so far. */
flying?: TryFlight[] | null;
/** What can be followed on a graph while it is tried, and the one that is. */
graphs: { choices: Graphable[]; graph: Graph | null };
/** The design's own scenes, and which of them it plays. */
scenes: SceneChoice[];
onScene: (id: string) => void;
onTry: () => void;
  onAgain: () => void;
  onOptions: (patch: Partial<TryOptions>) => void;
  /** It has its wheels in one line, so it is held upright unless the person lets go. */
  balances: boolean;
  /** Taken apart to look at. */
  parting: boolean;
  apart: ApartOptions;
  onApart: () => void;
  onApartOptions: (patch: Partial<ApartOptions>) => void;
  /** A strength test is on. */
  testing: boolean;
  strength: StrengthOptions;
  /** What it found; null while that is being worked out. */
  found: StrengthFound | null;
  onTest: () => void;
  onStrength: (patch: Partial<StrengthOptions>) => void;
  /** What each joint carried when it was last tried, while the joints are as they were. */
  carried: Carried[];
  joints: Joint[];
  /** The joint being set. */
  jointId: string | null;
  onJoint: (id: string | null) => void;
  onSetJoint: (args: JointArgs) => void;
  onRemoveJoint: (id: string) => void;
  circuit: CircuitPart[];
  onCircuit: (args: CircuitArgs) => void;
  /** What a part of the circuit does now. */
  electric: (id: string) => string | null;
  onFill: (args: FillArgs) => void;
  onPhysical: (args: PhysicsArgs) => void;
  /** The group being edited from the inside: its shapes are things of their own there. */
  enteredId: string | null;
}

/** The app's own keys, said beside their entries (S-S4). */
const KEYS: Record<string, string> = {
  draw: 'D', move: 'M', group: 'G', repeat: 'R', join: 'J', subtract: 'S', isolate: 'I', hide: 'H', delete: 'Del', xray: 'X', apart: 'E',
  duplicate: 'Ctrl+D', undo: 'Ctrl+Z', redo: 'Ctrl+Y', try: 'T', again: 'R',
};
const VIEWS: [CubeFace | 'fit', string][] = [['fit', 'Fit everything'], ['iso', 'Corner'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']];
const MIRROR = [{ value: 'off', label: 'Off' }, { value: 'x', label: 'L–R' }, { value: 'y', label: 'F–B' }];
const ENVIRONMENTS = [{ value: 'studio', label: 'Studio' }, { value: 'daylight', label: 'Daylight' }, { value: 'sunset', label: 'Sunset' }, { value: 'night', label: 'Night' }];

const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : or);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

const sizeOf = (bodies: Body3D[]) => bodies.reduce((sum, b) => sum + (solidOf(b)?.volume ?? 0), 0);

/** What is picked, as things: a whole group is one, a shape on its own is one. */
export function pickedThings(bodies: Body3D[], groups: ShapeGroup[], ids: string[], entered: string | null): { id: string; name: string; bodies: Body3D[] }[] {
  const picked = new Set(ids);
  const out = new Map<string, { id: string; name: string; bodies: Body3D[] }>();
  for (const b of bodies) {
    if (!picked.has(b.id)) continue;
    const whole = groupChain(groups, b.groupId).filter((g) => g.id !== entered && g.bodyIds.every((id) => picked.has(id) || !!bodies.find((x) => x.id === id)?.repeatOf)).sort((x, y) => y.bodyIds.length - x.bodyIds.length)[0];
    const key = whole?.id ?? b.id;
    const has = out.get(key);
    if (has) has.bodies.push(b);
    else out.set(key, { id: key, name: whole?.name ?? b.name, bodies: [b] });
  }
  return [...out.values()];
}

const KINDS: { kind: JointKind; label: string; hint: string }[] = [
  { kind: 'hinge', label: 'Hinge', hint: 'Turns, like a door, a lid or a wheel' },
  { kind: 'slider', label: 'Slider', hint: 'Slides, like a drawer' },
  { kind: 'ball', label: 'Ball joint', hint: 'Turns every way, like a shoulder' },
  { kind: 'fixed', label: 'Fixed', hint: 'Holds the two together as one piece' },
];
/** The materials in kinds small enough to choose from: the metals by what they are mostly made of. */
const kindOf = (m: Matter): string => (m.id.startsWith('stainless') ? 'Stainless steel' : m.id.startsWith('steel') ? 'Steel' : m.id.startsWith('aluminium') ? 'Aluminium'
  : ({ plastic: 'Plastic', rubber: 'Rubber', wood: 'Wood', metal: 'Other metal', ceramic: 'Stone and glass', liquid: 'Liquid', composite: 'Composite' } as Record<string, string>)[m.family ?? ''] ?? 'Other');
const KINDS_OF = [...new Set(MATTER.map(kindOf))];
const kg = (v: number) => (v >= 1 ? `${Number(v.toPrecision(3))} kg` : `${Number((v * 1000).toPrecision(3))} g`);

/** The menu as it stands now, and what each of its ids does. */
export function describePiece(p: PieceState): PieceModel {
  const n = p.selectedBodyIds.length;
  const one = p.selected.length === 1 && !p.group ? p.selected[0] : null;
  const run = new Map<string, () => void>();
  const sets = new Map<string, (v: unknown) => void>();
  const entries: PieceEntry[] = [];
  const panels: PiecePanel[] = [];
  const entry = (group: string, id: string, label: string, act: () => void, extra: Partial<PieceEntry> = {}) => {
    entries.push({ id, label, group, keys: KEYS[id], ...extra });
    run.set(id, act);
  };
  const panel = (id: string, label: string, build: (c: Control[], on: (cid: string, fn: (v: unknown) => void) => void) => void) => {
    const controls: Control[] = [];
    build(controls, (cid, fn) => sets.set(`${id}:${cid}`, fn));
    if (controls.length) panels.push({ id, label, controls });
  };
  /** What the other way in is for is put away, unless the model already has it. */
  const [form, machine] = [p.way !== 'machine', p.way !== 'form'];
  const has = (id: string) => entries.some((e) => e.id === id);

  // ---- Try it (while it runs, what would change the shapes is put by: S-M6) ----------------------------------------------
  const t = p.motion;
  /** Played with or under a load: not to be changed until that has stopped. */
  const alive = t.trying || t.testing || t.parting;
  /** More than one shape shows, so there is something to take apart. */
  const several = p.bodies.filter((b) => b.visible).length > 1;
  if (p.bodyCount > 0) {
    if (t.parting) entry('', 'apart', 'Put back together', t.onApart, { on: true });
    if (!t.testing && !t.parting) entry('', 'try', t.trying ? 'Stop' : 'Try it', t.onTry, { on: t.trying });
    if (!t.trying && !t.parting && (machine || t.testing)) entry('', 'strength', t.testing ? 'Stop testing' : 'Test its strength', t.onTest, { on: t.testing });
    if (t.trying) {
      const { runs, options: o } = t;
      if (runs) entry('', 'run', runs.on ? (runs.motor ? 'Stop its motor' : 'Stop turning it') : runs.motor ? 'Run its motor' : 'Turn it over', () => t.onOptions({ run: { ...o.run, [runs.id]: !runs.on } }), { on: runs.on });
      entry('', 'person', o.person ? 'Take the person out' : t.seated === 'seat' ? 'Put someone in the seat' : t.seated === 'deck' ? 'Stand someone on it' : 'Stand someone beside it', () => t.onOptions(o.person ? { person: null, eyes: false } : { person: { shape: p.selected[0]?.id ?? null, size: 'adult' } }), { on: !!o.person });
      if (o.person) entry('', 'eyes', o.eyes ? 'Look from outside' : 'Look through their eyes', () => t.onOptions({ eyes: !o.eyes }), { on: o.eyes });
      if (n) entry('', 'closer', 'Go in closer', t.onCloser);
      entry('', 'again', 'Start over', t.onAgain);
    }
  }

  // ---- Add -------------------------------------------------------------------------------------------------------------
  if (!alive) {
  const onTop = p.addOnTop ? ' (on the picked top)' : '';
  for (const k of Object.keys(SHAPE_LABELS) as ShapeKind[]) {
    entry('Add', `shape:${k}`, `${SHAPE_LABELS[k]}${onTop}`, () => p.onAddShape(k), { heading: 'Shapes' });
  }
  if (form) for (const k of Object.keys(CLAYS) as Clay[]) entry('Add', `clay:${k}`, CLAYS[k], () => p.onClay(k), { heading: 'To sculpt' });
  entry('Add', 'draw', p.drawOn ? 'Stop drawing' : 'Draw a shape', p.onDraw, { on: p.drawOn, heading: 'Draw' });
  if (p.bodyCount === 0) entry('Add', 'starter', 'Starter block', p.onStarter, { heading: 'Draw' });

  // ---- Edit ------------------------------------------------------------------------------------------------------------
  if (n >= 1) entry('Edit', 'move', p.moveOn ? 'Hide the move arrows' : 'Move', p.onToggleMove, { on: p.moveOn });
  if (form && one && !one.mesh && !one.repeatOf && !one.instanceOf) entry('Edit', 'clay', 'Turn into clay', () => p.onToClay(one.id));
  if (one) entry('Edit', 'duplicate', 'Duplicate', () => p.onClone(one.id));
  if (p.grouped || n >= 2) entry('Edit', 'group', p.grouped ? 'Ungroup' : 'Group', p.onGroup);
  if (p.entered || p.grouped) entry('Edit', 'enter', p.entered ? 'Exit group' : 'Edit inside', p.onEnterGroup, { on: p.entered });
  if (p.repeatOn || n >= 1) entry('Edit', 'repeat', p.repeatOn ? 'Keep the copies' : 'Repeat', p.onPattern, { on: p.repeatOn });
  if (p.repeated) entry('Edit', 'breakrepeat', 'Make copies separate', p.onBreakRepeat);
  if (p.phone) entry('Edit', 'several', p.pickSeveral ? 'Pick several: on' : 'Pick several', () => p.onPickSeveral(!p.pickSeveral), { on: p.pickSeveral });
  if (n >= 1) entry('Edit', 'delete', 'Delete', p.onDelete);

  // ---- Combine ---------------------------------------------------------------------------------------------------------
  if (n >= 2) {
    entry('Combine', 'join', 'Join', p.onJoin);
    entry('Combine', 'subtract', 'Subtract the last picked', p.onSubtract);
  }
  if (p.isolated || n >= 1) entry('Combine', 'isolate', p.isolated ? 'Show everything' : 'Isolate', p.onIsolate, { on: p.isolated });
  if (n >= 1) entry('Combine', 'hide', 'Hide', p.onHide);
  if (p.hiddenCount > 0) entry('Combine', 'unhide', `Show hidden (${p.hiddenCount})`, p.onShowHidden);
  }

  // ---- Shape: its size, its numbers, a face, edges, sculpting, the rig ---------------------------------------------------
  const b = selectionBounds(p.selected);
  if (b && n >= 1 && !alive) panel('size', 'Size & position', (c, on) => {
    const mm = fine;
    const width = mm(b.maxX - b.minX), depth = mm(b.maxY - b.minY);
    const onWall = !!one?.frame, walled = p.selected.some((x) => x.frame);
    if (one) {
      c.push({ kind: 'heading', text: 'Size (mm)' });
      c.push({ kind: 'number', id: 'w', label: onWall ? 'Across' : 'Width', value: width, min: 0.1 });
      c.push({ kind: 'number', id: 'd', label: onWall ? 'Up' : 'Depth', value: depth, min: 0.1 });
      c.push({ kind: 'number', id: 'h', label: onWall ? 'Out' : 'Height', value: mm(one.extrusionHeight), min: 0.1, max: 600 });
      on('w', (v) => p.onResize(Math.max(0.1, num(v, width)), depth));
      on('d', (v) => p.onResize(width, Math.max(0.1, num(v, depth))));
      on('h', (v) => p.onUpdateBody(one.id, { extrusionHeight: Math.max(0.1, Math.min(600, mm(num(v, one.extrusionHeight)))) }));
    }
    if (!walled) {
      c.push({ kind: 'heading', text: 'Position (mm)' });
      c.push({ kind: 'number', id: 'x', label: 'X', value: mm(b.centerX) });
      c.push({ kind: 'number', id: 'y', label: 'Y', value: mm(b.centerY) });
      c.push({ kind: 'number', id: 'z', label: 'Z', value: mm(b.minElevation), min: 0 });
      on('x', (v) => p.onMove(num(v, b.centerX) - b.centerX, 0, 0));
      on('y', (v) => p.onMove(0, num(v, b.centerY) - b.centerY, 0));
      on('z', (v) => p.onMove(0, 0, Math.max(0, num(v, b.minElevation)) - b.minElevation));
    }
  });
  if (!alive && machine) panel('ready', 'Ready-made parts', (c, on) => {
    const r = READY[p.ready.kind];
    c.push({ kind: 'choice', id: 'kind', label: 'Part', value: p.ready.kind, options: Object.entries(READY).map(([value, x]) => ({ value, label: x.label, hint: x.hint })) });
    on('kind', (v) => p.onReady({ kind: READY[str(v)] ? str(v) : 'gear' }));
    if (r.size) {
      c.push({ kind: 'choice', id: 'size', label: 'Size', value: p.ready.size ?? r.size, options: READY_SIZES.map((x) => ({ value: x, label: x })) });
      on('size', (v) => p.onReady({ ...p.ready, size: str(v) }));
    }
    for (const [id, x] of Object.entries(r.numbers)) {
      c.push({ kind: 'number', id, label: x.label, value: p.ready.numbers?.[id] ?? x.value, min: 0, unit: x.unit });
      on(id, (v) => p.onReady({ ...p.ready, numbers: { ...p.ready.numbers, [id]: num(v, x.value) } }));
    }
    c.push({ kind: 'button', id: 'add', label: `Add the ${r.label.toLowerCase()}`, hint: 'In steel, beside what is there' });
    on('add', p.onAddReady);
  });
  if (one && !alive) panel('props', 'Properties', (c, on) => {
    const stats = bodyStats(one);
    c.push({ kind: 'text', id: 'name', label: 'Name', value: one.name });
    on('name', (v) => { if (str(v).trim()) p.onUpdateBody(one.id, { name: str(v).trim().slice(0, 80) }); });
    c.push({ kind: 'slider', id: 'height', label: 'Height', value: one.extrusionHeight, min: Math.min(2, one.extrusionHeight), max: Math.max(250, one.extrusionHeight), step: 1, unit: 'mm' });
    on('height', (v) => p.onUpdateBody(one.id, { extrusionHeight: Math.max(0.1, Math.min(600, num(v))) }));
    if (!one.frame) {
      c.push({ kind: 'slider', id: 'elevation', label: 'Elevation', value: one.elevation ?? 0, min: 0, max: Math.max(200, one.elevation ?? 0), step: 1, unit: 'mm' });
      on('elevation', (v) => p.onUpdateBody(one.id, { elevation: Math.max(0, Math.min(1000, num(v))) }));
    }
    if (!one.mesh) c.push({ kind: 'slider', id: 'corners', label: 'All corners', value: Math.round(Math.max(0, ...(one.cornerRadii ?? [0]))), min: 0, max: 30, step: 1, unit: 'mm' });
    on('corners', (v) => p.onCornerRadius(one.id, Math.max(0, num(v))));
    const features = listFeatures(one);
    if (features.length) {
      c.push({ kind: 'list', id: 'bevels', label: 'Bevelled edges', items: features.map((f) => ({ value: `${f.sel.kind}:${f.sel.index}`, label: f.label, detail: f.detail, actions: [{ id: 'remove', label: 'Remove', danger: true }] })) });
      on('bevels', (v) => {
        const { value, action } = (v ?? {}) as { value?: string; action?: string };
        const f = features.find((x) => `${x.sel.kind}:${x.sel.index}` === value);
        if (!f) return;
        if (action === 'remove') p.onRemoveEdge(f.sel);
        else p.onEditEdge(f.sel);
      });
    }
    if (one.holes?.length) {
      c.push({ kind: 'button', id: 'fill', label: `Fill in ${one.holes.length === 1 ? 'the cutout' : `${one.holes.length} cutouts`}` });
      on('fill', () => p.onUpdateBody(one.id, { holes: [] }));
    }
    c.push({ kind: 'note', text: `${stats.width} × ${stats.depth} × ${stats.height} mm · area ${stats.area.toLocaleString()} mm² · volume ${stats.volume.toLocaleString()} mm³` });
  });
  if (one && !alive && p.face && p.face.bodyId === one.id) {
    const face = p.face;
    panel('face', 'Push & pull', (c, on) => {
      c.push({ kind: 'heading', text: face.kind === 'top' ? 'Top face' : face.kind === 'bottom' ? 'Bottom face' : `Wall ${(face.index ?? 0) + 1}` });
      for (const step of [-10, -1, 1, 10]) {
        c.push({ kind: 'button', id: `by${step}`, label: `${step > 0 ? '+' : '−'}${Math.abs(step)} mm`, hint: `${step > 0 ? 'Pull out' : 'Push in'} ${Math.abs(step)} mm` });
        on(`by${step}`, () => p.onExtrudeFace(face, step));
      }
    });
  }
  if (one && !alive && p.edges.length) panel('edges', 'Edges', (c, on) => {
    const said = describeEdges(one, p.edges);
    c.push({ kind: 'heading', text: `${said.title}${said.sub ? ` · ${said.sub}` : ''}` });
    const which: [EdgeGroup, string][] = [['top', 'Top'], ['bottom', 'Bottom'], ['corner', 'Corners'], ['all', 'All']];
    c.push({ kind: 'choice', id: 'pick', label: 'Pick', value: which.find(([g]) => isWholeGroup(one, p.edges, g))?.[0] ?? '', options: which.map(([value, label]) => ({ value, label })) });
    on('pick', (v) => p.onSelectEdges(edgesOfKind(one, str(v) as EdgeGroup)));
    c.push({ kind: 'button', id: 'clear', label: 'Clear the pick' });
    on('clear', p.onClearEdges);
    c.push({ kind: 'button', id: 'remove', label: 'Remove bevel', danger: true });
    on('remove', () => p.onEdgeChange(p.edges, { size: 0 }));
  });
  if (one && !alive && sculptable(one)) panel('sculpt', 'Sculpt', (c, on) => {
    const triangles = one.mesh!.indices.length / 3;
    const xs = one.points.map((q) => q.x);
    const maxRadius = Math.max(MIN_RADIUS * 5, Math.round(Math.max(Math.max(...xs) - Math.min(...xs), one.extrusionHeight) * 0.5));
    c.push({ kind: 'toggle', id: 'on', label: 'Sculpting', value: p.sculptOn, hint: 'Paint on the shape; drag empty space to turn the view. Esc stops.' });
    on('on', (v) => p.onSculptOn(!!v));
    c.push({ kind: 'choice', id: 'brush', label: 'Brush', value: p.brush.kind, options: BRUSH_KINDS.map((k) => ({ value: k.kind, label: k.label, hint: k.hint })) });
    on('brush', (v) => { p.onBrush({ kind: str(v) as typeof p.brush.kind }); p.onSculptOn(true); });
    if (p.brush.kind === 'build') {
      c.push({ kind: 'toggle', id: 'carve', label: 'Carve in (or hold Shift)', value: p.brush.carve });
      on('carve', (v) => p.onBrush({ carve: !!v }));
    }
    c.push({ kind: 'slider', id: 'size', label: 'Size', value: Math.min(p.brush.radius, maxRadius), min: MIN_RADIUS, max: maxRadius, step: 1, unit: 'mm' });
    on('size', (v) => p.onBrush({ radius: num(v) }));
    c.push({ kind: 'slider', id: 'strength', label: 'Strength', value: p.brush.strength, min: 0.05, max: 1, step: 0.05, percent: true });
    on('strength', (v) => p.onBrush({ strength: num(v) }));
    c.push({ kind: 'choice', id: 'mirror', label: 'Mirror', value: p.brush.symmetry, options: MIRROR });
    on('mirror', (v) => p.onBrush({ symmetry: str(v) as typeof p.brush.symmetry }));
    if (triangles <= 40000) {
      c.push({ kind: 'button', id: 'finer', label: 'Finer surface', hint: 'Split every triangle in four so the brush can make smaller detail' });
      on('finer', p.onFiner);
    }
    c.push({ kind: 'note', text: `${triangles.toLocaleString()} triangles` });
  });

  // ---- Surface: what it is made of, a texture, hair, the light ------------------------------------------------------------
  if (one) panel('material', 'Material', (c, on) => {
    const s = resolveSurface(one);
    c.push({ kind: 'choice', id: 'finish', label: 'Finish', value: one.materialType, options: MATERIAL_PRESETS.map((m) => ({ value: m.id, label: m.id[0].toUpperCase() + m.id.slice(1), hint: m.name })) });
    on('finish', (v) => p.onSurface({ id: one.id, preset: str(v) as typeof one.materialType }));
    c.push({ kind: 'swatches', id: 'color', label: 'Colour', value: one.color, options: SWATCHES.map((w) => ({ value: w.value, name: w.name })) });
    on('color', (v) => p.onSurface({ id: one.id, color: str(v) }));
    const slider = (k: SurfaceNumber, label: string, extra: Partial<Extract<Control, { kind: 'slider' }>> = { percent: true, step: 0.01 }) => {
      c.push({ kind: 'slider', id: k, label, value: s[k], min: SURFACE_RANGES[k][0], max: SURFACE_RANGES[k][1], step: 0.01, ...extra });
      on(k, (v) => p.onSurface({ id: one.id, [k]: num(v) }));
    };
    c.push({ kind: 'choice', id: 'clarity', label: 'Light goes through it', value: clarityOf(s), options: CLARITY_KINDS.map((k) => ({ value: k, label: CLARITIES[k].label, hint: CLARITIES[k].hint })) });
    on('clarity', (v) => p.onSurface({ id: one.id, clarity: str(v) as (typeof CLARITY_KINDS)[number] }));
    slider('roughness', 'Roughness');
    slider('metalness', 'Metal');
    slider('transmission', 'Real refraction');
    if (s.transmission > 0) {
      slider('ior', 'Bends light', { percent: false, step: 0.01 });
      slider('thickness', 'Thickness', { percent: false, step: 1, unit: 'mm', max: 100 });
    }
    slider('opacity', 'Opacity');
    slider('clearcoat', 'Lacquer');
    slider('sheen', 'Sheen');
    slider('subsurface', 'Light through');
    slider('glow', 'Glow', { percent: false, step: 0.1 });
    if (s.glow > 0) {
      c.push({ kind: 'choice', id: 'lamp', label: 'Light', value: s.glowColor, options: [{ value: '', label: 'Its own colour' }, ...LIGHT_COLOURS] });
      on('lamp', (v) => p.onSurface({ id: one.id, glowColor: str(v) || null }));
      c.push({ kind: 'colour', id: 'glowColor', label: 'Colour of its light', value: s.glowColor || s.color });
      on('glowColor', (v) => p.onSurface({ id: one.id, glowColor: str(v) }));
    }
    if (one.surface && Object.keys(one.surface).some((k) => k !== 'pattern' && k !== 'image')) {
      c.push({ kind: 'button', id: 'reset', label: 'Back to the finish' });
      on('reset', () => p.onSurface({ id: one.id, reset: true }));
    }
  });
  if (one) panel('texture', 'Texture', (c, on) => {
    const pattern = one.surface?.pattern, image = one.surface?.image, relief = one.surface?.reliefImage, rough = one.surface?.roughnessImage;
    c.push({ kind: 'choice', id: 'pattern', label: 'Pattern', value: pattern?.kind ?? 'none', options: PATTERNS.map((q) => ({ value: q.kind, label: q.label })) });
    on('pattern', (v) => p.onSurface({ id: one.id, pattern: str(v) as NonNullable<typeof pattern>['kind'] }));
    if (pattern) {
      c.push({ kind: 'colour', id: 'color2', label: 'Second colour', value: pattern.color2 });
      on('color2', (v) => p.onSurface({ id: one.id, pattern: { color2: str(v) } }));
      c.push({ kind: 'slider', id: 'scale', label: 'Size', value: pattern.scale, min: 5, max: 400, step: 1, unit: 'mm' });
      on('scale', (v) => p.onSurface({ id: one.id, pattern: { scale: num(v) } }));
      c.push({ kind: 'slider', id: 'bump', label: 'Relief', value: pattern.bump, min: 0, max: 1, step: 0.01, percent: true });
      on('bump', (v) => p.onSurface({ id: one.id, pattern: { bump: num(v) } }));
      c.push({ kind: 'slider', id: 'angle', label: 'Turn', value: pattern.angle ?? DEFAULT_PATTERN.angle ?? 0, min: 0, max: 359, step: 1, unit: '°' });
      on('angle', (v) => p.onSurface({ id: one.id, pattern: { angle: num(v) } }));
    }
    /** A picture the window read from the person's file: its bytes, made a data URL here (PNG or JPEG only). */
    const picture = (slot: 'image' | 'reliefImage' | 'roughnessImage') => (v: unknown) => {
      const bytes = v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : null;
      const data = bytes && imageDataUrl(bytes);
      if (data) p.onSurface({ id: one.id, [slot]: data });
    };
    c.push({ kind: 'file', id: 'image', label: image ? 'Another picture…' : 'Picture…', accept: 'image/png,image/jpeg' });
    on('image', picture('image'));
    if (image) {
      c.push({ kind: 'slider', id: 'imageScale', label: 'Picture size', value: image.scale ?? 100, min: 5, max: 1000, step: 1, unit: 'mm' });
      on('imageScale', (v) => p.onSurface({ id: one.id, imageScale: num(v) }));
      c.push({ kind: 'button', id: 'noimage', label: 'Remove picture' });
      on('noimage', () => p.onSurface({ id: one.id, image: null }));
    }
    c.push({ kind: 'file', id: 'relief', label: relief ? 'Another relief picture…' : 'Relief picture…', accept: 'image/png,image/jpeg' });
    on('relief', picture('reliefImage'));
    if (relief) {
      c.push({ kind: 'slider', id: 'reliefStrength', label: 'Relief strength', value: relief.strength ?? 0.5, min: 0, max: 1, step: 0.01, percent: true });
      on('reliefStrength', (v) => p.onSurface({ id: one.id, reliefStrength: num(v) }));
      c.push({ kind: 'button', id: 'norelief', label: 'Remove relief' });
      on('norelief', () => p.onSurface({ id: one.id, reliefImage: null }));
    }
    c.push({ kind: 'file', id: 'rough', label: rough ? 'Another roughness picture…' : 'Roughness picture…', accept: 'image/png,image/jpeg' });
    on('rough', picture('roughnessImage'));
    if (rough) {
      c.push({ kind: 'button', id: 'norough', label: 'Remove roughness' });
      on('norough', () => p.onSurface({ id: one.id, roughnessImage: null }));
    }
  });
  if (one && !alive && !one.frame && (form || one.hair)) panel('hair', 'Hair', (c, on) => {
    if (!one.hair) {
      c.push({ kind: 'button', id: 'grow', label: 'Grow hair' });
      on('grow', () => p.onHair({ id: one.id, style: 'strands' }));
      c.push({ kind: 'button', id: 'fur', label: 'Grow fur' });
      on('fur', () => p.onHair({ id: one.id, style: 'fur' }));
      return;
    }
    const h = settleHair(one.hair);
    const maxLength = h.style === 'fur' ? 60 : 400;
    c.push({ kind: 'choice', id: 'style', label: 'Style', value: h.style, options: [{ value: 'strands', label: 'Hair' }, { value: 'fur', label: 'Fur' }] });
    on('style', (v) => p.onHair({ id: one.id, style: str(v) as typeof h.style }));
    const slider = (k: HairNumber, label: string, extra: { step: number; percent?: boolean; unit?: string; max?: number }) => {
      c.push({ kind: 'slider', id: k, label, value: k === 'length' ? Math.min(h[k], maxLength) : h[k], min: HAIR_RANGES[k][0], max: extra.max ?? HAIR_RANGES[k][1], ...extra });
      on(k, (v) => p.onHair({ id: one.id, [k]: num(v) }));
    };
    slider('length', 'Length', { step: 1, unit: 'mm', max: maxLength });
    slider('density', 'Density', { step: 0.1 });
    slider('curl', 'Curl', { step: 0.01, percent: true });
    c.push({ kind: 'colour', id: 'root', label: 'Root colour', value: h.rootColor });
    on('root', (v) => p.onHair({ id: one.id, rootColor: str(v) }));
    c.push({ kind: 'colour', id: 'tip', label: 'Tip colour', value: h.tipColor });
    on('tip', (v) => p.onHair({ id: one.id, tipColor: str(v) }));
    slider('thickness', 'Thickness', { step: 0.05, unit: 'mm' });
    slider('frizz', 'Frizz', { step: 0.01, percent: true });
    slider('clump', 'Locks', { step: 0.01, percent: true });
    slider('droop', 'Droop', { step: 0.01, percent: true });
    slider('shine', 'Shine', { step: 0.01, percent: true });
    c.push({ kind: 'button', id: 'reseed', label: 'Grow it another way' });
    on('reseed', () => p.onHair({ id: one.id, seed: h.seed + 1 }));
    c.push({ kind: 'heading', text: 'Groom' });
    c.push({ kind: 'choice', id: 'groom', label: 'Brush', value: p.groomOn ? p.groomBrush.tool : 'off', options: [{ value: 'off', label: 'Off' }, ...GROOM_TOOLS.map((t) => ({ value: t.tool, label: t.label, hint: t.hint }))] });
    on('groom', (v) => {
      if (v === 'off') p.onGroomOn(false);
      else { p.onGroomBrush({ tool: str(v) as typeof p.groomBrush.tool }); p.onGroomOn(true); }
    });
    if (p.groomOn) {
      c.push({ kind: 'slider', id: 'gsize', label: 'Brush size', value: p.groomBrush.radius, min: 1, max: 150, step: 1, unit: 'mm' });
      on('gsize', (v) => p.onGroomBrush({ radius: num(v) }));
      c.push({ kind: 'slider', id: 'gstrength', label: 'Brush strength', value: p.groomBrush.strength, min: 0.05, max: 1, step: 0.05, percent: true });
      on('gstrength', (v) => p.onGroomBrush({ strength: num(v) }));
      c.push({ kind: 'choice', id: 'gmirror', label: 'Mirror', value: p.groomBrush.mirror, options: MIRROR });
      on('gmirror', (v) => p.onGroomBrush({ mirror: str(v) as typeof p.groomBrush.mirror }));
    }
    if (h.strokes?.length) {
      c.push({ kind: 'button', id: 'ungroom', label: 'Undo all grooming' });
      on('ungroom', () => p.onHair({ id: one.id, clearGrooming: true }));
    }
    c.push({ kind: 'button', id: 'remove', label: `Remove ${h.style === 'fur' ? 'fur' : 'hair'}`, danger: true });
    on('remove', () => { p.onGroomOn(false); p.onHair({ id: one.id, remove: true }); });
  });
  if (p.bodyCount > 0) panel('light', 'Light', (c, on) => {
    c.push({ kind: 'choice', id: 'env', label: 'Surroundings', value: p.look?.environment ?? 'studio', options: ENVIRONMENTS });
    on('env', (v) => p.onLook({ environment: str(v) as NonNullable<SceneLook['environment']> }));
    c.push({ kind: 'slider', id: 'exposure', label: 'Brightness', value: p.look?.exposure ?? 1, min: 0.3, max: 2, step: 0.05 });
    on('exposure', (v) => p.onLook({ exposure: num(v) }));
  });
  if (p.bodyCount > 0 && !alive && (form || p.rig)) panel('rig', 'Rig', (c, on) => {
    const rig = p.rig;
    if (!rig) {
      c.push({ kind: 'button', id: 'add', label: 'Add skeleton' });
      on('add', () => { p.onRigAdd(); p.onBonesShown(true); });
      return;
    }
    c.push({ kind: 'toggle', id: 'shown', label: 'Show the bones', value: p.bonesShown, hint: 'Pick a joint in the view and drag it' });
    on('shown', (v) => p.onBonesShown(!!v));
    const depth = new Map<string, number>();
    const ids = new Set(rig.bones.map((x) => x.id));
    const order: { id: string; name: string; depth: number }[] = [];
    const walk = (parent: string | null, d: number) => rig.bones.forEach((bone) => {
      if ((bone.parentId && ids.has(bone.parentId) ? bone.parentId : null) === parent) { order.push({ id: bone.id, name: bone.name.replace(/^bip /, ''), depth: d }); depth.set(bone.id, d); walk(bone.id, d + 1); }
    });
    walk(null, 0);
    c.push({ kind: 'list', id: 'bones', label: 'Bones', items: order.map((o) => ({ value: o.id, label: o.name, depth: Math.min(o.depth, 8), on: o.id === p.boneId })) });
    on('bones', (v) => { const id = str((v as { value?: unknown })?.value); p.onBone(id === p.boneId ? null : id); p.onBonesShown(true); });
    const bind = Object.values(rig.bind ?? {});
    const bound = bind.filter((x) => !x.stale);
    const stale = bind.length - bound.length;
    c.push({ kind: 'button', id: 'bind', label: bind.length ? 'Bind again' : 'Bind' });
    on('bind', p.onRigBind);
    c.push({ kind: 'note', text: bound.length ? `${bound.reduce((s, x) => s + x.vertexCount, 0).toLocaleString()} vertices, ${bound.length} ${bound.length === 1 ? 'body' : 'bodies'} bound${stale ? `; ${stale} changed since: bind again` : ''}` : 'Not bound yet' });
    const picked = rig.bones.find((x) => x.id === p.boneId);
    if (picked) {
      const pose = rig.pose?.[picked.id] ?? [0, 0, 0];
      c.push({ kind: 'heading', text: `Turn ${picked.name.replace(/^bip /, '')}` });
      (['X', 'Y', 'Z'] as const).forEach((axis, i) => {
        c.push({ kind: 'slider', id: `turn${axis}`, label: `Turn ${axis}`, value: pose[i], min: -180, max: 180, step: 1, unit: '°' });
        on(`turn${axis}`, (v) => p.onRigPose(picked.id, i as 0 | 1 | 2, num(v)));
      });
    }
    if (rig.pose && Object.keys(rig.pose).length) {
      c.push({ kind: 'button', id: 'reset', label: 'Reset pose' });
      on('reset', p.onRigReset);
    }
  });

  // ---- Trying it, what it is really made of, and how the parts are joined ------------------------------------------
  if ((several || t.parting) && !t.trying && !t.testing) panel('apart', 'Take apart', (c, on) => {
    c.push({ kind: 'button', id: 'go', label: t.parting ? 'Put back together' : 'Take apart', hint: t.parting ? 'As it was (E)' : 'Slides every part out, to see how it goes together (E)' });
    on('go', t.onApart);
    if (!t.parting) return;
    c.push({ kind: 'slider', id: 'amount', label: 'How far', value: t.apart.amount, min: 0, max: 1, step: 0.01, percent: true });
    on('amount', (v) => t.onApartOptions({ amount: num(v, 1) }));
    c.push({ kind: 'choice', id: 'into', label: 'Into', value: t.apart.into, options: [{ value: 'parts', label: 'Parts that move' }, { value: 'shapes', label: 'Every shape' }] });
    on('into', (v) => t.onApartOptions({ into: v === 'shapes' ? 'shapes' : 'parts' }));
  });
  if (p.bodyCount > 0 && !t.testing && !t.parting) panel('try', 'Try it', (c, on) => {
    c.push({ kind: 'button', id: 'go', label: t.trying ? 'Stop' : 'Try it', hint: t.trying ? 'Everything goes back to where it is drawn (T)' : 'The model comes alive: its parts fall, roll and turn on their joints (T)' });
    on('go', t.onTry);
    if (t.trying) {
      c.push({ kind: 'button', id: 'again', label: 'Start over', hint: 'From where it is drawn (R)' });
      on('again', t.onAgain);
    }
    if (t.scenes.length > 1) {
      c.push({ kind: 'choice', id: 'scene', label: 'What it does', value: t.scenes.find((s) => s.id === t.options.scene)?.id ?? t.scenes[0].id, options: t.scenes.map((s) => ({ value: s.id, label: s.title })) });
      on('scene', (v) => t.onScene(str(v)));
    }
    if (t.trying && t.graphs.choices.length) {
      const { choices, graph } = t.graphs;
      const now = choices.find((g) => g.id === t.options.graph)?.id ?? '';
      // A machine has dozens: a list to scroll, rather than a wall of buttons.
      if (choices.length > 6) c.push({ kind: 'list', id: 'graph', label: 'Graph', items: [{ value: '', label: 'None', on: !now }, ...choices.map((g) => ({ value: g.id, label: g.label, on: g.id === now }))] });
      else c.push({ kind: 'choice', id: 'graph', label: 'Graph', value: now, options: [{ value: '', label: 'None' }, ...choices.map((g) => ({ value: g.id, label: g.label }))] });
      on('graph', (v) => t.onOptions({ graph: str(v && typeof v === 'object' ? (v as { value?: unknown }).value : v) || null }));
      if (graph) c.push({ kind: 'graph', id: 'line', label: graph.label, unit: graph.unit, points: graph.points });
    }
    c.push({ kind: 'choice', id: 'gravity', label: 'Gravity', value: t.options.gravity, options: [{ value: 'earth', label: 'Earth' }, { value: 'moon', label: 'Moon' }, { value: 'none', label: 'None' }] });
    on('gravity', (v) => t.onOptions({ gravity: str(v) as TryOptions['gravity'] }));
    c.push({ kind: 'choice', id: 'place', label: 'Around it', value: t.options.place, options: PLACES.map(([value, label]) => ({ value, label })) });
    on('place', (v) => t.onOptions({ place: PLACES.find(([id]) => id === v)?.[0] ?? 'auto' }));
    if (t.balances) {
      c.push({ kind: 'toggle', id: 'upright', label: 'Held upright', value: t.options.upright ?? true, hint: 'As a rider would. Off, it falls over, as it does by itself' });
      on('upright', (v) => t.onOptions({ upright: !!v }));
    }
    if (t.trying && t.options.person) {
      const { person } = t.options;
      c.push({ kind: 'choice', id: 'size', label: 'Who', value: person.size, options: [{ value: 'adult', label: 'A grown-up', hint: '175 cm' }, { value: 'child', label: 'A child', hint: '126 cm' }] });
      on('size', (v) => t.onOptions({ person: { ...person, size: v === 'child' ? 'child' : 'adult' } }));
      const says = t.fit();
      if (says) c.push({ kind: 'note', text: says });
    }
    c.push({ kind: 'toggle', id: 'slow', label: 'Slow motion', value: t.options.slow });
    on('slow', (v) => t.onOptions({ slow: !!v }));
    const slower = t.slower();
    if (slower > 1) c.push({ kind: 'note', text: `It turns too fast to be seen, so it is shown about ${slower} times slower than life.` });
    c.push({ kind: 'toggle', id: 'air', label: 'Air', value: t.options.air, hint: 'Still air: lift and drag on each part, so a wing glides' });
    on('air', (v) => t.onOptions({ air: !!v }));
    if (p.bodies.some((b) => b.visible && b.physical?.soft)) {
      c.push({ kind: 'slider', id: 'wind', label: 'Wind', value: t.options.wind, min: 0, max: 20, step: 0.5, unit: 'm/s' });
      on('wind', (v) => t.onOptions({ wind: num(v) }));
    }
    c.push({ kind: 'number', id: 'ambientC', label: 'Temperature', value: t.options.ambientC, min: -50, max: 1500, unit: '°C' });
    on('ambientC', (v) => t.onOptions({ ambientC: num(v, 20) }));
    if (t.options.air && t.trying) {
      for (const f of t.flying ?? []) c.push({ kind: 'note', text: flightText(f) });
      if (!t.flying?.length) c.push({ kind: 'note', text: 'Still air: lift and drag from each part\'s shape. An estimate, not a wind tunnel.' });
    }
    if (t.joints.some((j) => j.motor)) {
      c.push({ kind: 'toggle', id: 'motors', label: 'Motors running', value: t.options.motors });
      on('motors', (v) => t.onOptions({ motors: !!v }));
    }
  });
  if (p.bodyCount > 0 && !t.trying && !t.parting && (machine || t.testing)) panel('strength', 'Strength', (c, on) => {
    const [o, f] = [t.strength, t.found];
    c.push({ kind: 'button', id: 'go', label: t.testing ? 'Stop testing' : 'Test its strength', hint: t.testing ? 'The model is as it was (Esc)' : 'Put a load on what is picked, or on the whole model, and see where it strains and bends' });
    on('go', t.onTest);
    if (!t.testing) return;
    if (!f) c.push({ kind: 'note', text: 'Working it out.' });
    else {
      const takes = f.holds === 0 ? 'It gives way under its own weight.' : f.buckles !== null ? `Here it takes about ${weightText(f.buckles)} before it bows sideways and folds (buckles).` : Number.isFinite(f.holds) ? `Here it takes about ${weightText(f.holds)} before ${f.weakest} gives way.` : 'No load this way would break it.';
      const tips = f.tips === null ? '' : f.tips === 0 ? ' It does not stand by itself.' : ` It tips over at ${weightText(f.tips)}.`;
      c.push({ kind: 'note', text: `${takes}${tips} Under ${weightText(f.newtons)} it ${bendText(f.bends)}.` });
      for (const text of f.notes) c.push({ kind: 'note', text });
      const [kg, most] = [f.newtons / 9.81, f.most / 9.81];
      c.push({ kind: 'slider', id: 'load', label: 'Load', value: kg, min: 0, max: most, step: 10 ** Math.floor(Math.log10(most / 50)), unit: 'kg' });
      c.push({ kind: 'number', id: 'exact', label: 'Exactly', value: Number(kg.toPrecision(4)), min: 0, unit: 'kg' });
      for (const id of ['load', 'exact']) on(id, (v) => t.onStrength({ newtons: Math.max(num(v, kg), most / 1e4) * 9.81 }));
    }
    // What its own joints did to it when it was tried: the load it really has to take.
    const own = f ? t.carried.filter((x) => f.shapes.includes(x.a) !== (x.b !== null && f.shapes.includes(x.b))).sort((a, b) => b.newtons - a.newtons).slice(0, 8) : [];
    // Hanging on that joint alone there is nothing left to hold it against the push, so it is not offered.
    if (own.length > (o.held === 'joints' ? 1 : 0)) {
      c.push({ kind: 'choice', id: 'from', label: 'As hard as when it was tried', value: o.from?.id ?? '', options: [{ value: '', label: 'My own load' }, ...own.map((x) => ({ value: x.id, label: x.name, hint: `${weightText(x.newtons)} at its hardest` }))] });
      on('from', (v) => {
        const x = own.find((y) => y.id === v);
        t.onStrength(x ? { from: { id: x.id, at: x.at }, newtons: x.newtons, way: x.way.map((k) => (f!.shapes.includes(x.a) ? k : -k)) as StrengthOptions['way'] } : { from: null });
      });
    }
    if (f?.lasts) c.push({ kind: 'note', text: f.lasts });
    c.push({ kind: 'choice', id: 'way', label: 'It pushes', value: WAYS.find(([, , w]) => w.every((v, k) => v === o.way[k]))?.[0] ?? '', options: WAYS.map(([value, label]) => ({ value, label })) });
    on('way', (v) => t.onStrength({ way: (WAYS.find(([id]) => id === v) ?? WAYS[0])[2] }));
    c.push({ kind: 'choice', id: 'over', label: 'Spread over', value: o.over, options: [{ value: 'spot', label: 'A spot' }, { value: 'face', label: 'The whole face' }] });
    on('over', (v) => t.onStrength({ over: v === 'face' ? 'face' : 'spot' }));
    c.push({ kind: 'choice', id: 'held', label: 'Held by', value: o.held, options: HOLDS.map(([value, label, hint]) => ({ value, label, hint })) });
    on('held', (v) => t.onStrength({ held: str(v) as StrengthOptions['held'] }));
    c.push({ kind: 'toggle', id: 'big', label: 'Show the bend bigger', value: o.big, hint: 'So a small bend can be seen; the figures are the real ones' });
    on('big', (v) => t.onStrength({ big: !!v }));
    c.push({ kind: 'note', text: 'An estimate for a steady load on one glued piece. Not for anything where someone could be hurt.' });
  });
  const things = pickedThings(p.bodies, p.groups, p.selectedBodyIds, t.enteredId);
  // What is picked may have just gone (an undo): only what is there is asked about.
  if (p.selected.length && (machine || p.selected.some((x) => x.physical))) panel('matter', 'Made of', (c, on) => {
    const ids = p.selected.map((x) => x.id);
    const m = p.selected.map(matterOf);
    const all = <T,>(of: (i: number) => T): T | undefined => (m.every((_, i) => of(i) === of(0)) ? of(0) : undefined);
    const weight = p.selected.reduce((sum, x, i) => sum + (solidOf(x)?.volume ?? 0) * m[i].density * 1e-9, 0);
const kind = all((i) => kindOf(m[i]));
    c.push({ kind: 'choice', id: 'kindOf', label: `Real material · ${kg(weight)}`, value: kind ?? '', options: KINDS_OF.map((k) => ({ value: k, label: k })) });
    on('kindOf', (v) => t.onPhysical({ ids, madeOf: MATTER.find((x) => kindOf(x) === str(v))!.id }));
    if (kind) c.push({ kind: 'choice', id: 'madeOf', label: kind, value: all((i) => m[i].id) ?? '', options: MATTER.filter((x) => kindOf(x) === kind).map((x) => ({ value: x.id, label: x.name, hint: `${x.density.toLocaleString()} kg/m³, ${x.family === 'liquid' ? 'boils' : 'softens'} at ${x.softenC} °C` })) });
    on('madeOf', (v) => t.onPhysical({ ids, madeOf: str(v) }));
    const flows = m.every((x) => x.family === 'liquid');
    if (flows) return void c.push({ kind: 'note', text: `${litres(p.selected.reduce((sum, x) => sum + (solidOf(x)?.volume ?? 0), 0))}. It weighs down what it is grouped with. Boils at ${m[0].softenC} °C.` });
    c.push({ kind: 'choice', id: 'fill', label: 'Fill it with', value: '', options: MATTER.filter((x) => x.family === 'liquid').map((x) => ({ value: x.id, label: x.name })) });
    on('fill', (v) => t.onFill({ in: ids, with: str(v) }));
    c.push({ kind: 'toggle', id: 'fixed', label: 'Bolted down', value: p.selected.every((x) => !!x.physical?.fixed), hint: 'Stays where it is when the model is tried' });
    on('fixed', (v) => t.onPhysical({ ids, fixed: !!v }));
    // Only what can: a flat sheet, or something long and thin.
    const forms = p.selected.map((x) => { const s = solidOf(x); return s && bendsAs(x, s); });
    if (forms.every(Boolean)) {
      c.push({ kind: 'toggle', id: 'soft', label: forms.every((f) => f === 'rope') ? 'Bends like rope' : 'Bends like cloth', value: p.selected.every((x) => !!x.physical?.soft), hint: 'When the model is tried. What it is drawn into holds it' });
      on('soft', (v) => t.onPhysical({ ids, soft: !!v, ...(v ? { fixed: false } : {}) }));
    }
    c.push({ kind: 'slider', id: 'friction', label: 'Grip', value: m[0].friction, min: 0, max: 1.5, step: 0.01 });
    on('friction', (v) => t.onPhysical({ ids, friction: num(v) }));
    c.push({ kind: 'slider', id: 'bounce', label: 'Bounce', value: m[0].bounce, min: 0, max: 0.95, step: 0.01 });
    on('bounce', (v) => t.onPhysical({ ids, bounce: num(v) }));
    // Only a round of rubber, or what has air in it already, is asked for a pressure.
    const tyres = p.selected.map((x, i) => { const s = couldBeTyre(m[i], x.physical?.pressure) ? solidOf(x) : null; return s && drumsOf(s.soup, s.box.min, s.box.max); });
    if (tyres.every(Boolean)) {
      const psi = Math.round((p.selected[0].physical?.pressure ?? 0) * 14.5038);
      c.push({ kind: 'slider', id: 'pressure', label: 'Air pressure', value: psi, min: 0, max: 150, step: 1, unit: 'psi' });
      on('pressure', (v) => t.onPhysical({ ids, pressure: num(v) / 14.5038 }));
      const round = tyres[0]!;
      if (psi) c.push({ kind: 'note', text: `${(psi / 14.5038).toFixed(1)} bar. Goes down about ${tyreUnder(psi / 14.5038, round[0].radius, 2 * Math.max(...round.map((d) => d.half)), 50 * 9.81).sag.toFixed(1)} mm under 50 kg.` });
    }
    c.push({ kind: 'number', id: 'density', label: 'Density', value: m[0].density, min: 1, max: 25000, unit: 'kg/m³' });
    on('density', (v) => t.onPhysical({ ids, density: num(v, m[0].density) }));
    c.push({ kind: 'note', text: `Softens at ${m[0].softenC} °C (room temperature is 20 °C). Try it at a temperature in Try it.` });
    if (p.selected.some((x) => x.physical && (x.physical.density ?? x.physical.friction ?? x.physical.bounce) !== undefined)) {
      c.push({ kind: 'button', id: 'reset', label: 'Back to the material' });
      on('reset', () => p.selected.forEach((x) => t.onPhysical({ ids: [x.id], madeOf: matterOf(x).id })));
    }
  });
  if (one && !t.testing && !t.parting && (machine || t.circuit.length)) panel('circuit', 'Circuit', (c, on) => circuitPanel(c, on, { body: one, circuit: t.circuit, joints: t.joints, bodies: p.bodies, onCircuit: t.onCircuit, says: t.electric, troubles: circuitTroubles(t.circuit) }));
  if (t.joints.length || machine && things.length === 1 || machine && things.length === 2) panel('joints', 'Joints', (c, on) => {
    const name = (id: string | null) => {
      if (id === null) return 'the ground';
      const x = p.bodies.find((q) => q.id === id);
      return (x && groupChain(p.groups, x.groupId).find((g) => g.id !== t.enteredId && !g.joined)?.name) ?? x?.name ?? id;
    };
    const near = t.joints.filter((j) => !n || p.selectedBodyIds.includes(j.a) || (j.b !== null && p.selectedBodyIds.includes(j.b)));
    const j = t.joints.find((x) => x.id === t.jointId && (!n || near.includes(x))) ?? (near.length === 1 ? near[0] : undefined);
    if (!alive && (things.length === 1 || things.length === 2)) {
      // The smaller of the two is the one that moves; one thing on its own is joined to the ground.
      const [a, b] = [...things].sort((x, y) => sizeOf(x.bodies) - sizeOf(y.bodies));
      const joined = b && t.joints.some((x) => [x.a, x.b].some((id) => a.bodies.some((q) => q.id === id)) && [x.a, x.b].some((id) => b.bodies.some((q) => q.id === id)));
      // A thing that is joined already is not offered the ground as well: what it has is what is set here.
      if (b ? !joined : !near.length) {
        c.push({ kind: 'heading', text: `Join ${a.name} to ${b?.name ?? 'the ground'}` });
        for (const k of KINDS) if (b || k.kind !== 'fixed') {
          c.push({ kind: 'button', id: `add:${k.kind}`, label: k.label, hint: k.hint });
          on(`add:${k.kind}`, () => t.onSetJoint({ kind: k.kind, a: a.id, b: b?.id ?? null }));
        }
      }
    }
    if (near.length) {
      c.push({ kind: 'list', id: 'list', label: n ? 'Joints here' : 'Joints', items: near.map((x) => ({ value: x.id, label: x.name, detail: `${name(x.a)} to ${name(x.b)}`, on: x.id === j?.id, actions: [{ id: 'remove', label: 'Remove', danger: true }] })) });
      on('list', (v) => {
        const { value, action } = (v ?? {}) as { value?: string; action?: string };
        if (!value) return;
        if (action === 'remove') t.onRemoveJoint(value);
        else t.onJoint(value === t.jointId ? null : value);
      });
    }
    if (!j) return;
    const set = (args: Omit<JointArgs, 'id'>) => t.onSetJoint({ id: j.id, ...args });
    const turns = j.kind === 'hinge', straight = turns || j.kind === 'slider', unit = turns ? '°' : 'mm';
    c.push({ kind: 'heading', text: j.name });
    c.push({ kind: 'text', id: 'name', label: 'Name', value: j.name });
    on('name', (v) => { if (str(v).trim()) set({ name: str(v).trim().slice(0, 80) }); });
    if (!alive) {
      c.push({ kind: 'choice', id: 'kind', label: 'Kind', value: j.kind, options: KINDS.filter((k) => j.b !== null || k.kind !== 'fixed').map((k) => ({ value: k.kind, label: k.label, hint: k.hint })) });
      on('kind', (v) => set({ kind: str(v) as JointKind }));
    }
    if (straight && !alive) {
      const along = (['x', 'y', 'z'] as const).find((_, i) => Math.abs(j.axis[i]) > 0.9999) ?? '';
      c.push({ kind: 'choice', id: 'axis', label: turns ? 'Turns about' : 'Slides along', value: along, options: [{ value: 'x', label: 'X', hint: 'Left to right' }, { value: 'y', label: 'Y', hint: 'Front to back' }, { value: 'z', label: 'Z', hint: 'Up' }] });
      on('axis', (v) => set({ axis: str(v) as 'x' | 'y' | 'z' }));
      c.push({ kind: 'button', id: 'flip', label: 'The other way round', hint: 'Swaps which way is forwards' });
      on('flip', () => set({ axis: { x: -j.axis[0], y: -j.axis[1], z: -j.axis[2] }, ...(j.min !== undefined || j.max !== undefined ? { min: j.max === undefined ? null : -j.max || 0, max: j.min === undefined ? null : -j.min || 0 } : {}) }));
    }
    if (j.kind !== 'fixed' && !alive) {
      (['x', 'y', 'z'] as const).forEach((k, i) => {
        c.push({ kind: 'number', id: `at${k}`, label: `Place ${k.toUpperCase()}`, value: Math.round(j.at[i] * 10) / 10, unit: 'mm' });
        on(`at${k}`, (v) => set({ at: { [k]: num(v, j.at[i]) } }));
      });
    }
    if (straight) {
      const stops = j.min !== undefined || j.max !== undefined;
      const far = turns ? 180 : Math.max(50, Math.ceil(Math.max(...p.bodies.filter((x) => x.id === j.a || x.id === j.b).map((x) => { const q = selectionBounds([x])!; return Math.max(q.maxX - q.minX, q.maxY - q.minY, x.extrusionHeight); })) / 10) * 10);
      c.push({ kind: 'toggle', id: 'stops', label: 'Stops', value: stops, hint: turns ? 'How far it turns before it is stopped' : 'How far it slides before it is stopped' });
      on('stops', (v) => set(v ? { min: 0, max: turns ? 110 : Math.round(far / 2) } : { min: null, max: null }));
      if (stops) {
        c.push({ kind: 'slider', id: 'min', label: 'Back to', value: j.min ?? -far, min: Math.min(-far, j.min ?? 0), max: 0, step: 1, unit });
        on('min', (v) => set({ min: num(v) }));
        c.push({ kind: 'slider', id: 'max', label: 'Out to', value: j.max ?? far, min: 0, max: Math.max(far, j.max ?? 0), step: 1, unit });
        on('max', (v) => set({ max: num(v) }));
      }
      if (!j.follows) {
        c.push({ kind: 'toggle', id: 'motor', label: 'Motor', value: !!j.motor });
        on('motor', (v) => set({ motor: v ? {} : null }));
      }
      if (j.motor) {
        const top = Math.max(turns ? 300 : 200, Math.abs(j.motor.speed));
        c.push({ kind: 'slider', id: 'speed', label: 'Speed', value: j.motor.speed, min: -top, max: top, step: 1, unit: turns ? 'turns/min' : 'mm/s' });
        on('speed', (v) => set({ motor: { speed: num(v) } }));
        c.push({ kind: 'number', id: 'strength', label: 'Strength', value: j.motor.strength, min: 0.00001, unit: turns ? 'N·m' : 'N' });
        on('strength', (v) => set({ motor: { strength: num(v, j.motor!.strength) } }));
      }
      c.push({ kind: 'number', id: 'spring', label: 'Springs back', value: j.spring ?? 0, min: 0, unit: turns ? 'N·mm/°' : 'N/mm' });
      on('spring', (v) => set({ spring: num(v) || null }));
      c.push({ kind: 'number', id: 'resist', label: 'Stiff to move', value: j.resist ?? 0, min: 0, unit: turns ? 'N·m' : 'N' });
      on('resist', (v) => set({ resist: num(v) || null }));
      c.push({ kind: 'choice', id: 'bearing', label: 'Runs on', value: j.bearing?.kind ?? '', options: [{ value: '', label: 'Nothing said' }, ...BEARING_KINDS.map((k) => ({ value: k, label: BEARINGS[k].label, hint: BEARINGS[k].hint }))] });
      on('bearing', (v) => set({ bearing: str(v) ? { kind: str(v) } : null }));
      if (j.bearing && turns) {
        c.push({ kind: 'number', id: 'across', label: 'Pin across', value: j.bearing.across, min: 0.05, unit: 'mm' });
        on('across', (v) => set({ bearing: { across: num(v, j.bearing!.across) } }));
      }
      const others = t.joints.filter((x) => x.id !== j.id && (x.kind === 'hinge' || x.kind === 'slider') && x.follows?.joint !== j.id);
      if (others.length && !j.motor) {
        c.push({ kind: 'choice', id: 'follows', label: 'Goes with', value: j.follows?.joint ?? '', options: [{ value: '', label: 'Nothing' }, ...others.map((x) => ({ value: x.id, label: x.name }))] });
        on('follows', (v) => set({ follows: str(v) ? { joint: str(v), ratio: j.follows?.ratio } : null }));
        if (j.follows) {
          c.push({ kind: 'number', id: 'ratio', label: 'For each one of it', value: j.follows.ratio });
          on('ratio', (v) => set({ follows: { joint: j.follows!.joint, ratio: num(v, j.follows!.ratio) } }));
        }
      }
    } else if (j.kind === 'ball') {
      c.push({ kind: 'slider', id: 'max', label: 'Leans up to', value: j.max ?? 180, min: 0, max: 180, step: 1, unit: '°' });
      on('max', (v) => set({ max: num(v) >= 180 ? null : num(v) }));
    }
  });

  // ---- Parts and Library: what the parts pane held ------------------------------------------------------------------------
  if (p.bodies.length) panel('parts', 'Parts', (c, on) => {
    const top = p.groups.filter((g) => !g.parentId && !g.joined);
    if (top.length) {
      c.push({ kind: 'list', id: 'objects', label: 'Objects', items: top.map((g) => ({ value: g.id, label: g.name, detail: `${g.bodyIds.length} shapes`, on: g.bodyIds.every((id) => p.selectedBodyIds.includes(id)), actions: [{ id: 'enter', label: 'Edit inside' }, { id: 'keep', label: 'Save to library' }] })) });
      on('objects', (v) => {
        const { value, action } = (v ?? {}) as { value?: string; action?: string; extend?: boolean };
        const g = p.groups.find((x) => x.id === value);
        if (!g) return;
        if (action === 'enter') p.onEnterGroupId(g.id);
        else if (action === 'keep') p.onPartSave('object', g.id);
        else p.onPickParts(g.bodyIds, !!(v as { extend?: boolean }).extend);
      });
    }
    const loose = p.bodies.filter((x) => !x.repeatOf && (!x.groupId || p.groups.find((g) => g.id === x.groupId)?.joined));
    c.push({ kind: 'list', id: 'shapes', label: 'Shapes', items: loose.slice(0, 200).map((x) => ({ value: x.id, label: x.name, detail: x.visible ? undefined : 'hidden', on: p.selectedBodyIds.includes(x.id), actions: x.groupId ? [] : [{ id: 'keep', label: 'Save to library' }] })) });
    on('shapes', (v) => {
      const { value, action, extend } = (v ?? {}) as { value?: string; action?: string; extend?: boolean };
      if (!value) return;
      if (action === 'keep') p.onPartSave('shape', value);
      else p.onPickParts([value], !!extend);
    });
    if (p.group) {
      c.push({ kind: 'text', id: 'groupname', label: 'Object name', value: p.group.name });
      on('groupname', (v) => { if (str(v).trim()) p.onRenameGroup(p.group!.id, str(v).trim().slice(0, 80)); });
    }
  });
  if (!alive && (p.library.length || p.canSave || p.object)) panel('library', 'Library', (c, on) => {
    if (p.canSave || p.object?.state === 'editing') {
      c.push({ kind: 'button', id: 'save', label: p.object?.state === 'editing' ? `Save to “${p.object.item}”` : 'Save the pick to the library' });
      on('save', p.onSaveToLibrary);
    }
    if (p.object?.state === 'linked') {
      c.push({ kind: 'button', id: 'edit', label: 'Edit the object' });
      on('edit', p.onEditObject);
    }
    if (p.object) {
      c.push({ kind: 'button', id: 'separate', label: 'Separate from the library' });
      on('separate', p.onSeparateObject);
    }
    if (p.library.length) {
      c.push({ kind: 'list', id: 'items', label: p.addOnTop ? 'Add a copy on the picked top' : 'Add a copy', items: p.library.map((i) => ({
        value: i.id, label: i.name, detail: `${i.shapes} ${i.shapes === 1 ? 'shape' : 'shapes'}`, thumb: i.thumb,
        actions: [...(i.inProject ? [{ id: 'share', label: i.shared ? 'In every project' : 'Keep in every project', on: i.shared }] : []), { id: 'remove', label: i.inProject ? 'Remove from this project' : 'Remove from every project', danger: true }],
      })) });
      on('items', (v) => {
        const { value, action } = (v ?? {}) as { value?: string; action?: string };
        if (!value) return;
        if (action === 'share') p.onShareItem(value);
        else if (action === 'remove') p.onRemoveItem(value);
        else p.onPlaceItem(value);
      });
    }
  });

  // ---- View, Send to, File ---------------------------------------------------------------------------------------------
  if (p.bodyCount > 0 && !t.testing) entry('View', 'xray', p.xray ? 'See through: on' : 'See through', p.onXray, { on: p.xray });
  if (p.bodyCount > 0) graphicsPanel(panel);
  if (several && !alive) entry('View', 'apart', 'Take apart', t.onApart);
  if (p.bodyCount > 0 && !t.testing) entry('View', 'section', p.section ? 'Section: on' : 'Section view', () => p.onSection(p.section ? null : sectionStart(p.bodies)), { on: !!p.section });
  if (!t.testing) scanMenu({ entry, panel, see: p.see, bodies: p.bodies, picked: p.selected, xray: p.xray, onXray: p.onXray, onPhysical: t.onPhysical, extra: p.circuitHeat });
  if (p.bodyCount > 0 && !t.testing) entry('View', 'comment', p.commentMode ? 'Comment: pick a point' : 'Leave a comment', () => p.onCommentMode(!p.commentMode), { on: p.commentMode });
  deskPanels(p, alive, panel);
  if (p.section) {
    panel('section', 'Section', (c, on) => {
      const { axis, at } = p.section!;
      c.push({ kind: 'choice', id: 'axis', label: 'Take away', value: axis, options: [{ value: 'x', label: 'The right' }, { value: 'y', label: 'The front' }, { value: 'z', label: 'The top' }] });
      on('axis', (v) => p.onSection(sectionStart(p.bodies, v as Section['axis'])));
      c.push({ kind: 'slider', id: 'at', label: 'Cut at', value: at, ...sectionRange(p.bodies, axis), unit: 'mm' });
      on('at', (v) => p.onSection({ axis, at: Number(v) }));
      c.push({ kind: 'button', id: 'off', label: 'Turn section off' });
      on('off', () => p.onSection(null));
    });
  }
  if (!alive) {
    const heading = 'Tools for';
    entry('View', 'way:form', 'Form: clay, hair, skeletons', () => p.onWay('form'), { on: p.way === 'form', heading });
    entry('View', 'way:machine', 'Machine: parts, joints, strength', () => p.onWay('machine'), { on: p.way === 'machine', heading });
    if (p.wayChosen) entry('View', 'way:auto', 'Follow what I pick', () => p.onWay(null), { heading });
  }
  for (const [face, label] of VIEWS) entry('View', `view:${face}`, label, () => p.onView(face));
  if (p.onSendToGame && p.bodyCount > 0 && !alive) {
    const what = n ? 'the pick' : 'the model';
    entry('Send to', 'game:falls', `Games: ${what}, falling`, () => p.onSendToGame!('falls'));
    entry('Send to', 'game:fixed', `Games: ${what}, fixed in place`, () => p.onSendToGame!('fixed'));
    entry('Send to', 'game:none', `Games: ${what}, no physics`, () => p.onSendToGame!('none'));
  }
  if (p.canUndo) entry('File', 'undo', 'Undo', p.onUndo);
  if (p.canRedo) entry('File', 'redo', 'Redo', p.onRedo);
  if (p.bodyCount > 0) {
    entry('File', 'export:picture', 'Render a picture (PNG)', p.onRender);
    entry('File', 'export:stl', 'Export STL (3D printing)', () => p.onExport('stl'));
    entry('File', 'export:3mf', 'Export 3MF (3D printing, by part)', () => p.onExport('3mf'));
    entry('File', 'export:glb', p.rig ? 'Export GLB (with the skeleton)' : 'Export GLB (games, the web)', () => p.onExport('glb'));
    entry('File', 'export:obj', 'Export OBJ', () => p.onExport('obj'));
    entry('File', 'export:json', 'Export the model (JSON)', () => p.onExport('json'));
    entry('File', 'clear', 'Clear the model', p.onClearAll);
  }

  // ---- The row of icons: what the moment needs (S-M2a) ------------------------------------------------------------------
  const icons: PieceIcon[] = [];
  const icon = (id: string, why: string) => { if ((id.startsWith('panel:') ? panels.some((x) => `panel:${x.id}` === id) : has(id)) && icons.length < 10) icons.push({ id, why }); };
  if (t.trying) { icon('try', 'It is running'); icon('again', 'It is running'); }
  if (t.testing) { icon('strength', 'It is being tested'); icon('panel:strength', 'Its load'); }
  if (t.parting) { icon('apart', 'It is taken apart'); icon('panel:apart', 'How far'); }
  if (alive) icon('xray', 'To see inside');
  if (p.see.scan.kind === 'xray') icon('panel:scan', 'How it is shown');
  if (p.see.scan.kind === 'heat') icon('panel:heat', 'How hot it is');
  if (p.section) icon('panel:section', 'Its cut');
  if (p.face && one) icon('panel:face', 'For the picked face');
  if (p.edges.length && one) icon('panel:edges', 'For the picked edges');
  if (n >= 2) {
    for (const id of ['group', 'join', 'subtract', 'move', 'delete']) icon(id, 'For the picked shapes');
  } else if (n === 1) {
    const own = p.way === 'form' ? ['move', 'panel:size', 'panel:sculpt', 'panel:material', 'panel:hair', 'delete'] : p.way === 'machine' ? ['move', 'panel:size', 'panel:matter', 'panel:joints', 'strength', 'delete'] : ['move', 'panel:size', 'panel:material', 'repeat', 'delete'];
    for (const id of own) icon(id, 'For the picked shape');
    if (one && sculptable(one)) icon('panel:sculpt', 'For a mesh shape');
    if (one?.hair) icon('panel:hair', 'It has hair');
    if (p.grouped) icon('enter', 'For the picked object');
    icon('try', 'To play with it');
  } else {
    for (const [id, why] of [['shape:box', 'To start'], ['draw', 'To start'], ['try', 'To play with it'], ['panel:library', 'Your objects'], ['view:fit', 'To see it all'], ['undo', 'To take back']] as const) icon(id, why);
  }
  if (!alive && p.way) icon(p.way === 'form' ? 'way:machine' : 'way:form', p.way === 'form' ? 'To make it to size' : 'To shape it by hand');
  if (p.entered) icon('enter', 'Editing inside');
  if (p.isolated) icon('isolate', 'Isolated');

  // ---- What the handle says --------------------------------------------------------------------------------------------
  const parts = [p.bodyCount === 1 ? '1 shape' : `${p.bodyCount} shapes`];
  if (n > 1) parts.push(`${n} picked`);
  else if (one) parts.push(one.name);
  if (p.way && p.bodyCount) parts.push(p.way === 'form' ? 'Form' : 'Machine');
  if (t.trying) parts.push('trying it');
  if (t.parting) parts.push('taken apart');
  if (t.testing) parts.push(t.found ? `under ${weightText(t.found.newtons)}: ${verdict(t.found)}` : 'testing its strength');
  if (p.enteredName) parts.push(`inside ${p.enteredName}`);
  if (p.isolated) parts.push(`isolated: ${p.isolatedNames}`);
  if (p.hiddenCount) parts.push(`${p.hiddenCount} hidden`);
  if (p.drawOn) parts.push('drawing');
  if (p.repeatOn) parts.push('repeating');
  if (p.sculptOn) parts.push('sculpting');
  if (p.groomOn) parts.push('grooming');

  return {
    menu: { entries, panels, icons, status: parts.join(' · ') },
    run: (id) => run.get(id)?.(),
    set: (panelId, id, value) => sets.get(`${panelId}:${id}`)?.(value),
  };
}

/** Checks, versions and comments: each there when the model has something for it. */
function deskPanels(p: PieceState, alive: boolean, panel: (id: string, label: string, build: (c: Control[], on: (cid: string, fn: (v: unknown) => void) => void) => void) => void) {
  const d = p.desk;
  if (alive) return;
  if (p.bodyCount > 0 && p.way !== 'form') panel('checks', 'Checks', (c, on) => {
    const button = (id: string, label: string, act: () => void, hint?: string) => { c.push({ kind: 'button', id, label, hint }); on(id, act); };
    if (d.checks) button('checks', 'Run its checks', () => d.run(['checks']), 'Wall thickness, whether it fits a size, and whether parts run into each other as they move');
    d.tests.forEach((t, i) => button(`test:${i}`, `Test: ${t.title}`, () => d.run(['tests'], t.file)));
    d.scenes.forEach((t, i) => button(`scene:${i}`, `Scene: ${t.title}`, () => d.run(['scenes'], t.file)));
    button('build', 'Lay it out on a print bed', () => d.run(['build']), 'What fits on a 220 x 220 x 250 mm printer, and its build list when it has one');
    if (d.running) c.push({ kind: 'note', text: 'Working it out.' });
    else for (const r of (d.ran ?? []).filter((x) => x.what !== 'make')) {
      c.push({ kind: 'heading', text: r.pass === null ? 'Nothing to check' : r.what === 'build' ? (r.pass ? 'It fits' : 'Not everything fits') : r.pass ? 'Passes' : 'Fails' });
      for (const line of r.lines.slice(0, 24)) c.push({ kind: 'note', text: line.trim() });
    }
  });
  if (p.bodyCount > 0 && p.way !== 'form') panel('make', 'Make it', (c, on) => {
    const size = (v: unknown) => (Number(v) >= 1 ? Number(v) : undefined);
    const sheet = d.stock.sheet;
    c.push({ kind: 'button', id: 'list', label: 'What to cut, and how it goes together', hint: 'Each part with its material, size and count, what to cut it from, and the steps' });
    on('list', () => d.run(['make']));
    c.push({ kind: 'choice', id: 'sheet', label: 'Sheets', value: sheet ? sheet.join('x') : '', options: [{ value: '', label: 'Whatever fits' }, { value: '300x200', label: '300 x 200 mm' }, { value: '600x400', label: '600 x 400 mm' }, { value: '1220x610', label: '1220 x 610 mm' }, { value: '2440x1220', label: '2440 x 1220 mm' }] });
    on('sheet', (v) => d.setStock({ ...d.stock, sheet: str(v) ? (str(v).split('x').map(Number) as [number, number]) : undefined }));
    c.push({ kind: 'number', id: 'length', label: 'Boards and bars come in', value: d.stock.length ?? 2400, min: 100, unit: 'mm' });
    on('length', (v) => d.setStock({ ...d.stock, length: size(v) }));
    for (const [as, label, hint] of [['svg', 'Cut files (SVG)', 'Everything flat at its true size, for a laser or a cutting machine'], ['dxf', 'Cut files (DXF)', 'The same for a router, a water jet or a workshop'], ['csv', 'Cut list (spreadsheet)', undefined]] as const) {
      c.push({ kind: 'button', id: as, label, hint });
      on(as, () => p.onExport(as));
    }
    if (d.running) c.push({ kind: 'note', text: 'Working it out.' });
    else for (const r of (d.ran ?? []).filter((x) => x.what === 'make')) for (const line of r.lines) {
      if (/^\S.*:$/.test(line)) c.push({ kind: 'heading', text: line.slice(0, -1) });
      else c.push({ kind: 'note', text: line.trim() });
    }
  });
  if (p.bodyCount > 0 || d.versions.length) panel('versions', 'Versions', (c, on) => {
    if (p.bodyCount > 0) {
      c.push({ kind: 'text', id: 'save', label: 'Keep it as it is now, called', value: '' });
      on('save', (v) => { if (str(v).trim()) d.save(str(v)); });
    }
    if (!d.versions.length) return;
    c.push({ kind: 'list', id: 'list', label: 'Kept', items: d.versions.map((v) => ({ value: v.name, label: v.name, detail: `${new Date(v.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${v.parts} ${v.parts === 1 ? 'part' : 'parts'}`, actions: [{ id: 'restore', label: 'Go back to this' }] })) });
    on('list', (v) => {
      const { value, action } = (v ?? {}) as { value?: string; action?: string };
      if (value && action === 'restore') d.restore(value);
    });
  });
  if (d.comments.length) panel('comments', 'Comments', (c, on) => {
    c.push({ kind: 'list', id: 'list', label: 'On the model', items: [...d.comments].sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved)).map((x) => ({ value: x.id, label: x.text, detail: x.resolved ? `Done${x.answer ? `: ${x.answer}` : ''}` : x.part ?? p.bodies.find((b) => b.id === x.bodyId)?.name, actions: x.resolved ? [] : [{ id: 'done', label: 'Mark done' }] })) });
    on('list', (v) => {
      const { value, action } = (v ?? {}) as { value?: string; action?: string };
      if (!value) return;
      const x = d.comments.find((k) => k.id === value);
      if (action === 'done') d.resolve(value);
      else if (x?.bodyId && p.bodies.some((b) => b.id === x.bodyId)) p.onPickParts([x.bodyId], false);
    });
  });
  if (p.way !== 'form') panel('drawing', 'Drawing', (c, on) => {
    c.push({ kind: 'file', id: 'file', label: 'Bring in a DXF or SVG…', accept: '.dxf,.svg' });
    on('file', (v) => { if (v instanceof Uint8Array) d.bring(v); });
  });
}

/** Whether this page is Autora's piece (its window asks with ?piece=1): the app's own bars and cards are not drawn. */
export const isPiece = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('piece') === '1' && window.parent !== window;
  } catch {
    return false;
  }
};
