import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { GRID, holdsWords, PANEL_MAX_W, PANEL_MIN_W, snap, type Canvas, type Panel, type Surface } from "../../lib/panacea/canvas";
import { SIDES, freePlace, maximise as maximiseWindow, placeWindow, raise as raiseWindow, sideLink, tidy as tidyBoxes } from "../../lib/panacea/windows";

/** The Pages window's work id: the one document surface, which opens as the largest surface there is rather than as a card. */
const DOC_WORK = "engine:pages";
import { KINDS } from "../../lib/panacea/kinds";
import type { Recipe } from "../../lib/panacea/library";
import { IconCode, IconCube, IconEye, IconEyeOff, IconFile, IconFolder, IconSave, IconGame, IconGlobe, IconImage, IconMusic, IconNotebook, IconOrg, IconPlus, IconSlides, IconSparkle, IconTable, IconVideo, IconX, IconMaximize, IconMinimize, IconMoreH, IconTidy, IconGrid, IconRotateCcw, IconCopy, IconMinus } from "../Icons";
import { PANEL_WHO, PanelCard, type PanelActions } from "./PanelCard";
import { SHEET_MOVED } from "./chatLayout";
import { SurfaceView } from "./Surfaces";
import { BOARD_PIECE, FLOWCHART_PIECE, Summon, blankPiece } from "./Summon";
import { BoardMenu, type BoardMenuItem } from "./BoardMenu";
import { usePanacea } from "./context";
import { SurfaceMenu } from "./SurfaceMenu";
import type { Edit, Editor } from "./useCanvas";
import { fitWorkView, revealWorkView, type WorkBox } from "../../lib/workspaceViewport";
import type { HostedWork } from "../../lib/workspaceScene";
import { pieceMode, WORKSPACE_MODES, type PieceKey, type WorkspaceMode } from "../../lib/workspace";
import { usePhone } from "../../lib/stage";
import { sure } from "../../lib/sure";
import { onPieceAction, pieceStatusOf, setPieceStatus, useUnsavedModes } from "../../lib/pieceBus";
import { DOCK_ICONS, DockButton, DockPieces, type DockPiece } from "./DockPieces";
import { PieceHandle, SurfaceHandle } from "./PieceHandle";
import { useHoldToSelect } from "../../lib/touchSelect";
import { jumpTo, zoomAt } from "../../lib/panacea/workspace-camera";
import { engineSends, surfaceSends, takersOf, type SentFile } from "../../lib/panacea/flows";
import { NEW_GROUPS, type NewEntry } from "../../lib/panacea/newWork";
import { addJoin, canJoin, joinKeyOf, joinOffer, joinRefusal, newPartId, PART_RANGE, partName, removeJoin, type Part } from "../../lib/panacea/joins";
import { closeAsking } from "../../lib/panacea/closeWork";
import { accepts, isSurfaceKind, type PieceKind } from "../../lib/panacea/accepts";
import { addLiveCard } from "../../lib/panacea/board";
import { arrivalNews, linkNews } from "../../lib/panacea/announce";
import { shortcut } from "../../lib/panacea/keys";
import { workViewport } from "../../lib/frameCoordinates";
import { EngineFrame, setFullscreen, useFullscreen } from "../../lib/fullscreen";

/* How far the free part of the board starts from its left edge. On a desktop the conversation is on the left and the
   work rail stands on the canvas beside it, so what is framed is framed to the right of the rail, not under it. */
/** Below this zoom, text on the board cannot be read: Autora's own framing does not go under it for the piece being worked on. */
const READABLE = 0.6;
const insetOf = (el: Element, room: { left: number }) => Math.max(0, room.left - el.getBoundingClientRect().left);
function shifted<T extends { x: number; zoom: number }>(next: T | null, inset: number): T | null {
  return next && inset ? { ...next, x: next.x - inset / next.zoom } : next;
}

interface View { x: number; y: number; zoom: number }

/** The smallest a phone shows the work at. Below it a fingertip cannot hit a control (a surface fitted whole into a
    phone's width came out at 0.37, its buttons 10px), so a piece too big to fit is framed from its top-left corner at this
    size and the person pans to the rest, as with any page. */
const PHONE_FLOOR = 0.85;
function legible<T extends { x: number; y: number; zoom: number }>(next: T | null, box: { x: number; y: number } | undefined, pad: number): T | null {
  return next && box && next.zoom < PHONE_FLOOR ? { ...next, x: box.x - pad / PHONE_FLOOR, y: box.y - pad / PHONE_FLOOR, zoom: PHONE_FLOOR } : next;
}

/** One window's frame (see EngineFrame): a value that changes only with the window's own state, so panning the board
    does not re-render every editor on it. */
function EngineFrameScope({ id, full, onFull, children }: { id: string; full: boolean; onFull: (id: string, next: boolean) => void; children: ReactNode }) {
  const value = useMemo(() => ({ full, setFull: (next: boolean) => onFull(id, next) }), [id, full, onFull]);
  return <EngineFrame.Provider value={value}>{children}</EngineFrame.Provider>;
}

/** What the window and the agent's hand can ask of the board. */
export interface BoardHandle {
  /** Bring a canvas point into view if it is not, and say where it is on screen. */
  reveal: (x: number, y: number) => Promise<{ x: number; y: number }>;
  /** The board's element: where the grid is, for a double-click. */
  grid: () => HTMLElement | null;
  /** The screen point of a canvas point. */
  toScreen: (x: number, y: number) => { x: number; y: number };
  zoom: () => number;
  /** Open the picker at the middle of what is on screen. */
  summonHere: () => void;
  /** What is on screen, in canvas pixels, less the strip along the bottom. */
  viewRect: () => { x: number; y: number; w: number; h: number };
  /** Show all work without changing any surface or pinned panel's world position. */
  fit: () => void;
  focus: () => void;
  jump: (id: string | null, automatic?: boolean) => void;
  /** Glide to show a box of the canvas whole (a project phase's region); `automatic` gives way to a person holding the view. */
  frame: (box: { x: number; y: number; w: number; h: number }, automatic?: boolean) => void;
  zoomOut: () => void;
}

/** The blank files the board's menu can open a window on (server/newfile.ts). */
export type NewFileKind = "docx" | "xlsx" | "pptx" | "pdf";

const MIN_ZOOM = 0.3;
/** Zoomed out at least this far, a piece's words can no longer be read, so every piece shows its name faintly (S-W2, PC-2). */
const FAR_ZOOM = 0.55;
/** How long a dragged window is held over another before letting go would join them (a pass over one does not). */
const JOIN_DWELL_MS = 350;
/** The apps whose pieces have no title bar yet (docs/PANACEA-SPEC.md, section 3): Documents first, then PDF, Sheets and Slides
    (answers 9 and 10), then Music (MD-2, its menu agreed 2026-12-12), Video (MD-4: its preview and timeline one piece,
    2026-12-13), Apps and Web (MD-3: their bars, tabs and Use / Select / Region row in their menus), 3D (MD-6: its rail, cards,
    parts pane and view cube in its menu, 2026-12-15), Games (its tool bar and window bar in its menu, 2026-12-18), Images (MD-7:
    the editor's rail and All tools in its menu, 2026-12-18), Phone (its bar and row of keys in its menu, 2026-12-18), the rest
    one at a time. */
const WINDOWLESS = new Set<string>(["pages", "pdf", "sheets", "slides", "studio", "video", "app", "browser", "cad", "game", "photo", "phone"]);
/** The same on a phone (DO-7, PD-7, S-D3, S-F1): Documents, PDF, Sheets, Slides, Music, Video, Apps, Web, 3D, Games, Images and Phone have no
    window bar there either; their handle shows when the piece is tapped and their menu opens with a press and hold. */
const PHONE_WINDOWLESS = new Set<string>(["pages", "pdf", "sheets", "slides", "studio", "video", "app", "browser", "cad", "game", "photo", "phone"]);
/** The room a piece's handle takes above its top edge on a desktop (its 30px pill and the 8px under it, styles.css .pw-handle). */
const HANDLE_ROOM = 38;
const MAX_ZOOM = 2;

/**
 * The canvas: a dotted grid as far as the person cares to go. Drag the grid (or scroll) to pan, Ctrl+scroll or pinch to zoom,
 * right-click for the canvas menu or press / to summon a panel, Shift+drag to pick several, drop a file or paste a table to add a surface.
 * Panels move by their title bars and widen by their right edge, and land on the grid.
 */
export function Board({ canvas, fresh, edit, quiet, loaded = true, hold, recipes, actions, selected, setSelected, onPick, onFocus, onFiles, onLink, onJoined, onPaste, onRemoveSurface, onDuplicateSurface, onSurfaceSize, onMoved, handle, children,
  hosted = [], ready = true, scene, followTarget, onJumpWork, onCloseWork, navigationHost, onNewFile, onNewWork, onOpenFile, onSaveCanvas, onLoadCanvas, onEndJoin, following = false, followWaiting = false, lit, onFollow, hintFirstPiece = false, onHinted, history, putAway = [] }: {
  canvas: Canvas;
  fresh: ReadonlySet<string>;
  edit: Editor;
  /** A change that is not a step to undo (a window raised, the room measured, a window's first place). */
  quiet?: (fn: Edit) => void;
  /** The canvas has been read: a window's first place is not written over the one it kept. */
  loaded?: boolean;
  hold: (on: boolean) => void;
  recipes: Recipe[];
  actions: Omit<PanelActions, "grab" | "widen">;
  selected: ReadonlySet<string>;
  setSelected: (ids: Set<string>) => void;
  onPick: (r: Recipe, at: { x: number; y: number }) => void;
  onFocus: (surface: string) => void;
  onFiles: (files: File[], at: { x: number; y: number }) => void;
  /** The person connected a piece of work (a surface's id, or an app window's) to an app: send the first to the second. */
  onLink?: (from: string, to: WorkspaceMode) => void;
  /** The person joined one window into another by dragging it there (joins.ts): told so it can be said. */
  onJoined?: (from: string, to: string) => void;
  onPaste: (text: string, at: { x: number; y: number }) => void;
  onRemoveSurface: (s: Surface) => void;
  /** Duplicate in a native piece's menu: a copy beside it (S-W6). */
  onDuplicateSurface?: (s: Surface) => void;
  onSurfaceSize: (s: Surface, px: { w: number; h: number }) => void;
  onMoved: (panel: Panel, box: { x: number; y: number; w: number }) => void;
  handle: MutableRefObject<BoardHandle | null>;
  children?: ReactNode;
  hosted?: readonly HostedWork[];
  ready?: boolean;
  scene?: MutableRefObject<BoardHandle | null>;
  followTarget?: WorkspaceMode | null;
  onJumpWork?: (mode: WorkspaceMode) => void;
  /** Close a piece, by its key (its mode, or `pages~2` for a second document). */
  onCloseWork?: (key: PieceKey) => void;
  navigationHost?: HTMLElement | null;
  /** The board's right-click menu: a blank file of this kind, opened in its window. */
  onNewFile?: (kind: NewFileKind) => void;
  /** New's other kinds (lib/panacea/newWork.ts): an app opened on blank work, or a sentence to Autora started. */
  onNewWork?: (entry: NewEntry) => void;
  /** And a saved file, picked from Artifacts, opened in its window. */
  onOpenFile?: () => void;
  /** Save canvas and Load canvas…, in the canvas menu rather than on the screen (S-C3c). */
  onSaveCanvas?: () => void;
  onLoadCanvas?: () => void;
  /** A join's line, Make a copy or Unlink (S-L8): the receiver's joined content becomes its own, or is taken out (server). */
  onEndJoin?: (from: string, to: string, how: "copy" | "unlink", partId?: string) => void;
  /** Follow, in the dock beside Zoom out and Show all (S-C1, S-C1a). Given when the dock is where it lives. */
  following?: boolean;
  /** Follow is on and waiting while the person works: its button pulses. */
  followWaiting?: boolean;
  /** Pieces the agent just changed: they glow for a moment where the change landed (S-G7). */
  lit?: ReadonlySet<string>;
  onFollow?: () => void;
  /** This person has never been shown where a piece's tools are: the next piece that lands says so once (S-A6). */
  hintFirstPiece?: boolean;
  onHinted?: () => void;
  /** Each native piece's own Undo and Redo, by piece id, each naming its step (its menu; no canvas-wide undo, decision 3), and
      the pieces taken off in this sitting, each with what brings it back. */
  history?: { steps: Readonly<Record<string, { undo: string | null; redo: string | null }>>; onUndo: (id: string) => void; onRedo: (id: string) => void; removed: { label: string; act: () => void }[] };
  /** Panels put away, each with what brings it back: the board menu's Put away group, only while there are any. */
  putAway?: { label: string; act: () => void }[];
}) {
  const phone = usePhone();
  /** The pieces converted to the spec so far: no title bar, a handle, everything else in the right-click menu. One app at a
      time (docs/PANACEA-SPEC.md, section 13), on a phone as well as a desktop. */
  const isWindowless = (mode: string) => (phone ? PHONE_WINDOWLESS : WINDOWLESS).has(mode);
  /** The outline of a bounded piece moves it too (PANACEA-SPEC S-W4): four thin bands just outside its edges. A board or a
   *  flowchart has no bounds, so it has none; on a phone the card's bar moves it. */
  const pieceEdges = (grab: (e: ReactPointerEvent<HTMLElement>) => void) => (["n", "e", "s", "w"] as const).map((side) =>
    <i key={side} className={`pa-edge is-${side}`} role="presentation" title="Drag to move" onPointerDown={grab} />);
  /** On a phone the work area is measured above the conversation already, and every pixel of it counts: fit tight. */
  const fitOpts = useMemo(() => (phone ? { padding: 8, foot: 0 } : {}), [phone]);
  const root = useRef<HTMLDivElement>(null);
  /* While a window or a piece is being moved or resized, the editors' frames let the pointer pass (styles.css,
     .pa-board.is-gesturing iframe): a drag that crossed into one of them was taken by it, and the grip let go of nothing. */
  const holdBoard = useCallback((on: boolean) => {
    root.current?.classList.toggle("is-gesturing", on);
    hold(on);
  }, [hold]);
  /* A window full screen on a phone has the screen: the jump dock steps aside for it (its own bar has the way back), so it
     takes the phone's whole width instead of the room left of the dock. */
  const [windowFull] = useFullscreen();
  const [view, setViewState] = useState<View>({ x: -80, y: -60, zoom: 1 });
  const viewRef = useRef(view);
  const [glide, setGlide] = useState(false);
  const glideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Move the view; `smooth` for a move the person did not make themselves, so it glides instead of jumping. */
  const setView = useCallback((v: View, smooth = false) => {
    viewRef.current = v;
    setViewState(v);
    if (glideTimer.current) clearTimeout(glideTimer.current);
    glideTimer.current = null;
    setGlide(smooth);
    if (smooth) glideTimer.current = setTimeout(() => { glideTimer.current = null; setGlide(false); }, 450);
  }, []);
  /* The board's left edge moves when the conversation beside it opens, retracts or is resized, or the app rail folds.
     The work keeps its place on the screen: the view moves by as much, so retracting the conversation does not throw
     everything on the board a panel's width to the left and under the work rail. */
  const lastLeft = useRef<number | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const left = el.getBoundingClientRect().left;
      const was = lastLeft.current;
      lastLeft.current = left;
      if (was === null || Math.abs(left - was) < 1) return;
      const v = viewRef.current;
      setView({ ...v, x: v.x - (was - left) / v.zoom });
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [setView]);
  /* Every finger on the canvas, by pointer id. Two are a pinch (see the effect below); one is the pan. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const [drag, setDrag] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null);
  const [widen, setWiden] = useState<{ id: string; w: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [summon, setSummon] = useState<{ sx: number; sy: number; at: { x: number; y: number } } | null>(null);
  /** A native piece's right-click menu (SurfaceMenu.tsx): which piece, and where on the board. */
  const [pieceMenu, setPieceMenu] = useState<{ id: string; x: number; y: number; at?: { x: number; y: number } } | null>(null);
  const closePieceMenu = useCallback(() => setPieceMenu(null), []);
  /** A panel's own menu (CV-17): why it is here, Not this, Pin, who writes its words, Put away. */
  const [panelMenu, setPanelMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  /** The pieces with work not saved, for the dock's dots. */
  const unsavedModes = useUnsavedModes();
  /** The piece whose handle's name is a field, after Rename in its menu. */
  const [renamingSurface, setRenamingSurface] = useState<string | null>(null);
  /* The one hint there is (docs/PANACEA-SPEC.md, S-A6): the first time a piece ever lands for this person, "Right-click for
     tools" by it for a few seconds, and never again. Not while they are typing or dragging. On a phone it reads "Press and hold
     for tools", and only once a finger has been held on the board or a piece (CV-19). */
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);
  const knownPieces = useRef<Set<string> | null>(null);
  const pieceIds = [...canvas.surfaces.map((x) => x.id), ...hosted.filter((w) => isWindowless(w.mode)).map((w) => w.id)].join("|");
  /** A finger has been held on the board or a piece at least once, on this device (S-A6: the phone's hint waits for it). */
  const heldOnce = useRef<boolean>((() => { try { return localStorage.getItem("autora.heldOnce") === "1"; } catch { return false; } })());
  const markHeld = (e: { pointerType: string }) => {
    if (e.pointerType !== "touch" || heldOnce.current) return;
    heldOnce.current = true;
    try { localStorage.setItem("autora.heldOnce", "1"); } catch { /* this session only */ }
  };
  const hintedRef = useRef(onHinted);
  hintedRef.current = onHinted;
  /* What the canvas says aloud (S-Y2): a piece arriving, a join made or taken away, work going between apps. One polite live
     region; the sentence is cleared after a while, so the same news can be said again later. Nothing on a first load. */
  const [said, setSaid] = useState("");
  const say = useCallback((text: string) => { if (text) setSaid(text); }, []);
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(""), 6000); return () => clearTimeout(t); }, [said]);
  const allPieces = [...canvas.surfaces.map((x) => `${x.id}\u0000${x.title}`), ...hosted.map((w) => `${w.id}\u0000${w.title}`)];
  const allKey = allPieces.join("|");
  const heardPieces = useRef<string[] | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const ids = allKey ? allKey.split("|").map((x) => x.split("\u0000")[0]!) : [];
    const names = new Map(allKey ? allKey.split("|").map((x) => x.split("\u0000") as [string, string]) : []);
    if (heardPieces.current) say(arrivalNews(heardPieces.current, ids, (id) => names.get(id) ?? ""));
    heardPieces.current = ids;
  }, [allKey, loaded, say]);
  const linksKey = JSON.stringify([canvas.joins ?? [], canvas.flows ?? []]);
  const heardLinks = useRef<{ joins: Canvas["joins"]; flows: Canvas["flows"] } | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const now = { joins: canvas.joins ?? [], flows: canvas.flows ?? [] };
    if (heardLinks.current) say(linkNews(heardLinks.current, now));
    heardLinks.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is the joins and flows
  }, [linksKey, loaded, say]);
  useEffect(() => {
    if (!loaded) return;
    const ids = pieceIds ? pieceIds.split("|") : [];
    if (knownPieces.current === null) { knownPieces.current = new Set(ids); return; }
    const fresh = ids.filter((id) => !knownPieces.current!.has(id));
    knownPieces.current = new Set(ids);
    if (!fresh.length || !hintFirstPiece || (phone && !heldOnce.current)) return;
    const id = fresh.at(-1)!;
    // Once it is drawn and the camera has settled on it.
    const t = setTimeout(() => {
      const host = root.current;
      const el = host?.querySelector(`[data-surface="${CSS.escape(id)}"], [data-work="${CSS.escape(id)}"]`);
      if (!host || !el || host.classList.contains("is-gesturing")) return;
      if ((document.activeElement as HTMLElement | null)?.closest("input, textarea, [contenteditable='true']")) return;
      const r = host.getBoundingClientRect(), b = el.getBoundingClientRect();
      setHint({ x: Math.max(8, Math.min(b.left - r.left + 12, r.width - 200)), y: Math.max(8, Math.min(b.top - r.top + 12, r.height - 40)) });
      hintedRef.current?.();
    }, 900);
    return () => clearTimeout(t);
  }, [pieceIds, loaded, hintFirstPiece, phone]);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 4200);
    const away = () => setHint(null);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", away, true);
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", away, true); };
  }, [hint]);
  /** The right-click menu on the empty board, where it was asked for (on the screen and in the world). */
  /** The board's menu, where it was asked for on the board (sx, sy) and where it is drawn (x, y): a right-click opens it
   *  at the pointer, a finger at the "⋯" on what is selected, clear of it (lib/touchSelect.ts). */
  const [boardMenu, setBoardMenu] = useState<{ sx: number; sy: number; x: number; y: number; at: { x: number; y: number } } | null>(null);
  const closeBoardMenu = useCallback(() => setBoardMenu(null), []);
  const panacea = usePanacea();
  // Ask Autora, at the top of the board's menu: said in the chat, about the board.
  const askBoard = useCallback((text: string) => panacea.ask(`${text}\n\n(Asked from the board's menu.)`,
    { id: "menu:board", title: "Board", tree: { atom: "stack" }, x: 0, y: 0, w: 0, h: 0, state: "live", context: "", why: "", by: "person", at: 0 }), [panacea]);
  const fitted = useRef(false);
  const interacted = useRef(false);
  const canvasRef = useRef(canvas);
  const [engineBoxes, setEngineBoxes] = useState<Record<string, WorkBox>>({});
  const [enginePins, setEnginePins] = useState<ReadonlySet<string>>(new Set());
  const engineBoxesRef = useRef(engineBoxes);
  const hostedRef = useRef(hosted);
  /** The piece that arrived last: what Autora's own framing shows when everything at once would be too small to read. */
  const latest = useRef<string | null>(null);
  /** A window that has just been opened and not yet brought into view (see the effect that does). */
  const arrived = useRef<string | null>(null);
  const pendingJump = useRef<string | null>(null);
  const previousFollow = useRef<WorkspaceMode | null>(null);
  const hostedKey = hosted.map((work) => work.id).join("|");
  useEffect(() => { engineBoxesRef.current = engineBoxes; hostedRef.current = hosted; }, [engineBoxes, hosted]);
  /* Where each app window is comes from the canvas (it is kept with it, and the agent lays it out by `panacea_arrange`).
     The page keeps a working copy so a drag is smooth, and takes the canvas's whenever that changes. A window the canvas
     has no place for yet gets a first one, written quietly (it is not a step to undo). */
  const winsKey = JSON.stringify(canvas.windows ?? []);
  useEffect(() => {
    const saved = canvas.windows ?? [];
    setEngineBoxes((before) => {
      let next = before;
      for (const w of saved) {
        const now = before[w.id];
        if (!now || now.x !== w.x || now.y !== w.y || now.w !== w.w || now.h !== w.h) next = { ...next, [w.id]: { x: w.x, y: w.y, w: w.w, h: w.h } };
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `winsKey` stands for the windows' content
  }, [winsKey]);
  /** The part of the canvas in view, in its own units, once the person has taken the camera; null while Autora frames it. */
  const heldView = () => {
    const el = root.current;
    if (!interacted.current || !el) return null;
    const room = workViewport(el);
    const v = viewRef.current;
    if (room.width <= 0 || room.height <= 0) return null;
    return { x: v.x + insetOf(el, room) / v.zoom, y: v.y, w: room.width / v.zoom, h: room.height / v.zoom };
  };
  useEffect(() => {
    if (!ready) return;
    const saved = canvas.windows ?? [];
    const ids = hostedKey.split("|").filter(Boolean);
    setEngineBoxes((before) => {
      const next = { ...before };
      let count = Object.keys(next).length;
      for (const id of ids) if (!next[id]) {
        const kept = saved.find((w) => w.id === id);
        if (kept) { next[id] = { x: kept.x, y: kept.y, w: kept.w, h: kept.h }; continue; }
        /* On a phone, the size of the screen there is for work (above the conversation, beside the jump buttons), so it
           opens at its real size: fitted any bigger, the board zooms out and every control in it is too small to use. */
        const room = phone && root.current ? workViewport(root.current, { clearDock: true }) : null;
        const width = phone ? Math.max(320, (room?.width ?? 390) - 16) : 1056;
        // Never shorter than an app needs to show itself under its own bars (the app preview's phone screen is tall).
        const height = phone ? Math.max(560, (room?.height ?? 600) - 16) : 740;
        /* New pieces never land on others (S-C5, CV-12): the next free place on the windows' grid, clear of every window
           and every piece on the canvas, not simply the next place by count. */
        const taken = [...Object.values(next), ...canvas.surfaces, ...canvas.panels.filter((p) => p.state !== "dim").map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h || 240 }))];
        next[id] = { ...freePlace(taken, { w: width, h: height }, count, heldView()), w: width, h: height };
        latest.current = id;
        arrived.current = id;
        count += 1;
      }
      return ids.some((id) => !before[id]) ? next : before;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `winsKey` stands for the windows' content
  }, [hostedKey, phone, ready, winsKey]);
  // Once the canvas is read, a window it has no place for gets the one the page gave it, written quietly (not a step to undo).
  useEffect(() => {
    if (!ready || !loaded || !quiet) return;
    const saved = new Set((canvas.windows ?? []).map((w) => w.id));
    const missing = hostedKey.split("|").filter((id) => id && !saved.has(id) && engineBoxes[id]);
    if (!missing.length) return;
    quiet((d) => { const wins = d.windows ?? (d.windows = []); for (const id of missing) if (!wins.some((w) => w.id === id)) placeWindow(wins, id, engineBoxes[id]!); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `winsKey` stands for the windows' content
  }, [hostedKey, ready, loaded, quiet, engineBoxes, winsKey]);
  // The room there is for work, for the agent's "maximise": written when it changes, not as a step.
  const room = useRef<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!quiet || !loaded || !root.current) return;
    const el = root.current;
    const measure = () => {
      const r = workViewport(el, { clearDock: phone });
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 200 || h < 200 || (room.current && Math.abs(room.current.w - w) < 24 && Math.abs(room.current.h - h) < 24)) return;
      room.current = { w, h };
      quiet((d) => { d.room = { w, h }; });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener(SHEET_MOVED, measure);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener(SHEET_MOVED, measure); };
  }, [quiet, loaded, phone]);
  useEffect(() => { canvasRef.current = canvas; }, [canvas]);
  const boxesOf = useCallback((): WorkBox[] => {
    const current = canvasRef.current;
    const surfaces = current.surfaces;
    const panels = current.panels;
    const engines = hostedRef.current.flatMap((work) => engineBoxesRef.current[work.id] ? [engineBoxesRef.current[work.id]] : []);
    return [...surfaces, ...engines,
      ...panels.filter((panel) => panel.state === "live" || panel.pinned).map((panel) => ({
      x: panel.x, y: panel.y, w: panel.w,
      h: root.current?.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
    }))];
  }, []);
  const fit = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const boxes = boxesOf();
    const room = workViewport(el);
    const next = shifted(fitWorkView(boxes, { width: room.width, height: room.height }, fitOpts), insetOf(el, room));
    if (!next) return;
    fitted.current = boxes.length > 0;
    setView(next);
  }, [boxesOf, setView, fitOpts]);
  /* Autora's own framing, used while nobody has taken the camera. Everything is shown while that keeps it readable; once
     it would not, the newest piece is framed with its panels instead, at a size its words can be read. "Show all work"
     is still one press away, and is the person's to ask for. */
  const groupOf = useCallback((id: string): WorkBox[] => {
    const current = canvasRef.current;
    const engine = engineBoxesRef.current[id];
    if (engine) return [engine];
    const surface = current.surfaces.find((item) => item.id === id);
    if (!surface) return [];
    return [surface, ...current.panels.filter((panel) => panel.context === id && (panel.state === "live" || panel.state === "dim" || panel.pinned)).map((panel) => ({
      x: panel.x, y: panel.y, w: panel.w,
      h: root.current?.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
    }))];
  }, []);
  const autoFit = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const boxes = boxesOf();
    const room = workViewport(el);
    const size = { width: room.width, height: room.height };
    const all = fitWorkView(boxes, size, fitOpts);
    if (!all) return;
    let next = all;
    if (boxes.length > 0 && all.zoom < READABLE) {
      const current = canvasRef.current;
      const id = latest.current ?? current.focus ?? current.surfaces.at(-1)?.id ?? hostedRef.current.at(-1)?.id ?? null;
      const group = id ? groupOf(id) : [];
      const framed = group.length ? fitWorkView(group, size, fitOpts) : null;
      // A piece with many panels can itself be too much: then the piece alone, which is what was asked for.
      const alone = framed && framed.zoom < READABLE ? fitWorkView(group.slice(0, 1), size, fitOpts) : framed;
      if (alone) next = alone;
    }
    if (phone && boxes.length > 0) {
      const current = canvasRef.current;
      const id = latest.current ?? current.focus ?? current.surfaces.at(-1)?.id ?? hostedRef.current.at(-1)?.id ?? null;
      next = legible(next, (id ? groupOf(id)[0] : undefined) ?? boxes[0], 8) ?? next;
    }
    fitted.current = boxes.length > 0;
    setView(shifted(next, insetOf(el, room)) ?? next);
  }, [boxesOf, groupOf, setView, fitOpts, phone]);
  const focus = useCallback(() => {
    const el = root.current;
    const current = canvasRef.current;
    const surface = current.surfaces.find((item) => item.id === current.focus);
    if (!el || !surface) return;
    const boxes = boxesOf().filter((box) => box === surface || current.panels.some((panel) => panel.context === surface.id && panel.x === box.x && panel.y === box.y));
    const room = workViewport(el);
    const next = shifted(fitWorkView([surface, ...boxes], { width: room.width, height: room.height }, fitOpts), insetOf(el, room));
    if (next) { interacted.current = true; setView(next); }
  }, [boxesOf, setView, fitOpts]);
  const handsBusy = useCallback(() => {
    const el = root.current;
    const active = document.activeElement;
    if (active?.closest(".scrim,.rail-grid")) return true;
    if (active?.closest(".conversation-flow") && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return !!active.value.trim();
    return !!el && el.contains(active) && (active?.tagName === "IFRAME" || !!active?.closest("input,textarea,[contenteditable='true']"));
  }, []);

  const toWorld = useCallback((cx: number, cy: number) => {
    const r = root.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: v.x + (cx - r.left) / v.zoom, y: v.y + (cy - r.top) / v.zoom };
  }, []);
  const toScreen = useCallback((x: number, y: number) => {
    const r = root.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: r.left + (x - v.x) * v.zoom, y: r.top + (y - v.y) * v.zoom };
  }, []);

  // The first time there is something on the canvas, frame it.
  useEffect(() => {
    if (ready && !fitted.current) autoFit();
  }, [canvas.surfaces, canvas.panels, engineBoxes, ready, autoFit]);
  useEffect(() => {
    if (ready && !interacted.current && !handsBusy() && enginePins.size === 0 && !canvasRef.current.panels.some((panel) => panel.pinned || panel.touched)) autoFit();
  }, [engineBoxes, ready, enginePins.size, autoFit, handsBusy]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    /* A change of room that comes while the agent's hands are on the board is framed for once they are off it, not
       dropped: the conversation grows as the turn is told, and the work it grew over would stay under it. */
    let owed = 0;
    const refit = () => {
      window.clearTimeout(owed);
      if (el.clientWidth <= 40 || el.clientHeight <= 40) return;
      if (!ready) return;
      if (!fitted.current) { autoFit(); return; }
      if (interacted.current || enginePins.size > 0 || canvasRef.current.panels.some((panel) => panel.pinned || panel.touched)) return;
      if (handsBusy()) { owed = window.setTimeout(refit, 600); return; }
      autoFit();
    };
    const observer = new ResizeObserver(refit);
    observer.observe(el);
    // A phone's sheet lies over the board and so never resizes it: it says when the room above it has changed.
    window.addEventListener(SHEET_MOVED, refit);
    return () => { window.clearTimeout(owed); observer.disconnect(); window.removeEventListener(SHEET_MOVED, refit); };
  }, [autoFit, handsBusy, ready, enginePins.size]);

  /* Nothing is left lying on something else. A panel is placed by a guess at its height and a table or a picture grows
     once it is drawn, so a panel can end up under its neighbour. Once they are drawn, any panel the person has not
     placed themselves (not pinned, not moved by hand) that lies on a surface, a window or a panel above it is moved
     down clear of it. Quietly: it is the layout settling, not a step to undo. */
  useEffect(() => {
    const el = root.current;
    if (!quiet || !el || drag || handsBusy()) return;
    const frame = requestAnimationFrame(() => {
      const c = canvasRef.current;
      const heightOf = (p: Panel) => el.querySelector<HTMLElement>(`[data-panel="${CSS.escape(p.id)}"]`)?.offsetHeight || p.h || 0;
      const fixed: WorkBox[] = [...c.surfaces.map((s) => ({ x: s.x, y: s.y, w: s.w, h: s.h })), ...Object.values(engineBoxesRef.current)];
      const moves = new Map<string, number>();
      const live = c.panels.filter((p) => p.state !== "dim").map((p) => ({ p, h: heightOf(p) })).filter((x) => x.h > 0).sort((a, b) => a.p.y - b.p.y);
      for (const { p, h } of live) {
        let y = p.y;
        if (!p.pinned && !p.touched) {
          for (let pass = 0; pass < 8; pass += 1) {
            const on = fixed.find((b) => p.x < b.x + b.w - 4 && p.x + p.w > b.x + 4 && y < b.y + b.h - 4 && y + h > b.y + 4);
            if (!on) break;
            y = snap(on.y + on.h + GRID);
          }
          if (y !== p.y) moves.set(p.id, y);
        }
        fixed.push({ x: p.x, y, w: p.w, h });
      }
      if (moves.size) quiet((d) => { for (const p of d.panels) { const y = moves.get(p.id); if (y !== undefined) p.y = y; } });
    });
    return () => cancelAnimationFrame(frame);
  }, [canvas.panels, canvas.surfaces, engineBoxes, quiet, drag, handsBusy]);

  // A new surface the agent added off screen comes into view.
  const surfaceCount = useRef(canvas.surfaces.length);
  useEffect(() => {
    if (canvas.surfaces.length > surfaceCount.current && root.current && !handsBusy()) {
      const s = canvas.surfaces.at(-1)!;
      latest.current = s.id;
      if (!interacted.current && !canvas.panels.some((panel) => panel.pinned || panel.touched)) { autoFit(); surfaceCount.current = canvas.surfaces.length; return; }
      /* What can be seen of the board is the room clear of the conversation (beside a desktop's window, above a phone's
         sheet), which does not begin at the board's left edge: a surface under the conversation is not in view. */
      const r = workViewport(root.current);
      const v = viewRef.current;
      const inset = insetOf(root.current, r);
      const left = v.x + inset / v.zoom;
      const inView = s.x >= left && s.y >= v.y && s.x + s.w <= left + r.width / v.zoom && s.y + s.h <= v.y + r.height / v.zoom;
      if (!inView && r.width > 40 && r.height > 40 && !canvas.panels.some((panel) => panel.pinned)) setView({ ...v, x: s.x - (inset + 48) / v.zoom, y: s.y - 48 / v.zoom }, true);
    }
    surfaceCount.current = canvas.surfaces.length;
  }, [canvas.surfaces, canvas.panels, setView, autoFit, handsBusy]);

  // A panel placed off screen (the agent's, or one that had nowhere closer to go) comes into view: measured as
  // drawn, so a tall one is not left under the strip along the bottom.
  const seenPanels = useRef(new Set(canvas.panels.map((p) => p.id)));
  useEffect(() => {
    const fresh = canvas.panels.filter((p) => !seenPanels.current.has(p.id)).map((p) => p.id);
    seenPanels.current = new Set(canvas.panels.map((p) => p.id));
    if (!fresh.length || !root.current || drag || handsBusy() || canvas.panels.some((panel) => panel.pinned)) return;
    const reveal = () => {
      const el = root.current;
      if (!el) return;
      if (handsBusy()) return;
      const boxes = canvasRef.current.panels.filter((panel) => fresh.includes(panel.id)).map((panel) => ({
        x: panel.x, y: panel.y, w: panel.w,
        h: el.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
      }));
      const current = viewRef.current;
      /* Into the room that can be seen: clear of the conversation and of the work buttons, not just inside the board
         (a panel brought "into view" under the buttons could not be pressed). The reveal is worked out as if that
         room began at the board's edge, then moved back by how far in it really starts. */
      const room = workViewport(el);
      const inset = insetOf(el, room);
      const seen = { ...current, x: current.x + inset / current.zoom };
      const revealed = revealWorkView(seen, boxes, { width: room.width, height: room.height });
      if (revealed !== seen) setView(shifted(revealed, inset) ?? revealed, true);
    };
    // Heights are untransformed; positions come from the model, never a gliding screen rectangle.
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [canvas.panels, drag, setView, handsBusy]);

  handle.current = {
    fit,
    focus,
    jump: (id, automatic = false) => {
      if (automatic && (interacted.current || handsBusy() || enginePins.size > 0 || canvasRef.current.panels.some((panel) => panel.pinned))) return;
      const el = root.current;
      if (!el) return;
      const current = canvasRef.current;
      const target = id ? engineBoxesRef.current[id] ?? current.surfaces.find((surface) => surface.id === id) : current.surfaces.find((surface) => surface.id === current.focus);
      if (!target) { if (id && !automatic) pendingJump.current = id; return; }
      // Follow leaves the view alone when what it would show is mostly on screen already (the window being worked in).
      if (automatic) {
        const v = viewRef.current;
        const room = workViewport(el);
        const left = v.x + insetOf(el, room) / v.zoom;
        const x0 = Math.max(target.x, left), x1 = Math.min(target.x + target.w, left + room.width / v.zoom);
        const y0 = Math.max(target.y, v.y), y1 = Math.min(target.y + target.h, v.y + room.height / v.zoom);
        const seen = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
        if (target.w * target.h > 0 && seen / (target.w * target.h) >= 0.7) return;
      }
      if (!automatic && phone) {
        interacted.current = true;
        // A phone's manual jump can enlarge the workspace; fit only after that layout has settled.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const currentRoot = root.current;
          if (!currentRoot) return;
          const freshTarget = id ? engineBoxesRef.current[id] ?? canvasRef.current.surfaces.find((surface) => surface.id === id)
            : canvasRef.current.surfaces.find((surface) => surface.id === canvasRef.current.focus);
          if (!freshTarget) return;
          const room = workViewport(currentRoot);
          const next = shifted(legible(fitWorkView([freshTarget], { width: room.width, height: room.height }, fitOpts), freshTarget, 8), insetOf(currentRoot, room));
          if (next) setView(next);
        }));
        return;
      }
      const v = viewRef.current;
      const room = workViewport(el);
      if (room.width <= 0 || room.height <= 0) return;
      const inset = insetOf(el, room);
      // The camera is worked out for the free room as if it began at the board's edge, then moved past the rail.
      const camera = automatic ? jumpTo({ x: target.x, y: target.y, width: target.w, height: target.h },
        { width: room.width, height: room.height }, { x: -(v.x + inset / v.zoom) * v.zoom, y: -v.y * v.zoom, zoom: v.zoom }) : null;
      const next = shifted(camera ? { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, zoom: camera.zoom }
        : (() => {
          /* A jump shows the piece with the controls that are out for it; when that is too much to read, the piece alone. */
          const size = { width: room.width, height: room.height };
          const group = id ? groupOf(id) : [target];
          const whole = group.length > 1 ? fitWorkView(group, size, fitOpts) : null;
          return whole && whole.zoom >= READABLE ? whole : fitWorkView([target], size, fitOpts);
        })(), inset);
      // Follow's moves glide to the agent's work (S-C4); a jump the person asked for is made at once.
      if (next) { if (!automatic) interacted.current = true; setView(next, automatic); }
    },
    frame: (box, automatic = false) => {
      if (automatic && (interacted.current || handsBusy() || enginePins.size > 0 || canvasRef.current.panels.some((panel) => panel.pinned))) return;
      const el = root.current;
      if (!el) return;
      const room = workViewport(el);
      if (room.width <= 0 || room.height <= 0) return;
      const next = shifted(fitWorkView([box], { width: room.width, height: room.height }, fitOpts), insetOf(el, room));
      if (next) { if (!automatic) interacted.current = true; setView(next, true); }
    },
    zoomOut: () => {
      const el = root.current;
      if (!el) return;
      interacted.current = true;
      const v = viewRef.current;
      const room = workViewport(el);
      const camera = zoomAt({ x: -v.x * v.zoom, y: -v.y * v.zoom, zoom: v.zoom },
        { x: insetOf(el, room) + room.width / 2, y: room.height / 2 }, v.zoom * 0.75);
      setView({ x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, zoom: camera.zoom });
    },
    reveal: async (x, y) => {
      /* What the person can see of the board, not all of it: on a phone the conversation sheet covers its foot, and a
         point under the sheet is a hand nobody watches (and a picker opened there is out of reach). */
      const r = workViewport(root.current!);
      const inset = insetOf(root.current!, r);
      const v = viewRef.current;
      const margin = 80 / v.zoom;
      // Too far out to press anything (a phone fitting a whole canvas): in to a size a person works at, on the point.
      if (v.zoom < 0.75) {
        setView({ zoom: 1, x: x - inset - r.width / 2, y: y - r.height / 3 }, true);
        await new Promise((res) => setTimeout(res, 420));
        return toScreen(x, y);
      }
      const left = v.x + inset / v.zoom;
      if (x < left + margin || y < v.y + margin || x > left + r.width / v.zoom - margin || y > v.y + r.height / v.zoom - margin) {
        /* Only the agent's hand asks, and while it works it has the screen, as someone who took control of it would:
           it moves the view to where it is working, even where the person had moved it, and even while its own typing
           has the focus (which `handsBusy` would otherwise read as the person's). */
        setView({ ...v, x: x - (inset + r.width / 2) / v.zoom, y: y - r.height / v.zoom / 3 }, true);
        await new Promise((res) => setTimeout(res, 380));
      }
      return toScreen(x, y);
    },
    grid: () => root.current,
    toScreen,
    zoom: () => viewRef.current.zoom,
    viewRect: () => {
      const room = workViewport(root.current!);
      const inset = insetOf(root.current!, room);
      const v = viewRef.current;
      // What is in view and clear of the conversation and the work buttons on either side, so a new piece of work is
      // not put down under them where it cannot be seen or pressed.
      return { x: v.x + (inset + 16) / v.zoom, y: v.y + 16 / v.zoom, w: (room.width - 32) / v.zoom, h: (room.height - 90) / v.zoom };
    },
    summonHere: () => {
      const r = root.current!.getBoundingClientRect();
      const h = workViewport(root.current!).height;
      const cx = r.left + r.width / 2;
      const cy = r.top + h / 3;
      setSummon({ sx: r.width / 2, sy: h / 3, at: toWorld(cx, cy) });
    },
  };
  useEffect(() => {
    if (scene) scene.current = handle.current;
    return () => { if (scene) scene.current = null; };
  }, [scene, handle, engineBoxes, canvas, view]);
  useEffect(() => {
    if (followTarget && !previousFollow.current) interacted.current = false;
    previousFollow.current = followTarget ?? null;
    if (followTarget && ready) handle.current?.jump(followTarget === "panacea" ? null : `engine:${followTarget}`, true);
  }, [followTarget, ready, engineBoxes, handle, canvas.focus]);
  /* A window that has just opened and is nowhere in view is brought into view even when the camera has been held: a held
     view keeps the person's own framing from being pulled about, but an app opened by the agent that appears nowhere
     leaves them with nothing to look at but a small icon. Not while they type, drag or hold a pin; a window already on
     screen is left as it is. */
  useEffect(() => {
    const id = arrived.current;
    const box = id ? engineBoxes[id] : null;
    const el = root.current;
    if (!id || !box || !el || !ready || phone) return;
    arrived.current = null;
    // The camera is automatic until the person takes it: then it already fits everything (autoFit), this window with the rest.
    if (!interacted.current) return;
    if (handsBusy() || enginePins.size > 0 || canvasRef.current.panels.some((panel) => panel.pinned)) return;
    const room = workViewport(el);
    if (room.width <= 0 || room.height <= 0) return;
    const v = viewRef.current;
    const left = v.x + insetOf(el, room) / v.zoom;
    const x0 = Math.max(box.x, left), x1 = Math.min(box.x + box.w, left + room.width / v.zoom);
    const y0 = Math.max(box.y, v.y), y1 = Math.min(box.y + box.h, v.y + room.height / v.zoom);
    if (Math.max(0, x1 - x0) * Math.max(0, y1 - y0) >= 0.2 * box.w * box.h) return;
    const next = shifted(fitWorkView([box], { width: room.width, height: room.height }, fitOpts), insetOf(el, room));
    if (next) setView(next, true);
  }, [engineBoxes, ready, phone, enginePins.size, handsBusy, setView, fitOpts]);
  useEffect(() => {
    const id = pendingJump.current;
    if (id && engineBoxes[id] && !handsBusy()) { pendingJump.current = null; handle.current?.jump(id); }
  }, [engineBoxes, handle, handsBusy]);

  // ------------------------------------------------------------ the grid --

  const onGridDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    // A dialog a window opened is portalled to the body, but React still bubbles its presses here: they are not the grid's.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest(".pa-panel, .pa-surface, .pa-summon, .pa-chrome, .pw-engine")) return;
    // A second finger is the pinch's, never a second pan.
    if (fingers.current.size > 1) return;
    // A finger held here selects what is under it (the hold); a press that travels is a pan, not a hold.
    boardPress(e);
    interacted.current = true;
    setActiveWin(null);
    if (e.isTrusted) onJumpWork?.(followTarget ?? "panacea");
    e.preventDefault();
    root.current?.focus({ preventScroll: true });
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    if (e.shiftKey) {
      const a = toWorld(e.clientX, e.clientY);
      setMarquee({ x0: a.x, y0: a.y, x1: a.x, y1: a.y });
      const move = (ev: PointerEvent) => { boardTravel(ev as unknown as ReactPointerEvent<HTMLDivElement>); const b = toWorld(ev.clientX, ev.clientY); setMarquee({ x0: a.x, y0: a.y, x1: b.x, y1: b.y }); };
      const up = (ev: PointerEvent) => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        // A cancelled pointer (a touch taken over by the system) drops the box without picking anything.
        if (ev.type === "pointercancel") { setMarquee(null); return; }
        const b = toWorld(ev.clientX, ev.clientY);
        const [lx, hx] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
        const [ly, hy] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
        setSelected(new Set(canvas.panels.filter((p) => p.x < hx && p.x + p.w > lx && p.y < hy && p.y + (p.h || 200) > ly).map((p) => p.id)));
        // The pieces of work inside the box are picked too, so they move together and share one menu (S-C5a, CV-13).
        setPicked(canvas.surfaces.filter((t) => t.x < hx && t.x + t.w > lx && t.y < hy && t.y + t.h > ly).map((t) => t.id));
        setMarquee(null);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      return;
    }
    if (selected.size) setSelected(new Set());
    if (picked.length) setPicked([]);
    // Incremental, so a pinch in the middle (which moves the view itself) leaves the pan going from where the finger is.
    const id = e.pointerId;
    let last = { x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      boardTravel(ev as unknown as ReactPointerEvent<HTMLDivElement>);
      const dx = ev.clientX - last.x, dy = ev.clientY - last.y;
      last = { x: ev.clientX, y: ev.clientY };
      if (fingers.current.size > 1) return;
      const v = viewRef.current;
      setView({ ...v, x: v.x - dx / v.zoom, y: v.y - dy / v.zoom });
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // Pinch: two fingers zoom about the midpoint between them (and carry the canvas with it); lifting one ends the
  // pinch and the finger left down pans on. Counted in the capture phase, as on the Mind map, because a panel
  // stops its own presses and two fingers on two panels are as much a pinch as two on the empty grid.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let pinch: { d: number; zoom: number; wx: number; wy: number } | null = null;
    const pair = () => {
      const [a, b] = [...fingers.current.values()];
      return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 } : null;
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      // A piece that fills the screen (a phone's takeover, a browser enlarged) is not on the canvas to zoom: its pinch is its own.
      if (e.target instanceof Element && e.target.closest(".pw-engine.is-takeover, .cell.shot.is-max")) return;
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const two = fingers.current.size === 2 ? pair() : null;
      if (!two) return;
      const v = viewRef.current;
      const r = el.getBoundingClientRect();
      interacted.current = true;
      pinch = { d: Math.max(two.d, 1), zoom: v.zoom, wx: v.x + (two.mx - r.left) / v.zoom, wy: v.y + (two.my - r.top) / v.zoom };
    };
    const move = (e: PointerEvent) => {
      const f = fingers.current.get(e.pointerId);
      if (!f) return;
      f.x = e.clientX; f.y = e.clientY;
      const two = pinch && pair();
      if (!pinch || !two) return;
      e.preventDefault();
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.zoom * (two.d / pinch.d)));
      const r = el.getBoundingClientRect();
      setView({ zoom, x: pinch.wx - (two.mx - r.left) / zoom, y: pinch.wy - (two.my - r.top) / zoom });
    };
    const lift = (e: PointerEvent) => {
      if (!fingers.current.delete(e.pointerId)) return;
      if (fingers.current.size < 2) pinch = null;
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", lift, true);
    el.addEventListener("pointercancel", lift, true);
    const fingerSet = fingers.current;
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", lift, true);
      el.removeEventListener("pointercancel", lift, true);
      fingerSet.clear();
    };
  }, [setView]);

  // Wheel: pan, or zoom about the pointer with Ctrl (a pinch on a trackpad comes as Ctrl+wheel). Not passive, so it can stop the page scrolling.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest(".pa-table-wrap, .pa-summon-list, .pa-menu, textarea, .pw-engine, .pa-doc-scroll")) return;
      interacted.current = true;
      if (e.isTrusted) onJumpWork?.(followTarget ?? "panacea");
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * Math.exp(-e.deltaY * 0.0025)));
        const r = el.getBoundingClientRect();
        const wx = v.x + (e.clientX - r.left) / v.zoom;
        const wy = v.y + (e.clientY - r.top) / v.zoom;
        setView({ zoom, x: wx - (e.clientX - r.left) / zoom, y: wy - (e.clientY - r.top) / zoom });
      } else setView({ ...v, x: v.x + e.deltaX / v.zoom, y: v.y + e.deltaY / v.zoom });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    /* Ctrl+= and Ctrl+- zoom the board, about its middle, while the pointer is over it and no field has the caret: the same
       zoom as Ctrl+wheel and a pinch, so it needs no entry in any menu. */
    let over = false;
    const enter = () => { over = true; };
    const leave = () => { over = false; };
    const key = (e: KeyboardEvent) => {
      if (!over || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const d = e.key === "=" || e.key === "+" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
      const t = e.target as HTMLElement | null;
      if (!d || t?.closest?.("input, textarea, select, [contenteditable='true'], .pw-engine")) return;
      e.preventDefault();
      interacted.current = true;
      const v = viewRef.current;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * (d > 0 ? 1.25 : 0.8)));
      const r = el.getBoundingClientRect();
      const cx = r.width / 2, cy = r.height / 2;
      setView({ zoom, x: v.x + cx / v.zoom - cx / zoom, y: v.y + cy / v.zoom - cy / zoom });
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    window.addEventListener("keydown", key, true);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", key, true);
    };
  }, [setView, onJumpWork, followTarget]);

  /* A right-click on the empty board: its own menu (New, Open file, Add piece, View). On a piece of work, a window or the
     board's own controls the browser's menu (or theirs) is left alone. On a phone a finger held on the empty board opens
     the same menu at the press (S-C3, CV-7); held on panels, it picks them (the hold below). */
  const onBoardMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".pa-panel, .pa-surface, .pa-summon, .pa-chrome, .pw-engine, input, textarea, [contenteditable]")) return;
    e.preventDefault();
    if (boardHold.isHolding()) return;
    const r = root.current!.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    setSummon(null);
    setBoardMenu({ sx, sy, x: sx, y: sy, at: toWorld(e.clientX, e.clientY) });
  };

  /** A right-click on a photo, a table or a board, or its menu key: that piece's own menu, at the pointer (S-M1). */
  const openPieceMenuAt = (id: string, clientX: number, clientY: number) => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    const sx = clientX - r.left, sy = clientY - r.top;
    setSummon(null);
    setBoardMenu(null);
    setPieceMenu({ id, x: sx, y: sy, at: { x: sx, y: sy } });
  };
  /** A right-click on a piece: on one of several picked pieces, the menu is for all of them (S-C5a, CV-13); otherwise its own. */
  const menuOn = (id: string, clientX: number, clientY: number) => {
    const ids = pickedRef.current;
    const r = root.current?.getBoundingClientRect();
    if (r && ids.includes(id) && canvasRef.current.surfaces.filter((t) => ids.includes(t.id)).length > 1) {
      setSummon(null); setBoardMenu(null); setPieceMenu(null);
      setManyMenu({ x: clientX - r.left, y: clientY - r.top });
      return;
    }
    openPieceMenuAt(id, clientX, clientY);
  };
  /** Removing a piece always asks, wherever it is asked for (S-W8). */
  const removeAsking = (s: Surface) => { void sure(`Remove ${s.title}?`, "Remove").then((yes) => { if (yes) onRemoveSurface(s); }); };

  /** A finger held on the empty board: the pieces there are picked, and the menu is offered on them by the "⋯". */
  const boardHold = useHoldToSelect({
    suppressMenu: true,
    onHold: (e) => {
      markHeld(e);
      const r = root.current?.getBoundingClientRect();
      if (!r) return;
      const a = toWorld(e.clientX, e.clientY);
      const under = canvasRef.current.panels.filter((p) => p.x < a.x && p.x + p.w > a.x && p.y < a.y && p.y + (p.h || 200) > a.y).map((p) => p.id);
      setSelected(new Set(under));
      setSummon(null);
      /* A finger held on the empty board opens the board's menu there (S-C3), as a right-click does at the pointer. Only a
         finger: a mouse press counts as a hold at once (touchSelect), and opening the menu then would pop it over every
         click on the board; a mouse has the right-click. Held on panels, the hold only picks them. */
      if (e.pointerType === "touch" && !under.length) {
        const sx = e.clientX - r.left, sy = e.clientY - r.top, at = a;
        requestAnimationFrame(() => setBoardMenu({ sx, sy, x: sx, y: sy, at }));
      }
    },
  });
  /** The hold's press: the pan still gets it, and a press that travels is not a hold. */
  const boardPress = boardHold.props.onPointerDown;
  const boardTravel = boardHold.props.onPointerMove;

  /** What a finger has picked on the board (a piece of work or a panel): only what is picked has a "⋯". */
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  /** The menu for several picked pieces at once (S-C5a, CV-13). */
  const [manyMenu, setManyMenu] = useState<{ x: number; y: number } | null>(null);
  const pickedOf = (e: { clientX: number; clientY: number; currentTarget: EventTarget | null }) => {
    const a = toWorld(e.clientX, e.clientY);
    const on = canvasRef.current.panels.filter((p) => p.x < a.x && p.x + p.w > a.x && p.y < a.y && p.y + (p.h || 200) > a.y).map((p) => p.id);
    const tile = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-surface]");
    return tile?.dataset.surface && !on.includes(tile.dataset.surface) ? [...on, tile.dataset.surface] : on;
  };
  /** A finger held on a piece of work (or a mouse pressed on one): it is picked, and the "⋯" on it offers the menu. The press
      itself never opens the menu: a mouse press counts as a hold, so it popped the board's menu over every click into a
      document's words, a table or a panel's control. */
  const surfaceHold = useHoldToSelect({
    suppressMenu: true,
    onHold: (e) => {
      markHeld(e);
      // Shift-click adds a piece to what is picked, or takes it out (S-C5a); a plain press picks only what is under it.
      const tile = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-surface]")?.dataset.surface;
      if (e.shiftKey && tile) setPicked((was) => was.includes(tile) ? was.filter((x) => x !== tile) : [...was, tile]);
      // A press on one of several picked pieces keeps them all picked, so they can be moved together.
      else if (!(tile && pickedRef.current.length > 1 && pickedRef.current.includes(tile))) setPicked(pickedOf(e));
      // A finger held on a photo, a table or a board opens its menu there and then (S-M1), at the press, as a right-click
      // does at the pointer (NA-8). Only a finger: a mouse press picks at once (touchSelect), and its menu is the right-click's.
      const piece = e.pointerType === "touch" ? (e.target as HTMLElement | null)?.closest<HTMLElement>(".pa-surface")?.dataset.surface : undefined;
      const { clientX, clientY } = e;
      if (piece) requestAnimationFrame(() => openPieceMenuAt(piece, clientX, clientY));
    },
  });
  /** One press for a piece of work and for a panel: the menu button is pressed, not held. */
  const press = (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    surfaceHold.props.onPointerDown(e);
  };

  /* A double-click on the empty canvas does nothing of its own: the canvas has one menu, the right-click's (S-C3, CV-6). */

  // ---------------------------------------------------------- the panels --

  const grab = useCallback((panel: Panel, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      const next = new Set(selected);
      if (next.has(panel.id)) next.delete(panel.id); else next.add(panel.id);
      setSelected(next);
      return;
    }
    // What moves: the picked panels if this is one of them, and everything grouped with any of them.
    const base = selected.has(panel.id) ? new Set(selected) : new Set([panel.id]);
    for (const p of canvas.panels) if (p.group && [...base].some((id) => canvas.panels.find((q) => q.id === id)?.group === p.group)) base.add(p.id);
    if (!selected.has(panel.id)) setSelected(new Set([panel.id]));
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    holdBoard(true);
    const z = viewRef.current.zoom;
    const sx = e.clientX;
    const sy = e.clientY;
    let last = { dx: 0, dy: 0 };
    const move = (ev: PointerEvent) => { last = { dx: (ev.clientX - sx) / z, dy: (ev.clientY - sy) / z }; setDrag({ ids: base, ...last }); };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDrag(null);
      holdBoard(false);
      if (Math.abs(last.dx) < 2 && Math.abs(last.dy) < 2) return;
      edit((d) => {
        for (const p of d.panels) if (base.has(p.id)) { p.x = snap(p.x + last.dx); p.y = snap(p.y + last.dy); }
      }, base.size > 1 ? `Moved ${base.size} panels` : `Moved ${panel.title}`);
      onMoved(panel, { x: snap(panel.x + last.dx), y: snap(panel.y + last.dy), w: panel.w });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }, [canvas.panels, selected, setSelected, holdBoard, edit, onMoved]);

  const widenStart = useCallback((panel: Panel, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    holdBoard(true);
    const z = viewRef.current.zoom;
    const sx = e.clientX;
    let w = panel.w;
    const move = (ev: PointerEvent) => { w = Math.min(PANEL_MAX_W, Math.max(PANEL_MIN_W, panel.w + (ev.clientX - sx) / z)); setWiden({ id: panel.id, w }); };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setWiden(null);
      holdBoard(false);
      if (ev.type !== "pointercancel" && Math.abs(w - panel.w) >= GRID / 2) edit((d) => { const p = d.panels.find((x) => x.id === panel.id); if (p) p.w = snap(w); }, `Resized ${panel.title}`);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }, [holdBoard, edit]);

  const panelActions = useMemo<PanelActions>(() => ({ ...actions, grab, widen: widenStart }), [actions, grab, widenStart]);

  // ------------------------------------------------------ files and paste --

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    e.preventDefault();
    onFiles(files, toWorld(e.clientX, e.clientY));
  };
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const files = [...(e.clipboardData?.files ?? [])];
      const r = el.getBoundingClientRect();
      const at = toWorld(r.left + r.width / 2, r.top + workViewport(el).height / 2);
      if (files.length) { e.preventDefault(); onFiles(files, at); }
      // Rows become a table and plain words a page: nothing pasted onto the canvas is silently dropped.
      else if (text.trim().length > 1) { e.preventDefault(); onPaste(text, at); }
    };
    el.addEventListener("paste", paste);
    return () => el.removeEventListener("paste", paste);
  }, [onFiles, onPaste, toWorld]);

  /** The menu's Paste: what the clipboard holds, put where the menu was opened, as Ctrl+V would. */
  const pasteAt = async (at: { x: number; y: number }) => {
    try {
      if (navigator.clipboard?.read) {
        const files: File[] = [];
        for (const item of await navigator.clipboard.read()) {
          for (const type of item.types) {
            if (type.startsWith("text/")) continue;
            files.push(new File([await item.getType(type)], `pasted.${type.split("/")[1] ?? "bin"}`, { type }));
          }
        }
        if (files.length) { onFiles(files, at); return; }
      }
      const text = await navigator.clipboard?.readText?.();
      if (text && text.trim().length > 1) onPaste(text, at);
      else say("There is nothing to paste.");
    } catch {
      say("The browser did not let the menu read what was copied: press Ctrl+V on the canvas instead.");
    }
  };

  // ----------------------------------------------- moving and sizing tiles --
  /* Every tile on the board (an app's window, a photo, a table, a document, a board) moves by its title bar and is
     sized by its corner, with a mouse or a finger; and its Maximise fills the screen there is, and gives it back. */

  /** A drag that reports how far it has gone in the board's own units (so a zoomed-out board moves tiles as far as the finger). */
  const gesture = useCallback((e: ReactPointerEvent<HTMLElement>, step: (dx: number, dy: number) => void, done: (dx: number, dy: number) => void) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    interacted.current = true;
    holdBoard(true);
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, zoom: viewRef.current.zoom };
    const at = (ev: PointerEvent) => [(ev.clientX - start.x) / start.zoom, (ev.clientY - start.y) / start.zoom] as const;
    const move = (ev: PointerEvent) => { const [dx, dy] = at(ev); step(dx, dy); };
    const up = (ev: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      holdBoard(false);
      const [dx, dy] = at(ev);
      done(dx, dy);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }, [holdBoard]);

  const MIN_TILE = { w: 280, h: 180 };
  /** What an arrow key moves a piece by, in grid steps (S-Y1). */
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /** A surface being moved or sized: drawn with the change, and written to the canvas (one undoable step) when let go. */
  const [tileDrag, setTileDrag] = useState<{ id: string; dx: number; dy: number; dw: number; dh: number; ids?: string[] } | null>(null);
  const surfaceGesture = (s: Surface, how: "move" | "size") => (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button") && how === "move") return;
    // A piece that is one of several picked moves with the rest of them (S-C5a, CV-13).
    const together = canvasRef.current.surfaces.filter((t) => pickedRef.current.includes(t.id)).map((t) => t.id);
    const ids = how === "move" && together.length > 1 && together.includes(s.id) ? together : [s.id];
    gesture(e, (dx, dy) => setTileDrag(how === "move" ? { id: s.id, dx, dy, dw: 0, dh: 0, ids } : { id: s.id, dx: 0, dy: 0, dw: Math.max(MIN_TILE.w - s.w, dx), dh: Math.max(MIN_TILE.h - s.h, dy) }),
      (dx, dy) => {
        setTileDrag(null);
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        for (const id of ids) maxed.current.delete(id);
        edit((d) => {
          for (const t of d.surfaces.filter((x) => ids.includes(x.id))) {
            if (how === "move") { t.x = snap(t.x + dx); t.y = snap(t.y + dy); }
            else { t.w = snap(Math.max(MIN_TILE.w, t.w + dx)); t.h = snap(Math.max(MIN_TILE.h, t.h + dy)); }
          }
        }, `${how === "move" ? "Moved" : "Resized"} ${ids.length > 1 ? `${ids.length} pieces` : s.title}`);
      });
  };
  /** Several picked pieces lined up along one edge, or put in a row, as one step to undo (S-C5a). */
  const alignPicked = (how: "left" | "top" | "row") => {
    const ids = pickedRef.current;
    const list = canvasRef.current.surfaces.filter((t) => ids.includes(t.id));
    if (list.length < 2) return;
    const left = Math.min(...list.map((t) => t.x)), top = Math.min(...list.map((t) => t.y));
    edit((d) => {
      const mine = d.surfaces.filter((t) => ids.includes(t.id)).sort((a, b) => a.x - b.x || a.y - b.y);
      let x = left;
      for (const t of mine) {
        if (how === "left") t.x = left;
        else if (how === "top") t.y = top;
        else { t.x = snap(x); t.y = top; x += t.w + GRID * 2; }
      }
    }, how === "row" ? `Put ${list.length} pieces in a row` : `Lined up ${list.length} pieces`);
  };
  /** Removing several picked pieces asks once for all of them (S-C5a, S-W8). */
  const removePicked = () => {
    const list = canvasRef.current.surfaces.filter((t) => pickedRef.current.includes(t.id));
    if (!list.length) return;
    void sure(`Remove ${list.length} pieces?`, "Remove").then((yes) => {
      if (!yes) return;
      for (const t of list) onRemoveSurface(t);
      setPicked([]);
    });
  };
  /** The shape of the picture a browser or app window shows (width over height), and what is around it. */
  const pictureFit = (id: string): { ratio: number; chrome: number; side: number } | null => {
    const win = root.current?.querySelector<HTMLElement>(`[data-work="${CSS.escape(id)}"]`);
    if (!win || !["browser", "app"].includes(win.dataset.engine ?? "")) return null;
    const img = win.querySelector<HTMLImageElement>(".frame img, img.frame, .app-canvas img");
    const stage = win.querySelector<HTMLElement>(".shot-stage, .app-canvas")?.closest<HTMLElement>(".shot-stage") ?? win.querySelector<HTMLElement>(".app-canvas")?.parentElement;
    if (!img || !stage || !img.naturalWidth || !img.naturalHeight) return null;
    const css = getComputedStyle(stage);
    const padX = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight), padY = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
    return {
      ratio: img.naturalWidth / img.naturalHeight,
      chrome: win.offsetHeight - (stage.clientHeight - padY),
      side: win.offsetWidth - (stage.clientWidth - padX),
    };
  };
  const engineResize = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    const stored = engineBoxesRef.current[id];
    if (!stored) return;
    raiseIt(id);
    /* What is drawn, not what is stored. A phone holds a window to its screen's width (maxWidth, above), while the stored box may
       be one a larger screen made: pulling from the stored width grew a number nobody could see, and the height with it, so
       the window only got taller. The pull starts from the width on screen and stops where the screen does. */
    const shown = root.current?.querySelector<HTMLElement>(`[data-work="${CSS.escape(id)}"]`);
    const cap = shown ? parseFloat(getComputedStyle(shown).maxWidth) : NaN;
    const room = Number.isFinite(cap) ? cap : Infinity;
    const box = shown && shown.offsetWidth > 0 ? { ...stored, w: Math.min(stored.w, shown.offsetWidth), h: Math.min(stored.h, shown.offsetHeight) } : stored;
    /* A page or an app is a picture of a fixed shape: the corner pull keeps it, so the window never has bars or a
       blank band beside or below it. Everything else around the picture (title bar, toolbar) keeps its own height. */
    const fit = pictureFit(id);
    const sized = (dx: number, dy: number) => {
      const w = Math.min(room, Math.max(Math.min(320, room), box.w + dx));
      return { w, h: fit ? Math.max(240, Math.round(fit.chrome + (w - fit.side) / fit.ratio)) : Math.max(240, box.h + dy) };
    };
    gesture(e, (dx, dy) => setEngineBoxes((before) => ({ ...before, [id]: { ...box, ...sized(dx, dy) } })),
      (dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        const { w, h } = sized(dx, dy);
        edit((d) => { const wins = d.windows ?? (d.windows = []); const t = placeWindow(wins, id, { w, h }, { front: true }); if (t) delete t.was; }, `Resized ${windowName(id)}`);
      });
  };
  /** Any piece's name for a sentence: a surface's title, or the name on a window's handle (its file's), else its app's. */
  const pieceName = (id: string) => {
    const surface = canvasRef.current.surfaces.find((x) => x.id === id);
    if (surface) return surface.title;
    const work = hostedRef.current.find((w) => w.id === id);
    return (work && pieceStatusOf(work.key).name?.replace(/\.(docx|pptx|xlsx|pdf)$/i, "")) || windowName(id);
  };
  const windowName = (id: string) => hostedRef.current.find((w) => w.id === id)?.title
    // A closed window is still named by its app (a join's "Spreadsheets closed").
    ?? (id.startsWith("engine:") && pieceMode(id.slice(7)) ? WORKSPACE_MODES[pieceMode(id.slice(7))!].name : "a window");
  /** A window raised over the rest (not a step to undo). */
  const raiseIt = (id: string) => { if (quiet && raiseWindow(structuredClone(canvasRef.current.windows ?? []), id)) quiet((d) => { raiseWindow(d.windows ?? [], id); }); };
  /** Tidy: windows and surfaces in rows, none over another, as the agent's `tidy` does (one step to undo). */
  const tidyUp = () => {
    const c = canvasRef.current;
    /* A surface is tidied with the panels that belong to it, as one block: put in rows by itself it left its controls
       behind, and landed on the next one's. */
    const mine = (id: string) => c.panels.filter((p) => p.context === id && p.state !== "dim");
    const blockOf = (x: Surface) => {
      const parts = [{ x: x.x, y: x.y, w: x.w, h: x.h }, ...mine(x.id).map((p) => ({ x: p.x, y: p.y, w: p.w, h: root.current?.querySelector<HTMLElement>(`[data-panel="${CSS.escape(p.id)}"]`)?.offsetHeight || p.h || 240 }))];
      const left = Math.min(...parts.map((b) => b.x)), top = Math.min(...parts.map((b) => b.y));
      return { id: x.id, x: left, y: top, w: Math.max(...parts.map((b) => b.x + b.w)) - left, h: Math.max(...parts.map((b) => b.y + b.h)) - top };
    };
    const items = [
      ...hostedRef.current.flatMap((w) => engineBoxesRef.current[w.id] ? [{ id: w.id, ...engineBoxesRef.current[w.id]! }] : []),
      ...c.surfaces.map(blockOf),
    ];
    if (!items.length) return;
    const room = root.current ? workViewport(root.current, { clearDock: phone }) : { width: 1056, height: 740 };
    const spots = tidyBoxes(items, { width: Math.max(1600, room.width * 2) });
    interacted.current = true;
    edit((d) => {
      const wins = d.windows ?? (d.windows = []);
      for (const w of hostedRef.current) {
        const at = spots.get(w.id), box = engineBoxesRef.current[w.id];
        if (at && box) { const t = placeWindow(wins, w.id, { x: snap(at.x), y: snap(at.y), w: box.w, h: box.h }); if (t) delete t.was; }
      }
      for (const x of d.surfaces) {
        const at = spots.get(x.id), was = items.find((i) => i.id === x.id);
        if (!at || !was) continue;
        const dx = snap(at.x - was.x), dy = snap(at.y - was.y);
        x.x += dx; x.y += dy;
        for (const p of d.panels) if (p.context === x.id && p.state !== "dim") { p.x += dx; p.y += dy; }
      }
    }, "Tidied the layout");
    maxed.current.clear();
    rerender((n) => n + 1);
    const boxes = [...spots].map(([id, at]) => { const it = items.find((i) => i.id === id)!; return { x: at.x, y: at.y, w: it.w, h: it.h }; });
    // Framed in the room that can be seen (clear of the conversation and the buttons), not from the board's own edge.
    setView(shifted(fitWorkView(boxes, { width: room.width, height: room.height }, fitOpts), root.current && "left" in room ? insetOf(root.current, room) : 0) ?? viewRef.current, true);
  };

  /** What each maximised tile was, to give it back. */
  const maxed = useRef(new Map<string, WorkBox>());
  /** Maximise: the tile takes the whole screen there is for work, at its real size, in the middle; again, and it is as it was. */
  const maximize = (id: string, kind: "engine" | "surface") => {
    const el = root.current;
    if (!el) return;
    // Clear of the board's bottom row (the history track) on any screen: a maximised window is not drawn under it.
    const room = workViewport(el, { clearDock: true });
    const pad = phone ? 8 : 16;
    if (kind === "engine") {
      // A piece with no window (Pages, a PDF) keeps room above it for its handle, as a native piece does (below).
      /* Less what the room already keeps at its top for a handle: kept twice, a maximised piece stood under an empty band
         (the person, 2026-12-14: maximising was "odd"). */
      const lift = isWindowless(pieceMode(id.replace(/^engine:/, "")) ?? "") ? Math.max(0, HANDLE_ROOM - room.reserved) : 0;
      // A window's "was" is kept with the canvas, so a reload (or the agent) can give it back.
      const was = canvasRef.current.windows?.find((w) => w.id === id)?.was;
      const now = engineBoxesRef.current[id];
      if (!now) return;
      const base = canvasRef.current.windows?.some((w) => w.id === id) ? null : { id, ...now };
      let result: "maximised" | "restored" | null = null;
      edit((d) => {
        const wins = d.windows ?? (d.windows = []);
        if (base && !wins.some((w) => w.id === id)) placeWindow(wins, id, base);
        result = maximiseWindow(wins, id, { w: room.width, h: room.height - lift }, pad);
      }, was ? "Restored a window" : "Maximised a window");
      interacted.current = true;
      const win = (maxedPreview(id, was, now, { width: room.width, height: room.height - lift }, pad));
      if (was) setView(fitWorkView([win], { width: room.width, height: room.height }, fitOpts) ?? viewRef.current, true);
      else setView(snugView(win, room, pad, lift), true);
      void result;
      return;
    }
    const was = maxed.current.get(id);
    const now = canvasRef.current.surfaces.find((s) => s.id === id);
    if (!now) return;
    // On a desktop the piece's handle (its name) sits above its corner: a maximised piece leaves it that room, so its name
    // can be double-clicked to give the piece back (S-W4) and is not cut off by the board's edge.
    const lift = phone ? 0 : Math.max(0, HANDLE_ROOM - room.reserved);
    const next = was ?? { x: now.x, y: now.y, w: Math.max(MIN_TILE.w, room.width - pad * 2), h: Math.max(MIN_TILE.h, room.height - pad * 2 - lift) };
    if (was) maxed.current.delete(id);
    else maxed.current.set(id, { x: now.x, y: now.y, w: now.w, h: now.h });
    edit((d) => { const t = d.surfaces.find((x) => x.id === id); if (t) { t.x = next.x; t.y = next.y; t.w = next.w; t.h = next.h; } }, was ? "Restored a window" : "Maximised a window");
    interacted.current = true;
    if (was) setView(fitWorkView([next], { width: room.width, height: room.height }, fitOpts) ?? viewRef.current, true);
    else setView(snugView(next, room, pad, lift), true);
  };
  /** The view that puts a maximised box's corner a pad inside the room there is for work (clear of the conversation and
      the rail, which the board's own edge is not), at full size, so it fills that room rather than sitting under them. */
  const snugView = (box: WorkBox, room: { left: number; top: number }, pad: number, lift = 0): View => {
    const at = root.current?.getBoundingClientRect();
    return { x: box.x - pad - (at ? Math.max(0, room.left - at.left) : 0), y: box.y - pad - lift - (at ? Math.max(0, room.top - at.top) : 0), zoom: 1 };
  };
  /** What a window's box is after maximising (or restoring), to put the view on. */
  const maxedPreview = (id: string, was: WorkBox | undefined, now: WorkBox, room: { width: number; height: number }, pad: number): WorkBox =>
    was ?? { x: now.x, y: now.y, w: Math.max(320, room.width - pad * 2), h: Math.max(240, room.height - pad * 2) };
  /* A document is not a widget (test drive 2026-11-29, finding 1). The first time a document window arrives on a desktop it opens
     the way the Maximise button opens it -- and the way Edit already opens it on a phone: the whole room there is for work, in the
     middle, at its real size -- so the page is legible on arrival instead of half size on an almost empty dotted canvas. It is
     worked out here, not written to the canvas: opening a document is not a step the person can take back (maximising it wrote to
     the canvas and answered with "your last change was not kept"). Once per window per session, so a person who sizes it their own
     way keeps it. */
  const openedMaxed = useRef(new Set<string>());
  useEffect(() => {
    if (!ready || phone || !hostedKey.split("|").includes(DOC_WORK) || !root.current) return;
    if (openedMaxed.current.has(DOC_WORK) || !engineBoxes[DOC_WORK]) return;
    const room = workViewport(root.current, { clearDock: true });
    if (room.width < 320 || room.height < 240) return;
    openedMaxed.current.add(DOC_WORK);
    /* The room it fills, worked out exactly as maximize() does it (pad 16 inside the room), and the camera at its real size. */
    const now = engineBoxes[DOC_WORK];
    const lift = Math.max(0, HANDLE_ROOM - room.reserved);
    const box = { x: now.x, y: now.y, w: Math.max(320, room.width - 32), h: Math.max(240, room.height - 32 - lift) };
    interacted.current = true;
    setEngineBoxes((before) => ({ ...before, [DOC_WORK]: { ...(before[DOC_WORK] ?? box), ...box } }));
    setView(snugView(box, room, 16, lift), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one arrival, and `snugView` is this render's
  }, [hostedKey, ready, phone, engineBoxes]);
  // A phone's work buttons: folded into one until wanted (see where the dock is drawn).
  const [dockOpen, setDockOpen] = useState(false);
  /* The window being worked in: its controls are there while it is, and gone when the work moves to the board or another window. */
  const [activeWin, setActiveWin] = useState<string | null>(null);
  /* The window the pointer is over: with the one being worked in, it brings the lines at its ends to full strength (S-L7). */
  const [hoverWin, setHoverWin] = useState<string | null>(null);
  const litEnd = (id: string) => id === activeWin || id === hoverWin;
  /* An editor in a frame takes the pointer and the keys whole: the page hears no press inside it, and neither :hover nor
     :focus-within can be counted on there. What the page can always see is that the frame has the focus, so that is
     looked at a couple of times a second: the window being typed or clicked in is the one being worked in. */
  useEffect(() => {
    const look = window.setInterval(() => {
      const el = document.activeElement;
      const id = el instanceof HTMLIFrameElement ? el.closest(".pw-engine")?.getAttribute("data-work") : null;
      if (id) setActiveWin((before) => (before === id ? before : id));
      // The work has moved off the board (into the conversation, a dialog): no window is being worked in.
      else if (el && el !== document.body && !el.closest(".pa-board")) setActiveWin(null);
    }, 400);
    return () => window.clearInterval(look);
  }, []);
  const dockTimer = useRef(0);
  const foldDockSoon = useCallback(() => {
    window.clearTimeout(dockTimer.current);
    dockTimer.current = window.setTimeout(() => setDockOpen(false), 2500);
  }, []);
  useEffect(() => {
    const el = root.current;
    if (!dockOpen || !el) return;
    const fold = () => setDockOpen(false);
    el.addEventListener("pointerdown", fold);
    return () => { el.removeEventListener("pointerdown", fold); window.clearTimeout(dockTimer.current); };
  }, [dockOpen]);
  const [, rerender] = useState(0);
  /* On a phone, a window made full screen leaves the board altogether: it takes the phone's whole screen (no header, no
     board, no conversation sheet) and Autora waits in a bubble over it (components/ChatBubble.tsx). The board itself is
     not changed, so leaving puts the window back exactly where it was. */
  const [takeover, setTakeover] = useState<string | null>(null);
  const isMaxed = (id: string) => takeover === id || maxed.current.has(id) || Boolean(canvas.windows?.find((w) => w.id === id)?.was);
  /* A window's own Full screen: the board's Maximise for it on a desktop; on a phone, the takeover above, with the shared
     flag set so the chat view becomes the bubble. Through a ref, so the frames' value stays put while the board pans. */
  const fullRef = useRef<(id: string, next: boolean) => void>(() => undefined);
  fullRef.current = (id, next) => {
    if (!phone) { if (next !== isMaxed(id)) { maximize(id, "engine"); rerender((n) => n + 1); } return; }
    if (next) { setTakeover(id); setFullscreen(true); return; }
    // A window a desktop maximised on the board, shown now on a phone: Restore gives the board its box back too.
    if (takeover !== id && isMaxed(id)) { maximize(id, "engine"); rerender((n) => n + 1); }
    setTakeover(null);
    setFullscreen(false);
  };
  const onWindowFull = useCallback((id: string, next: boolean) => fullRef.current(id, next), []);
  /* Each piece's menu says Restore while it is maximised (read when the menu opens, lib/pieceBus.ts). Every render: what
     is maximised lives in a ref and the canvas, and setPieceStatus does nothing when nothing changed. */
  useEffect(() => {
    for (const work of hostedRef.current) setPieceStatus(work.key, { maxed: isMaxed(work.id) });
  });
  /* On a phone a document's or a PDF's window has one row above the page, not two (Brian, 2026-12-11): the window's own
     buttons (Maximise, Pin, Close) sit at the right end of the file's row, and that row stops where they start. How wide
     they are changes (Pin or Unpin, no Pin during a takeover), and the file's row comes when its editor does, so both are
     measured, not guessed (styles.css, --pw-head-w and --pw-bar-h). Layout pixels (offsetWidth), not the board's scaled ones. */
  useEffect(() => {
    const board = root.current;
    if (!phone || !board || typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined") return;
    const size = (win: HTMLElement) => {
      const head = win.querySelector<HTMLElement>(":scope > .pw-engine-head");
      const bar = win.querySelector<HTMLElement>(":scope > .pw-engine-body .pdf-bar");
      if (head) win.style.setProperty("--pw-head-w", `${head.offsetWidth}px`);
      if (bar) win.style.setProperty("--pw-bar-h", `${bar.offsetHeight}px`);
    };
    const seen = new ResizeObserver((entries) => {
      for (const { target } of entries) { const win = target.closest<HTMLElement>(".pw-engine"); if (win) size(win); }
    });
    const watched = new WeakSet<Element>();
    const watch = () => board.querySelectorAll(".pw-engine > .pw-engine-head, .pw-engine > .pw-engine-body .pdf-bar").forEach((el) => {
      if (!watched.has(el)) { watched.add(el); seen.observe(el); }
    });
    watch();
    // A window is drawn once the board has a box for it, and its file's row once its editor is up: both after this runs.
    const arrived = new MutationObserver(watch);
    const wins = board.querySelector(".pa-wins");
    if (wins) arrived.observe(wins, { childList: true, subtree: true });
    return () => { seen.disconnect(); arrived.disconnect(); };
  }, [phone, hostedKey, takeover]);
  /* The takeover ends with the shared flag (the bubble dragged onto its close target), with the window (closed), and with
     the phone (the screen turned wide enough to be a desktop). */
  useEffect(() => {
    if (!takeover) return;
    if (!phone || !windowFull || !hostedKey.split("|").includes(takeover)) {
      setTakeover(null);
      if (windowFull) setFullscreen(false);
    }
  }, [takeover, phone, windowFull, hostedKey]);

  const z = view.zoom;

  // ------------------------------------------- sending work to another window --
  /* Every piece of work that can be sent somewhere has a node in its title bar. Drag from it onto another window and a
     line follows the pointer; the windows that can take it light, and letting go on one sends it there. A click on the
     node lists where it can go instead, including apps that are not open yet (sending opens them). A send is a one-time
     copy and leaves no line on the board (S-X14): the lines on the board are the person's joins, which stay live. */
  const [link, setLink] = useState<{ from: string; sx: number; sy: number; x: number; y: number; over: string | null } | null>(null);
  const [linkMenu, setLinkMenu] = useState<{ from: string; x: number; y: number } | null>(null);
  const linkDragged = useRef(false);
  /** What a piece is, for the one table (accepts.ts), and the file it sends as a copy (null when it sends none). */
  const sourceOf = (id: string): { file: SentFile | null; mode: WorkspaceMode; kind: PieceKind } | null => {
    const s = canvas.surfaces.find((x) => x.id === id);
    if (s) return { file: surfaceSends(s.kind, s.title), mode: "panacea", kind: isSurfaceKind(s.kind) ? s.kind : "panacea" };
    const work = hosted.find((w) => w.id === id);
    return work ? { file: engineSends(work.mode), mode: work.mode, kind: work.mode } : null;
  };
  /** The open windows this piece's work goes into live, by the one table (a sheet into a document): a join, not a copy. */
  const liveFor = (id: string): string[] => hosted.filter((w) => canJoin(id, w.id)).map((w) => w.id);
  /** The boards on the canvas this piece's work can go onto as a live card (the one table's live pair, S-L2): a plain
      board, not a mind map's or a flowchart's, whose cards are its own. */
  const boardsFor = (id: string): string[] => {
    const src = sourceOf(id);
    if (!src) return [];
    return canvas.surfaces.filter((s) => s.kind === "board" && s.id !== id && !s.board?.diagram && accepts(src, { kind: "board" }).how === "live").map((s) => s.id);
  };
  /** The piece's work on a board as a live card (S-L2): one card per piece per board, read-only there (S-L3). */
  const cardInto = (from: string, board: string) => {
    const s = canvasRef.current.surfaces.find((x) => x.id === board);
    if (!s?.board) return;
    const title = pieceName(from);
    if (s.board.cards.some((c) => c.live === from)) { say(`${title} is on ${s.title} already.`); return; }
    edit((d) => {
      const t = d.surfaces.find((x) => x.id === board);
      if (!t?.board) return;
      const made = addLiveCard(t.board, { live: from, title });
      if (typeof made !== "string") t.board = made.board;
    }, `Put a live card of ${title} on ${s.title}`);
    say(`${title} is on ${s.title} as a live card.`);
  };
  /* Which apps this server has and has switched on: an app that is not there is not offered, since sending to it could
     only open a window that says so. Unknown until it is read (and then everything is offered, as before). */
  const [usable, setUsable] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let live = true;
    fetch("/api/settings").then((r) => r.json()).then((s: { tools?: { installed?: Record<string, boolean>; config?: Record<string, { enabled?: boolean } | undefined> } }) => {
      if (!live) return;
      const out: Record<string, boolean> = {};
      for (const mode of Object.keys(WORKSPACE_MODES)) out[mode] = s?.tools?.installed?.[mode] !== false && s?.tools?.config?.[mode]?.enabled !== false;
      setUsable(out);
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const appsFor = (id: string): WorkspaceMode[] => {
    const src = sourceOf(id);
    return src?.file ? takersOf(src.file, src.mode).filter((mode) => usable[mode] !== false || hosted.some((w) => w.mode === mode)) : [];
  };
  useEffect(() => {
    if (!linkMenu) return;
    const shut = (e: Event) => { if (!(e.target as HTMLElement | null)?.closest?.(".pa-link-menu, .pa-link-dot")) setLinkMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setLinkMenu(null); };
    document.addEventListener("pointerdown", shut, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", shut, true); document.removeEventListener("keydown", key); };
  }, [linkMenu]);
  const startLink = (id: string) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    const board = root.current;
    if (e.button !== 0 || !board) return;
    e.stopPropagation();
    linkDragged.current = false;
    const dot = e.currentTarget;
    const takes = new Set(appsFor(id));
    const joins = new Set(liveFor(id));
    const boards = new Set(boardsFor(id));
    const at = (cx: number, cy: number) => { const r = board.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
    const d = dot.getBoundingClientRect();
    const from = at(d.left + d.width / 2, d.top + d.height / 2);
    const start = { x: e.clientX, y: e.clientY };
    /** The window under the pointer, any; and the one this can be sent to. */
    const anyAt = (cx: number, cy: number) => {
      const win = document.elementFromPoint(cx, cy)?.closest<HTMLElement>(".pw-engine");
      const work = hosted.find((w) => w.id === win?.dataset.work);
      return work && work.id !== id ? work : null;
    };
    const windowAt = (cx: number, cy: number) => { const work = anyAt(cx, cy); return work && (joins.has(work.id) || takes.has(work.mode)) ? work : null; };
    /** A board under the pointer that takes the work as a live card. */
    const boardAt = (cx: number, cy: number) => {
      const b = document.elementFromPoint(cx, cy)?.closest<HTMLElement>(".pa-surface")?.dataset.surface;
      return b && boards.has(b) ? b : null;
    };
    dot.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!linkDragged.current && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
      if (!linkDragged.current) { linkDragged.current = true; setLinkMenu(null); holdBoard(true); }
      setLink({ from: id, sx: from.x, sy: from.y, ...at(ev.clientX, ev.clientY), over: windowAt(ev.clientX, ev.clientY)?.id ?? boardAt(ev.clientX, ev.clientY) });
    };
    const up = (ev: PointerEvent) => {
      dot.removeEventListener("pointermove", move); dot.removeEventListener("pointerup", up); dot.removeEventListener("pointercancel", up);
      if (!linkDragged.current) return;
      holdBoard(false);
      setLink(null);
      const onBoard = ev.type === "pointerup" ? boardAt(ev.clientX, ev.clientY) : null;
      if (onBoard) { cardInto(id, onBoard); return; }
      const to = ev.type === "pointerup" ? windowAt(ev.clientX, ev.clientY) : null;
      // A live pair (the one table, S-L2) joins the two; any other taker is sent a copy.
      if (to && joins.has(to.id)) { joinInto(id, to.id); return; }
      if (to) { onLink?.(id, to.mode); return; }
      // Let go on a window that can't take it: said why (S-L6, answer 15), not nothing.
      const over = ev.type === "pointerup" ? anyAt(ev.clientX, ev.clientY) : null;
      const src = over ? sourceOf(id) : null;
      if (over && src) { const a = accepts(src, { kind: over.mode }); if (a.how === "none") say(a.why); }
    };
    dot.addEventListener("pointermove", move); dot.addEventListener("pointerup", up); dot.addEventListener("pointercancel", up);
  };
  /** The nodes on a piece: a white dot at the middle of each of its four sides (the person, 2026-12-14, S-L1). Dragged onto
      another window it links the work there; a click lists where it can go. None when it has nothing to send or nowhere
      it could go. */
  const sideDots = (id: string, title: string) => {
    if (!onLink || (!appsFor(id).length && !liveFor(id).length && !boardsFor(id).length)) return null;
    const label = appsFor(id).length ? `Send ${title} to another window` : `Show ${title} live in another window`;
    return SIDES.map((side) => (
      <button type="button" key={side} className={`pa-link-dot pa-side-dot is-${side}`} data-side={side}
        aria-label={side === "right" ? label : `${label} (${side} side)`} aria-haspopup="menu" aria-expanded={linkMenu?.from === id}
        // One stop for the keyboard: the four are the same control.
        tabIndex={side === "right" ? 0 : -1}
        title="Drag onto another window to put this there, or click to choose where"
        onPointerDown={startLink(id)}
        onClick={(e) => {
          if (linkDragged.current) return;
          const board = root.current;
          if (!board) return;
          const r = board.getBoundingClientRect();
          const d = e.currentTarget.getBoundingClientRect();
          setLinkMenu((open) => (open?.from === id ? null : { from: id, x: d.left - r.left, y: d.bottom - r.top + 6 }));
        }} />
    ));
  };
  const linkTakes = link ? new Set(appsFor(link.from)) : null;
  const linkJoins = link ? new Set(liveFor(link.from)) : null;
  const linkBoards = link ? new Set(boardsFor(link.from)) : null;
  /** One window's work joined into another's (the one table's live pair), from the node or a held drag; a loop is refused
      with the reason (S-L5). */
  const joinInto = (from: string, to: string, range?: string) => {
    const refused = joinRefusal(canvasRef.current.joins ?? [], from, to, windowName);
    if (refused) { say(refused); return; }
    const part = range ? { id: newPartId(canvasRef.current.joins ?? []), range } : undefined;
    edit((d) => { d.joins = addJoin(d.joins ?? [], { from, to, at: Date.now(), ...(part ? { part } : {}) }); },
      part ? `Linked ${partName(part)} of ${windowName(from)} into ${windowName(to)}` : `Joined ${windowName(from)} into ${windowName(to)}`);
    onJoined?.(from, to);
  };

  /* Link mode (S-L1a, LK-2): Link to… in a piece's menu lights the windows that can take its work and dims the rest; a click or
     a tap on a lit one makes the link (live where the table has it, otherwise a copy), and a row of their names at the top of
     the board is the same choice for the keyboard and a phone. Anything else, or Escape, leaves it. */
  const [linking, setLinking] = useState<string | null>(null);
  /** A part being linked (LK-5): the cells picked in the sheet, which go only where a live link can take them. */
  const linkingPart = useRef<string | null>(null);
  const linkingTakes = linking ? new Set(appsFor(linking)) : null;
  const linkingJoins = linking ? new Set(liveFor(linking)) : null;
  const linkingBoards = linking ? new Set(boardsFor(linking)) : null;
  /** Where link mode can end: the windows on the board that take the work, then the apps that would open a copy. */
  const linkChoices = (from: string, range?: string | null) => {
    const into = liveFor(from);
    if (range) return into.map((to) => ({ key: to, label: pieceName(to), mode: hosted.find((w) => w.id === to)?.mode, pick: () => joinInto(from, to, range) }));
    const apps = appsFor(from);
    const open = hosted.filter((w) => w.id !== from && !into.includes(w.id) && apps.includes(w.mode));
    const rest = apps.filter((mode) => !hosted.some((w) => w.mode === mode));
    return [
      ...into.map((to) => ({ key: to, label: pieceName(to), mode: hosted.find((w) => w.id === to)?.mode, pick: () => joinInto(from, to) })),
      ...boardsFor(from).map((b) => ({ key: b, label: pieceName(b), mode: undefined, pick: () => cardInto(from, b) })),
      ...open.map((w) => ({ key: w.id, label: pieceName(w.id), mode: w.mode, pick: () => onLink?.(from, w.mode) })),
      ...rest.map((mode) => ({ key: mode, label: `${WORKSPACE_MODES[mode].name} (opens it)`, mode, pick: () => onLink?.(from, mode) })),
    ];
  };
  const startLinking = (from: string, range?: string) => {
    if (!linkChoices(from, range).length) {
      const src = sourceOf(from);
      say(range ? `Those cells can go into a Documents or Presentations window: open one on the canvas first.`
        : src ? `${pieceName(from)} has nowhere to go on this canvas yet.` : "That piece has nothing to link.");
      return;
    }
    setLinkMenu(null);
    linkingPart.current = range ?? null;
    setLinking(from);
    say(range ? `Pick where the cells ${range.replace(/^.*!/, "")} go. Escape to stop.` : `Pick where ${pieceName(from)} goes. Escape to stop.`);
  };
  /** A window picked in link mode: linked when it takes the work, otherwise the reason, and the mode ends either way. */
  const pickLinked = (to: HostedWork) => {
    const from = linking, range = linkingPart.current;
    setLinking(null);
    linkingPart.current = null;
    if (!from) return;
    if (liveFor(from).includes(to.id)) { joinInto(from, to.id, range ?? undefined); return; }
    if (range) { say(`${windowName(to.id)} can't show those cells live.`); return; }
    if (appsFor(from).includes(to.mode)) { onLink?.(from, to.mode); return; }
    const src = sourceOf(from);
    if (src) { const a = accepts(src, { kind: to.mode }); say(a.how === "none" ? a.why : `${windowName(to.id)} can't take it.`); }
  };
  useEffect(() => {
    if (!linking) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setLinking(null); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [linking]);

  /* A piece with no title bar (docs/PANACEA-SPEC.md, section 3) has its board actions in its menu: Maximise, Close (which
     always asks, S-W8), Link to… (the node's own list), Rename (its handle's name becomes a field). */
  const windowlessKey = hosted.filter((w) => isWindowless(w.mode)).map((w) => `${w.id}:${w.key}`).join("|");
  const boardActs = useRef({ onWindowFull, isMaxed, onCloseWork, onJumpWork, startLinking });
  boardActs.current = { onWindowFull, isMaxed, onCloseWork, onJumpWork, startLinking };
  /* Each piece's menu offers Link to… only while its work has somewhere to go (S-M6): told by the board, which knows. */
  const linkAbleKey = hosted.map((w) => `${w.key}:${onLink ? linkChoices(w.id).length > 0 : false}`).join("|");
  useEffect(() => {
    for (const part of linkAbleKey.split("|")) { const i = part.lastIndexOf(":"); if (i > 0) setPieceStatus(part.slice(0, i) as PieceKey, { links: part.slice(i + 1) === "true" }); }
  }, [linkAbleKey]);
  /** How many other pieces show this window's work (its joins out), for the close question (S-W8). */
  const joinsNow = useRef(canvas.joins ?? []);
  joinsNow.current = canvas.joins ?? [];
  const shownIn = (key: PieceKey) => joinsNow.current.filter((j) => j.from === `engine:${key}`).length;
  useEffect(() => {
    const offs = hostedRef.current.filter((w) => isWindowless(w.mode)).map((work) => onPieceAction(work.key, (action, arg) => {
      const a = boardActs.current;
      const title = (pieceStatusOf(work.key).name || workName(root.current, hostedRef.current.find((w) => w.id === work.id) ?? work)).replace(/\.(docx|pptx|xlsx|pdf)$/i, "");
      if (action === "max") { a.onWindowFull(work.id, !a.isMaxed(work.id)); a.onJumpWork?.(work.mode); return true; }
      if (action === "close") { void closeAsking(work.key, title, joinsNow.current.filter((j) => j.from === work.id).length, () => a.onCloseWork?.(work.key)); return true; }
      if (action === "rename") { setPieceStatus(work.key, { renaming: true }); return true; }
      if (action === "linkto") { boardActs.current.startLinking(work.id); return true; }
      if (action === "linkpart" && typeof arg === "string" && PART_RANGE.test(arg)) { boardActs.current.startLinking(work.id, arg); return true; }
      return false;
    }));
    return () => offs.forEach((off) => off());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-registered when the windowless pieces change; the rest is read live
  }, [windowlessKey]);

  // ------------------------------------------------------ windows joined --
  /* A join (joins.ts) is the person's own: one window dragged onto another and let go. It is drawn as a thick solid
     arrow from the window whose work goes in to the one it goes into (S-L5), with a round end at the source, unlike a
     sent copy, which leaves no line, and has an Unjoin button halfway. Drawn under the windows, so it never takes a click meant
     for one. */
  const joinLines = (canvas.joins ?? []).flatMap((j, i, all) => {
    const a = engineBoxes[j.from], b = engineBoxes[j.to];
    /* Several parts of one sheet in one window (LK-5) share the line: each has its own chip, one step along it from the last. */
    const nth = all.slice(0, i).filter((o) => o.from === j.from && o.to === j.to).length;
    if (!a || !b) return [];
    // From a side's middle to a side's middle: where the dots are (S-L1).
    const { p, q } = sideLink(a, b);
    // The arrowhead at the receiver: a point at its edge, along the line from the source.
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
    const head = (side: number) => `${q.x - ux * 14 / z + side * uy * 7 / z},${q.y - uy * 14 / z - side * ux * 7 / z}`;
    const step = nth * 26 / z;
    return [{ key: joinKeyOf(j), from: j.from, to: j.to, part: j.part, p, q, mid: { x: (p.x + q.x) / 2 + ux * step, y: (p.y + q.y) / 2 + uy * step }, arrow: `${q.x},${q.y} ${head(1)} ${head(-1)}` }];
  });
  /* A join whose source window is closed (S-L9, LK-10): the receiver keeps the table as it was last, and says so on its top
     edge, "Sheets closed"; opening Sheets again draws the line and the table follows it again. */
  const closedJoins = (canvas.joins ?? []).flatMap((j) => {
    const b = engineBoxes[j.to];
    if (!b || hosted.some((w) => w.id === j.from)) return [];
    return [{ key: joinKeyOf(j), from: j.from, to: j.to, part: j.part, at: { x: b.x + b.w / 2, y: b.y } }];
  });
  const unjoin = (from: string, to: string, how: "copy" | "unlink", part?: Part) => {
    onEndJoin?.(from, to, how, part?.id);
    const what = part ? `${partName(part)} of ${windowName(from)}` : windowName(from);
    edit((d) => { d.joins = removeJoin(d.joins ?? [], from, to, part?.id); if (!d.joins.length) delete d.joins; },
      how === "copy" ? `Made ${windowName(to)}'s copy of ${what} its own` : `Unjoined ${what} from ${windowName(to)}`);
  };
  /** A join's own menu (S-L8, LK-9): from a click, a right-click or the keys on its chip halfway along the line. */
  const [joinMenu, setJoinMenu] = useState<{ from: string; to: string; part?: Part; x: number; y: number } | null>(null);
  const openJoinMenu = (e: React.MouseEvent<HTMLElement>, from: string, to: string, part?: Part) => {
    e.preventDefault();
    e.stopPropagation();
    const r = root.current!.getBoundingClientRect(), c = e.currentTarget.getBoundingClientRect();
    setJoinMenu({ from, to, part, x: c.left - r.left, y: c.bottom - r.top + 4 });
  };
  /** A window being dragged that can be joined into another: which one it is over, and whether letting go joins them. */
  const [joinDrag, setJoinDrag] = useState<{ from: string; over: string | null; armed: boolean } | null>(null);
  const dot = GRID * 1.5 * z;
  const bg = {
    backgroundSize: `${dot}px ${dot}px`,
    backgroundPosition: `${-view.x * z}px ${-view.y * z}px`,
  };
  /** Take a window by its title strip, with a mouse or a finger: it comes over the rest and goes where it is put. */
  const moveWindow = (e: ReactPointerEvent<HTMLElement>, work: HostedWork, box: { x: number; y: number; w: number; h: number }) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button,a,input,select,textarea,[role='button']") || enginePins.has(work.id)) return;
    e.preventDefault(); e.stopPropagation(); interacted.current = true; holdBoard(true);
    raiseIt(work.id);
    const target = e.currentTarget; target.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, zoom: viewRef.current.zoom };
    /* Hovering to join: held over a window it can be joined into for a moment, that window lights and says what letting
       go does; let go there and the two are joined (the dragged window goes back where it was). Moving off, or Escape,
       and nothing is joined. */
    const targets = hostedRef.current.filter((w) => canJoin(work.id, w.id)).map((w) => w.id);
    let over: string | null = null, armed = false, dwell = 0;
    if (targets.length) {
      setJoinDrag({ from: work.id, over: null, armed: false });
      // Escape has to reach this page: an editor's frame that has the keys would keep it.
      if (document.activeElement instanceof HTMLIFrameElement) document.activeElement.blur();
    }
    const overAt = (event: PointerEvent): string | null => {
      const r = root.current?.getBoundingClientRect(), v = viewRef.current;
      if (!r) return null;
      const x = v.x + (event.clientX - r.left) / v.zoom, y = v.y + (event.clientY - r.top) / v.zoom;
      return targets.find((id) => { const b = engineBoxesRef.current[id]; return b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }) ?? null;
    };
    const move = (event: PointerEvent) => {
      setEngineBoxes((before) => ({ ...before,
        [work.id]: { ...box, x: box.x + (event.clientX - start.x) / start.zoom, y: box.y + (event.clientY - start.y) / start.zoom } }));
      if (!targets.length) return;
      const now = overAt(event);
      if (now === over) return;
      over = now; armed = false; window.clearTimeout(dwell);
      setJoinDrag({ from: work.id, over, armed: false });
      if (now) dwell = window.setTimeout(() => { armed = true; setJoinDrag({ from: work.id, over: now, armed: true }); }, JOIN_DWELL_MS);
    };
    const end = () => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
      window.clearTimeout(dwell); holdBoard(false);
      if (targets.length) setJoinDrag(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation();
      end();
      if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
      setEngineBoxes((before) => ({ ...before, [work.id]: box }));
    };
    const up = (event: PointerEvent) => {
      end();
      const dx = (event.clientX - start.x) / start.zoom, dy = (event.clientY - start.y) / start.zoom;
      if (armed && over && event.type === "pointerup") {
        const to = over;
        setEngineBoxes((before) => ({ ...before, [work.id]: box }));
        // A loop (this window's receiver already goes into it) is refused at the drop, with the reason (S-L5).
        joinInto(work.id, to);
        return;
      }
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      edit((d) => { placeWindow(d.windows ?? (d.windows = []), work.id, { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }, { front: true }); }, `Moved ${work.title}`);
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
  };
  return (
    <div
      ref={root}
      className={`pa-board${view.zoom <= FAR_ZOOM ? " is-far" : ""}`}
      style={bg}
      tabIndex={-1}
      onPointerDown={(e) => { if (linking && e.target === e.currentTarget) setLinking(null); onGridDown(e); }}
      onPointerUp={boardHold.props.onPointerUp}
      onPointerCancel={boardHold.props.onPointerCancel}
      onContextMenu={onBoardMenu}
      // The menu key (or Shift+F10) on the board itself opens its menu, in the middle of what can be seen (S-Y1).
      onKeyDown={(e) => {
        // Escape lets go of several picked pieces (S-C5a).
        if (e.key === "Escape" && picked.length > 1 && !(e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) { setPicked([]); setManyMenu(null); return; }
        if (e.target !== e.currentTarget || (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10"))) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        const sx = r.width / 2, sy = workViewport(e.currentTarget).height / 3;
        setSummon(null);
        setBoardMenu({ sx, sy, x: sx, y: sy, at: toWorld(r.left + sx, r.top + sy) });
      }}
      // The click that ends a hold must not also start a marquee or open anything.
      onClickCapture={boardHold.props.onClickCapture}
      // The canvas pans by its view, never by scrolling: a focus or scrollIntoView inside it must not shift it.
      onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) e.preventDefault(); }}
      onDrop={onDrop}
      aria-label="The canvas: right-click for its menu, drop a photo or a table"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{said}</div>
      <div className={`pa-world${glide ? " is-glide" : ""}`} style={{ transform: `translate(${-view.x * z}px, ${-view.y * z}px) scale(${z})`, ["--pa-z" as string]: z }}>
        {joinLines.length > 0 && <>
          <svg className="pa-joins" width="1" height="1" aria-hidden="true">
            {joinLines.map((l) => (
              <g key={l.key} className={`pa-join${litEnd(l.from) || litEnd(l.to) ? " is-lit" : ""}`} data-join={l.key}>
                <line x1={l.p.x} y1={l.p.y} x2={l.q.x} y2={l.q.y} vectorEffect="non-scaling-stroke" />
                <circle cx={l.p.x} cy={l.p.y} r={6 / z} />
                <polygon points={l.arrow} />
              </g>
            ))}
          </svg>
          {joinLines.map((l) => (
            <button type="button" key={l.key} className={`pa-join-chip${litEnd(l.from) || litEnd(l.to) ? " is-lit" : ""}`} data-join={l.key}
              style={{ left: l.mid.x, top: l.mid.y, transform: `translate(-50%, -50%) scale(${1 / z})` }}
              title={`${l.part ? `The cells ${partName(l.part)} of ` : ""}${windowName(l.from)} ${l.part ? "are" : "is"} linked into ${windowName(l.to)}. Click for Go to source, Make a copy or Unlink.`}
              aria-label={`Join of ${l.part ? `${partName(l.part)} of ` : ""}${windowName(l.from)} into ${windowName(l.to)}`} aria-haspopup="menu"
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openJoinMenu(e, l.from, l.to, l.part)} onContextMenu={(e) => openJoinMenu(e, l.from, l.to, l.part)}>
              {/* The grouped dots, no words (the person, 2026-12-14): a click or right-click opens the line's menu. */}
              <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true" focusable="false">
                <circle cx="5.5" cy="3.5" r="1.4" /><circle cx="10.5" cy="3.5" r="1.4" /><circle cx="5.5" cy="8" r="1.4" />
                <circle cx="10.5" cy="8" r="1.4" /><circle cx="5.5" cy="12.5" r="1.4" /><circle cx="10.5" cy="12.5" r="1.4" />
              </svg>
            </button>
          ))}
        </>}
        {closedJoins.map((l) => (
          <span key={l.key} role="status" className="pa-join-chip is-closed" data-join={l.key}
            style={{ left: l.at.x, top: l.at.y, transform: `translate(-50%, -50%) scale(${1 / z})` }}
            title={`${windowName(l.from)} is closed: what it shows in ${windowName(l.to)} stays as it was until ${windowName(l.from)} is opened again.`}>
            <span>{windowName(l.from)} closed</span>
          </span>
        ))}
        <div className="pa-wins">{hosted.map((work) => {
          const box = engineBoxes[work.id];
          if (!box) return null;
          const z = canvas.windows?.find((w) => w.id === work.id)?.z ?? 0;
          const windowless = isWindowless(work.mode);
          return <section key={work.id} className={`pw-engine${windowless ? " is-windowless" : ""}${enginePins.has(work.id) ? " is-pinned" : ""}${isMaxed(work.id) ? " is-max" : ""}${takeover === work.id ? " is-takeover" : ""}${activeWin === work.id ? " is-active" : ""}`} data-engine={work.mode} data-name={work.title}
            data-link={linking ? (linking === work.id ? undefined : linkingTakes?.has(work.mode) || linkingJoins?.has(work.id) ? "takes" : "no")
              : !link || link.from === work.id ? undefined : link.over === work.id ? "over" : linkTakes?.has(work.mode) || linkJoins?.has(work.id) ? "takes" : "no"}
            data-join={!joinDrag ? undefined : joinDrag.from === work.id ? (joinDrag.over ? "dragging" : undefined)
              : !canJoin(joinDrag.from, work.id) ? undefined : joinDrag.over === work.id ? (joinDrag.armed ? "armed" : "near") : "takes"}
            data-work={work.id} data-piece-title={work.title} style={{ left: box.x, top: box.y, width: box.w, height: box.h, zIndex: z + 1, ...(phone ? { maxWidth: "calc(100vw - 16px)" } : {}) }} aria-label={`${work.title} work surface`}
            /* Working in a window is not holding the view (only panning, zooming or dragging is): Follow still brings the
               agent's next window into view after the person has pressed a button in this one. */
            onPointerDownCapture={(e) => { if (e.isTrusted) { onJumpWork?.(work.mode); raiseIt(work.id); } setActiveWin(work.id); }}
            onPointerEnter={() => setHoverWin(work.id)} onPointerLeave={() => setHoverWin((was) => (was === work.id ? null : was))}
            /* The app's own bar (the file's name) is the window's title strip too: taken anywhere that is not a control, it moves the window. */
            onPointerDown={(e) => { if ((e.target as HTMLElement).closest(".pw-engine-body .pdf-bar, .pw-engine-body .app-bar")) moveWindow(e, work, box); }}>
            {windowless && <PieceHandle mode={work.key} title={workName(root.current, work)} icon={workIcon(work.mode)} zoom={view.zoom} node={null} onGrab={(e) => moveWindow(e, work, box)}
              onMaximize={() => { onWindowFull(work.id, !isMaxed(work.id)); onJumpWork?.(work.mode); }} />}
            {windowless && !isMaxed(work.id) && pieceEdges((e) => moveWindow(e, work, box))}
            {!isMaxed(work.id) && sideDots(work.id, work.title)}
            {/* In link mode a click anywhere on the window picks it, its editor's frame included, which would keep the click. */}
            {linking && linking !== work.id && (
              <button type="button" className="pw-link-catch" tabIndex={-1} aria-label={`Link to ${work.title}`}
                onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); pickLinked(work); }} />
            )}
            {!windowless && <header className="pw-engine-head" onPointerDown={(e) => moveWindow(e, work, box)}>
              <span className="pw-engine-ico">{workIcon(work.mode)}</span><b>{work.title}</b><span className="spacer" />
              <button type="button" aria-label={isMaxed(work.id) ? `Restore ${work.title}` : `Maximise ${work.title}`} aria-pressed={isMaxed(work.id)}
                title={isMaxed(work.id) ? "Restore" : "Maximise"}
                onClick={() => { onWindowFull(work.id, !isMaxed(work.id)); onJumpWork?.(work.mode); }}>{isMaxed(work.id) ? <IconMinimize size={14} /> : <IconMaximize size={14} />}</button>
              {takeover !== work.id && <button type="button" aria-pressed={enginePins.has(work.id)} aria-label={`${enginePins.has(work.id) ? "Unpin" : "Pin"} ${work.title} work`}
                title={enginePins.has(work.id) ? "Unpin" : "Pin"} onClick={() => setEnginePins((before) => {
                const next = new Set(before); if (next.has(work.id)) next.delete(work.id); else next.add(work.id); return next;
              })}>{enginePins.has(work.id) ? "Unpin" : "Pin"}</button>}
              {onCloseWork && <button type="button" aria-label={`Close ${work.title} work`}
                onClick={() => { void closeAsking(work.key, work.title, shownIn(work.key), () => onCloseWork(work.key)); }}><IconX size={14} /></button>}
            </header>}
            {joinDrag && joinDrag.over === work.id && (
              <div className={`pa-join-drop${joinDrag.armed ? " is-armed" : ""}`} role="status">
                <span>{joinDrag.armed ? joinOffer(joinDrag.from, work.id) : "Hold here to join"}</span>
              </div>
            )}
            <div className="pw-engine-body"><EngineFrameScope id={work.id} full={isMaxed(work.id)} onFull={onWindowFull}>{work.content}</EngineFrameScope></div>
            <i className="pa-resize" role="presentation" title="Drag to resize" onPointerDown={engineResize(work.id)} />
          </section>;
        })}</div>
        {canvas.surfaces.map((s) => {
          const d = tileDrag && (tileDrag.id === s.id || tileDrag.ids?.includes(s.id)) ? tileDrag : null;
          return (
          <section
            key={s.id}
            className={`pa-surface is-${s.kind} is-windowless${canvas.focus === s.id ? " is-focus" : ""}${picked.includes(s.id) ? " is-picked" : ""}${d ? " is-moving" : ""}${isMaxed(s.id) ? " is-max" : ""}${lit?.has(s.id) ? " is-touched" : ""}`}
            data-surface={s.id}
            data-piece-title={s.title}
            data-link={linking ? (linking === s.id ? undefined : linkingBoards?.has(s.id) ? "takes" : "no")
              : !link || link.from === s.id ? undefined : link.over === s.id ? "over" : linkBoards?.has(s.id) ? "takes" : "no"}
            tabIndex={0}
            style={{ left: s.x + (d?.dx ?? 0), top: s.y + (d?.dy ?? 0), width: s.w + (d?.dw ?? 0), height: s.h + (d?.dh ?? 0) }}
            onPointerDown={(e) => {
              // In link mode a lit board takes the work as a live card, wherever on it the click lands.
              if (linking && linkingBoards?.has(s.id)) { e.preventDefault(); e.stopPropagation(); const from = linking; setLinking(null); cardInto(from, s.id); return; }
              if (!(e.target as HTMLElement).closest("button")) {
                if (e.isTrusted) onJumpWork?.("panacea");
                if (canvas.focus !== s.id) onFocus(s.id);
              }
              // A finger held on the piece picks it, and the "⋯" on it offers the menu.
              if (!(e.target as HTMLElement).closest("button")) surfaceHold.props.onPointerDown(e);
            }}
            onPointerMove={surfaceHold.props.onPointerMove}
            onPointerUp={surfaceHold.props.onPointerUp}
            onPointerCancel={surfaceHold.props.onPointerCancel}
            onClickCapture={surfaceHold.props.onClickCapture}
            onContextMenu={(e) => {
              // Typing in a piece keeps the browser's own menu (spelling, paste).
              if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
              e.preventDefault(); e.stopPropagation();
              menuOn(s.id, e.clientX, e.clientY);
            }}
            onKeyDown={(e) => {
              // On the piece itself (not a cell or a field in it): F2 renames it, Delete removes it (asking first, S-W8),
              // the keys its menu shows beside Rename and Remove (S-S4).
              if (e.target === e.currentTarget && !phone) {
                if (e.key === "F2") { e.preventDefault(); setRenamingSurface(s.id); return; }
                if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); removeAsking(s); return; }
                // Arrows move it a grid step, Shift+arrows size it (S-Y1); each press is one undoable step.
                const step = ARROWS[e.key];
                if (step && !e.ctrlKey && !e.metaKey && !e.altKey) {
                  e.preventDefault(); e.stopPropagation();
                  maxed.current.delete(s.id);
                  const size = e.shiftKey;
                  edit((d) => {
                    const t = d.surfaces.find((x) => x.id === s.id);
                    if (!t) return;
                    if (size) { t.w = Math.max(MIN_TILE.w, snap(t.w + step[0] * GRID)); t.h = Math.max(MIN_TILE.h, snap(t.h + step[1] * GRID)); }
                    else { t.x = snap(t.x + step[0] * GRID); t.y = snap(t.y + step[1] * GRID); }
                  }, `${size ? "Resized" : "Moved"} ${s.title}`);
                  return;
                }
              }
              if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
              if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
              e.preventDefault();
              const b = e.currentTarget.getBoundingClientRect();
              openPieceMenuAt(s.id, b.left + 24, b.top + 24);
            }}
            aria-label={`${s.title}, ${KINDS[s.kind].noun}: right-click for its menu`}
            >
            {/* A piece has no title bar on a desktop (docs/PANACEA-SPEC.md, section 3): a handle while the person is in it, and
                everything else in its right-click menu. A phone keeps the bar until the phone pass. */}
            {/* A phone has the same handle, shown once a tap picks the piece (S-F1, S-W2, NA-9); its menu is the long press. */}
            <SurfaceHandle name={s.title} meta={KINDS[s.kind].meta(s)} icon={s.kind === "image" ? <IconImage size={14} /> : s.kind === "data" ? <IconTable size={14} /> : <IconGrid size={14} />}
              zoom={view.zoom} node={null} renaming={renamingSurface === s.id}
              onRenamed={(name) => { setRenamingSurface(null); if (name) edit((d) => { const t = d.surfaces.find((x) => x.id === s.id); if (t) t.title = name.slice(0, 80); }, `Renamed ${s.title} to ${name}`); }}
              onGrab={surfaceGesture(s, "move")} onMenu={(x, y) => menuOn(s.id, x, y)}
              onMaximize={() => { maximize(s.id, "surface"); rerender((n) => n + 1); }} />
            {!phone && s.kind !== "board" && !isMaxed(s.id) && pieceEdges(surfaceGesture(s, "move"))}
            {!isMaxed(s.id) && sideDots(s.id, s.title)}
            <div className="pa-surface-body">
              <SurfaceView surface={s} onSize={(px) => onSurfaceSize(s, px)} />
            </div>
            <i className="pa-resize" role="presentation" title="Drag to resize" onPointerDown={surfaceGesture(s, "size")} />
          </section>
          );
        })}
        {canvas.panels.map((p) => (
          <PanelCard
            key={p.id}
            panel={p}
            selected={selected.has(p.id)}
            fresh={fresh.has(p.id)}
            offset={drag?.ids.has(p.id) ? { dx: drag.dx, dy: drag.dy } : null}
            width={widen?.id === p.id ? widen.w : null}
            actions={panelActions}
            picked={picked.includes(p.id)}
            onMenu={(cx, cy) => {
              const r = root.current?.getBoundingClientRect();
              if (!r) return;
              setSummon(null); setBoardMenu(null); setPieceMenu(null);
              setPanelMenu({ id: p.id, x: Math.max(8, cx - r.left), y: Math.max(8, cy - r.top) });
            }}
            onPress={(e) => press(e)}
            onTravel={surfaceHold.props.onPointerMove}
            onRelease={surfaceHold.props.onPointerUp}
            onCancel={surfaceHold.props.onPointerCancel}
            onClickCapture={surfaceHold.props.onClickCapture}
          />
        ))}
        {marquee && (
          <div className="pa-marquee" style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} />
        )}
      </div>
      {boardMenu && (() => {
        const at = boardMenu.at;
        const piece = (id: string) => () => { const r = blankPiece(id); if (r) onPick(r, at); };
        const pieces = canvas.surfaces.length + hosted.length;
        const items: BoardMenuItem[] = [
          // New is four short groups, the same list everywhere (lib/panacea/newWork.ts, S-C3a). An app this server does not
          // have, or has switched off, is left out; a kind with nothing to start from here is left out too.
          { label: "New", icon: <IconPlus size={15} />, items: NEW_GROUPS.flatMap((g) => g.entries.flatMap((e) => {
            const act = e.kind === "board" ? piece(BOARD_PIECE)
              : e.kind === "flowchart" ? piece(FLOWCHART_PIECE)
              : e.kind === "docx" || e.kind === "xlsx" || e.kind === "pptx" ? (onNewFile ? () => onNewFile(e.kind as NewFileKind) : null)
              : onNewWork && (e.mode === "panacea" || usable[e.mode] !== false) ? () => onNewWork?.(e) : null;
            if (!act) return [];
            const icon = e.kind === "board" ? <IconGrid size={15} /> : e.kind === "flowchart" ? <IconOrg size={15} /> : e.kind === "table" ? <IconTable size={15} /> : workIcon(e.mode);
            return [{ label: e.label, icon, act, heading: g.name }];
          })) },
          ...(onOpenFile ? [{ label: "Open file…", icon: <IconFolder size={15} />, act: onOpenFile }] : []),
          // What Ctrl+V does on the canvas, from the menu (S-C3): a picture or file becomes a piece, rows a table, words a page.
          { label: "Paste", icon: <IconCopy size={15} />, act: () => { void pasteAt(at); }, keys: shortcut("paste") },
          // The canvas kept as a file and opened again (S-C3c): in this menu, not on the screen. Save only once there is work to keep.
          ...(onLoadCanvas ? [{ label: "Load canvas…", icon: <IconFolder size={15} />, act: onLoadCanvas }] : []),
          ...(onSaveCanvas && canvas.surfaces.length + canvas.panels.length > 0 ? [{ label: "Save canvas", icon: <IconSave size={15} />, act: onSaveCanvas, keys: shortcut("save") }] : []),
          // Only while there are any (S-X11: no bar of their own). Undo is each piece's own, in its menu (decision 3).
          ...(putAway.length ? [{ label: `Put away (${putAway.length})`, icon: <IconRotateCcw size={15} />, items: putAway.slice(0, 12) }] : []),
          ...(history?.removed.length ? [{ label: `Removed (${history.removed.length})`, icon: <IconRotateCcw size={15} />, items: history.removed.map((r) => ({ label: `Bring back ${r.label}`, act: r.act })) }] : []),
          { label: "Add piece…", icon: <IconSparkle size={15} />, act: () => setSummon({ sx: boardMenu.sx, sy: boardMenu.sy, at }), keys: shortcut("add") },
          // Moving around the work only once there is work to move around (CLAUDE.md: controls appear when the work needs them).
          ...(pieces > 0 ? [{ label: "View", icon: <IconMaximize size={15} />, items: [
            { label: "Show all work", act: () => handle.current?.fit() },
            ...(pieces > 1 ? [{ label: "Tidy", icon: <IconTidy size={15} />, act: () => { tidyUp(); onJumpWork?.(followTarget ?? "panacea"); } }] : []),
          ] }] : []),
        ];
        return <BoardMenu x={boardMenu.x} y={boardMenu.y} at={{ x: boardMenu.sx, y: boardMenu.sy }} items={items} onClose={closeBoardMenu} pins="canvas"
          ask={askBoard} />;
      })()}
      {joinMenu && (() => {
        const { from, to, part } = joinMenu;
        const source = hosted.find((w) => w.id === from);
        const close = () => setJoinMenu(null);
        const items: BoardMenuItem[] = [
          ...(source ? [{ label: `Go to ${windowName(from)}`, act: () => { close(); handle.current?.jump(source.id); onJumpWork?.(source.mode); } }] : []),
          { label: "Make a copy", icon: <IconCopy size={16} />, act: () => { close(); unjoin(from, to, "copy", part); } },
          { label: "Unlink", icon: <IconX size={16} />, items: [{ label: `Take the table out of ${windowName(to)}`, act: () => { close(); unjoin(from, to, "unlink", part); } }] },
        ];
        return <BoardMenu x={joinMenu.x} y={joinMenu.y} items={items} label={`${part ? `${partName(part)} of ` : ""}${windowName(from)} into ${windowName(to)}`} onClose={close} />;
      })()}
      {hint && <div className="pa-first-hint pa-chrome" role="status" style={{ left: hint.x, top: hint.y }}>{phone ? "Press and hold for tools" : "Right-click for tools"}</div>}
      {pieceMenu && (() => {
        const s = canvas.surfaces.find((x) => x.id === pieceMenu.id);
        if (!s) return null;
        return <SurfaceMenu surface={s} x={pieceMenu.x} y={pieceMenu.y} at={pieceMenu.at} recipes={recipes} maxed={isMaxed(s.id)}
          sendTo={onLink ? appsFor(s.id) : []}
          onMax={() => { maximize(s.id, "surface"); rerender((n) => n + 1); }}
          onRemove={() => removeAsking(s)}
          onRename={() => setRenamingSurface(s.id)}
          onDuplicate={onDuplicateSurface ? () => onDuplicateSurface(s) : undefined}
          onSend={(mode) => onLink?.(s.id, mode)}
          onLinkTo={onLink && (appsFor(s.id).length || liveFor(s.id).length || boardsFor(s.id).length) ? () => startLinking(s.id) : undefined}
          onSaveCanvas={onSaveCanvas} onLoadCanvas={onLoadCanvas}
          undo={history?.steps[s.id]?.undo ?? null} redo={history?.steps[s.id]?.redo ?? null}
          onUndo={() => history?.onUndo(s.id)} onRedo={() => history?.onRedo(s.id)}
          onClose={closePieceMenu} />;
      })()}
      {manyMenu && (() => {
        const list = canvas.surfaces.filter((t) => picked.includes(t.id));
        if (list.length < 2) return null;
        const close = () => setManyMenu(null);
        const items: BoardMenuItem[] = [
          ...(onDuplicateSurface ? [{ label: "Duplicate each", icon: <IconCopy size={16} />, act: () => { close(); for (const t of list) onDuplicateSurface(t); } }] : []),
          { label: "Line up", items: [
            { label: "Left edges", act: () => { close(); alignPicked("left"); } },
            { label: "Top edges", act: () => { close(); alignPicked("top"); } },
            { label: "In a row", act: () => { close(); alignPicked("row"); } },
          ] },
          { label: `Remove ${list.length} pieces`, icon: <IconX size={16} />, act: () => { close(); removePicked(); } },
        ];
        return <BoardMenu x={manyMenu.x} y={manyMenu.y} items={items} label={`${list.length} pieces`} onClose={close} />;
      })()}
      {panelMenu && (() => {
        const p = canvas.panels.find((x) => x.id === panelMenu.id);
        if (!p) return null;
        const items: BoardMenuItem[] = [
          { label: "Why it's here", controls: () => (
            <div className="pa-why">
              <p>{p.why || "No reason was given."}</p>
              <span className="pa-why-foot"><span>{PANEL_WHO[p.by]}</span></span>
            </div>
          ) },
          ...(p.state !== "draft" ? [{ label: p.pinned ? "Unpin" : "Pin: keep it", act: () => panelActions.pin(p) }] : []),
          ...(holdsWords(p.tree) ? [{ label: p.writes === "agent" ? "You write its words" : "Let Autora write its words", act: () => panelActions.writes(p) }] : []),
          ...(!p.pinned ? [{ label: "Not this", act: () => panelActions.notThis(p) }] : []),
          { label: "Put away", act: () => panelActions.close(p) },
        ];
        return <BoardMenu x={panelMenu.x} y={panelMenu.y} items={items} label={p.title} onClose={() => setPanelMenu(null)} />;
      })()}
      {summon && (
        <Summon
          x={summon.sx}
          y={summon.sy}
          recipes={recipes}
          onClose={() => setSummon(null)}
          onPick={(r) => { setSummon(null); onPick(r, summon.at); }}
        />
      )}
      {(() => {
        /* The dock is always there (S-C1, CV-1): Zoom out, Show all work and Follow, and a button for each piece once there
           are pieces. Tidy only once there is more than one thing to put in rows. A phone's full-screen window has the screen. */
        const pieces = canvas.surfaces.length + hosted.length;
        if (phone && windowFull) return null;
        /* On a phone the buttons stand over a small screen's work, so they are folded into one small button until they
           are wanted: a tap opens them, and they fold away again a moment after one is used or the board is touched. */
        /* One entry per piece (S-C1a, CV-3): up to four are buttons of their own, more fold into the Pieces list, grouped by kind. */
        const unsavedSet = new Set(unsavedModes.split("|"));
        const dockPieces: DockPiece[] = [
          ...canvas.surfaces.map((surface) => ({ id: surface.id, label: surface.title,
            group: surface.kind === "board" ? "Boards" : surface.kind === "image" ? "Photos" : surface.kind === "data" ? "Tables" : surface.kind === "doc" ? "Pages" : "Other",
            icon: surface.kind === "board" ? <IconOrg size={17} /> : workIcon(surface.kind === "image" ? "photo" : surface.kind === "data" ? "sheets" : surface.kind === "doc" ? "pages" : "widget"),
            unsaved: false, jump: () => { handle.current?.jump(surface.id); onFocus(surface.id); onJumpWork?.("panacea"); } })),
          /* Several documents open at once (CV-16) are told apart by their files: "memo.docx (Documents)". */
          ...hosted.map((work) => ({ id: work.id, label: hosted.filter((w) => w.mode === work.mode).length > 1 ? workName(root.current, work) : work.title, hint: workName(root.current, work), group: WORKSPACE_MODES[work.mode].name, icon: workIcon(work.mode),
            unsaved: unsavedSet.has(work.key), jump: () => { handle.current?.jump(work.id); onJumpWork?.(work.mode); } })),
        ];
        const dock = <nav className={`pw-jump-dock pa-chrome${phone ? ` is-phone${dockOpen ? " is-open" : ""}` : ""}`} aria-label="Jump to work"
          onClick={phone ? (event) => { if (!(event.target as HTMLElement).closest(".pw-jump-toggle")) foldDockSoon(); } : undefined}>
        {phone && <button type="button" className="pw-jump-toggle" aria-expanded={dockOpen}
          aria-label={dockOpen ? "Hide the work buttons" : "Show the work buttons"} title={dockOpen ? "Hide" : "Jump to work, zoom out, show all"}
          onClick={() => { window.clearTimeout(dockTimer.current); setDockOpen((open) => !open); }}>{dockOpen ? <IconX size={14} /> : <IconMoreH size={16} />}</button>}
        {dockPieces.length > DOCK_ICONS ? <DockPieces pieces={dockPieces} /> : dockPieces.map((p) => <DockButton key={p.id} piece={p} />)}
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => { handle.current?.zoomOut(); onJumpWork?.(followTarget ?? "panacea"); }}><IconMinus size={16} /></button>
        <button type="button" aria-label="Show all work" title="Show all work" onClick={() => { interacted.current = true; fit(); onJumpWork?.(followTarget ?? "panacea"); }}><IconMaximize size={16} /></button>
        {/* Follow lives in the dock (S-C1a, CV-2): on, the camera goes where the agent works. */}
        {onFollow && !phone && <button type="button" className={`pw-jump-follow${following ? " is-on" : ""}${following && followWaiting ? " is-waiting" : ""}`} aria-label="Follow" aria-pressed={following}
          title={following ? followWaiting ? "Follow waits while you work here, then carries on: press to stop following" : "Following the agent's work: stop following" : "Follow the agent's work"} onClick={onFollow}>
          {following ? <IconEye size={16} /> : <IconEyeOff size={16} />}</button>}
        {pieces > 1 && <button type="button" aria-label="Tidy the layout" title="Tidy: windows and surfaces in rows, none over another" onClick={() => { tidyUp(); onJumpWork?.(followTarget ?? "panacea"); }}><IconTidy size={16} /></button>}
        </nav>;
        return navigationHost ? createPortal(dock, navigationHost) : dock;
      })()}
      {link && (
        <svg className="pa-link-line" aria-hidden="true">
          <line x1={link.sx} y1={link.sy} x2={link.x} y2={link.y} className={link.over ? "is-over" : undefined} />
          <circle cx={link.x} cy={link.y} r={link.over ? 7 : 5} className={link.over ? "is-over" : undefined} />
        </svg>
      )}
      {linkMenu && (() => {
        const apps = appsFor(linkMenu.from);
        const into = liveFor(linkMenu.from);
        const open = apps.filter((mode) => hosted.some((w) => w.mode === mode));
        const rest = apps.filter((mode) => !open.includes(mode));
        const item = (mode: WorkspaceMode) => (
          <button type="button" role="menuitem" key={mode} onClick={() => { setLinkMenu(null); onLink?.(linkMenu.from, mode); }}>
            {workIcon(mode)}<span>{WORKSPACE_MODES[mode].name}</span>
          </button>
        );
        return (
          <div className="pa-link-menu pa-chrome" role="menu" aria-label="Link to" style={{ left: linkMenu.x, top: linkMenu.y }}>
            {into.length > 0 && <span className="pa-link-menu-h">Show live in</span>}
            {into.map((to) => {
              const mode = hosted.find((w) => w.id === to)?.mode;
              return (
                <button type="button" role="menuitem" key={to} onClick={() => { setLinkMenu(null); joinInto(linkMenu.from, to); }}>
                  {mode ? workIcon(mode) : null}<span>{windowName(to)}</span>
                </button>
              );
            })}
            {open.length > 0 && <span className="pa-link-menu-h">Send a copy to</span>}
            {open.map(item)}
            {rest.length > 0 && <span className="pa-link-menu-h">{open.length > 0 ? "Open in" : "Send a copy to"}</span>}
            {rest.map(item)}
          </div>
        );
      })()}
      {linking && (() => {
        const choices = linkChoices(linking);
        return (
          <div className="pa-link-mode pa-chrome" role="toolbar" aria-label={`Link ${pieceName(linking)} to`}>
            <span className="pa-link-mode-h">Link {pieceName(linking)} to</span>
            {choices.map((c, i) => (
              <button type="button" key={c.key} autoFocus={i === 0} onClick={() => { setLinking(null); c.pick(); }}>
                {c.mode ? workIcon(c.mode) : null}<span>{c.label}</span>
              </button>
            ))}
            <button type="button" className="pa-link-mode-x" aria-label="Stop linking" onClick={() => setLinking(null)}><IconX size={14} /></button>
          </div>
        );
      })()}
      {children}
    </div>
  );
}

/** What a window's work is called, for the button that jumps to it: the file's or the song's own name off its strip
    ("Budget.xlsx"), with the app's name when it has none yet. */
function workName(board: HTMLElement | null, work: HostedWork): string {
  const strip = board?.querySelector(`.pw-engine[data-work="${CSS.escape(work.id)}"] .pw-engine-body .pdf-bar`);
  // A window with no bar (a document, workbook, deck or PDF on a desktop) tells its file's name to the piece bus instead.
  const name = (strip?.querySelector<HTMLInputElement>("input.st-song-name")?.value ?? strip?.querySelector(".pdf-bar-name")?.textContent ?? pieceStatusOf(work.key).name ?? "").trim();
  return name && name !== work.title ? `${name} (${work.title})` : work.title;
}

function workIcon(mode: WorkspaceMode): ReactNode {
  const icons: Partial<Record<WorkspaceMode, ReactNode>> = {
    pages: <IconNotebook size={17} />, sheets: <IconTable size={17} />, slides: <IconSlides size={17} />, pdf: <IconFile size={17} />,
    photo: <IconImage size={17} />, video: <IconVideo size={17} />, studio: <IconMusic size={17} />, cad: <IconCube size={17} />,
    game: <IconGame size={17} />, browser: <IconGlobe size={17} />, app: <IconCode size={17} />,
  };
  return icons[mode] ?? <IconSparkle size={17} />;
}
