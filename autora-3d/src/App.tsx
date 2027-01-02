/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { fine } from './utils/fine';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { setCircuit } from './core/circuitOps';
import { circuitHeat } from './physics/circuit';
import { graphics } from './components/quality';
import { circuitSays } from './physics/circuitSays';
import type { Section } from './autora/section';
import { useScan } from './autora/useScan';
import { AnimatePresence, motion } from 'motion/react';
import {
  BevelStyle,
  Body3D,
  EdgeSel,
  FaceSel,
  Point2D,
  DrawForm,
  Frame,
  DrawSession,
  RepeatLink,
  RepeatSession,
  ShapeGroup,
  SWATCHES,
  LibraryItem,
} from './types';
import ModelViewer3D, { ViewerApi } from './components/ModelViewer3D';
import { installBridge } from './core/bridge';
import { embedded, sendToGame, useAutoraEmbed, usePieceBridge } from './embed';
import { wayOf } from './autora/way';
import { addClay, addReady, toClay, type ReadyArgs } from './core/starts';
import { describePiece, isPiece } from './autora/piece';
import { renderPicture } from './utils/renderPicture';
import { download, export3MF, exportCutList, exportCuts, exportGLB, exportJSON, exportOBJ, exportSTL } from './utils/exporters';
import type { AgentHost } from './core/agent';
import Sidebar from './components/Sidebar';
import Rail, { type RailProps, usePhone } from './components/Rail';
import LeftPane, { type PaneTab } from './components/LeftPane';
import DesignPane from './components/DesignPane';
import { decompile } from './project/design';
import { ridden, scenesOf } from './project/live';
import type { Graph, Graphable } from './components/tryTrail';
import { useDesk } from './autora/useDesk';
import TopBar, { sculptable } from './components/TopBar';
import { DEFAULT_BRUSH, type Brush } from './utils/sculpt';
import { DEFAULT_GROOM, type GroomBrush } from './utils/hair';
import { useHistory } from './hooks/useHistory';
import * as rigOps from './core/rigOps';
import * as physicsOps from './core/physicsOps';
import { fillVessel } from './core/fillOps';
import type { StrengthFound, StrengthOptions } from './components/strengthView';
import type { TryFlight } from './autora/piece';
import type { ApartOptions } from './components/apartView';
import type { Carried, TryOptions } from './components/tryView';
import type { Joint } from './types';
import { aboutOf } from './physics/about';
import { planOf } from './physics/plan';
import { deckOf, seatOf } from './physics/person';
import { whatRuns } from './physics/runs';
import { moveBoneHead } from './utils/rig';
import { defaultSession } from './utils/repeat';
import { thumbnailUrl } from './utils/thumbnail';
import { loadShared, mergeShared, saveShared, SHARED_KEY } from './utils/sharedLibrary';
import { groupOfSelection, pickInGroups, withGroupMates } from './utils/groups';
import { Doc, IdGen, emptyDoc, parseDoc, savedDoc, settle, starterDoc } from './core/doc';
import { AgentError } from './core/errors';
import * as ops from './core/ops';
import { DrawnOutline, drawnBody, shapeOutline } from './utils/draw';
import { outwardNormal, wallEnds, withOutline } from './utils/outline';
import { wallFrame } from './utils/frame';
import { extrudeFace, setFaceMeasure } from './utils/faces';
import { ShapeKind } from './utils/primitives';
import { withRoundings } from './utils/creases';
import { applyEdgeChange, edgeKey } from './utils/edges';
import { BodyTransform, resizeBody, selectionBounds } from './utils/transform';
import {
  Box,
  Boxes,
  EyeOff,
  Focus,
  Info,
  Trash2,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  Redo2,
  Rotate3d,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';

const STORAGE_KEY = 'craft3d:document:v3';

const loadInitialDoc = (): Doc => {
  // Inside Autora the model lives on its server and comes down once the frame is up (see embed.ts).
  if (embedded()) return emptyDoc();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? parseDoc(JSON.parse(raw)) : null;
    if (parsed) return parsed;
  } catch {
    // storage unavailable or corrupt: fall through to the starter scene
  }
  return starterDoc();
};

const isTypingTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
};

export default function App() {
  const [doc, setDocState] = useState<Doc>(loadInitialDoc);
  const { bodies, groups, repeats, library } = doc;
  /** The newest document, updated the moment a change is made (state lags a render behind; agents send changes back to back). */
  const docRef = useRef(doc);
  const revRef = useRef(0);
  const trackRef = useRef<((d: Doc) => void) | null>(null);
  const listeners = useRef(new Set<(doc: Doc, revision: number) => void>());
  const setDocRaw = useCallback((next: Doc) => {
    if (next === docRef.current) return;
    docRef.current = next;
    revRef.current++;
    trackRef.current?.(next);
    setDocState(next);
    listeners.current.forEach((fn) => fn(next, revRef.current));
  }, []);

  /** Every document change goes through here so repeat copies never fall out of step with their source. */
  const setDoc = useCallback(
    (update: Partial<Doc> | ((d: Doc) => Partial<Doc>)) => {
      const d = docRef.current;
      setDocRaw(settle({ ...d, ...(typeof update === 'function' ? update(d) : update) }));
    },
    [setDocRaw]
  );

  /** Ids for new shapes made by the person at the screen. */
  const uiIds = useRef<IdGen>((kind) => `${kind}_${Date.now()}_${Math.floor(Math.random() * 1e4)}`);

  /** Runs a shared document operation (the same ones an agent calls) and shows its refusal, if any, to the person. */
  const runOp = <T,>(fn: (d: Doc, ids: IdGen) => ops.OpResult<T>): T | null => {
    try {
      const out = fn(docRef.current, uiIds.current);
      if (out.doc !== docRef.current) setDocRaw(settle(out.doc));
      return out.result;
    } catch (e) {
      if (e instanceof AgentError) {
        notify(e.hint ? `${e.message} ${e.hint}` : e.message);
        return null;
      }
      throw e;
    }
  };

  const setBodies = useCallback(
    (update: Body3D[] | ((prev: Body3D[]) => Body3D[])) =>
      setDoc((d) => ({ ...d, bodies: typeof update === 'function' ? update(d.bodies) : update })),
    []
  );
  const setGroups = useCallback(
    (update: ShapeGroup[] | ((prev: ShapeGroup[]) => ShapeGroup[])) =>
      setDoc((d) => ({ ...d, groups: typeof update === 'function' ? update(d.groups) : update })),
    []
  );

  const history = useHistory(doc, setDocRaw);
  trackRef.current = history.track;

  // Autosave (not inside Autora: its server keeps the model)
  useEffect(() => {
    if (embedded()) return;
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
      } catch {
        // storage full or blocked: not fatal
      }
    }, 500);
    return () => window.clearTimeout(id);
  }, [doc]);

  // The app-wide library: objects kept in this browser for every project. A shared project object and its twin here stay equal.
  const [sharedItems, setSharedItems] = useState<LibraryItem[]>(() => loadShared());
  useEffect(() => {
    const stored = loadShared();
    const merged = mergeShared(docRef.current.library, stored);
    if (merged.shared !== stored) saveShared(merged.shared);
    setSharedItems(merged.shared);
    if (merged.project !== docRef.current.library) setDoc({ library: merged.project });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.library]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SHARED_KEY) return;
      const merged = mergeShared(docRef.current.library, loadShared());
      setSharedItems(merged.shared);
      if (merged.project !== docRef.current.library) setDoc({ library: merged.project });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const [selectedBodyId, setSelectedBodyId] = useState<string | null>(null);
  const [selectedBodyIds, setSelectedBodyIds] = useState<string[]>([]);
  const [selectedEdges, setSelectedEdges] = useState<EdgeSel[]>([]);
  const [selectedFace, setSelectedFace] = useState<FaceSel | null>(null);
  /** When set, only these bodies are shown, in both 2D and 3D. */
  const [isolatedIds, setIsolatedIds] = useState<string[] | null>(null);
  /** The group being edited from the inside: only its shapes show, and each is picked on its own. */
  const [enteredGroup, setEnteredGroup] = useState<string | null>(null);
  /** The parts pane down the left of a desktop: which list it shows, and whether it is open. */
  const phone = usePhone();
  /** Autora's piece (?piece=1): no bars, pane, rail, cards or cube; everything is in the menu Autora draws (autora/piece.ts). */
  const piece = useRef(isPiece()).current;
  useEffect(() => { if (piece) document.documentElement.dataset.piece = '1'; }, [piece]);
  /** A phone's Pick several (the piece's Edit menu): each tap adds to the pick, as Shift does. */
  const [pickSeveral, setPickSeveral] = useState(false);
  const [paneOpen, setPaneOpen] = useState(true);
  const [paneTab, setPaneTab] = useState<PaneTab>('shapes');
  const [hint, setHint] = useState('');
  /** Which bar menu is open (one at a time). */
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  /** The bone picked in the Rig card or the view. */
  const [boneId, setBoneId] = useState<string | null>(null);
  const [brush, setBrush] = useState<Brush>(DEFAULT_BRUSH);
  const [groomBrush, setGroomBrush] = useState<GroomBrush>(DEFAULT_GROOM);
  const [groomOn, setGroomOn] = useState(false);
  /** The X / Y / Z move arrows, toggled with a two-finger tap. */
  const [moveOn, setMoveOn] = useState(false);

  /** Shapes waiting on the "Delete?" confirmation. */
  /** The open Repeat: ghost copies stay editable on the shape until it is finished or cancelled. */
  const [repeat, setRepeat] = useState<RepeatSession | null>(null);

  // Toasts
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const bodyCounter = useRef(bodies.length);

  /** The open Draw: a sketch on the ground or on the top of a shape, until it becomes a shape or is dropped. */
  const [draw, setDraw] = useState<DrawSession | null>(null);

  /** See-through mode: shapes turn glassy so what is inside another shape can be picked. */
  const [xray, setXray] = useState(false);
  /** Section view: a cutting plane through the model, or null when off. */
  const [section, setSection] = useState<Section | null>(null);
  /** Leaving a comment: a press on the model picks the point, then the note is typed here. */
  const [commentMode, setCommentMode] = useState(false);
  const [commentDraft, setCommentDraft] = useState<{ at: [number, number, number]; bodyId: string | null } | null>(null);
  const [commentText, setCommentText] = useState('');

  /** Try it: the model is alive on the canvas. Nothing of it is kept; how it is tried is remembered while the page is open. */
  const [trying, setTrying] = useState(false);
  const [tryOptions, setTryOptions] = useState<TryOptions>({ gravity: 'earth', motors: true, slow: false, again: 0, place: 'auto', upright: null, air: false, wind: 0, ambientC: 20, scene: null, graph: null, run: {}, person: null, eyes: false });
  const tryout = useMemo(() => (trying ? tryOptions : null), [trying, tryOptions]);
  /** A strength test: a load on the model, and what came of it. The load starts afresh each time; how it is held is remembered. */
  const [testing, setTesting] = useState(false);
  const [strengthOptions, setStrengthOptions] = useState<StrengthOptions>({ newtons: null, way: [0, 0, -1], held: 'stands', over: 'spot', big: true });
  /** What the joints carried the last time it was tried, and the model that was. */
  const [carried, setCarried] = useState<{ of: Joint[] | undefined; all: Carried[] }>({ of: undefined, all: [] });
  const [strengthFound, setStrengthFound] = useState<StrengthFound | null>(null);
  /** While it is tried in air: how each part has flown so far, read from the view a few times a second. */
  const [tryFlying, setTryFlying] = useState<TryFlight[] | null>(null);
  useEffect(() => {
    if (!trying || !tryOptions.air) { setTryFlying(null); return; }
    const id = window.setInterval(() => {
      const s = viewerApi.current?.tried() as { flying?: TryFlight[] } | null;
      setTryFlying(s?.flying ?? null);
    }, 250);
    return () => window.clearInterval(id);
  }, [trying, tryOptions.air]);
  /** While it is tried: what can be followed on a graph, and the one that is. */
  const [tryGraphs, setTryGraphs] = useState<{ choices: Graphable[]; graph: Graph | null }>({ choices: [], graph: null });
  useEffect(() => {
    if (!trying) { setTryGraphs({ choices: [], graph: null }); return; }
    const look = () => {
      const s = viewerApi.current?.tried() as { graphs?: Graphable[]; graph?: Graph | null } | null;
      if (s?.graphs) setTryGraphs((was) => (s.graph || was.graph || JSON.stringify(was.choices) !== JSON.stringify(s.graphs) ? { choices: s.graphs!, graph: s.graph ?? null } : was));
    };
    const id = window.setInterval(look, tryOptions.graph ? 150 : 1000);
    return () => window.clearInterval(id);
  }, [trying, tryOptions.graph]);
  /** The ready-made part being set in the menu. */
  const [ready, setReady] = useState<ReadyArgs>({ kind: 'gear' });
  const strength = useMemo(() => (testing ? strengthOptions : null), [testing, strengthOptions]);
  /** Taken apart, to look at how it is put together. */
  const [parting, setParting] = useState(false);
  const [apartOptions, setApartOptions] = useState<ApartOptions>({ amount: 1, into: 'parts' });
  const apart = useMemo(() => (parting ? apartOptions : null), [parting, apartOptions]);
  /** Wheels in one line: it is held upright, and the menu can let go of it. */
  const tryPlan = useMemo(() => {
    if (!trying) return null;
    try { return planOf(doc); } catch { return null; }
  }, [trying, doc]);
  const designFiles = doc.design?.files;
  const designScenes = useMemo(() => (designFiles ? scenesOf(docRef.current) : []), [designFiles]);
  const balances = useMemo(() => !!tryPlan && aboutOf(tryPlan, doc.groups).balances, [tryPlan, doc.groups]);
  /** What tapping the picked part can do: run (or stop) it, and be sat on. */
  const runs = useMemo(() => {
    const part = tryPlan?.partOf.get(selectedBodyId ?? '') ?? -1;
    const p = tryPlan && whatRuns(tryPlan, part);
    if (!p) return null;
    const { joint } = p;
    return { id: joint.id, name: joint.name, motor: !!joint.motor, on: tryOptions.run[joint.id] ?? (!!joint.motor && tryOptions.motors) };
  }, [tryPlan, selectedBodyId, tryOptions.run, tryOptions.motors]);
  /** The joint being set in the menu. */
  const [jointId, setJointId] = useState<string | null>(null);
  const told = useRef(false);
  const toldTest = useRef(false);

  const editingRepeatOf = repeat?.bodyId ?? null;

  // Isolation hides the rest of the scene from the viewport.
  const displayBodies = useMemo(
    () => {
      // Isolating a shape keeps its live copies; while its repeat is being edited, ghosts stand in for them.
      const inside = enteredGroup ? new Set(groups.find((g) => g.id === enteredGroup)?.bodyIds ?? []) : null;
      const within = inside ? bodies.filter((b) => inside.has(b.id)) : bodies;
      const shown = isolatedIds ? within.filter((b) => isolatedIds.includes(b.id) || (!!b.repeatOf && isolatedIds.includes(b.repeatOf))) : within;
      return editingRepeatOf ? shown.filter((b) => b.repeatOf !== editingRepeatOf) : shown;
    },
    [bodies, groups, isolatedIds, editingRepeatOf, enteredGroup]
  );

  // A repeat can't outlive the shape it copies (deleted or undone away).
  useEffect(() => {
    if (repeat && !bodies.some((b) => b.id === repeat.bodyId)) setRepeat(null);
  }, [bodies, repeat]);

  // Drop selections and isolation that no longer exist (after delete / undo).
  useEffect(() => {
    const ids = new Set(bodies.map((b) => b.id));
    setSelectedBodyIds((prev) => (prev.every((id) => ids.has(id)) ? prev : prev.filter((id) => ids.has(id))));
    setSelectedBodyId((prev) => (prev && !ids.has(prev) ? null : prev));
    setSelectedEdges((prev) => (prev.every((e) => ids.has(e.bodyId)) ? prev : prev.filter((e) => ids.has(e.bodyId))));
    setSelectedFace((prev) => (prev && !ids.has(prev.bodyId) ? null : prev));
    setIsolatedIds((prev) => {
      if (!prev) return prev;
      const alive = prev.filter((id) => ids.has(id));
      return alive.length === prev.length ? prev : alive.length ? alive : null;
    });
  }, [bodies]);

  // A group that is gone (deleted, dissolved, undone away) cannot be edited from the inside any more.
  useEffect(() => {
    if (enteredGroup && !groups.some((g) => g.id === enteredGroup)) setEnteredGroup(null);
  }, [groups, enteredGroup]);

  /** The groups as they look from inside the entered one: it is the top, so a tap picks the shape or the group just under it. */
  const scopedGroups = useMemo(
    () => (enteredGroup ? groups.filter((g) => g.id !== enteredGroup).map((g) => (g.parentId === enteredGroup ? { ...g, parentId: undefined } : g)) : groups),
    [groups, enteredGroup]
  );

  const selectedBody = displayBodies.find((b) => b.id === selectedBodyId) || null;
  const selectedBodies = selectedBodyIds.map((id) => displayBodies.find((b) => b.id === id)).filter((b): b is Body3D => !!b);

  const selectOnly = (id: string | null) => {
    setSelectedBodyId(id);
    setSelectedBodyIds(id ? [id] : []);
    setSelectedEdges([]);
    setSelectedFace(null);
  };

  /** Selects several shapes at once (e.g. every piece of a joined shape). */
  const selectMany = (ids: string[]) => {
    setSelectedBodyId(ids[0] ?? null);
    setSelectedBodyIds(ids);
    setSelectedEdges([]);
    setSelectedFace(null);
  };

  /** Picks exactly these shapes; or, extending, adds them, or takes them out when they are all in. */
  const pickParts = (ids: string[], extend: boolean) => {
    if (!extend) return selectMany(ids);
    const all = ids.every((i) => selectedBodyIds.includes(i));
    // As Shift-clicking in the view does: the one added last is the primary (Subtract takes it as the cutter).
    const next = all ? selectedBodyIds.filter((i) => !ids.includes(i)) : [...new Set([...selectedBodyIds, ...ids])];
    setSelectedBodyIds(next);
    setSelectedBodyId(all ? next[next.length - 1] ?? null : ids[0]);
    setSelectedEdges([]);
    setSelectedFace(null);
  };

  // ---- Agent access ---------------------------------------------------------
  // The same tools the headless engine has, run on the live document so the person sees every change as it lands.
  const viewerApi = useRef<ViewerApi | null>(null);
  /** A picture is being made (File, Render a picture). */
  const rendering = useRef(false);
  const hostRef = useRef<AgentHost>(null!);
  hostRef.current = {
    getDoc: () => docRef.current,
    // Each agent change is its own undo step, apart from whatever the person was doing a moment before.
    setDoc: (d) => {
      const next = settle(d);
      // The same model again: not a step of its own.
      const same = (x: Doc) => JSON.stringify(savedDoc(x));
      if (same(next) === same(docRef.current)) return;
      history.commit();
      setDocRaw(next);
      history.commit();
    },
    newIds: () => uiIds.current,
    undo: () => history.undo(),
    redo: () => history.redo(),
    revision: () => revRef.current,
    ui: async (name, args) => {
      const api = viewerApi.current;
      if (name === 'ui_select') {
        const ids = (Array.isArray(args.ids) ? args.ids : []) as string[];
        const found = docRef.current.bodies.filter((b) => ids.includes(b.id) && !b.repeatOf);
        if (!found.length) throw new AgentError('None of those ids exist.', 'Call scene_get to list shapes.');
        const mates = found.flatMap((b) => withGroupMates(docRef.current.groups, docRef.current.bodies, b.id));
        selectMany([...new Set(mates)]);
        return { selected: [...new Set(mates)] };
      }
      if (name === 'ui_view') {
        if (!api) throw new AgentError('The 3D view is not ready yet.');
        api.view(args.view);
        return { view: args.view };
      }
      if (name === 'ui_try') {
        const around = args.around;
        if (typeof around === 'string') setTryOptions((o) => ({ ...o, place: around as TryOptions['place'] }));
        if (args.on !== undefined && !!args.on !== trying) toggleTry();
        if (args.person === 'adult' || args.person === 'child') { const size = args.person; setTryOptions((o) => ({ ...o, person: { shape: selectedBodyId, size } })); }
        else if (args.person === 'none') setTryOptions((o) => ({ ...o, person: null, eyes: false }));
        if (args.eyes !== undefined) setTryOptions((o) => ({ ...o, eyes: !!args.eyes }));
        if (typeof args.wind === 'number') { const wind = Math.min(20, Math.max(0, args.wind)); setTryOptions((o) => ({ ...o, wind })); }
        if (typeof args.scene === 'string') {
          const scene = scenesOf(docRef.current).find((s) => s.id === args.scene || s.title.toLowerCase() === String(args.scene).toLowerCase());
          if (!scene) throw new AgentError(`The design has no scene called "${args.scene}" that plays here.`, `It has: ${scenesOf(docRef.current).map((s) => s.title).join(', ') || 'none'}.`);
          setTryOptions((o) => ({ ...o, scene: scene.id, again: o.again + 1 }));
        }
        if (typeof args.graph === 'string') { const graph = args.graph || null; setTryOptions((o) => ({ ...o, graph })); }
        if (typeof args.run === 'string') {
          const turns = tryPlan && whatRuns(tryPlan, tryPlan.partOf.get(args.run) ?? -1);
          if (!turns) throw new AgentError('That shape has nothing to run: no motor, and no shaft it turns.', 'Start with on: true, and give the id of a shape on a wheel, a crank or a motor.');
          const { id, motor } = turns.joint;
          setTryOptions((o) => ({ ...o, run: { ...o.run, [id]: !(o.run[id] ?? (!!motor && o.motors)) } }));
        }
        return { trying: args.on === undefined ? trying : !!args.on, around: api?.place() ?? null, ...(api?.tried() ?? {}) };
      }
      if (name === 'ui_strength') {
        if (args.on !== undefined && !!args.on !== testing) toggleStrength();
        return { testing: args.on === undefined ? testing : !!args.on, ...(api?.strained() ?? {}) };
      }
      if (name === 'ui_apart') {
        if (typeof args.amount === 'number' || args.into !== undefined) {
          const amount = typeof args.amount === 'number' ? Math.min(1, Math.max(0, args.amount)) : undefined;
          setApartOptions((o) => ({ amount: amount ?? o.amount, into: args.into === 'shapes' ? 'shapes' : args.into === 'parts' ? 'parts' : o.into }));
        }
        if (args.on !== undefined && !!args.on !== parting) toggleApart();
        return { apart: args.on === undefined ? parting : !!args.on, ...(api?.parted() ?? {}) };
      }
      if (name === 'ui_xray') {
        const as = args.as === 'film' || args.as === 'heat' ? args.as : null;
        see.onScan({ kind: !args.on || !as ? null : as === 'film' ? 'xray' : 'heat' });
        setXray(!!args.on && !as);
        return { xray: !!args.on, ...(as ? { as } : {}) };
      }
      if (name === 'ui_screenshot') {
        if (!api) throw new AgentError('The 3D view is not ready yet.');
        return { mime: 'image/png', dataUrl: api.screenshot() };
      }
      throw new AgentError(`Unknown screen command "${name}".`);
    },
  };
  useEffect(() => {
    const host: AgentHost = {
      getDoc: () => hostRef.current.getDoc(),
      setDoc: (d) => hostRef.current.setDoc(d),
      newIds: () => hostRef.current.newIds(),
      undo: () => hostRef.current.undo(),
      redo: () => hostRef.current.redo(),
      revision: () => hostRef.current.revision(),
      ui: (name, args) => hostRef.current.ui!(name, args),
    };
    const subscribe = (fn: (doc: Doc, revision: number) => void) => {
      listeners.current.add(fn);
      return () => listeners.current.delete(fn);
    };
    const origins = String(import.meta.env.VITE_CRAFT3D_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
    return installBridge(host, subscribe, origins);
  }, []);

  /** Shapes a design made or a joint holds: parts, whatever they look like. */
  const built = useMemo(() => new Set([...(doc.design?.parts ?? []).flatMap((p) => p.shapes), ...(doc.joints ?? []).flatMap((j) => (j.b ? [j.a, j.b] : [j.a]))]), [doc.design, doc.joints]);
  const way = useMemo(() => wayOf({ bodies, selected: selectedBodies, built, chosen: doc.way }), [bodies, selectedBodies, built, doc.way]);
  // Inside Autora: take the agent's changes, send the person's.
  const pickedWords = useMemo(() => {
    const ids = selectedBodyIds.length ? selectedBodyIds : selectedBodyId ? [selectedBodyId] : [];
    const named = (id: string) => { const b = doc.bodies.find((x) => x.id === id); return b ? `${b.name} (${b.id})` : id; };
    const parts: string[] = [];
    if (ids.length) parts.push(`${ids.length === 1 ? 'the shape' : 'the shapes'} ${ids.map(named).join(', ')}`);
    if (selectedFace) parts.push(`the ${selectedFace.kind} face of ${named(selectedFace.bodyId)}`);
    if (selectedEdges.length) parts.push(`${selectedEdges.length === 1 ? 'an edge' : `${selectedEdges.length} edges`} of ${[...new Set(selectedEdges.map((e) => e.bodyId))].map(named).join(', ')}`);
    // Which way in the menu is for goes with it, so the agent works the same way (handbook, Form and Machine).
    return parts.length && way ? `${parts.join('; ')} (the window is in ${way === 'form' ? 'Form' : 'Machine'}${doc.way ? ', by their choice' : ''})` : parts.join('; ');
  }, [doc.bodies, doc.way, selectedBodyId, selectedBodyIds, selectedEdges, selectedFace, way]);
  useAutoraEmbed(doc, (d, first) => {
    if (!first) { hostRef.current.setDoc(d); return; }
    // The model as it was opened: there is nothing before it to go back to.
    const opened = settle(d);
    setDocRaw(opened);
    history.begin(opened);
  }, pickedWords);

  // ---- Selection ----------------------------------------------------------
  const handleSelectBody = (id: string | null, isMultiSelect?: boolean) => {
    if (id === null) {
      selectOnly(null);
      return;
    }
    // Clicking a member of a group picks the whole group.
    // Tapping it again steps one group deeper, down to the shape itself.
    const picked = pickInGroups(bodies, scopedGroups, id, selectedBodyIds);
    const members = isMultiSelect ? withGroupMates(scopedGroups, bodies, id) : picked.ids;

    if (!isMultiSelect) {
      setSelectedBodyId(id);
      setSelectedBodyIds(members);
      setSelectedEdges((prev) => (prev.length && prev[0].bodyId !== id ? [] : prev));
      setSelectedFace((prev) => (prev && prev.bodyId !== id ? null : prev));
      return;
    }
    setSelectedEdges([]);
    setSelectedFace(null);
    if (selectedBodyIds.includes(id)) {
      const next = selectedBodyIds.filter((item) => !members.includes(item));
      setSelectedBodyIds(next);
      setSelectedBodyId(next.length > 0 ? next[next.length - 1] : null);
    } else {
      const grown = [...new Set([...selectedBodyIds, ...members])];
      setSelectedBodyIds(grown);
      setSelectedBodyId(id);
      // The second shape is the moment grouping becomes possible: say how, once.
      if (selectedBodyIds.length === 1 && grown.length > 1) notify('Two shapes picked. Group makes them one object.');
    }
  };

  // ---- Body operations ----------------------------------------------------
  const handleUpdateBody = useCallback(
    (id: string, updates: Partial<Body3D>) => {
      setBodies((prev) => prev.map((body) => (body.id === id ? { ...body, ...updates } : body)));
    },
    [setBodies]
  );

  /** Rigid move/rotate of several bodies in one update. */
  const transformBodies = useCallback(
    (ids: string[], t: BodyTransform) => {
      // Copies of a live repeat are rebuilt from their shape, so only the shape and its path are moved.
      setDocRaw(settle(ops.applyTransform(docRef.current, ids, t)));
    },
    [setDocRaw]
  );

  const moveSelection = (dx: number, dy: number, dz: number, angle = 0) => {
    const b = selectionBounds(selectedBodies);
    if (b) transformBodies(selectedBodyIds, { dx, dy, dz, angle, cx: b.centerX, cy: b.centerY });
  };

  const handleResize = (width: number, depth: number) => {
    if (selectedBody) handleUpdateBody(selectedBody.id, resizeBody(selectedBody, width, depth));
  };

  const handleExtrudeFace = (face: FaceSel, delta: number) => {
    const body = bodies.find((b) => b.id === face.bodyId);
    const updates = body && extrudeFace(body, face, delta);
    if (updates) setBodies((prev) => prev.map((b) => (b.id === face.bodyId ? { ...b, ...updates } : b)));
  };

  const hiddenCount = bodies.filter((b) => !b.visible).length;
  const commonGroupId =
    selectedBodies.length > 1 && selectedBodies[0].groupId && selectedBodies.every((b) => b.groupId === selectedBodies[0].groupId) ? selectedBodies[0].groupId : null;
  /** A joined shape is several pieces that act as one solid; it is never shown as a loose group. */
  const joinedSelected = !!commonGroupId && !!groups.find((g) => g.id === commonGroupId)?.joined;
  const selectedGroup = joinedSelected ? undefined : groupOfSelection(groups, selectedBodyIds);
  const selectedGroupId = selectedGroup?.id ?? null;

  const hideSelected = () => {
    if (!selectedBodyIds.length) return;
    const ids = new Set(selectedBodyIds);
    setBodies((prev) => prev.map((b) => (ids.has(b.id) ? { ...b, visible: false } : b)));
    notify(`Hid ${ids.size === 1 ? 'the shape' : `${ids.size} shapes`}. Show hidden brings ${ids.size === 1 ? 'it' : 'them'} back.`);
    selectOnly(null);
  };

  const showHidden = () => setBodies((prev) => prev.map((b) => (b.visible ? b : { ...b, visible: true })));

  const handleFaceValue = (face: FaceSel, mm: number) => {
    const body = bodies.find((b) => b.id === face.bodyId);
    const updates = body && setFaceMeasure(body, face, mm);
    if (updates) setBodies((prev) => prev.map((b) => (b.id === face.bodyId ? { ...b, ...updates } : b)));
  };

  /* Not asked about first: it is one step to undo, and the notice says so. */
  const handleDeleteSelected = (targets: string[] = selectedBodyIds) => {
    if (!targets.length) return;
    const label = targets.length === 1 ? bodies.find((b) => b.id === targets[0])?.name ?? 'shape' : `${new Set(targets).size} shapes`;
    // A shape takes the copies of its live repeat with it.
    if (runOp((d) => ops.deleteShapes(d, { ids: targets }))) notify(`Deleted ${label}. Undo brings ${targets.length === 1 ? 'it' : 'them'} back.`);
  };

  const handleCloneBody = (id: string) => {
    const made = runOp((d, ids) => ops.duplicateShapes(d, ids, { ids: [id] }));
    if (!made) return;
    selectOnly(made.created[0]);
    notify('Duplicated.');
  };

  /** Drops a stock shape into the scene: on the selected top face if there is one, otherwise beside what is already there. */
  const addShape = (kind: ShapeKind) => {
    const onTop = selectedBody && selectedFace?.kind === 'top' && selectedFace.bodyId === selectedBody.id ? selectedBody : null;
    const made = runOp((d, ids) => ops.addShape(d, ids, { kind, onTopOf: onTop?.id }));
    if (!made) return;
    bodyCounter.current += 1;
    setIsolatedIds((prev) => (prev ? [...prev, made.id] : prev));
    selectOnly(made.id);
  };

  /**
   * Subtract: the shape you picked last is cut out of the others. Only the part that overlaps in height is cut,
   * so a short cutter leaves slabs above and below it (kept as one group).
   */
  /** How another shape joins the picked ones, in the words of what the person has in hand. */
  const ADDING = piece ? (phone ? 'Pick several, under Edit' : 'Shift-click, or Pick several') : 'press and hold a shape to add it';

  const handleSubtractSelected = () => {
    const last = bodies.find((b) => b.id === selectedBodyId);
    if (selectedBodyIds.length < 2 || !last) {
      notify(`Pick two shapes or more first (${ADDING}). The one picked last is cut out of the others.`);
      return;
    }
    // The shape picked last (and anything grouped with it) is the cutter.
    const cutterIds = withGroupMates(groups, bodies, last.id);
    const targets = bodies.filter((b) => selectedBodyIds.includes(b.id) && !cutterIds.includes(b.id));
    if (!targets.length) {
      notify('Select another shape to cut from.');
      return;
    }
    const out = runOp((d, ids) => ops.subtractShapes(d, ids, { from: targets.map((t) => t.id), cutters: cutterIds }));
    if (!out) return;
    if (!out.changed) {
      notify("Those shapes don't overlap, so there is nothing to subtract.");
      return;
    }
    setIsolatedIds((prev) => (prev ? prev.filter((id) => !cutterIds.includes(id)) : prev));
    if (out.created.length) selectMany(out.created);
    else selectOnly(null);
    notify(`Subtracted ${cutterIds.length === 1 ? `“${last.name}”` : 'the last pick'} from ${targets.length === 1 ? `“${targets[0].name}”` : `${targets.length} shapes`}. Undo brings it back.`);
  };

  /** Rounds every vertical corner of a body to the same radius. */
  const handleApplyCornerRadius = (id: string, radius: number) => {
    const target = bodies.find((b) => b.id === id);
    if (!target) return;
    const n = (target.basePoints ?? target.points).length;
    handleUpdateBody(id, withOutline(target, { cornerRadii: new Array(n).fill(radius) }));
  };

  /** Size / style changes from the bevel bar, the viewport handle and the inspector. */
  const handleEdgeChange = useCallback(
    (sels: EdgeSel[], patch: { size?: number; style?: BevelStyle }) => {
      if (!sels.length) return;
      setBodies((prev) => prev.map((b) => (sels.some((s) => s.bodyId === b.id) ? { ...b, ...applyEdgeChange(b, sels, patch) } : b)));
      if (patch.size !== undefined && patch.size <= 0) {
        setSelectedEdges((prev) => prev.filter((e) => !sels.some((s) => edgeKey(s) === edgeKey(e))));
      }
    },
    [setBodies]
  );

  // ---- Commands -------------------------------------------------------------
  /** Repeat opens ghost copies right on the shape; pressing it again (or Enter) keeps them. */
  const handleOpenRepeat = () => {
    if (repeat) {
      handleFinishRepeat();
      return;
    }
    if (!selectedBody) {
      notify('Select the shape you want to repeat first.');
      return;
    }
    setDraw(null);
    setSelectedFace(null);
    setSelectedEdges([]);
    setMoveOn(false);
    // A shape that already repeats opens its own repeat for editing; any other starts a fresh one.
    setRepeat(repeats.find((l) => l.bodyId === selectedBody.id) ?? defaultSession(selectedBody));
  };

  const handleGroupSelected = () => {
    if (selectedBodyIds.length < 2) {
      notify(`Pick two shapes or more to group (${ADDING}).`);
      return;
    }
    if (runOp((d, ids) => ops.groupShapes(d, ids, { ids: selectedBodyIds }))) notify(`Grouped ${selectedBodyIds.length} shapes. They now select and move together.`);
  };

  /** Selects everything in a group, once the document has settled (its shapes may have new ids). */
  const selectGroup = (groupId: string) => {
    const g = docRef.current.groups.find((x) => x.id === groupId);
    if (g?.bodyIds.length) selectMany(g.bodyIds);
  };

  const handleSaveToLibrary = () => {
    const single = selectedBodies.length === 1 && !selectedBodies[0].groupId ? selectedBodies[0] : null;
    if (!selectedGroup && !single) return;
    const made = runOp((d, ids) => ops.saveToLibrary(d, ids, selectedGroup ? { group: selectedGroup.id } : { id: single!.id }));
    if (!made) return;
    if (made.updated) selectGroup(made.group);
    const name = docRef.current.library.find((i) => i.id === made.item)?.name ?? 'object';
    notify(made.updated ? `Updated “${name}”: every linked copy follows.` : `Saved “${name}” to the library. Add copies from the Library.`);
  };

  const handlePlaceItem = (item: string) => {
    const onTop = selectedFace?.kind === 'top' && selectedBody && !selectedBody.frame ? selectedBody.id : undefined;
    // An object that only lives in the app-wide library is brought into this project first, in the same step.
    const fromShared = !docRef.current.library.some((i) => i.id === item) ? sharedItems.find((i) => i.id === item) : undefined;
    const made = runOp((d, ids) => {
      const base = fromShared ? ops.importLibrary(d, { items: [{ ...fromShared, shared: true }] }).doc : d;
      return ops.placeFromLibrary(base, ids, { item, onTopOf: onTop });
    });
    if (made?.shapes.length) selectMany(made.shapes);
    else if (made) selectGroup(made.group);
  };

  const handleShareItem = (item: string) => {
    const now = !docRef.current.library.find((i) => i.id === item)?.shared;
    if (!runOp((d) => ops.shareLibraryItem(d, { item, shared: now }))) return;
    if (!now) {
      const rest = loadShared().filter((i) => i.id !== item);
      saveShared(rest);
      setSharedItems(rest);
    }
    notify(now ? 'Kept in every project.' : 'Only in this project now.');
  };

  const handleRemoveItem = (item: string) => {
    if (docRef.current.library.some((i) => i.id === item)) void runOp((d) => ops.removeLibraryItem(d, { item }));
    else {
      const rest = loadShared().filter((i) => i.id !== item);
      saveShared(rest);
      setSharedItems(rest);
      notify('Removed from every project.');
    }
  };

  const handleEditObject = () => {
    if (!selectedGroup) return;
    const made = runOp((d, ids) => ops.unlinkObject(d, ids, { group: selectedGroup.id }));
    if (!made) return;
    selectGroup(made.group);
    notify('Open for editing. Change it, then Save: every linked copy follows.');
  };

  const handleSeparateObject = () => {
    if (!selectedGroup) return;
    const made = runOp((d, ids) => ops.unlinkObject(d, ids, { group: selectedGroup.id, forget: true }));
    if (made) {
      selectGroup(made.group);
      notify('Now separate from the library.');
    }
  };

  /** Opens a group for editing from the inside: its shapes alone are shown, and each is picked on its own. */
  const enterGroup = (groupId: string) => {
    const g = docRef.current.groups.find((x) => x.id === groupId);
    if (!g || g.joined || g.instanceOf) {
      notify(g?.instanceOf || g?.place ? 'A linked library object is one piece. Use Separate first.' : 'Select a group to edit inside it.');
      return;
    }
    setEnteredGroup(groupId);
    setIsolatedIds(null);
    selectOnly(null);
    notify(`Editing inside “${g.name}”. Press Esc or Exit group when you are done.`);
  };
  const exitGroup = () => {
    const g = groups.find((x) => x.id === enteredGroup);
    setEnteredGroup(null);
    if (g?.bodyIds.length) selectMany(g.bodyIds);
  };

  // The parts pane: shapes and objects, named and kept in the library from there.
  const handlePaneRename = (kind: 'shape' | 'object' | 'item', id: string, name: string) => {
    if (kind === 'shape') handleUpdateBody(id, { name });
    else if (kind === 'object') void runOp((d) => ops.renameGroup(d, { group: id, name }));
    else if (docRef.current.library.some((i) => i.id === id)) void runOp((d) => ops.renameLibraryItem(d, { item: id, name }));
    else {
      const rest = loadShared().map((i) => (i.id === id ? { ...i, name, rev: Date.now() } : i));
      saveShared(rest);
      setSharedItems(rest);
    }
  };
  const handlePaneSave = (kind: 'shape' | 'object', id: string) => {
    const made = runOp((d, ids) => ops.saveToLibrary(d, ids, kind === 'object' ? { group: id } : { id }));
    if (!made) return;
    const name = docRef.current.library.find((i) => i.id === made.item)?.name ?? 'object';
    notify(`Saved “${name}” to the library.`);
  };

  const handleUngroup = (groupId: string) => {
    if (runOp((d, ids) => ops.ungroupShapes(d, ids, { group: groupId }))) notify('Group dissolved.');
  };

  const handleMergeSelected = () => {
    if (selectedBodyIds.length < 2) {
      notify(`Pick two shapes or more to join (${ADDING}).`);
      return;
    }
    const gone = new Set(selectedBodyIds);
    const out = runOp((d, ids) => ops.joinShapes(d, ids, { ids: selectedBodyIds }));
    if (!out) return;
    setIsolatedIds((prev) => (prev ? [...prev.filter((id) => !gone.has(id)), ...out.created] : prev));
    selectMany(out.created);
    notify(`Joined ${gone.size} shapes into one.`);
  };

  /** Draw: press it (or `D`) and sketch. With a top face selected the sketch starts on that face. */
  const handleToggleDraw = () => {
    if (draw) {
      setDraw(null);
      return;
    }
    if (repeat) setRepeat(null);
    const face = selectedFace?.kind === 'top' || selectedFace?.kind === 'wall' ? selectedFace : null;
    const host = face && bodies.find((b) => b.id === face.bodyId);
    // A selected wall starts the sketch on that wall, square on to it, at the middle of its height.
    let frame: Frame | undefined;
    if (host && face?.kind === 'wall' && face.index !== undefined && !host.frame) {
      const ends = wallEnds(host, face.index);
      if (ends) {
        const n = outwardNormal(ends.a, ends.b, ends.winding);
        frame = { ...wallFrame({ x: (ends.a.x + ends.b.x) / 2, y: (ends.a.y + ends.b.y) / 2 }, n), h: Math.round((host.elevation ?? 0) + host.extrusionHeight / 2) };
      }
    }
    setDraw({
      form: 'shape',
      planeY: frame ? 0 : host && face?.kind === 'top' ? fine((host.elevation ?? 0) + host.extrusionHeight) : null,
      hostId: host && face?.kind === 'top' && !host.frame ? host.repeatOf ?? host.id : undefined,
      points: [],
      bends: [],
      ...(frame ? { frame } : {}),
    });
    setSelectedFace(null);
    setSelectedEdges([]);
    setMoveOn(false);
  };

  /** A finished sketch becomes an ordinary shape standing on its surface, with its top selected so it can be pulled up at once. */
  const handleFinishDraw = (outline: DrawnOutline, planeY: number, frame?: Frame) => {
    // Cut mode: the sketch is cut straight down through the shape it was drawn on, instead of becoming a shape.
    if (draw?.cut && draw.hostId && !frame) {
      const out = runOp((d, ids) => ops.cutWithOutline(d, ids, { target: draw.hostId!, outline, from: planeY }));
      setDraw(null);
      if (!out) return;
      if (!out.changed) {
        notify("That doesn't reach the shape, so nothing was cut. Draw on the shape's top face.");
        return;
      }
      selectMany(out.created);
      notify('Cut. Undo brings it back.');
      return;
    }
    bodyCounter.current += 1;
    const id = `body_${Date.now()}`;
    const color = SWATCHES[(bodyCounter.current - 1) % SWATCHES.length].value;
    const body = drawnBody(outline, planeY, id, `${outline.name} ${bodyCounter.current}`, color, frame);
    setDraw(null);
    setBodies((prev) => [...prev, body]);
    setIsolatedIds((prev) => (prev ? [...prev, id] : prev));
    setSelectedBodyId(id);
    setSelectedBodyIds([id]);
    setSelectedEdges([]);
    setSelectedFace({ bodyId: id, kind: 'top' });
  };

  /** Takes back the last corner placed (Backspace, or the undo button on a phone). */
  const handleDrawUndoCorner = () =>
    setDraw((d) => (d && d.points.length ? { ...d, points: d.points.slice(0, -1), bends: d.bends.slice(0, Math.max(0, d.points.length - 1)), planeY: d.points.length === 1 && !d.frame ? null : d.planeY } : d));

  const handleDrawForm = (form: DrawForm) => setDraw((d) => (d ? { ...d, form, points: [], bends: [] } : d));

  /** Finish the corners placed so far (the green tick, or Enter). */
  const handleDrawDone = () => {
    const outline = draw && shapeOutline(draw);
    if (!draw || draw.planeY === null || !outline) {
      notify('Place at least three corners that make a shape.');
      return;
    }
    handleFinishDraw(outline, draw.planeY, draw.frame);
  };

  /** Keeps the repeat: from now on its copies follow the shape and the path. */
  const handleFinishRepeat = () => {
    const source = repeat && bodies.find((b) => b.id === repeat.bodyId);
    if (!repeat || !source) {
      setRepeat(null);
      return;
    }
    const link: RepeatLink = { ...repeat, linkId: repeat.linkId ?? `rep_${Date.now()}` };
    const fresh = !repeat.linkId;
    setRepeat(null);
    setDoc((d) => ({ repeats: [...d.repeats.filter((l) => l.linkId !== link.linkId), link] }));
    selectOnly(source.id);
    notify(fresh ? `${link.count} shapes in a row. Edit the first and the rest follow.` : 'Repeat updated.');
  };

  /** Lets go of a live repeat: its copies stay, as ordinary shapes you can edit one by one. */
  const handleBreakRepeat = () => {
    const ids = new Set(selectedBodyIds);
    if (!repeats.some((l) => ids.has(l.bodyId))) return;
    setDoc((d) => ({ repeats: d.repeats.filter((l) => !ids.has(l.bodyId)) }));
    notify('The copies are now separate shapes.');
  };

  const handleClearWorkspace = () => {
    setDoc({ bodies: [], groups: [], repeats: [], rig: undefined, joints: undefined });
    setBoneId(null);
    selectOnly(null);
    setIsolatedIds(null);
    notify('The model is cleared. Undo brings it back.');
  };

  const handleLoadDemo = () => {
    const fresh = starterDoc();
    setDoc({ ...fresh, joints: undefined });
    selectOnly(fresh.bodies[0].id);
    setIsolatedIds(null);
    notify('Loaded the starter block.');
  };

  /** Shows only the given shapes (or everything again), in 2D and 3D. */
  const isolate = (ids: string[] | null) => {
    if (!ids) {
      setIsolatedIds(null);
      return;
    }
    const withGroups = new Set(ids.flatMap((id) => withGroupMates(groups, bodies, id)));
    setIsolatedIds([...withGroups]);
  };

  const toggleIsolate = () => {
    if (isolatedIds) {
      isolate(null);
      notify('Showing everything.');
    } else if (selectedBodyIds.length) {
      isolate(selectedBodyIds);
      notify('The others are out of sight. Show everything brings them back.');
    } else {
      notify('Select a shape to isolate it.');
    }
  };

  /** Whatever was going on is put away: from here on the parts are played with, not changed. False when there are none. */
  const handsOff = () => {
    if (!displayBodies.some((b) => b.visible)) {
      notify('Add a shape first, then try it.');
      return false;
    }
    if (repeat) handleFinishRepeat();
    setDraw(null);
    setOpenMenu(null);
    setGroomOn(false);
    setSelectedEdges([]);
    setSelectedFace(null);
    return true;
  };
  const toggleApart = () => {
    setTrying(false);
    setTesting(false);
    if (parting) return setParting(false);
    if (displayBodies.filter((b) => b.visible).length < 2) return notify('It is one shape: there is nothing to take apart.');
    if (!handsOff()) return;
    // One thing that moves as a whole still comes apart into its shapes.
    const whole = planOf(doc).parts.length < 2;
    setApartOptions((o) => ({ amount: o.amount || 1, into: whole ? 'shapes' : o.into }));
    setParting(true);
  };
  const toggleStrength = () => {
    setTrying(false);
    setParting(false);
    setStrengthFound(null);
    if (testing) return setTesting(false);
    if (!handsOff()) return;
    setStrengthOptions((o) => ({ ...o, newtons: null, way: [0, 0, -1], from: null }));
    setTesting(true);
    if (!toldTest.current) notify('Press a spot to put the load there. Drag the end of the arrow for more or less.');
    toldTest.current = true;
  };
  const toggleTry = () => {
    setTesting(false);
    setParting(false);
    if (trying) {
      setTrying(false);
      return;
    }
    if (!handsOff()) return;
    // What is ridden or worked by somebody, by its own design, has them in it from the start.
    setTryOptions((o) => ({ ...o, run: {}, person: ridden(docRef.current, o.scene) ? { shape: null, size: 'adult' } : null, eyes: false }));
    setTrying(true);
    if (!told.current) notify(phone ? 'Drag it to pull it along, or hold first to pick it up. Stop, in the menu, puts everything back.' : 'Drag it to pull it along, or hold first to pick it up. Esc puts everything back.');
    told.current = true;
  };
  const tryAgain = () => setTryOptions((o) => ({ ...o, run: {}, again: o.again + 1 }));

  const doUndo = () => {
    if (!history.undo()) notify('Nothing to undo.');
  };
  const doRedo = () => {
    if (!history.redo()) notify('Nothing to redo.');
  };

  // ---- Keyboard shortcuts -------------------------------------------------
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    // Ctrl+S never opens the browser's Save dialog (Autora S-S1), even in a field: inside Autora it is the window's Save.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (embedded()) window.parent.postMessage({ autora3d: 'save' }, window.location.origin);
      return;
    }
    if (isTypingTarget(e.target)) return;
    // The piece's menu from the keyboard (S-M1, S-Y1): the menu key, or Shift+F10.
    if (piece && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      e.preventDefault();
      const at = menuSpot();
      showMenu(at.x, at.y);
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (mod) {
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (key === 'y') {
        e.preventDefault();
        doRedo();
      } else if (key === 'd' && selectedBodyId && !trying && !testing && !parting) {
        e.preventDefault();
        handleCloneBody(selectedBodyId);
      }
      return;
    }
    if (e.altKey) return;

    if (testing) {
      if (key === 'escape') toggleStrength();
      else if (key === 't') toggleTry();
      else if (key === 'e') toggleApart();
      return;
    }
    if (parting) {
      if (key === 'escape' || key === 'e') toggleApart();
      else if (key === 't') toggleTry();
      else if (key === 'x') setXray((v) => !v);
      return;
    }
    if (trying) {
      // What would change the shapes waits until it has stopped.
      if (key === 'escape' || key === 't') toggleTry();
      else if (key === 'r') tryAgain();
      else if (key === 'e') toggleApart();
      else if (key === 'x') setXray((v) => !v);
      return;
    }
    if (key === 'escape') {
      // One step back each time: close dialogs, drop edge picks, deselect, show everything.
      if (openMenu) setOpenMenu(null);
      else if (draw) setDraw(null);
      else if (repeat) setRepeat(null);
      else if (selectedEdges.length) setSelectedEdges([]);
      else if (selectedFace) setSelectedFace(null);
      else if (selectedBodyIds.length) selectOnly(null);
      else if (enteredGroup) exitGroup();
      else if (isolatedIds) isolate(null);
      return;
    }
    if (draw) {
      if (key === 'enter') {
        e.preventDefault();
        handleDrawDone();
      } else if (key === 'backspace' || key === 'delete') {
        e.preventDefault();
        handleDrawUndoCorner();
      } else if (key === 'd') handleToggleDraw();
      return;
    }
    if (repeat) {
      if (key === 'enter' || key === 'r') {
        e.preventDefault();
        handleFinishRepeat();
      }
      return; // everything else waits until the repeat is finished
    }

    switch (key) {
      case 'm':
        if (selectedBodyIds.length) setMoveOn((v) => !v);
        break;
      case 'h':
        hideSelected();
        break;
      case 'i':
        toggleIsolate();
        break;
      case 's':
        handleSubtractSelected();
        break;
      case 'r':
        handleOpenRepeat();
        break;
      case 'd':
        handleToggleDraw();
        break;
      case 'x':
        setXray((v) => !v);
        break;
      case 't':
        toggleTry();
        break;
      case 'e':
        toggleApart();
        break;
      case 'g':
        if (joinedSelected) notify('This is a joined shape: it already moves as one.');
        else if (selectedGroupId) handleUngroup(selectedGroupId);
        else handleGroupSelected();
        break;
      case 'j':
        handleMergeSelected();
        break;
      case 'delete':
      case 'backspace':
        e.preventDefault();
        if (selectedEdges.length) handleEdgeChange(selectedEdges, { size: 0 });
        else handleDeleteSelected();
        break;
    }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // ---- Render -------------------------------------------------------------
  // Inside Autora: what Autora says once the shapes are in the game.
  useEffect(() => {
    if (!embedded()) return;
    const onDone = (e: MessageEvent) => {
      const m = e.data as { autora3d?: string; text?: unknown } | null;
      if (e.origin === window.location.origin && m?.autora3d === 'toGameDone' && typeof m.text === 'string') notify(m.text);
    };
    window.addEventListener('message', onDone);
    return () => window.removeEventListener('message', onDone);
  }, [notify]);

  const sidebarProps = {
    rig: doc.rig,
    onSendToGame: embedded()
      ? (physics: 'none' | 'falls' | 'fixed') => {
          const picked = selectedBodyIds.length ? selectedBodyIds : selectedBodyId ? [selectedBodyId] : [];
          sendToGame(picked, physics);
          notify('Sending to the game…');
        }
      : undefined,
    bodies,
    isolatedIds,
    selectedBodyId,
    selectedBodyIds,
    onSelectBody: handleSelectBody,
    onUpdateBody: handleUpdateBody,
    onDeleteBody: (id: string) => handleDeleteSelected([id]),
    onCloneBody: handleCloneBody,
    onClearWorkspace: handleClearWorkspace,
    onLoadDemo: handleLoadDemo,
    groups,
    onGroupSelected: handleGroupSelected,
    onUngroup: handleUngroup,
    onMergeSelected: handleMergeSelected,
    onApplyCornerRadius: handleApplyCornerRadius,
    onIsolate: (id: string) => {
      isolate([id]);
      selectOnly(id);
    },
    onShowAll: () => isolate(null),
    onEditEdge: (sel: EdgeSel) => {
      selectOnly(sel.bodyId);
      setSelectedEdges([sel]);
      },
    onRemoveEdge: (sel: EdgeSel) => handleEdgeChange([sel], { size: 0 }),
  };

  const isolatedNames = isolatedIds
    ? bodies
        .filter((b) => isolatedIds.includes(b.id))
        .map((b) => b.name)
        .slice(0, 2)
        .join(', ') + (isolatedIds.length > 2 ? ` +${isolatedIds.length - 2}` : '')
    : '';

  const libraryEntries = [
    ...library.map((i) => ({ id: i.id, name: i.name, shapes: i.bodies.length, shared: !!i.shared, inProject: true, thumb: thumbnailUrl(i, 88) })),
    ...sharedItems.filter((i) => !library.some((x) => x.id === i.id)).map((i) => ({ id: i.id, name: i.name, shapes: i.bodies.length, shared: true, inProject: false, thumb: thumbnailUrl(i, 88) })),
  ];

  // A brush moves the surface's own points, so edges that were rounded are worked into it first.
  const toSculpt = openMenu === 'sculpt' ? selectedBodies.find((b) => b.rounded?.length && sculptable(b)) : undefined;
  useEffect(() => {
    if (toSculpt) setBodies((prev) => prev.map((b) => (b.id === toSculpt.id ? withRoundings(b) : b)));
  }, [toSculpt, setBodies]);
  /** Sculpting is on while its panel is open over a mesh shape: a press on that shape then paints instead of picking. */
  const sculpting = openMenu === 'sculpt' && selectedBodies.length === 1 && sculptable(selectedBodies[0]) ? { bodyId: selectedBodies[0].id, brush } : null;
  /** Grooming is on while the Hair card is open with a brush picked over a shape with hair: a press then strokes the hair. */
  const groomable = selectedBodies.length === 1 && !!selectedBodies[0].hair && !selectedBodies[0].frame;
  const grooming = openMenu === 'hair' && groomOn && groomable ? { bodyId: selectedBodies[0].id, brush: groomBrush } : null;

  /** The Rig card's own commands: the same operations the agent calls, so a rig made here and one made by the agent are one thing. */
  const rigPose = (id: string, axis: 0 | 1 | 2, degrees: number) => {
    const now = docRef.current.rig?.pose?.[id] ?? [0, 0, 0];
    const next = [...now] as [number, number, number];
    next[axis] = degrees;
    void runOp((d) => rigOps.rigPose(d, { bone: id, x: next[0], y: next[1], z: next[2] }));
  };
  /** A joint dragged in the view: its head moves and its branch follows. Positions are scene mm. */
  const moveBone = useCallback((id: string, head: [number, number, number]) => {
    const d = docRef.current;
    if (d.rig) setDocRaw(settle({ ...d, rig: moveBoneHead(d.rig, id, head, true) }));
  }, [setDocRaw]);

  const railProps: RailProps = {
    rig: doc.rig,
    boneId,
    onBone: setBoneId,
    onRigAdd: () => { if (runOp((d) => rigOps.rigAdd(d, {}))) setOpenMenu('rig'); },
    onRigBind: () => {
      const r = runOp((d) => rigOps.rigBind(d));
      if (r) notify(`${r.vertices.toLocaleString()} vertices, ${r.bodies} ${r.bodies === 1 ? 'body' : 'bodies'} bound.`);
    },
    onRigPose: rigPose,
    onRigReset: () => void runOp((d) => rigOps.rigPose(d, { reset: true })),
    openId: openMenu,
    setOpenId: setOpenMenu,
    brush,
    onBrush: (patch: Partial<Brush>) => setBrush((b) => ({ ...b, ...patch })),
    onSurface: (args) => void runOp((d) => ops.setSurface(d, args)),
    onHair: (args) => void runOp((d) => ops.setHair(d, args)),
    groomBrush,
    onGroomBrush: (patch) => setGroomBrush((b) => ({ ...b, ...patch })),
    groomOn,
    onGroomOn: setGroomOn,
    look: doc.look,
    onLook: (patch) => void runOp((d) => ops.setLook(d, patch)),
    onFiner: () => {
      const only = selectedBodies.length === 1 ? selectedBodies[0] : null;
      if (only && runOp((d) => ops.smoothShape(d, { id: only.id, subdivide: 1, passes: 0 }))) notify('Surface made finer.');
    },
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    onUndo: doUndo,
    onRedo: doRedo,
    selected: selectedBodies,
    joined: joinedSelected,
    edges: selectedEdges,
    face: selectedFace,
    onEdgeChange: handleEdgeChange,
    onClearEdges: () => setSelectedEdges([]),
    onSelectEdges: setSelectedEdges,
    onExtrudeFace: handleExtrudeFace,
    onClearFace: () => setSelectedFace(null),
    onMove: (dx, dy, dz) => moveSelection(dx, dy, dz),
    onResize: handleResize,
    onUpdateBody: handleUpdateBody,
    group: selectedGroup ? { id: selectedGroup.id, name: selectedGroup.name } : undefined,
    object: selectedGroup?.libraryId
            ? { state: selectedGroup.place ? 'linked' : 'editing', item: library.find((i) => i.id === selectedGroup.libraryId)?.name ?? 'object' }
            : undefined,
    canSave: !selectedGroup?.libraryId &&
          (selectedGroup ? !selectedGroup.joined : selectedBodies.length === 1 && !selectedBodies[0].groupId && !selectedBodies[0].repeatOf && !selectedBodies[0].instanceOf && !selectedBodies[0].frame),
    onSaveToLibrary: handleSaveToLibrary,
    onEditObject: handleEditObject,
    onSeparateObject: handleSeparateObject,
    onRenameGroup: (group, name) => void runOp((d) => ops.renameGroup(d, { group, name })),
    sidebar: sidebarProps,
    selectedCount: selectedBodyIds.length,
    bodyCount: displayBodies.length,
    isolated: !!isolatedIds,
    moveOn: moveOn && selectedBodyIds.length > 0,
    addOnTop: selectedFace?.kind === 'top' && selectedBodyIds.length === 1,
    onAddShape: addShape,
    library: libraryEntries,
    onPlaceItem: handlePlaceItem,
    onShareItem: handleShareItem,
    onRemoveItem: handleRemoveItem,
    onToggleMove: () => setMoveOn((v) => !v),
    onIsolate: toggleIsolate,
    grouped: !!selectedGroupId,
    entered: !!enteredGroup,
    onEnterGroup: () => (enteredGroup ? exitGroup() : selectedGroup ? enterGroup(selectedGroup.id) : notify('Select a group to edit inside it.')),
    onOpenLibrary: () => { setPaneOpen(true); setPaneTab('library'); },
    hiddenCount: hiddenCount,
    onHide: hideSelected,
    onShowHidden: showHidden,
    onGroup: () => {
          if (joinedSelected) notify('This is a joined shape: it already moves as one.');
          else if (selectedGroupId) handleUngroup(selectedGroupId);
          else handleGroupSelected();
        },
    onJoin: handleMergeSelected,
    onSubtract: handleSubtractSelected,
    repeatOn: !!repeat,
    drawOn: !!draw,
    onDraw: handleToggleDraw,
    repeated: selectedBodyIds.some((id) => repeats.some((l) => l.bodyId === id)),
    onBreakRepeat: handleBreakRepeat,
    onPattern: handleOpenRepeat,
    onDelete: () => handleDeleteSelected(),
  };

  // ---- The model as a design: checks, saved tests, versions, comments, drawings (autora/useDesk.ts) -----------------------
  const desk = useDesk(doc, hostRef.current.getDoc, hostRef.current.setDoc, notify);
  const dropComment = () => { setCommentDraft(null); setCommentText(''); };
  const leaveComment = () => {
    if (!commentDraft || !commentText.trim()) return;
    desk.leave(commentText, commentDraft.at, commentDraft.bodyId ?? undefined);
    dropComment();
  };

  // ---- Autora's piece: the menu the window draws (autora/piece.ts) --------------------------------------------------------
  const losses = useMemo(() => circuitHeat({ circuit: doc.circuit, joints: doc.joints }), [doc.circuit, doc.joints]);
  const see = useScan(doc, losses, trying);
  useSyncExternalStore(graphics.subscribe, graphics.get);
  const pieceModel = describePiece({
    ...railProps,
    way,
    wayChosen: doc.way ?? null,
    onWay: (next) => { hostRef.current.setDoc({ ...hostRef.current.getDoc(), way: next ?? undefined }); },
    onClay: (kind) => { const made = runOp((d, ids) => addClay(d, ids, kind)); if (made) selectOnly(made.id); },
    onToClay: (id) => { if (runOp((d, ids) => toClay(d, ids, id))) notify('It can be sculpted now. Undo brings its sizes back.'); },
    ready,
    onReady: setReady,
    onAddReady: () => { const made = runOp((d, ids) => addReady(d, ids, ready)); if (made) pickParts(made.ids, false); },
    bodies,
    groups,
    selectedBodyIds,
    enteredName: enteredGroup ? groups.find((g) => g.id === enteredGroup)?.name ?? null : null,
    isolatedNames,
    xray,
    onXray: () => { if (!xray) see.onScan({ kind: null }); setXray((v) => !v); },
    see,
    circuitHeat: losses,
    section,
    onSection: setSection,
    commentMode,
    onCommentMode: (on) => { setCommentMode(on); if (on) notify('Press the spot on the model the comment is about.'); },
    desk,
    onView: (face) => viewerApi.current?.view(face),
    onPickParts: pickParts,
    onRename: handlePaneRename,
    onPartSave: handlePaneSave,
    onEnterGroupId: (id) => (enteredGroup === id ? exitGroup() : enterGroup(id)),
    onClone: handleCloneBody,
    onRender: () => {
      if (rendering.current) return notify('It is still rendering the last picture.');
      if (!bodies.some((b) => b.visible)) return notify('Nothing visible to render.');
      rendering.current = true;
      let told = 0;
      const name = `autora-3d-${new Date().toISOString().slice(0, 10)}.png`;
      notify('Rendering a picture from here. You can go on working.');
      renderPicture(docRef.current, { width: 1920, height: 1440, from: viewerApi.current?.eye() }, (done) => {
        if (done < told + 0.25) return;
        told = done;
        notify(`Rendering: ${Math.round(done * 100)}%`);
      })
        .then((png) => { download(png, name, 'image/png'); notify(`The picture is ready: ${name}.`); }, () => notify('The picture could not be made.'))
        .finally(() => { rendering.current = false; });
    },
    onExport: (as) => {
      if (as === 'svg' || as === 'dxf') {
        const made = exportCuts(doc, as, desk.stock);
        if (!made) notify('Nothing here is flat enough to cut from that sheet.');
        else if (made.tooBig.length) notify(`Too big for the sheet, and left out: ${made.tooBig.join(', ')}.`);
        return;
      }
      const ok = as === 'stl' ? exportSTL(bodies) : as === '3mf' ? export3MF(doc) : as === 'obj' ? exportOBJ(bodies) : as === 'glb' ? exportGLB(bodies, { groups, rig: doc.rig }) : as === 'csv' ? exportCutList(doc) : (exportJSON(bodies), true);
      if (ok === false) notify('Nothing visible to export.');
    },
    onSendToGame: sidebarProps.onSendToGame,
    onClearAll: handleClearWorkspace,
    onStarter: handleLoadDemo,
    onCornerRadius: handleApplyCornerRadius,
    onEditEdge: sidebarProps.onEditEdge,
    onRemoveEdge: sidebarProps.onRemoveEdge,
    phone,
    pickSeveral,
    onPickSeveral: setPickSeveral,
    sculptOn: openMenu === 'sculpt',
    onSculptOn: (on) => setOpenMenu(on ? 'sculpt' : null),
    bonesShown: openMenu === 'rig',
    onBonesShown: (on) => setOpenMenu(on ? 'rig' : null),
    onGroomOn: (on) => { setGroomOn(on); setOpenMenu(on ? 'hair' : null); },
    rig: doc.rig,
    look: doc.look,
    motion: {
      trying,
      options: tryOptions,
      flying: tryFlying,
      graphs: tryGraphs,
      scenes: designScenes,
      onScene: (scene) => setTryOptions((o) => ({ ...o, scene, run: {}, person: ridden(docRef.current, scene) ? o.person ?? { shape: null, size: 'adult' } : null, again: o.again + 1 })),
      onTry: toggleTry,
      onAgain: tryAgain,
      onOptions: (patch) => setTryOptions((o) => ({ ...o, ...patch, ...(patch.motors !== undefined ? { run: {} } : {}) })),
      runs,
      seated: !tryPlan ? null : seatOf(tryPlan, selectedBodyId) !== null ? 'seat' : deckOf(tryPlan, selectedBodyId) !== null ? 'deck' : 'ground',
      fit: () => (viewerApi.current?.tried() as { person?: { says: string } } | null)?.person?.says ?? null,
      slower: () => (viewerApi.current?.tried() as { slower?: number } | null)?.slower ?? 1,
      onCloser: () => viewerApi.current?.closer(selectedBodyIds),
      balances,
      parting,
      apart: apartOptions,
      onApart: toggleApart,
      onApartOptions: (patch) => setApartOptions((o) => ({ ...o, ...patch })),
      testing,
      strength: strengthOptions,
      found: strengthFound,
      carried: carried.of === doc.joints ? carried.all : [],
      onTest: toggleStrength,
      onStrength: (patch) => setStrengthOptions((o) => ({ ...o, ...patch })),
      joints: doc.joints ?? [],
      jointId,
      onJoint: setJointId,
      onSetJoint: (args) => {
        const made = runOp((d, ids) => physicsOps.setJoint(d, ids, args));
        if (!made) return;
        setJointId(made.joint.id);
        if (made.note) notify(made.note);
      },
      onRemoveJoint: (id) => {
        if (runOp((d) => physicsOps.removeJoint(d, { id }))) setJointId((now) => (now === id ? null : now));
      },
      circuit: doc.circuit ?? [],
      onCircuit: (args) => {
        const r = runOp((d, ids) => setCircuit(d, ids, args));
        if (r?.troubles?.length && !args.remove) notify(r.troubles[0]);
      },
      electric: (id) => (viewerApi.current?.tried() as { circuit?: Record<string, string> } | null)?.circuit?.[id] ?? circuitSays(doc).get(id) ?? null,
      onFill: (args) => void runOp((d, ids) => fillVessel(d, ids, args)),
      onPhysical: (args) => void runOp((d) => physicsOps.setPhysics(d, args)),
      enteredId: enteredGroup,
    },
  });
  /** Where the menu opens when asked for without a point (the handle, the menu key): the pick's middle, else the view's. */
  const menuSpot = () => viewerApi.current?.screenOf(selectedBodyIds) ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const showMenu = usePieceBridge(piece, pieceModel, menuSpot);

  return (
    <div className="h-dvh flex flex-col bg-slate-950 text-slate-100 font-sans select-none overflow-hidden">
      {!piece && <TopBar {...railProps} />}

      <div className="flex-1 min-h-0 flex">
        {!piece && !phone && paneOpen && (
          <LeftPane
            tab={paneTab}
            onTab={setPaneTab}
            onClose={() => setPaneOpen(false)}
            bodies={bodies}
            groups={groups}
            selectedBodyIds={selectedBodyIds}
            entered={enteredGroup}
            onPickShapes={pickParts}
            onRename={handlePaneRename}
            onSave={handlePaneSave}
            onEnter={(id) => (enteredGroup === id ? exitGroup() : enterGroup(id))}
            library={libraryEntries}
            onPlaceItem={handlePlaceItem}
            onShareItem={handleShareItem}
            onRemoveItem={handleRemoveItem}
            design={
              doc.design ? (
                <DesignPane
                  doc={doc}
                  onSaveVersion={desk.save}
                  onRestoreVersion={desk.restore}
                />
              ) : undefined
            }
          />
        )}
        {/* Viewport */}
        <main className="relative flex-1 min-w-0 min-h-0 bg-slate-950">
          <div className="absolute inset-0">
                <ModelViewer3D
                  doc={doc}
                  bodies={displayBodies}
                  groups={groups}
                  selectedBodyId={selectedBodyId}
                  selectedBodyIds={selectedBodyIds}
                  onSelectBody={handleSelectBody}
                  onUpdateBody={handleUpdateBody}
                  onTransformBodies={transformBodies}
                  selectedEdges={selectedEdges}
                  onSelectEdges={setSelectedEdges}
                  selectedFace={selectedFace}
                  onSelectFace={setSelectedFace}
                  onEdgeChange={handleEdgeChange}
                  repeat={repeat}
                  onUpdateRepeat={setRepeat}
                  onFinishRepeat={handleFinishRepeat}
                  apiRef={viewerApi}
                  xray={xray}
                  scan={see.scan.kind ? see.scan : null}
                  warm={see.warm}
                  onToggleXray={() => setXray((v) => !v)}
                  section={section}
                  onSection={setSection}
                  commentMode={commentMode}
                  onCommentMode={setCommentMode}
                  onCommentAt={(at, bodyId) => {
                    setCommentDraft({ at, bodyId });
                    setCommentMode(false);
                  }}
                  draw={draw}
                  onUpdateDraw={setDraw}
                  onFinishDraw={handleFinishDraw}
                  onNotify={notify}
                  onDrawForm={handleDrawForm}
                  onDrawDone={handleDrawDone}
                  onDrawCancel={() => setDraw(null)}
                  onDrawUndoCorner={handleDrawUndoCorner}
                  onDrawCut={(cut) => setDraw((d) => (d ? { ...d, cut } : d))}
                  onRepeatCancel={() => setRepeat(null)}
                  onDragStateChange={history.hold}
                  onHint={setHint}
                  moveOn={moveOn}
                  onFaceValue={handleFaceValue}
                  onToggleMove={() => setMoveOn((v) => !v)}
                  sculpt={sculpting}
                  onSculpt={(id, positions) => void runOp((d) => ops.applySculpt(d, { id, positions }))}
                  look={doc.look}
                  rig={doc.rig}
                  rigShown={openMenu === 'rig'}
                  boneId={boneId}
                  onBone={setBoneId}
                  onMoveBone={moveBone}
                  groom={grooming}
                  onGroom={(id, stroke, mirror) => void runOp((d) => ops.groomHair(d, { id, stroke, mirror }))}
                  piece={piece}
                  onMenu={showMenu}
                  pickSeveral={piece && pickSeveral}
                  joints={doc.joints}
                  circuit={doc.circuit}
                  jointId={jointId}
                  tryout={tryout}
                  onTryEnd={(why) => {
                    setTrying(false);
                    setTesting(false);
                    setParting(false);
                    setStrengthFound(null);
                    if (why) notify(why);
                  }}
                  strength={strength}
                  apart={apart}
                  onStrength={(patch) => setStrengthOptions((o) => ({ ...o, ...patch }))}
                  onStrengthFound={setStrengthFound}
                  onCarried={(all) => setCarried({ of: docRef.current.joints, all })}
                  onPickParts={pickParts}
                />

                {/* A piece arrives with nothing on it: no "start here" text (Autora's S-P4); its menu's Add starts it. */}
                {!piece && displayBodies.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="pointer-events-auto max-w-xs text-center flex flex-col items-center gap-4 p-6">
                      <div className="w-12 h-12 rounded-2xl bg-white/6 border border-white/10 flex items-center justify-center text-slate-300">
                        <Box size={22} strokeWidth={1.5} />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-white">Start your first part</h2>
                        <p className="mt-1 text-sm text-slate-400">Add a shape, then group, join or subtract.</p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => addShape('box')}
                          className="px-4 h-9 rounded-full bg-accent-500 hover:bg-accent-400 text-white text-sm font-medium flex items-center gap-2 transition-colors"
                        >
                          <Box size={15} /> Add a box
                        </button>
                        <button
                          type="button"
                          onClick={handleLoadDemo}
                          className="px-4 h-9 rounded-full bg-white/8 hover:bg-white/12 text-slate-200 text-sm font-medium flex items-center gap-2 transition-colors"
                        >
                          <Sparkles size={15} /> Starter block
                        </button>
                      </div>
                    </div>
                  </div>
                )}
          </div>

          {/* Leaving a comment: the note for the point just picked. */}
          {commentDraft && (
            <div className="absolute z-30 left-1/2 -translate-x-1/2 bottom-24 w-[min(24rem,calc(100%-1.5rem))] rounded-2xl bg-slate-900/95 border border-white/12 backdrop-blur shadow-xl p-2.5 flex flex-col gap-2">
              <p className="text-[11px] text-slate-400">
                Comment at [{commentDraft.at.map((n) => Math.round(n)).join(', ')}] mm
              </p>
              <textarea
                autoFocus
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape') dropComment();
                  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); leaveComment(); }
                }}
                placeholder="What should change here?"
                aria-label="Comment text"
                rows={2}
                className="w-full rounded-xl bg-white/6 border border-white/8 px-2.5 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-accent-400 resize-none"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={dropComment}
                  className="h-7 px-3 rounded-full bg-white/6 hover:bg-white/12 text-[11px] text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!commentText.trim()}
                  onClick={leaveComment}
                  className="h-7 px-3 rounded-full bg-accent-500 hover:bg-accent-400 disabled:opacity-40 text-[11px] font-medium text-white"
                >
                  Leave comment
                </button>
              </div>
            </div>
          )}

          {/* Bottom-center stack: isolation state and toasts */}
          <div className="absolute z-30 left-1/2 -translate-x-1/2 bottom-3 w-[calc(100%-1.5rem)] max-w-xl flex flex-col items-center gap-2 pointer-events-none [&>*]:pointer-events-auto">
            <AnimatePresence>
              {!piece && enteredGroup && (
                <motion.div
                  key="entered"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="flex items-center gap-2.5 pl-3 pr-1.5 py-1.5 rounded-xl bg-accent-500/20 border border-accent-400/40 backdrop-blur text-[13px] text-accent-100 shadow-xl max-w-full"
                >
                  <Boxes size={14} className="shrink-0" />
                  <span className="truncate">
                    Editing inside: <strong className="font-semibold text-white">{groups.find((g) => g.id === enteredGroup)?.name}</strong>
                  </span>
                  <button type="button" onClick={exitGroup} className="h-7 px-2.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white shrink-0">
                    Exit group
                  </button>
                </motion.div>
              )}
              {!piece && isolatedIds && (
                <motion.div
                  key="isolated"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="flex items-center gap-2.5 pl-3 pr-1.5 py-1.5 rounded-xl bg-accent-500/20 border border-accent-400/40 backdrop-blur text-[13px] text-accent-100 shadow-xl max-w-full"
                >
                  <Focus size={14} className="shrink-0" />
                  <span className="truncate">
                    Isolated: <strong className="font-semibold text-white">{isolatedNames}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => isolate(null)}
                    className="h-7 px-2.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white shrink-0"
                  >
                    Show all
                  </button>
                </motion.div>
              )}
              {!piece && hiddenCount > 0 && (
                <motion.div
                  key="hidden"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="flex items-center gap-2.5 pl-3 pr-1.5 py-1.5 rounded-full bg-slate-800/95 border border-white/12 backdrop-blur text-[13px] text-slate-200 shadow-xl max-w-full"
                >
                  <EyeOff size={14} className="shrink-0 text-slate-400" />
                  <span className="truncate">
                    {hiddenCount} hidden
                  </span>
                  <button type="button" onClick={showHidden} className="h-7 px-3 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white shrink-0">
                    Show
                  </button>
                </motion.div>
              )}
              {toast && (
                <motion.div
                  key={toast}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  role="status"
                  className="px-3.5 py-2 rounded-xl bg-slate-950/95 backdrop-blur border border-white/10 shadow-xl text-[13px] text-slate-100 flex items-center gap-2 max-w-full"
                >
                  <Info size={14} className="text-accent-400 shrink-0" />
                  <span className="min-w-0 text-balance">{toast}</span>
                </motion.div>
              )}
            </AnimatePresence>
            {!piece && hint && (
              <p className="text-xs text-slate-500 text-center leading-snug px-3">{hint}</p>
            )}
          </div>
        </main>

      </div>

      {!piece && <Rail {...railProps} />}
    </div>
  );
}
