/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Boxes,
  Circle,
  CircleDot,
  Combine,
  Eye,
  EyeOff,
  FileDown,
  Focus,
  Globe,
  Hexagon,
  LayoutGrid,
  Layers3,
  Library,
  Brush,
  LogIn,
  LogOut,
  Move,
  Move3d,
  Octagon,
  Palette,
  Pencil,
  PenTool,
  Pentagon,
  Pin,
  Repeat,
  Shapes,
  SlidersHorizontal,
  Square,
  SquareDashed,
  SquareMinus,
  SquareRoundCorner,
  Star,
  Sun,
  Grid3x3,
  Wind,
  Trash2,
  Triangle,
  TriangleRight,
  Ungroup,
  Unlink,
  X,
  Bone,
  type LucideIcon,
} from 'lucide-react';
import { SHAPE_LABELS, ShapeKind } from '../utils/primitives';
import Sidebar from './Sidebar';
import { HairPanel, LightPanel, MaterialPanel, TexturePanel } from './SurfacePanels';
import type { HairArgs, SurfaceArgs } from '../core/ops';
import type { GroomBrush } from '../utils/hair';
import type { Rig, SceneLook, Surface } from '../types';
import RigPanel from './RigPanel';
import { inPiece, onMenuAsk, sendMenu, type MenuEntry } from '../embed';
import { useFading } from '../hooks/useFading';
import { EdgePanel, FacePanel, SculptPanel, SizePositionPanel, sculptable, selectionMode, type TopBarProps } from './TopBar';

/** The shape has something the Texture card works: a pattern or a picture. */
const hasTexture = (b?: { surface?: Surface }) => !!(b?.surface?.pattern || b?.surface?.image || b?.surface?.reliefImage || b?.surface?.roughnessImage);

const SHAPE_ICONS: Record<ShapeKind, LucideIcon> = {
  box: Square,
  roundedBox: SquareRoundCorner,
  sphere: CircleDot,
  cylinder: Circle,
  triangle: Triangle,
  wedge: TriangleRight,
  pentagon: Pentagon,
  hexagon: Hexagon,
  octagon: Octagon,
  star: Star,
};

/** One colour per verb, the same ones every Autora app's tool bar uses (docs/TOOL-RAIL.md in Autora). */
const C = { select: '#2563eb', text: '#059669', amber: '#f59e0b', draw: '#9333ea', shape: '#4f46e5', note: '#0284c7', gold: '#d97706', remove: '#e11d48', insert: '#0891b2' };

export interface RailProps extends TopBarProps {
  selectedCount: number;
  bodyCount: number;
  isolated: boolean;
  moveOn: boolean;
  /** True when the next shape will be placed on the selected top face. */
  addOnTop: boolean;
  onAddShape: (kind: ShapeKind) => void;
  /** The project's saved objects: tapping one places a linked copy. */
  library: { id: string; name: string; shapes: number; shared: boolean; inProject: boolean; thumb: string }[];
  onPlaceItem: (id: string) => void;
  onShareItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onToggleMove: () => void;
  onIsolate: () => void;
  /** The selection is already a group, so the Group tool becomes Ungroup. */
  grouped: boolean;
  /** A group is open for editing from the inside. */
  entered: boolean;
  onEnterGroup: () => void;
  /** A desktop shows the library in the parts pane: this opens it there. */
  onOpenLibrary: () => void;
  hiddenCount: number;
  onHide: () => void;
  onShowHidden: () => void;
  onGroup: () => void;
  onJoin: () => void;
  onSubtract: () => void;
  /** A repeat is open: the tool shows as on and pressing it keeps the copies. */
  repeatOn: boolean;
  /** A sketch is open: the Draw tool shows as on. */
  drawOn: boolean;
  onDraw: () => void;
  /** The selected shape has a live repeat, so its copies can be let go. */
  repeated: boolean;
  onBreakRepeat: () => void;
  onPattern: () => void;
  onDelete: () => void;
  /** What the selected shape is made of: its finish, numbers, pattern and picture. */
  onSurface: (args: SurfaceArgs) => void;
  /** Its hair or fur. */
  onHair: (args: HairArgs) => void;
  groomBrush: GroomBrush;
  onGroomBrush: (patch: Partial<GroomBrush>) => void;
  /** The grooming brush is in the person's hand: a press on the hair strokes it. */
  groomOn: boolean;
  onGroomOn: (on: boolean) => void;
  look: SceneLook | undefined;
  onLook: (patch: Partial<SceneLook>) => void;
  /** The skeleton, if the model has one, and the bone picked in it. */
  rig: Rig | undefined;
  boneId: string | null;
  onBone: (id: string | null) => void;
  onRigAdd: () => void;
  onRigBind: () => void;
  onRigPose: (id: string, axis: 0 | 1 | 2, degrees: number) => void;
  onRigReset: () => void;
  /** The parts pane (a desktop's list of shapes and objects down the left): shown or not, from the menu's View. */
  parts?: { open: boolean; toggle: () => void };
}

interface Tool {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  color: string;
  phone?: boolean;
  desktop?: boolean;
  on?: boolean;
  disabled?: boolean;
  hint?: string;
  run: () => void;
}

const PINS = 'autora-3d-rail-pins';
/** A finger held this long without moving opens the menu: after the viewer's own hold (420 ms) has added to the selection. */
const HOLD_MS = 550;
// The sizes every Autora app's bar uses (Autora's docs/TOOL-RAIL.md, "Sizes"): 34px buttons and 18px icons on a desktop.
const BTN = { phone: 40, desktop: 34 };
const GAP = { phone: 4, desktop: 3 };
const PAD = { phone: 8, desktop: 5 };
/** The keyboard shortcuts the app has always had (App.tsx's key handler); a desktop's tooltips say them. */
const KEYS: Record<string, string> = { draw: 'D', move: 'M', group: 'G', repeat: 'R', join: 'J', subtract: 'S', isolate: 'I', hide: 'H', delete: 'Del' };
const nameOf = (t: { id: string; label: string; disabled?: boolean; hint?: string }) => (t.disabled && t.hint ? `${t.label} · ${t.hint}` : KEYS[t.id] ? `${t.label} (${KEYS[t.id]})` : t.label);

export const usePhone = () => {
  const q = '(max-width: 639px)';
  /* A piece on Autora's canvas is often narrower than a phone, but it is on a desktop: Autora says when it is a phone. */
  const fixed = inPiece() ? new URLSearchParams(window.location.search).get('phone') === '1' : null;
  const [phone, setPhone] = useState(() => fixed ?? matchMedia(q).matches);
  useEffect(() => {
    if (fixed !== null) return;
    const m = matchMedia(q);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [fixed]);
  return phone;
};

/**
 * Every tool of the modeller, in the one bar the PDF window and the other Autora apps wear: round coloured buttons down the
 * right side on a desktop and along the bottom on a phone, as many as fit and never scrolling, and an All tools grid for
 * the rest (with pins on a desktop). The panels a tool opens (shapes, size, material, bevel...) are cards beside the bar.
 * Nothing is repeated elsewhere: the top bar holds only undo, redo and what is selected.
 */
export default function Rail(props: RailProps) {
  const phone = usePhone();
  const kind = phone ? 'phone' : 'desktop';
  const { selectedCount: n, openId, setOpenId } = props;
  const mode = selectionMode(props);
  const [grid, setGrid] = useState(false);
  const [room, setRoom] = useState(99);
  const [toast, setToast] = useState<string | null>(null);
  const bar = useRef<HTMLElement>(null);

  const addHint = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'Hold a shape to add it' : 'Shift-click a shape to add it';
  const picked = 'Select a shape';
  const open = (id: string) => setOpenId(openId === id ? null : id);
  const toggleOpen = (id: string) => () => open(id);

  const tools: Tool[] = [
    { id: 'shapes', label: 'Shape', group: 'Build', icon: Shapes, color: C.shape, phone: true, desktop: true, on: openId === 'shapes', run: toggleOpen('shapes') },
    { id: 'draw', label: 'Draw', group: 'Build', icon: PenTool, color: C.draw, phone: true, desktop: true, on: props.drawOn, run: props.onDraw },
    { id: 'library', label: 'Library', group: 'Build', icon: Library, color: C.gold, on: openId === 'library', run: phone ? toggleOpen('library') : props.onOpenLibrary },
    { id: 'move', label: 'Move', group: 'Edit', icon: Move3d, color: C.select, phone: true, desktop: true, on: props.moveOn, disabled: n < 1, hint: picked, run: props.onToggleMove },
    { id: 'group', label: props.grouped ? 'Ungroup' : 'Group', group: 'Edit', icon: props.grouped ? Ungroup : Boxes, color: C.text, phone: true, desktop: true, disabled: !props.grouped && n < 2, hint: addHint, run: props.onGroup },
    { id: 'enter', label: props.entered ? 'Exit group' : 'Edit inside', group: 'Edit', icon: props.entered ? LogOut : LogIn, color: C.text, on: props.entered, disabled: !props.entered && !props.grouped, hint: 'Select a group', run: props.onEnterGroup },
    { id: 'repeat', label: 'Repeat', group: 'Edit', icon: Repeat, color: C.note, phone: true, desktop: true, on: props.repeatOn, disabled: !props.repeatOn && n < 1, hint: picked, run: props.onPattern },
    { id: 'join', label: 'Join', group: 'Combine', icon: Combine, color: C.insert, desktop: true, disabled: n < 2, hint: addHint, run: props.onJoin },
    { id: 'subtract', label: 'Subtract', group: 'Combine', icon: SquareMinus, color: C.remove, desktop: true, disabled: n < 2, hint: addHint, run: props.onSubtract },
    { id: 'isolate', label: props.isolated ? 'Show everything' : 'Isolate', group: 'Combine', icon: Focus, color: C.amber, desktop: true, on: props.isolated, disabled: !props.isolated && n < 1, hint: picked, run: props.onIsolate },
    { id: 'hide', label: 'Hide', group: 'Combine', icon: EyeOff, color: C.amber, desktop: true, disabled: n < 1, hint: picked, run: props.onHide },
    { id: 'unhide', label: `Show hidden${props.hiddenCount ? ` (${props.hiddenCount})` : ''}`, group: 'Combine', icon: Eye, color: C.amber, disabled: props.hiddenCount < 1, run: props.onShowHidden },
    { id: 'breakrepeat', label: 'Make copies separate', group: 'Combine', icon: Unlink, color: C.note, disabled: !props.repeated, run: props.onBreakRepeat },
    { id: 'size', label: 'Size & position', group: 'Shape', icon: Move, color: C.insert, phone: true, desktop: true, on: openId === 'size', disabled: n < 1, hint: picked, run: toggleOpen('size') },
    { id: 'props', label: 'Properties', group: 'Shape', icon: SlidersHorizontal, color: C.select, on: openId === 'props', disabled: !(props.selected.length === 1 && !props.group), hint: picked, run: toggleOpen('props') },
    { id: 'material', label: 'Material', group: 'Surface', icon: Palette, color: C.text, desktop: true, on: openId === 'material', disabled: !(props.selected.length === 1 && !props.group), hint: picked, run: toggleOpen('material') },
    { id: 'texture', label: 'Texture', group: 'Surface', icon: Grid3x3, color: C.gold, desktop: true, on: openId === 'texture', disabled: !(props.selected.length === 1 && !props.group), hint: picked, run: toggleOpen('texture') },
    { id: 'hair', label: 'Hair', group: 'Surface', icon: Wind, color: C.amber, phone: true, desktop: true, on: openId === 'hair', disabled: !(props.selected.length === 1 && !props.group && !props.selected[0]?.frame), hint: 'Select a shape that stands upright', run: toggleOpen('hair') },
    { id: 'rig', label: 'Rig', group: 'Shape', icon: Bone, color: C.insert, desktop: true, on: openId === 'rig', disabled: props.bodyCount < 1, hint: 'Make a shape first', run: toggleOpen('rig') },
    { id: 'light', label: 'Light', group: 'Surface', icon: Sun, color: C.amber, on: openId === 'light', disabled: props.bodyCount < 1, run: toggleOpen('light') },
    { id: 'sculpt', label: 'Sculpt', group: 'Shape', icon: Brush, color: C.draw, phone: true, desktop: true, on: openId === 'sculpt', disabled: !(props.selected.length === 1 && sculptable(props.selected[0])), hint: 'Select a mesh shape', run: toggleOpen('sculpt') },
    { id: 'edges', label: 'Pick edges', group: 'Shape', icon: SquareDashed, color: C.shape, on: openId === 'edges', disabled: mode !== 'edge', hint: 'Tap an edge of a shape', run: toggleOpen('edges') },
    { id: 'face', label: 'Push & pull', group: 'Shape', icon: Layers3, color: C.note, on: openId === 'face', disabled: mode !== 'face', hint: 'Tap a face of a shape', run: toggleOpen('face') },
    { id: 'save', label: props.object?.state === 'editing' ? `Save to “${props.object.item}”` : 'Save to library', group: 'Library', icon: BookmarkPlus, color: C.gold, disabled: !props.canSave && props.object?.state !== 'editing', hint: 'Select a group or a shape', run: props.onSaveToLibrary },
    { id: 'editobject', label: 'Edit object', group: 'Library', icon: Pencil, color: C.select, disabled: props.object?.state !== 'linked', hint: 'Select a copy from the library', run: props.onEditObject },
    { id: 'separate', label: 'Separate', group: 'Library', icon: Unlink, color: C.remove, disabled: !props.object, hint: 'Select a library copy', run: props.onSeparateObject },
    { id: 'file', label: 'Export & file', group: 'File', icon: FileDown, color: C.shape, desktop: true, on: openId === 'file', run: toggleOpen('file') },
    { id: 'delete', label: 'Delete', group: 'Edit', icon: Trash2, color: C.remove, phone: true, desktop: true, disabled: n < 1, hint: picked, run: props.onDelete },
  ];
  const byId = new Map(tools.map((t) => [t.id, t]));

  /* A piece on Autora's canvas has no bar: a right-click (one that did not drag the view), a held finger (S-M1), the menu key
     or Shift+F10 sends every tool that applies now to Autora's menu, grouped as the bar's All tools was, and the entry picked
     comes back. A finger held on another shape still adds it to the selection first (the viewer's hold, at 420 ms); the menu
     opens a little after, on that selection. A second finger, a drag or a lift before then opens nothing. */
  const piece = useRef(inPiece()).current;
  const latest = useRef({ tools, props });
  latest.current = { tools, props };
  useEffect(() => {
    if (!piece) return;
    const extra: Record<string, () => void> = {};
    const entries = (): MenuEntry[] => {
      const { tools: list, props: p } = latest.current;
      extra.undo = p.onUndo;
      extra.redo = p.onRedo;
      const out: MenuEntry[] = list.filter((t) => !t.disabled).map((t) => ({ id: t.id, label: t.label, group: t.group, ...(t.on ? { on: true } : {}), ...(KEYS[t.id] ? { keys: KEYS[t.id] } : {}) }));
      out.push({ id: 'undo', label: 'Undo', group: 'File', keys: 'Ctrl+Z' }, { id: 'redo', label: 'Redo', group: 'File', keys: 'Ctrl+Shift+Z' });
      if (p.parts) {
        extra.parts = p.parts.toggle;
        out.push({ id: 'parts', label: 'Parts list', group: 'View', ...(p.parts.open ? { on: true } : {}) });
      }
      return out;
    };
    const open = (x: number, y: number) => sendMenu(x, y, entries());
    let down: { x: number; y: number } | null = null;
    let held: { id: number; x: number; y: number; timer: number } | null = null;
    const letGo = () => { if (held) window.clearTimeout(held.timer); held = null; };
    const onDown = (e: PointerEvent) => {
      if (e.button === 2) down = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') return;
      if (held) return letGo(); // a second finger: a pinch or a two-finger tap, not a hold
      const at = { x: e.clientX, y: e.clientY };
      held = { id: e.pointerId, ...at, timer: window.setTimeout(() => { held = null; open(at.x, at.y); }, HOLD_MS) };
    };
    const onMove = (e: PointerEvent) => {
      if (held && e.pointerId === held.id && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 10) letGo();
    };
    const onLift = (e: PointerEvent) => { if (held && e.pointerId === held.id) letGo(); };
    const onUp = (e: PointerEvent) => {
      onLift(e);
      if (e.button !== 2 || !down) return;
      const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6;
      down = null;
      if (still) open(e.clientX, e.clientY);
    };
    const onMenu = (e: MouseEvent) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        open(window.innerWidth / 2, window.innerHeight / 2);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointercancel', onLift, true);
    window.addEventListener('contextmenu', onMenu, true);
    window.addEventListener('keydown', onKey, true);
    const off = onMenuAsk((ask) => {
      if (ask.at) return open(ask.at.x, ask.at.y);
      if (!ask.tool) return;
      if (extra[ask.tool]) return extra[ask.tool]();
      const t = latest.current.tools.find((x) => x.id === ask.tool);
      if (t && !t.disabled) t.run();
    });
    return () => {
      off();
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointercancel', onLift, true);
      window.removeEventListener('contextmenu', onMenu, true);
      letGo();
      window.removeEventListener('keydown', onKey, true);
    };
  }, [piece]);

  const [pins, setPins] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PINS) ?? 'null') as unknown;
      if (Array.isArray(saved)) return saved.filter((x): x is string => typeof x === 'string');
    } catch { /* no storage: the defaults */ }
    return tools.filter((t) => t.desktop).map((t) => t.id);
  });
  const savePins = (next: string[]) => {
    setPins(next);
    try { localStorage.setItem(PINS, JSON.stringify(next)); } catch { /* still works this session */ }
  };
  const ids = phone ? tools.filter((t) => t.phone).map((t) => t.id) : pins.filter((id) => byId.has(id));

  /**
   * The bar shows what the moment needs, not every tool at once: with nothing made it is Shape and Draw (and the Library, once
   * something is saved in it); a tool that has nothing to act on yet (Move with no pick, Join with one shape, Sculpt on an
   * outline) is not there until it does. A tool in use, or whose card is open, always stays. All tools still lists every one.
   */
  const needed = (t: Tool): boolean => {
    if (t.on || t.id === openId) return true;
    if (t.id === 'shapes' || t.id === 'draw') return true;
    if (t.id === 'library') return props.library.length > 0;
    if (t.id === 'file') return props.bodyCount > 0;
    // Texture and Hair stand on the bar once the shape has a pattern, a picture or hair; until then Material leads to them.
    if (t.id === 'texture') return !t.disabled && hasTexture(props.selected[0]);
    if (t.id === 'hair') return !t.disabled && !!props.selected[0]?.hair;
    // The Rig stands on the bar once the model has a skeleton; until then it is reached from All tools.
    if (t.id === 'rig') return !!props.rig;
    return !t.disabled;
  };
  const wanted = ids.filter((id) => needed(byId.get(id)!));
  const shown = useFading(wanted.slice(0, room));

  // The window's own size is the room: its height on a desktop (the bar is a column), its width on a phone (a row).
  useLayoutEffect(() => {
    const measure = () => {
      const space = phone ? window.innerWidth : window.innerHeight - 48 - 24;
      setRoom(Math.max(1, Math.floor((space - 2 * PAD[kind] - 12 + GAP[kind]) / (BTN[kind] + GAP[kind])) - 1));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [phone, kind]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!grid) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setGrid(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [grid]);

  const auto = openId;
  const closePanel = () => setOpenId(null);

  const press = (t: Tool) => { setGrid(false); t.run(); };
  const sidebar = props.sidebar;
  // A shape's own cards go with the shape: picked away, they close.
  const one = props.selected.length === 1 && !props.group;
  const panel = (() => {
    switch (auto) {
      case 'shapes':
        return (
          <div className="p-3 w-[min(19rem,calc(100vw-1.5rem))]">
            <p className="px-2 pb-2 text-xs text-slate-400">{props.addOnTop ? 'Adds on top of the selected face' : 'Add a shape'}</p>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((k) => {
                const Icon = SHAPE_ICONS[k];
                return (
                  <button key={k} type="button" onClick={() => { props.onAddShape(k); setOpenId(null); }} className="h-16 rounded-[1.2rem] bg-white/6 hover:bg-white/12 flex flex-col items-center justify-center gap-1 text-slate-200 hover:text-white transition-colors">
                    <Icon size={22} strokeWidth={1.6} />
                    <span className="text-[11px]">{SHAPE_LABELS[k]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      case 'library':
        return (
          <div className="p-3 w-[min(19rem,calc(100vw-1.5rem))]">
            <p className="px-2 pb-2 text-xs text-slate-400">{props.library.length ? 'Your objects · tap to add a copy · globe = in every project' : 'Nothing saved yet. Select a group or a shape and use Save to library.'}</p>
            <div className="flex flex-col gap-1 max-h-72 overflow-y-auto">
              {props.library.map((item) => (
                <div key={item.id} className="flex items-center gap-1">
                  <button type="button" onClick={() => { props.onPlaceItem(item.id); setOpenId(null); }} className="flex-1 min-w-0 h-14 pl-2 pr-4 rounded-full bg-white/6 hover:bg-white/12 text-left text-sm font-medium text-slate-100 flex items-center gap-2.5 transition-colors">
                    <img src={item.thumb} alt="" width={44} height={44} className="w-11 h-11 shrink-0 rounded-full bg-slate-950/60" draggable={false} />
                    <span className="truncate">{item.name}</span>
                    <span className="ml-auto text-[11px] text-slate-400">{item.shapes} {item.shapes === 1 ? 'shape' : 'shapes'}</span>
                  </button>
                  {item.inProject ? (
                    <button type="button" onClick={() => props.onShareItem(item.id)} aria-pressed={item.shared} aria-label={item.shared ? `${item.name} is in every project: tap to keep it in this project only` : `Keep ${item.name} in every project`} title={item.shared ? 'In every project (tap to keep it only here)' : 'Keep in every project'} className={`w-11 h-11 shrink-0 rounded-full flex items-center justify-center transition-colors ${item.shared ? 'bg-accent-500/25 text-accent-200' : 'text-slate-400 hover:text-white hover:bg-white/10'}`}>
                      <Globe size={16} />
                    </button>
                  ) : (
                    <span className="w-11 h-11 shrink-0 flex items-center justify-center text-accent-200" title="From the app-wide library"><Globe size={16} /></span>
                  )}
                  <button type="button" onClick={() => props.onRemoveItem(item.id)} aria-label={item.inProject ? `Remove ${item.name} from this project's library` : `Remove ${item.name} from every project`} title={item.inProject ? 'Remove from this project (placed copies stay as shapes)' : 'Remove from every project'} className="w-11 h-11 shrink-0 rounded-full text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 flex items-center justify-center transition-colors">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      case 'size': return <SizePositionPanel {...props} />;
      case 'props': return <Sidebar {...sidebar} section="properties" />;
      case 'material': return one ? <MaterialPanel selected={props.selected} onSurface={props.onSurface} onOpen={setOpenId} /> : null;
      case 'texture': return one ? <TexturePanel selected={props.selected} onSurface={props.onSurface} /> : null;
      case 'hair': return !one || props.selected[0].frame ? null : <HairPanel selected={props.selected} onHair={props.onHair} groomBrush={props.groomBrush} onGroomBrush={props.onGroomBrush} groomOn={props.groomOn} onGroomOn={props.onGroomOn} />;
      case 'rig': return <RigPanel rig={props.rig} shapes={props.bodyCount} boneId={props.boneId} onBone={props.onBone} onAdd={props.onRigAdd} onBind={props.onRigBind} onPose={props.onRigPose} onResetPose={props.onRigReset} />;
      case 'light': return <LightPanel look={props.look} onLook={props.onLook} />;
      case 'file': return <Sidebar {...sidebar} section="export" />;
      case 'edges': return <EdgePanel {...props} />;
      case 'face': return <FacePanel {...props} />;
      case 'sculpt': return <SculptPanel {...props} />;
      default: return null;
    }
  })();
  const panelTool = auto ? byId.get(auto) ?? null : null;

  const groups: string[] = [];
  for (const t of tools) if (!groups.includes(t.group)) groups.push(t.group);

  return (
    <>
      {panel && panelTool && (
        <section
          aria-label={`${panelTool.label} options`}
          style={{ ['--tc' as string]: panelTool.color }}
          className={`z-40 max-h-[min(60dvh,34rem)] overflow-y-auto rounded-[1.5rem] bg-slate-800 border shadow-2xl shadow-black/60 ${piece ? 'fixed right-3 top-3 max-h-[calc(100dvh-1.5rem)]' : phone ? 'fixed left-1/2 -translate-x-1/2 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.5rem)]' : 'fixed right-[4rem] top-1/2 -translate-y-1/2'}`}
        >
          <div style={{ borderColor: panelTool.color }} className="sticky top-0 z-10 flex items-center gap-2 px-4 pt-3 pb-1 bg-slate-800 border-t-0">
            <span style={{ color: panelTool.color }} className="flex items-center gap-2 text-[13px] font-medium"><panelTool.icon size={16} strokeWidth={1.75} />{panelTool.label}</span>
            <div className="flex-1" />
            <button type="button" aria-label="Close options" onClick={closePanel} className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"><X size={14} /></button>
          </div>
          {panel}
        </section>
      )}

      {!piece && <nav
        ref={bar}
        aria-label="Tools"
        className={
          phone
            ? 'shrink-0 flex items-center justify-center gap-0.5 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] bg-slate-900 border-t border-white/8 z-40'
            : 'fixed right-2.5 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-[3px] p-[5px] rounded-full bg-slate-800/90 backdrop-blur border border-white/10 shadow-2xl shadow-black/50 max-h-[calc(100%-1.5rem)] overflow-hidden'
        }
      >
        {shown.map(({ id, leaving }) => {
          const t = byId.get(id)!;
          const Icon = t.icon;
          return (
            <button
              key={id}
              type="button"
              aria-label={t.label}
              aria-pressed={t.on || undefined}
              title={nameOf(t)}
              disabled={t.disabled || leaving}
              tabIndex={leaving ? -1 : undefined}
              onClick={() => press(t)}
              style={{ ['--tc' as string]: t.color, background: t.on ? t.color : `color-mix(in srgb, ${t.color} 16%, transparent)`, color: t.on ? '#fff' : t.color, boxShadow: t.on ? `0 6px 18px color-mix(in srgb, ${t.color} 45%, transparent)` : undefined }}
              className={`shrink-0 rounded-full flex items-center justify-center transition-all duration-200 disabled:opacity-35 disabled:pointer-events-none ${leaving ? 'opacity-0 scale-60 pointer-events-none' : 'animate-rail-in'} ${phone ? 'h-10 w-10' : 'h-[34px] w-[34px]'}`}
            >
              <Icon size={phone ? 20 : 18} strokeWidth={1.75} />
            </button>
          );
        })}
        <i aria-hidden="true" className={`shrink-0 bg-white/12 ${phone ? 'w-px h-6 mx-1' : 'w-5 h-px my-0.5'}`} />
        <button type="button" aria-label="All tools" aria-haspopup="dialog" title="All tools" onClick={() => setGrid(true)} className={`shrink-0 rounded-full flex items-center justify-center bg-white/8 text-slate-300 hover:text-white ${phone ? 'h-10 w-10' : 'h-[34px] w-[34px]'}`}>
          <LayoutGrid size={phone ? 18 : 17} />
        </button>
      </nav>}

      {grid && !piece && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" onClick={() => setGrid(false)} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="All tools" onClick={(e) => e.stopPropagation()} className={`w-full max-h-[86dvh] overflow-y-auto rounded-[1.5rem] bg-slate-900 border border-white/12 shadow-2xl ${phone ? 'max-w-[21rem] p-3' : 'max-w-[35rem] p-4'}`}>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-white">All tools</h3>
              <div className="flex-1" />
              {!phone && <button type="button" onClick={() => savePins(tools.filter((t) => t.desktop).map((t) => t.id))} className="text-xs text-slate-300 hover:text-white px-2 py-1 rounded-full hover:bg-white/8">Reset bar</button>}
              <button type="button" aria-label="Close" onClick={() => setGrid(false)} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"><X size={16} /></button>
            </div>
            <p className="mt-1 text-xs text-slate-400 min-h-[1.2em]">{toast ?? (phone ? 'Tap a tool to use it.' : `Pin the tools you use most to your bar. It has room for ${room} at this window size (${ids.length} pinned).`)}</p>
            {groups.map((g) => (
              <section key={g}>
                <h4 className="mt-3.5 mb-2 px-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-slate-500">{g}</h4>
                <div className={`grid gap-2 ${phone ? 'grid-cols-4' : 'grid-cols-5'}`}>
                  {tools.filter((t) => t.group === g).map((t) => {
                    const Icon = t.icon;
                    const pinned = ids.includes(t.id);
                    return (
                      <div key={t.id} className="relative">
                        <button
                          type="button"
                          disabled={t.disabled}
                          title={nameOf(t)}
                          onClick={() => press(t)}
                          style={{ color: t.color, background: `color-mix(in srgb, ${t.color} ${t.on ? 30 : 16}%, transparent)` }}
                          className={`w-full flex flex-col items-center justify-center gap-1.5 px-1 text-center disabled:opacity-35 disabled:pointer-events-none rounded-2xl ${phone ? 'h-14 text-[10px]' : 'h-[4.5rem] text-[11.5px]'}`}
                        >
                          <Icon size={20} strokeWidth={1.75} />
                          <span className="text-slate-100 leading-tight">{t.label}</span>
                        </button>
                        {!phone && (
                          <button
                            type="button"
                            aria-pressed={pinned}
                            aria-label={`${pinned ? 'Unpin' : 'Pin'} ${t.label} ${pinned ? 'from' : 'to'} the bar`}
                            onClick={() => {
                              if (pinned) savePins(pins.filter((p) => p !== t.id));
                              else if (ids.length >= room) setToast('The bar is full. Unpin a tool first.');
                              else savePins([...pins, t.id]);
                            }}
                            style={pinned ? { background: t.color } : undefined}
                            className={`absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center ${pinned ? 'text-white' : 'text-slate-500 hover:text-white'}`}
                          >
                            <Pin size={11} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
