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
import type { Body3D, Rig, SceneLook, ShapeGroup } from '../types';
import { MATERIAL_PRESETS, SWATCHES } from '../types';
import type { RailProps } from '../components/Rail';
import { SHAPE_LABELS, type ShapeKind } from '../utils/primitives';
import { DEFAULT_PATTERN, PATTERNS, SURFACE_RANGES, imageDataUrl, resolveSurface, type SurfaceNumber } from '../utils/surface';
import { GROOM_TOOLS, HAIR_RANGES, settleHair, type HairNumber } from '../utils/hair';
import { BRUSH_KINDS, MIN_RADIUS } from '../utils/sculpt';
import { describeEdges, edgesOfKind, isWholeGroup, listFeatures, type EdgeGroup } from '../utils/edges';
import { selectionBounds } from '../utils/transform';
import { bodyStats } from '../components/Sidebar';
import { sculptable } from '../components/TopBar';
import type { CubeFace } from '../components/ViewCube';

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
  bodies: Body3D[];
  groups: ShapeGroup[];
  selectedBodyIds: string[];
  enteredName: string | null;
  isolatedNames: string;
  xray: boolean;
  onXray: () => void;
  onView: (face: CubeFace | 'fit') => void;
  onPickParts: (ids: string[], extend: boolean) => void;
  onRename: (kind: 'shape' | 'object' | 'item', id: string, name: string) => void;
  onPartSave: (kind: 'shape' | 'object', id: string) => void;
  onEnterGroupId: (id: string) => void;
  onClone: (id: string) => void;
  onExport: (as: 'stl' | 'glb' | 'obj' | 'json') => void;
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
}

/** The app's own keys, said beside their entries (S-S4). */
const KEYS: Record<string, string> = {
  draw: 'D', move: 'M', group: 'G', repeat: 'R', join: 'J', subtract: 'S', isolate: 'I', hide: 'H', delete: 'Del', xray: 'X',
  duplicate: 'Ctrl+D', undo: 'Ctrl+Z', redo: 'Ctrl+Y',
};
const VIEWS: [CubeFace | 'fit', string][] = [['fit', 'Fit everything'], ['iso', 'Corner'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']];
const MIRROR = [{ value: 'off', label: 'Off' }, { value: 'x', label: 'L–R' }, { value: 'y', label: 'F–B' }];
const ENVIRONMENTS = [{ value: 'studio', label: 'Studio' }, { value: 'daylight', label: 'Daylight' }, { value: 'sunset', label: 'Sunset' }, { value: 'night', label: 'Night' }];

const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : or);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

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
  const has = (id: string) => entries.some((e) => e.id === id);

  // ---- Add -------------------------------------------------------------------------------------------------------------
  const onTop = p.addOnTop ? ' (on the picked top)' : '';
  for (const k of Object.keys(SHAPE_LABELS) as ShapeKind[]) {
    entry('Add', `shape:${k}`, `${SHAPE_LABELS[k]}${onTop}`, () => p.onAddShape(k), { heading: 'Shapes' });
  }
  entry('Add', 'draw', p.drawOn ? 'Stop drawing' : 'Draw a shape', p.onDraw, { on: p.drawOn, heading: 'Draw' });
  if (p.bodyCount === 0) entry('Add', 'starter', 'Starter block', p.onStarter, { heading: 'Draw' });

  // ---- Edit ------------------------------------------------------------------------------------------------------------
  if (n >= 1) entry('Edit', 'move', p.moveOn ? 'Hide the move arrows' : 'Move', p.onToggleMove, { on: p.moveOn });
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

  // ---- Shape: its size, its numbers, a face, edges, sculpting, the rig ---------------------------------------------------
  const b = selectionBounds(p.selected);
  if (b && n >= 1) panel('size', 'Size & position', (c, on) => {
    const width = Math.round(b.maxX - b.minX), depth = Math.round(b.maxY - b.minY);
    const onWall = !!one?.frame, walled = p.selected.some((x) => x.frame);
    if (one) {
      c.push({ kind: 'heading', text: 'Size (mm)' });
      c.push({ kind: 'number', id: 'w', label: onWall ? 'Across' : 'Width', value: width, min: 1 });
      c.push({ kind: 'number', id: 'd', label: onWall ? 'Up' : 'Depth', value: depth, min: 1 });
      c.push({ kind: 'number', id: 'h', label: onWall ? 'Out' : 'Height', value: Math.round(one.extrusionHeight), min: 2, max: 600 });
      on('w', (v) => p.onResize(Math.max(1, num(v, width)), depth));
      on('d', (v) => p.onResize(width, Math.max(1, num(v, depth))));
      on('h', (v) => p.onUpdateBody(one.id, { extrusionHeight: Math.max(2, Math.min(600, Math.round(num(v, one.extrusionHeight)))) }));
    }
    if (!walled) {
      c.push({ kind: 'heading', text: 'Position (mm)' });
      c.push({ kind: 'number', id: 'x', label: 'X', value: Math.round(b.centerX) });
      c.push({ kind: 'number', id: 'y', label: 'Y', value: Math.round(b.centerY) });
      c.push({ kind: 'number', id: 'z', label: 'Z', value: Math.round(b.minElevation), min: 0 });
      on('x', (v) => p.onMove(num(v, b.centerX) - b.centerX, 0, 0));
      on('y', (v) => p.onMove(0, num(v, b.centerY) - b.centerY, 0));
      on('z', (v) => p.onMove(0, 0, Math.max(0, num(v, b.minElevation)) - b.minElevation));
    }
  });
  if (one) panel('props', 'Properties', (c, on) => {
    const stats = bodyStats(one);
    c.push({ kind: 'text', id: 'name', label: 'Name', value: one.name });
    on('name', (v) => { if (str(v).trim()) p.onUpdateBody(one.id, { name: str(v).trim().slice(0, 80) }); });
    c.push({ kind: 'slider', id: 'height', label: 'Height', value: one.extrusionHeight, min: 2, max: Math.max(250, one.extrusionHeight), step: 1, unit: 'mm' });
    on('height', (v) => p.onUpdateBody(one.id, { extrusionHeight: Math.max(2, Math.min(600, num(v))) }));
    if (!one.frame) {
      c.push({ kind: 'slider', id: 'elevation', label: 'Elevation', value: one.elevation ?? 0, min: 0, max: Math.max(200, one.elevation ?? 0), step: 1, unit: 'mm' });
      on('elevation', (v) => p.onUpdateBody(one.id, { elevation: Math.max(0, Math.min(1000, num(v))) }));
    }
    c.push({ kind: 'slider', id: 'corners', label: 'All corners', value: Math.round(Math.max(0, ...(one.cornerRadii ?? [0]))), min: 0, max: 30, step: 1, unit: 'mm' });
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
  if (one && p.face && p.face.bodyId === one.id) {
    const face = p.face;
    panel('face', 'Push & pull', (c, on) => {
      c.push({ kind: 'heading', text: face.kind === 'top' ? 'Top face' : face.kind === 'bottom' ? 'Bottom face' : `Wall ${(face.index ?? 0) + 1}` });
      for (const step of [-10, -1, 1, 10]) {
        c.push({ kind: 'button', id: `by${step}`, label: `${step > 0 ? '+' : '−'}${Math.abs(step)} mm`, hint: `${step > 0 ? 'Pull out' : 'Push in'} ${Math.abs(step)} mm` });
        on(`by${step}`, () => p.onExtrudeFace(face, step));
      }
    });
  }
  if (one && p.edges.length) panel('edges', 'Edges', (c, on) => {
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
  if (one && sculptable(one)) panel('sculpt', 'Sculpt', (c, on) => {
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
    slider('roughness', 'Roughness');
    slider('metalness', 'Metal');
    slider('transmission', 'Clear');
    if (s.transmission > 0) {
      slider('ior', 'Bends light', { percent: false, step: 0.01 });
      slider('thickness', 'Thickness', { percent: false, step: 1, unit: 'mm', max: 100 });
    }
    slider('opacity', 'Opacity');
    slider('clearcoat', 'Lacquer');
    slider('sheen', 'Sheen');
    slider('subsurface', 'Light through');
    slider('glow', 'Glow', { percent: false, step: 0.05 });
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
  if (one && !one.frame) panel('hair', 'Hair', (c, on) => {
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
  if (p.bodyCount > 0) panel('rig', 'Rig', (c, on) => {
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
  if (p.library.length || p.canSave || p.object) panel('library', 'Library', (c, on) => {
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
  for (const [face, label] of VIEWS) entry('View', `view:${face}`, label, () => p.onView(face));
  entry('View', 'xray', p.xray ? 'See through: on' : 'See through', p.onXray, { on: p.xray });
  if (p.onSendToGame && p.bodyCount > 0) {
    const what = n ? 'the pick' : 'the model';
    entry('Send to', 'game:falls', `Games: ${what}, falling`, () => p.onSendToGame!('falls'));
    entry('Send to', 'game:fixed', `Games: ${what}, fixed in place`, () => p.onSendToGame!('fixed'));
    entry('Send to', 'game:none', `Games: ${what}, no physics`, () => p.onSendToGame!('none'));
  }
  if (p.canUndo) entry('File', 'undo', 'Undo', p.onUndo);
  if (p.canRedo) entry('File', 'redo', 'Redo', p.onRedo);
  if (p.bodyCount > 0) {
    entry('File', 'export:stl', 'Export STL (3D printing)', () => p.onExport('stl'));
    entry('File', 'export:glb', p.rig ? 'Export GLB (with the skeleton)' : 'Export GLB (games, the web)', () => p.onExport('glb'));
    entry('File', 'export:obj', 'Export OBJ', () => p.onExport('obj'));
    entry('File', 'export:json', 'Export the model (JSON)', () => p.onExport('json'));
    entry('File', 'clear', 'Clear the model…', p.onClearAll);
  }

  // ---- The row of icons: what the moment needs (S-M2a) ------------------------------------------------------------------
  const icons: PieceIcon[] = [];
  const icon = (id: string, why: string) => { if ((id.startsWith('panel:') ? panels.some((x) => `panel:${x.id}` === id) : has(id)) && icons.length < 10) icons.push({ id, why }); };
  if (p.face && one) icon('panel:face', 'For the picked face');
  if (p.edges.length && one) icon('panel:edges', 'For the picked edges');
  if (n >= 2) {
    for (const id of ['group', 'join', 'subtract', 'move', 'delete']) icon(id, 'For the picked shapes');
  } else if (n === 1) {
    for (const id of ['move', 'panel:size', 'panel:material', 'repeat', 'delete']) icon(id, 'For the picked shape');
    if (one && sculptable(one)) icon('panel:sculpt', 'For a mesh shape');
    if (one?.hair) icon('panel:hair', 'It has hair');
    if (p.grouped) icon('enter', 'For the picked object');
  } else {
    for (const [id, why] of [['shape:box', 'To start'], ['draw', 'To start'], ['panel:library', 'Your objects'], ['view:fit', 'To see it all'], ['undo', 'To take back']] as const) icon(id, why);
  }
  if (p.entered) icon('enter', 'Editing inside');
  if (p.isolated) icon('isolate', 'Isolated');

  // ---- What the handle says --------------------------------------------------------------------------------------------
  const parts = [p.bodyCount === 1 ? '1 shape' : `${p.bodyCount} shapes`];
  if (n > 1) parts.push(`${n} picked`);
  else if (one) parts.push(one.name);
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

/** Whether this page is Autora's piece (its window asks with ?piece=1): the app's own bars and cards are not drawn. */
export const isPiece = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('piece') === '1' && window.parent !== window;
  } catch {
    return false;
  }
};
