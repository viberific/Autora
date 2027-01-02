import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { fillRoom, GRID, PANEL_MAX_W, PANEL_MIN_W, snap, surfaceBox, type Canvas, type Panel, type Surface } from "../../lib/panacea/canvas";
import { dropBox } from "../../lib/panacea/drop";
import { SIDES, freePlace, placeWindow, raise as raiseWindow, tidy as tidyBoxes } from "../../lib/panacea/windows";

import { KINDS } from "../../lib/panacea/kinds";
import type { Recipe } from "../../lib/panacea/library";
import { IconEye, IconFolder, IconSave, IconImage, IconOrg, IconPlus, IconTable, IconX, IconFrame, IconTidy, IconGrid, IconRotateCcw, IconCopy, IconPaste, IconSliders, IconArrowRight } from "../Icons";
import { PanelMenu, type PanelsTogether } from "./PanelMenu";
import { PanelCard, type PanelActions } from "./PanelCard";
import { SHEET_MOVED, setCanvasBare } from "./chatLayout";
import { FarCovers } from "./FarCovers";
import { usePhoneRoom } from "./usePhoneRoom";
import { SurfaceView } from "./Surfaces";
import { BOARD_PIECE, FLOWCHART_PIECE, Summon, blankPiece } from "./Summon";
import { BoardMenu, type BoardMenuItem } from "./BoardMenu";
import { FloatingMenu } from "./Floating";
import { usePanacea } from "./context";
import { SurfaceMenu } from "./SurfaceMenu";
import { SeveralMenu } from "./SeveralMenu";
import { workIcon } from "./workIcon";
import type { Edit, Editor } from "./useCanvas";
import { fitWorkView, revealWorkView, type WorkBox } from "../../lib/workspaceViewport";
import type { HostedWork } from "../../lib/workspaceScene";
import { pieceMode, WORKSPACE_MODES, type PieceKey, type WorkspaceMode } from "../../lib/workspace";
import { usePhone } from "../../lib/screen";
import { sure } from "../../lib/sure";
import { useTouched } from "../../lib/touched";
import { onPieceAction, pieceStatusOf, setPieceStatus, useUnsavedModes } from "../../lib/pieceBus";
import type { DockPiece } from "./DockPieces";
import { WorkDock } from "./WorkDock";
import { PhoneWorkMenu } from "./PhoneWorkMenu";
import { useHeaderSlot } from "./headerSlot";
import { PHONE_MENU_SLOT } from "../../lib/workspace";
import { usePieceBar } from "./headerSlot";
import { PieceHandle, SurfaceHandle } from "./PieceHandle";
import { useHoldToSelect } from "../../lib/touchSelect";
import { jumpTo, zoomAt } from "../../lib/panacea/workspace-camera";
import { engineSends, surfaceSends, takersOf, type SentFile } from "../../lib/panacea/flows";
import { NEW_GROUPS, type NewEntry } from "../../lib/panacea/newWork";
import { addJoin, canJoin, joinKeyOf, joinOffer, joinRefusal, newPartId, PART_RANGE, partName, removeJoin, type Part } from "../../lib/panacea/joins";
import { closeAsking, closeManyAsking } from "../../lib/panacea/closeWork";
import { accepts, isSurfaceKind, type PieceKind } from "../../lib/panacea/accepts";
import { addLiveCard } from "../../lib/panacea/board";
import { arrivalNews, linkNews } from "../../lib/panacea/announce";
import { linkLine } from "../../lib/panacea/linkLine";
import { arranged, type Arrange } from "../../lib/panacea/several";
import { followPointer } from "../../lib/panacea/followPointer";
import { shortcut } from "../../lib/panacea/keys";
import { workMiddle, workViewport } from "../../lib/frameCoordinates";
import { useFilled } from "./useFilled";
import { useFollowTo } from "./useFollowTo";
import { EngineFrame, setFullscreen } from "../../lib/fullscreen";
import { USUAL, openingSize } from "../../lib/panacea/openingSize";
import { readJson } from "../../lib/poll";

/** Below this zoom, text on the board cannot be read: Autora's own framing does not go under it for the piece being worked on. */
const READABLE = 0.7;
/** How far in from the board's corner the room for work starts: under the strip a piece's handle stands in. A view is worked out for
    that room as if it began at the corner, then `shifted` to where it does. */
type Inset = { x: number; y: number };
const insetOf = (el: Element, room: { left: number; top: number }): Inset => {
  const at = el.getBoundingClientRect();
  return { x: Math.max(0, room.left - at.left), y: Math.max(0, room.top - at.top) };
};
function shifted<T extends View>(next: T | null, inset: Inset): T | null {
  return next && (inset.x || inset.y) ? { ...next, x: next.x - inset.x / next.zoom, y: next.y - inset.y / next.zoom } : next;
}

interface View { x: number; y: number; zoom: number }

/** How much of one box lies over another. */
const overlapOf = (a: WorkBox, b: WorkBox) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** The smallest a phone shows the work at. Below it a fingertip cannot hit a control (a surface fitted whole into a
    phone's width came out at 0.37, its buttons 10px), so a piece too big to fit is framed from its top-left corner at this
    size and the person pans to the rest, as with any page. */
const PHONE_FLOOR = 0.85;
const PAD = 16, PHONE_PAD = 8;

/** One window's frame (see EngineFrame): a value that changes only with the window's own state, so panning the board
    does not re-render every editor on it. */
function EngineFrameScope({ id, full, onFull, onMenu, children }: { id: string; full: boolean; onFull: (id: string, next: boolean) => void; onMenu: (id: string) => void; children: ReactNode }) {
  const value = useMemo(() => ({ full, setFull: (next: boolean) => onFull(id, next), menuOpened: () => onMenu(id) }), [id, full, onFull, onMenu]);
  return <EngineFrame.Provider value={value}>{children}</EngineFrame.Provider>;
}

/** What the window around it can ask of the board. */
export interface BoardHandle {
  /** Open the picker at the middle of what is on screen. */
  summonHere: () => void;
  /** Show all work without changing any piece's place. */
  fit: () => void;
  jump: (id: string | null, automatic?: boolean) => void;
  /** Bring pieces the person has just put on the canvas into view, whole, unless they are already. */
  bringIn: (ids: readonly string[]) => void;
  /** A file is being opened where the person let it go (a canvas point): its window comes there. Null once it has opened, or not. */
  expect: (at: { x: number; y: number } | null) => void;
  /** The canvas point in the middle of what is on screen: where a file opened from a menu goes. */
  middle: () => { x: number; y: number };
  /** The size an app's new piece opens at here, for one put down somewhere of the person's choosing (a dropped file). */
  opens: (mode: string) => { w: number; h: number };
  /** The canvas's own pieces that are picked (S-C5a), for Copy and Cut. */
  picked: () => string[];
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
const WINDOWLESS = new Set<string>(["pages", "pdf", "sheets", "slides", "studio", "video", "app", "browser", "cad", "game", "photo", "phone", "widget"]);
const isWindowless = (mode: string) => WINDOWLESS.has(mode);
const MAX_ZOOM = 2;
/** A wheel over something on the canvas that scrolls or is an app is that one's. With Ctrl it is a zoom: the app's when it has one (Music,
    and every editor in a frame), else the canvas's, never the browser's of all Autora. */
const takenInside = (e: WheelEvent) => !!(e.target as HTMLElement).closest(".pa-table-wrap, .pa-summon-list, .pa-menu, textarea, .pw-engine, .pa-doc-scroll")
  && (e.defaultPrevented || !(e.ctrlKey || e.metaKey));

/**
 * The canvas: a dotted grid as far as the person cares to go. Drag the grid (or scroll) to pan, Ctrl+scroll or pinch to zoom,
 * right-click for the canvas menu (New, with a Control… under Think & data, or press /), Shift+drag to pick several, drop a
 * file or paste a table to add a piece. Every piece has a handle above it, not a title bar (docs/PANACEA-SPEC.md, S-W2).
 */
export function Board({ canvas, fresh, edit, quiet, loaded = true, hold, recipes, actions, selected, setSelected, onPick, onFocus, onFiles, onLink, onJoined, onPaste, onPasteHere, onRemoveSurface, onDuplicateSurface, onCopySurfaces, onPanels, onSay, onSurfaceSize, onMoved, handle, children,
  hosted = [], ready = true, followTarget, onJumpWork, onCloseWork, navigationHost, onNewFile, onNewWork, onOpenFile, onSaveCanvas, onEndJoin, following = false, followWaiting = false, lit, onFollow, hintFirstPiece = false, onHinted, history, putAway = [] }: {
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
  /** The canvas menu's Paste: whatever was copied last, put where the menu was opened (usePieceClipboard.ts). */
  onPasteHere: (at: { x: number; y: number }) => void;
  onRemoveSurface: (s: Surface) => void;
  /** Duplicate in a native piece's menu: a copy beside it (S-W6). */
  onDuplicateSurface?: (s: Surface) => void;
  /** Copy and Cut for several picked pieces (S-C5a, S-S3): kept, to be put back by Paste. */
  onCopySurfaces?: (ids: readonly string[], cut: boolean) => void;
  /** A line shown to the person for a moment: the answer to something they just did ("Those cannot be linked: …"). */
  onSay?: (text: string) => void;
  /** Several picked panels (Shift+click), from the menu of any of them: put in a group or out of one, and put away. */
  onPanels?: PanelsTogether;
  onSurfaceSize: (s: Surface, px: { w: number; h: number }) => void;
  onMoved: (panel: Panel, box: { x: number; y: number; w: number }) => void;
  handle: MutableRefObject<BoardHandle | null>;
  children?: ReactNode;
  hosted?: readonly HostedWork[];
  ready?: boolean;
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
  /** The outline of a bounded piece moves it too (PANACEA-SPEC S-W4): four thin bands just outside its edges. A board or a
   *  flowchart has no bounds, so it has none; on a phone the card's bar moves it. */
  const pieceEdges = (grab: (e: ReactPointerEvent<HTMLElement>) => void) => (["n", "e", "s", "w"] as const).map((side) =>
    <i key={side} className={`pa-edge is-${side}`} role="presentation" title="Drag to move" onPointerDown={grab} />);
  /** What is left clear around framed work: less on a phone, where every pixel counts. */
  const pad = phone ? PHONE_PAD : PAD;
  const root = useRef<HTMLDivElement>(null);
  /* While a window or a piece is being moved or resized, the editors' frames let the pointer pass (styles.css,
     .pa-board.is-gesturing iframe): a drag that crossed into one of them was taken by it, and the grip let go of nothing. */
  const holdBoard = useCallback((on: boolean) => {
    root.current?.classList.toggle("is-gesturing", on);
    hold(on);
  }, [hold]);
  /* An app maximised on a phone is the Focus card: it fills the room above the conversation's sheet (useFilled,
     lib/frameCoordinates.ts). */
  /** A phone's work menu lives in the header's top right (App.tsx), over a card as well as over the board. */
  const phoneMenuHost = useHeaderSlot(PHONE_MENU_SLOT);
  /** Where the canvas is looked at. A piece that fills the room (`full`, below) has a view of its own, and this one waits for it. */
  const [canvasView, setCanvasView] = useState<View>({ x: -80, y: -60, zoom: 1 });
  const canvasViewRef = useRef(canvasView);
  /** The view that is on the screen, either way. */
  const viewRef = useRef(canvasView);
  /** The piece that fills the room now, if one does. */
  const filling = useRef<string | null>(null);
  const [glide, setGlide] = useState(false);
  const glideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Move the view; `smooth` for a move the person did not make themselves, so it glides instead of jumping. */
  const setView = useCallback((v: View, smooth = false) => {
    canvasViewRef.current = v;
    if (!filling.current) viewRef.current = v;
    setCanvasView(v);
    if (glideTimer.current) clearTimeout(glideTimer.current);
    glideTimer.current = null;
    setGlide(smooth);
    if (smooth) glideTimer.current = setTimeout(() => { glideTimer.current = null; setGlide(false); }, 450);
  }, []);
  /* The board's left edge moves when the conversation beside it is pulled wider or narrower, or the menu folds. The work keeps its place
     on the screen: the view moves by as much. */
  const lastLeft = useRef<number | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const left = el.getBoundingClientRect().left;
      const was = lastLeft.current;
      lastLeft.current = left;
      if (was === null || filling.current || Math.abs(left - was) < 1) return;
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
  /* What the person asked for and did not get, or got somewhere they may not be looking: shown as well as read out (S-L6: refused
     with a one-line reason, never silently). What Autora does on its own is only read out (S-P4: nothing appears by itself). */
  const touched = useTouched();
  const answer = useCallback((text: string) => { if (onSay) onSay(text); else say(text); }, [onSay, say]);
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
   *  at the pointer, and for a held finger where it is. */
  const [boardMenu, setBoardMenu] = useState<{ sx: number; sy: number; x: number; y: number; at: { x: number; y: number } } | null>(null);
  const closeBoardMenu = useCallback(() => setBoardMenu(null), []);
  /* With nothing on the canvas the conversation has the room (S-C3d, S-F1a). A layout effect: both are laid out anew in one frame. */
  const bare = loaded && ready && !hosted.length && !canvas.surfaces.length && !canvas.panels.length;
  useLayoutEffect(() => { setCanvasBare(bare); return () => setCanvasBare(false); }, [bare]);
  const panacea = usePanacea();
  // Ask Autora, at the top of the board's menu: said in the chat, about the board.
  const askBoard = useCallback((text: string) => panacea.ask(`${text}\n\n(Asked from the board's menu.)`,
    { id: "menu:board", title: "Board", tree: { atom: "stack" }, x: 0, y: 0, w: 0, h: 0, state: "live", context: "", why: "", by: "person", at: 0 }), [panacea]);
  const fitted = useRef(false);
  const interacted = useRef(false);
  const canvasRef = useRef(canvas);
  const [engineBoxes, setEngineBoxes] = useState<Record<string, WorkBox>>({});
  const engineBoxesRef = useRef(engineBoxes);
  const hostedRef = useRef(hosted);
  /** The piece that arrived last: what Autora's own framing shows when everything at once would be too small to read. */
  const latest = useRef<string | null>(null), cameLast = useRef<string | null>(null);
  /** A window that has just been opened and not yet brought into view (see the effect that does). */
  const arrived = useRef<string | null>(null);
  const pendingJump = useRef<string | null>(null);
  const hostedKey = hosted.map((work) => work.id).join("|");
  // Before the layout effects below, which ask what is there now: one of them gives a closed piece's room to the next.
  useLayoutEffect(() => { engineBoxesRef.current = engineBoxes; hostedRef.current = hosted; }, [engineBoxes, hosted]);
  /* A phone draws an app's piece, and a table or a page (all of which scroll what is in them), no larger than the room its screen
     has: the box kept with the canvas is shared with larger screens, and is left as it is. Everything that frames, joins or finds
     a piece on screen goes by the box as drawn. With several on its canvas and nothing to use beside them, it shows where they stand. */
  const phoneSize = usePhoneRoom(root, phone);
  const map = phone && canvas.surfaces.length + hosted.length > 1 && !canvas.panels.some((panel) => panel.state === "live" || panel.pinned);
  const drawn = useCallback((box: WorkBox): WorkBox => (phone && phoneSize && !map
    ? { x: box.x, y: box.y, w: Math.min(box.w, phoneSize.width - PHONE_PAD * 2), h: Math.min(box.h, Math.max(280, phoneSize.height - PHONE_PAD * 2)) } : box), [phone, phoneSize, map]);
  const drawnSurface = useCallback((x: Surface): WorkBox => (x.kind === "data" || x.kind === "doc" ? drawn(x) : x), [drawn]);
  const drawnRef = useRef({ drawn, drawnSurface });
  drawnRef.current = { drawn, drawnSurface };
  /* The piece that fills the room for work (Maximise: S-W4, S-W7), kept with the canvas; its own place and size are not touched. On a
     phone the piece being worked on always does (S-F1a), which is this page's alone, and an app maximised takes the whole screen (`takeover`). */
  const [filledHere, setFilledHere] = useState<string | null>(null);
  const asked = phone ? filledHere : canvas.full ?? null;
  const filler = canvas.surfaces.find((s) => s.id === asked) ?? null;
  const full = asked && (filler || hosted.some((w) => w.id === asked)) ? asked : null;
  const filled = useFilled(root, full, full ? filler ?? engineBoxes[full] ?? null : null, filler, phone ? phoneSize : null);
  const filledRef = useRef(filled);
  /** Where its handle stands meanwhile: in the app's header, over its corner. */
  const bar = usePieceBar(root, !!full);
  const view = filled?.view ?? canvasView;
  useLayoutEffect(() => { filling.current = full; filledRef.current = filled; viewRef.current = filled?.view ?? canvasViewRef.current; });
  /** A pan or a zoom by hand: of the canvas, or, while a piece fills the room, a closer look at that piece. */
  const look = useCallback((v: View) => {
    if (!filling.current) setView(v);
    else if (filledRef.current?.look) viewRef.current = filledRef.current.look(v);
  }, [setView]);
  /** A piece's own box on the canvas, an app's or one of the canvas's own; null when it is not on the canvas (yet). */
  const boxOf = useCallback((id: string | null | undefined): WorkBox | null => {
    if (!id) return null;
    const engine = engineBoxesRef.current[id];
    if (engine) return drawnRef.current.drawn(engine);
    const surface = canvasRef.current.surfaces.find((x) => x.id === id);
    return surface ? drawnRef.current.drawnSurface(surface) : null;
  }, []);
  /** The room for work as it is now: its size, where it starts, and the part of the canvas that is in it. */
  const roomNow = useCallback(() => {
    const el = root.current;
    if (!el) return null;
    const { left, top, width, height } = workViewport(el);
    if (width <= 0 || height <= 0) return null;
    const inset = insetOf(el, { left, top }), v = viewRef.current;
    return { width, height, inset, seen: { x: v.x + inset.x / v.zoom, y: v.y + inset.y / v.zoom, w: width / v.zoom, h: height / v.zoom } };
  }, []);
  /** The view that shows these boxes whole, in the room for work. */
  const viewOf = useCallback((boxes: readonly WorkBox[]): View | null => {
    const room = roomNow();
    return room && shifted(fitWorkView(boxes, room, pad), room.inset);
  }, [roomNow, pad]);
  /** The view on one piece: whole. On a phone a piece whose controls would be too small for a finger that way (PHONE_FLOOR) is
      shown from its top-left corner as wide as the screen, and the person pans to the rest, as with any page; a photo is whole. */
  const viewOn = useCallback((box: WorkBox, id: string | null): View | null => {
    const next = viewOf([box]);
    if (!phone || !next || next.zoom >= PHONE_FLOOR || canvasRef.current.surfaces.find((x) => x.id === id)?.kind === "image") return next;
    const room = roomNow();
    if (!room) return next;
    const zoom = Math.min(1, Math.max(PHONE_FLOOR, (room.width - pad * 2) / box.w));
    return shifted({ x: box.x - pad / zoom, y: box.y - pad / zoom, zoom }, room.inset);
  }, [viewOf, roomNow, phone, pad]);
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
  const heldView = () => (interacted.current ? roomNow()?.seen ?? null : null);
  /** Where the file now being opened was let go (S-C7), from the drop until the server has answered. */
  const letGo = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!ready) return;
    const saved = canvas.windows ?? [];
    const ids = hostedKey.split("|").filter(Boolean);
    setEngineBoxes((before) => {
      const next = { ...before };
      let count = Object.keys(next).length;
      for (const id of ids) if (!next[id]) {
        // On a phone it is kept at the usual size and drawn to the screen (`drawn`), so the same chat on a larger one is not a phone's.
        const size = phone ? USUAL : openingSize(id.replace(/^engine:/, "").replace(/~\d+$/, ""), roomNow());
        if (letGo.current && !phone) { next[id] = dropBox(canvasRef.current, id, size, letGo.current); latest.current = id; count += 1; continue; }
        const kept = saved.find((w) => w.id === id);
        if (kept) { next[id] = { x: kept.x, y: kept.y, w: kept.w, h: kept.h }; continue; }
        /* New pieces never land on others (S-C5, CV-12): the next free place on the windows' grid, clear of every window
           and every piece on the canvas, not simply the next place by count. */
        const taken = [...Object.values(next), ...canvas.surfaces, ...canvas.panels.filter((p) => p.state !== "dim").map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h || 240 }))];
        next[id] = { ...freePlace(taken, size, count, heldView()), ...size };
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
  // The room there is for work, for the agent's Tidy: written once it has come to rest, not as a step, and only once there is work.
  const someWork = canvas.panels.length + canvas.surfaces.length + (canvas.windows?.length ?? 0) > 0;
  useEffect(() => {
    if (!quiet || !loaded || !root.current || !someWork) return;
    const el = root.current;
    let rest = 0;
    const measure = () => {
      const r = workViewport(el);
      const w = Math.round(r.width), h = Math.round(r.height);
      const was = canvasRef.current.room;
      if (w < 200 || h < 200 || (was && Math.abs(was.w - w) < 24 && Math.abs(was.h - h) < 24)) return;
      quiet((d) => { d.room = { w, h }; });
    };
    const later = () => { window.clearTimeout(rest); rest = window.setTimeout(measure, 400); };
    measure();
    const watch = new ResizeObserver(later);
    watch.observe(el);
    window.addEventListener(SHEET_MOVED, later);
    return () => { window.clearTimeout(rest); watch.disconnect(); window.removeEventListener(SHEET_MOVED, later); };
  }, [quiet, loaded, someWork]);
  useLayoutEffect(() => { canvasRef.current = canvas; }, [canvas]);
  const boxesOf = useCallback((): WorkBox[] => {
    const current = canvasRef.current;
    const surfaces = current.surfaces.map(drawnRef.current.drawnSurface);
    const panels = current.panels;
    const engines = hostedRef.current.flatMap((work) => boxOf(work.id) ?? []);
    return [...surfaces, ...engines,
      ...panels.filter((panel) => panel.state === "live" || panel.pinned).map((panel) => ({
      x: panel.x, y: panel.y, w: panel.w,
      h: root.current?.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
    }))];
  }, [boxOf]);
  const fitAll = useCallback((smooth = false) => {
    const boxes = boxesOf();
    const next = viewOf(boxes);
    if (!next) return;
    fitted.current = boxes.length > 0;
    setView(next, smooth);
  }, [boxesOf, setView, viewOf]);
  /** A phone's piece has all the room (S-F1a), unless there are panels out to be used beside it. */
  const alone = useCallback(() => phone && !canvasRef.current.panels.some((panel) => panel.state === "live" || panel.pinned), [phone]);
  /* Autora's own framing, used while nobody has taken the camera. Everything is shown while that keeps it readable; once
     it would not, the newest piece is framed with its panels instead, at a size its words can be read. "Show all work"
     is still one press away, and is the person's to ask for. */
  const groupOf = useCallback((id: string): WorkBox[] => {
    const current = canvasRef.current;
    const box = boxOf(id);
    if (!box) return [];
    return [box, ...current.panels.filter((panel) => panel.context === id && (panel.state === "live" || panel.state === "dim" || panel.pinned)).map((panel) => ({
      x: panel.x, y: panel.y, w: panel.w,
      h: root.current?.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
    }))];
  }, [boxOf]);
  /** The view on a piece with the panels that are out for it, or on the piece alone when that is too much to read. */
  const viewAround = useCallback((id: string): View | null => {
    const group = groupOf(id);
    if (!group.length) return null;
    const together = group.length > 1 ? viewOf(group) : null;
    return together && together.zoom >= (phone ? PHONE_FLOOR : READABLE) ? together : viewOn(group[0]!, id);
  }, [groupOf, viewOf, viewOn, phone]);
  /** Whether a piece is there: its box can outlast it for a moment, as an app's window closes. */
  const isHere = useCallback((id: string | null | undefined) => [...canvasRef.current.surfaces, ...hostedRef.current].some((x) => x.id === id), []);
  const autoFit = useCallback(() => {
    // Not while a piece fills the room: there is no canvas to see, and it is framed when the room is given back.
    if (filling.current) return;
    const boxes = boxesOf(), current = canvasRef.current;
    const id = [latest.current, current.focus, current.surfaces.at(-1)?.id, hostedRef.current.at(-1)?.id].find((x) => isHere(x) && boxOf(x));
    if (id && alone()) { filling.current = id; theirs.current = false; setFilledHere(id); return; }
    const all = viewOf(boxes);
    if (!all) return;
    let next = all;
    if (boxes.length > 0 && all.zoom < (phone ? PHONE_FLOOR : READABLE)) {
      next = (id ? viewAround(id) : null) ?? all;
    }
    fitted.current = boxes.length > 0;
    setView(next);
  }, [boxesOf, boxOf, viewOf, viewAround, setView, phone, alone, isHere]);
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
  const middle = useCallback(() => toWorld(...workMiddle(root.current!)), [toWorld]);
  // The first time there is something on the canvas, frame it.
  useEffect(() => {
    if (ready && !fitted.current) autoFit();
  }, [canvas.surfaces, canvas.panels, engineBoxes, ready, autoFit]);
  useEffect(() => {
    if (ready && !interacted.current && !handsBusy() && !canvasRef.current.panels.some((panel) => panel.pinned || panel.touched)) autoFit();
  }, [engineBoxes, ready, autoFit, handsBusy]);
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
      if (interacted.current || canvasRef.current.panels.some((panel) => panel.pinned || panel.touched)) return;
      if (handsBusy()) { owed = window.setTimeout(refit, 600); return; }
      autoFit();
    };
    const observer = new ResizeObserver(refit);
    observer.observe(el);
    /* A phone's sheet lies over the board and so never resizes it: it says when the room above it has changed. While the
       sheet is being pulled or glided it says so on every frame, and framing the whole board again on each of those (a
       React render of every piece) was most of the cost of the drag; it is framed once the sheet comes to rest. */
    let settle = 0;
    /* Not while the sheet is still moving: re-framing mid-glide re-rendered every piece on it (82ms under a 4x throttle). */
    const refitWhenStill = () => {
      window.clearTimeout(settle);
      const sheet = document.querySelector<HTMLElement>(".conversation-flow.is-sheet");
      const moving = !!sheet && "gliding" in sheet.dataset;
      settle = window.setTimeout(moving ? refitWhenStill : refit, moving ? 80 : 140);
    };
    window.addEventListener(SHEET_MOVED, refitWhenStill);
    return () => { window.clearTimeout(owed); window.clearTimeout(settle); observer.disconnect(); window.removeEventListener(SHEET_MOVED, refitWhenStill); };
  }, [autoFit, handsBusy, ready]);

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

  /** What to show once the room has been given back, when it is something other than the canvas as it was last seen. */
  const thenShow = useRef<(() => void) | null>(null);
  /** The piece in the room is the person's choice: Follow leaves it there. A new piece of the agent's that took the room is not. */
  const theirs = useRef(true);
  /** The piece the person gave the room back from (Restore, The board), until another has it (useFollowTo.ts). */
  const left = useRef<string | null>(null);
  /** Gives the room for work to a piece (Maximise), or back to the canvas (null): it is as it was, or `then` says what to show. */
  const fill = useCallback((id: string | null, then?: () => void) => {
    theirs.current = true;
    if (filling.current === id) { then?.(); return; }
    interacted.current = true;
    left.current = id ? null : filling.current;
    filling.current = id;
    thenShow.current = then ?? null;
    const own = id ? engineBoxesRef.current[id] : undefined;
    if (phone) {
      setFilledHere(id);
      // On a phone, a piece with the room is what the conversation's sheet gives way to (App.tsx): a full sheet drops to half.
      setFullscreen(id !== null);
    }
    else quiet?.((d) => {
      if (own && !d.windows?.some((w) => w.id === id)) placeWindow(d.windows ?? (d.windows = []), id!, own);
      fillRoom(d, id);
    });
    setView(canvasViewRef.current, true);
  }, [phone, quiet, setView]);
  /** Bring pieces into view if they are not in it, whole and with their handles: by moving across to them when they fit at the size
      the canvas is shown at, else by framing them. What can be seen already is left where it is. While a piece fills the room, one
      that is brought in fills it instead, as another tab would. */
  const bringIn = useCallback((ids: readonly string[], automatic = false) => {
    const show = () => {
      const room = roomNow();
      const boxes = ids.flatMap((id) => boxOf(id) ?? []);
      if (!room || !boxes.length) return;
      const v = viewRef.current;
      const seen = { ...v, x: room.seen.x, y: room.seen.y };
      const fits = fitWorkView(boxes, room, pad);
      const next = v.zoom < READABLE || !fits || fits.zoom < v.zoom
        ? boxes.length === 1 ? viewOn(boxes[0]!, ids[0]!) : viewOf(boxes)
        : shifted(revealWorkView(seen, boxes, room, pad), room.inset);
      if (next && (next.zoom !== v.zoom || Math.abs(next.x - v.x) > 0.5 || Math.abs(next.y - v.y) > 0.5)) setView(next, true);
    };
    if (!filling.current && !(ids.length === 1 && alone())) show();
    else if (ids.length === 1) { fill(ids[0]!); theirs.current = !automatic; }
    else fill(null, show);
  }, [roomNow, boxOf, viewOf, viewOn, setView, pad, fill, alone]);
  /** Every piece in view, as the person asked (the dock, the canvas menu): one that filled the room gives it back. */
  const fit = useCallback(() => { if (filling.current) fill(null, () => fitAll(true)); else fitAll(); }, [fill, fitAll]);
  const before = useRef<string | null>(null);
  useLayoutEffect(() => {
    const was = before.current, then = thenShow.current;
    before.current = full;
    if (full || !was) return;
    thenShow.current = null;
    if (then) { then(); return; }
    const box = boxOf(was), room = roomNow();
    // A phone's canvas is where all the work is seen; closed, the piece leaves its room to the one before it.
    if (phone) { if (isHere(was) && box) fitAll(true); else autoFit(); return; }
    if (!isHere(was)) {
      // Closed while it filled the room: opened again, it is a piece like the others.
      if (canvas.full === was) quiet?.((d) => fillRoom(d, null));
    } else if (!fitted.current) {
      // It filled the room from the moment the page opened: the canvas is seen now for the first time, and that piece on it.
      latest.current = was;
      autoFit();
    } else if (box && room && overlapOf(box, room.seen) < 0.5 * box.w * box.h) bringIn([was]);
  }, [full, canvas.full, canvas.surfaces, hosted, quiet, boxOf, roomNow, autoFit, bringIn, phone, fitAll, isHere]);

  // A new surface the agent added off screen comes into view.
  const surfaceCount = useRef(canvas.surfaces.length);
  /** The canvas had been read when its pieces were last counted, so one more is new work, not work that was there. */
  const counted = useRef(false);
  useEffect(() => {
    if (canvas.surfaces.length > surfaceCount.current && root.current && !handsBusy()) {
      const s = canvas.surfaces.at(-1)!;
      latest.current = s.id;
      const pinned = canvas.panels.some((panel) => panel.pinned);
      if (filling.current) { if (counted.current && !pinned) bringIn([s.id], true); }
      else if (!interacted.current && !pinned && !canvas.panels.some((panel) => panel.touched)) autoFit();
      else if (!pinned) bringIn([s.id]);
    }
    surfaceCount.current = canvas.surfaces.length;
    counted.current = loaded;
  }, [canvas.surfaces, canvas.panels, autoFit, bringIn, handsBusy, loaded]);

  // A panel placed off screen (the agent's, or one that had nowhere closer to go) comes into view: measured as
  // drawn, so a tall one is not left under the strip along the bottom.
  const seenPanels = useRef(new Set(canvas.panels.map((p) => p.id))), panelsOut = useRef(false);
  useEffect(() => {
    const fresh = canvas.panels.filter((p) => !seenPanels.current.has(p.id)).map((p) => p.id);
    seenPanels.current = new Set(canvas.panels.map((p) => p.id));
    if (phone && !filling.current && panelsOut.current && alone()) autoFit();
    panelsOut.current = phone && !alone();
    if (!fresh.length || !root.current || drag || (filling.current && !phone) || handsBusy() || canvas.panels.some((panel) => panel.pinned)) return;
    const reveal = () => {
      const el = root.current;
      const room = roomNow();
      if (!el || !room || handsBusy()) return;
      const boxes = canvasRef.current.panels.filter((panel) => fresh.includes(panel.id)).map((panel) => ({
        x: panel.x, y: panel.y, w: panel.w,
        h: el.querySelector<HTMLElement>(`[data-panel="${CSS.escape(panel.id)}"]`)?.offsetHeight || panel.h || 240,
      }));
      /* Into the room that can be seen: clear of the conversation and of the work buttons, not just inside the board
         (a panel brought "into view" under the buttons could not be pressed). */
      const seen = { ...viewRef.current, x: room.seen.x, y: room.seen.y };
      const revealed = revealWorkView(seen, boxes, room, pad);
      if (revealed !== seen) setView(shifted(revealed, room.inset) ?? revealed, true);
    };
    // Heights are untransformed; positions come from the model, never a gliding screen rectangle.
    // A phone shows a panel beside its piece, on the canvas, until it is put away.
    const frame = requestAnimationFrame(() => (phone && filling.current ? fill(null, () => { autoFit(); reveal(); }) : reveal()));
    return () => cancelAnimationFrame(frame);
  }, [canvas.panels, drag, setView, handsBusy, roomNow, pad, phone, fill, alone, autoFit]);

  handle.current = {
    fit: () => { interacted.current = true; fit(); },
    bringIn: (ids) => { interacted.current = true; bringIn(ids); },
    // The person has just put it there, so the camera is theirs: it does not go off to frame the work while the file opens.
    expect: (at) => { letGo.current = at; if (at) interacted.current = true; },
    middle,
    opens: (mode) => (phone ? USUAL : openingSize(mode, roomNow())),
    picked: () => pickedRef.current.filter((id) => canvasRef.current.surfaces.some((s) => s.id === id)),
    jump: (id, automatic = false) => {
      if (automatic && ((filling.current ? theirs.current : interacted.current) || handsBusy() || canvasRef.current.panels.some((panel) => panel.pinned))) return;
      const to = id ?? canvasRef.current.focus;
      const target = boxOf(to);
      if (!target || !to) { if (id && !automatic) pendingJump.current = id; return; }
      if (!automatic) setWorked(to);
      // The room is one piece's: the piece gone to has it now (S-W7, the dock is usable over it). On a phone it always is (S-F1a).
      if (filling.current || alone()) { if (filling.current !== to) bringIn([to], automatic); return; }
      if (automatic) {
        // Follow leaves the view alone when what it would show is mostly on screen already (the window being worked in).
        const room = roomNow();
        if (!room || (target.w * target.h > 0 && overlapOf(target, room.seen) / (target.w * target.h) >= 0.7)) return;
        const v = viewRef.current;
        // Follow's moves glide to the agent's work at the size the canvas is shown at (S-C4), unless that is too small to read.
        const camera = jumpTo({ x: target.x, y: target.y, width: target.w, height: target.h }, room, { x: -room.seen.x * v.zoom, y: -room.seen.y * v.zoom, zoom: v.zoom });
        const next = v.zoom < READABLE ? viewAround(to) : shifted({ x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, zoom: camera.zoom }, room.inset);
        if (next) setView(next, true);
        return;
      }
      // A jump the person asked for is made at once.
      interacted.current = true;
      const next = viewAround(to);
      if (next) setView(next);
    },
    zoomOut: () => {
      const room = roomNow();
      if (!room) return;
      // Out of a closer look at a maximised piece first, then out of the piece, to the canvas as it was seen.
      if (filling.current) { if (viewRef.current.zoom > 1) look({ ...viewRef.current, zoom: 1 }); else fill(null); return; }
      interacted.current = true;
      const v = viewRef.current;
      const camera = zoomAt({ x: -v.x * v.zoom, y: -v.y * v.zoom, zoom: v.zoom },
        { x: room.inset.x + room.width / 2, y: room.inset.y + room.height / 2 }, Math.max(MIN_ZOOM, v.zoom * 0.75));
      setView({ x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, zoom: camera.zoom });
    },
    summonHere: () => {
      const r = root.current!.getBoundingClientRect();
      const h = workViewport(root.current!).height;
      const cx = r.left + r.width / 2;
      const cy = r.top + h / 3;
      setSummon({ sx: r.width / 2, sy: h / 3, at: toWorld(cx, cy) });
    },
  };
  useFollowTo({ target: followTarget, focus: canvas.focus, ready, phone, boxes: engineBoxes, filling, left, interacted, jump: handle });
  /* A window that has just opened and is nowhere in view is brought into view even when the camera has been held: a held
     view keeps the person's own framing from being pulled about, but an app opened by the agent that appears nowhere
     leaves them with nothing to look at but a small icon. Not while they type, drag or hold a pin; a window already on
     screen is left as it is. */
  useEffect(() => {
    const id = arrived.current;
    const box = id ? engineBoxes[id] : null;
    if (!id || !box || !ready) return;
    arrived.current = null;
    if (filling.current || (phone && interacted.current)) { if (!handsBusy() && !canvasRef.current.panels.some((panel) => panel.pinned)) bringIn([id], true); return; }
    // The camera is automatic until the person takes it: then it already fits everything (autoFit), this window with the rest.
    if (!interacted.current) return;
    if (handsBusy() || canvasRef.current.panels.some((panel) => panel.pinned)) return;
    const room = roomNow();
    if (!room || overlapOf(box, room.seen) >= 0.2 * box.w * box.h) return;
    const next = viewOf([box]);
    if (next) setView(next, true);
  }, [engineBoxes, ready, phone, handsBusy, setView, roomNow, viewOf, bringIn]);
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
        // The pieces of work inside the box are picked too, app windows among them, so they move together and share one menu
        // (S-C5a, CV-13).
        const inside = (b: WorkBox | null) => !!b && b.x < hx && b.x + b.w > lx && b.y < hy && b.y + b.h > ly;
        setPicked([...canvas.surfaces.map((t) => t.id), ...hostedRef.current.map((w) => w.id)].filter((id) => inside(boxOf(id))));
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
      look({ ...v, x: v.x - dx / v.zoom, y: v.y - dy / v.zoom });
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
      // A piece that fills the screen (a browser enlarged) is not on the canvas to zoom: its pinch is its own.
      if (e.target instanceof Element && e.target.closest(".cell.shot.is-max")) return;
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
      look({ zoom, x: pinch.wx - (two.mx - r.left) / zoom, y: pinch.wy - (two.my - r.top) / zoom });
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
  }, [look]);

  // Wheel: pan, or zoom about the pointer with Ctrl (a pinch on a trackpad comes as Ctrl+wheel). Not passive, so it can stop the page scrolling.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (takenInside(e)) return;
      interacted.current = true;
      if (e.isTrusted) onJumpWork?.(followTarget ?? "panacea");
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * Math.exp(-e.deltaY * 0.0025)));
        const r = el.getBoundingClientRect();
        const wx = v.x + (e.clientX - r.left) / v.zoom;
        const wy = v.y + (e.clientY - r.top) / v.zoom;
        look({ zoom, x: wx - (e.clientX - r.left) / zoom, y: wy - (e.clientY - r.top) / zoom });
      } else look({ ...v, x: v.x + e.deltaX / v.zoom, y: v.y + e.deltaY / v.zoom });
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
      look({ zoom, x: v.x + cx / v.zoom - cx / zoom, y: v.y + cy / v.zoom - cy / zoom });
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
  }, [look, onJumpWork, followTarget]);

  /* A right-click on the empty board: its own menu (New, Open a file…, Paste, View; S-C3). On a piece of work, a window or the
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
    if (pickedWith(id).length) openManyMenu(clientX, clientY);
    else openPieceMenuAt(id, clientX, clientY);
  };
  const openManyMenu = (clientX: number, clientY: number) => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    setSummon(null); setBoardMenu(null); setPieceMenu(null);
    setManyMenu({ x: clientX - r.left, y: clientY - r.top });
  };
  const openPanelMenuAt = (id: string, clientX: number, clientY: number) => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    setSummon(null); setBoardMenu(null); setPieceMenu(null);
    setPanelMenu({ id, x: Math.max(8, clientX - r.left), y: Math.max(8, clientY - r.top) });
  };
  /** Closing a piece always asks, wherever it is asked for, and says how many boards show it (S-W8). */
  const closePiece = (s: Surface) => {
    const boards = canvasRef.current.surfaces.filter((t) => t.id !== s.id && t.board?.cards.some((c) => c.live === s.id)).length;
    const where = boards ? ` It is shown on ${boards === 1 ? "a board" : `${boards} boards`}, which ${boards === 1 ? "keeps" : "keep"} it as it is now.` : "";
    void sure(`Close ${s.title}?${where}`, "Close").then((yes) => { if (yes) onRemoveSurface(s); });
  };

  /** A finger held on the empty board: the panels there are picked; on none, the board's menu opens. */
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

  /** What a finger has picked on the board (a piece of work or a panel). */
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  /** The pieces picked together with this one, itself among them; none when it is not one of several (S-C5a). */
  const pickedWith = (id: string): string[] => {
    const ids = [...canvasRef.current.surfaces.map((t) => t.id), ...hostedRef.current.map((w) => w.id)].filter((x) => pickedRef.current.includes(x));
    return ids.length > 1 && ids.includes(id) ? ids : [];
  };
  /** Shift+click on a piece: added to what is picked, or taken out of it. */
  const pickToo = (id: string) => setPicked((was) => (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]));
  /** The menu for several picked pieces at once (S-C5a, CV-13). */
  const [manyMenu, setManyMenu] = useState<{ x: number; y: number } | null>(null);
  const pickedOf = (e: { clientX: number; clientY: number; currentTarget: EventTarget | null }) => {
    const a = toWorld(e.clientX, e.clientY);
    const on = canvasRef.current.panels.filter((p) => p.x < a.x && p.x + p.w > a.x && p.y < a.y && p.y + (p.h || 200) > a.y).map((p) => p.id);
    const tile = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-surface]");
    return tile?.dataset.surface && !on.includes(tile.dataset.surface) ? [...on, tile.dataset.surface] : on;
  };
  /** A finger held on a piece of work or a panel picks it and opens its menu there (S-M1, CH-4); a mouse pressed on one picks it.
      A mouse press never opens the menu: it counts as a hold, so it popped the board's menu over every click into a
      document's words, a table or a panel's control. */
  const surfaceHold = useHoldToSelect({
    suppressMenu: true,
    onHold: (e) => {
      markHeld(e);
      // Shift-click adds a piece to what is picked, or takes it out (S-C5a); a plain press picks only what is under it.
      const tile = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-surface]")?.dataset.surface;
      if (e.shiftKey && tile) pickToo(tile);
      // A press on one of several picked pieces keeps them all picked, so they can be moved together.
      else if (!(tile && pickedRef.current.length > 1 && pickedRef.current.includes(tile))) setPicked(pickedOf(e));
      // A finger held on a photo, a table or a board opens its menu there and then (S-M1), at the press, as a right-click
      // does at the pointer (NA-8). Only a finger: a mouse press picks at once (touchSelect), and its menu is the right-click's.
      const piece = e.pointerType === "touch" ? (e.target as HTMLElement | null)?.closest<HTMLElement>(".pa-surface")?.dataset.surface : undefined;
      const panel = e.pointerType === "touch" && !piece ? (e.target as HTMLElement | null)?.closest<HTMLElement>(".pa-panel")?.dataset.panel : undefined;
      const { clientX, clientY } = e;
      if (piece) requestAnimationFrame(() => openPieceMenuAt(piece, clientX, clientY));
      else if (panel) requestAnimationFrame(() => openPanelMenuAt(panel, clientX, clientY));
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
      const files = [...(e.clipboardData?.files ?? [])], at = middle();
      if (files.length) { e.preventDefault(); onFiles(files, at); }
      // Rows become a table and plain words a page: nothing pasted onto the canvas is silently dropped.
      else if (text.trim().length > 1) { e.preventDefault(); onPaste(text, at); }
    };
    el.addEventListener("paste", paste);
    return () => el.removeEventListener("paste", paste);
  }, [onFiles, onPaste, middle]);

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
    const start = { x: e.clientX, y: e.clientY, zoom: viewRef.current.zoom };
    const at = (ev: PointerEvent) => [(ev.clientX - start.x) / start.zoom, (ev.clientY - start.y) / start.zoom] as const;
    followPointer(e, root.current, (ev) => step(...at(ev)), (ev) => { holdBoard(false); done(...at(ev)); });
  }, [holdBoard]);

  const MIN_TILE = { w: 280, h: 180 };
  /** What an arrow key moves a piece by, in grid steps (S-Y1). */
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /** A piece's size while its corner is pulled: a photo grows and shrinks along its diagonal, in its picture's shape. */
  const pulled = (s: Surface, from: WorkBox, dx: number, dy: number) => {
    if (s.kind !== "image" || !s.px) return { w: Math.max(MIN_TILE.w, from.w + dx), h: Math.max(MIN_TILE.h, from.h + dy) };
    const by = Math.max(0.05, ((from.w + dx) * from.w + (from.h + dy) * from.h) / (from.w ** 2 + from.h ** 2));
    return surfaceBox(s, from.w * by, from.h * by);
  };
  /** A surface being moved or sized: drawn with the change, and written to the canvas (one undoable step) when let go. */
  const [tileDrag, setTileDrag] = useState<{ id: string; dx: number; dy: number; dw: number; dh: number; ids?: string[] } | null>(null);
  /** A maximised piece taken by its handle comes out of the room at its own size, under the pointer: what is seen stays where it is. */
  const takeOut = () => { const v = viewRef.current; fill(null, () => setView(v)); };
  /** And let go close under the app's header, where it was pulled from, it is not left with its handle behind it: `top` is its upper edge. */
  const handleInSight = (top: number) => {
    const v = viewRef.current, inset = roomNow()?.inset.y ?? 0;
    if ((top - v.y) * v.zoom < inset) setView({ ...v, y: top - inset / v.zoom }, true);
  };
  const surfaceGesture = (s: Surface, how: "move" | "size") => (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button") && how === "move") return;
    // Shift+click on the handle or the frame picks the piece with others; one of several picked moves with the rest of them
    // (S-C5a, CV-13).
    if (how === "move" && e.button === 0 && e.shiftKey) { e.preventDefault(); e.stopPropagation(); pickToo(s.id); return; }
    if (how === "move" && pickedWith(s.id).length) { moveTogether(e, s.id); return; }
    const from = drawnSurface(s);
    const size = (dx: number, dy: number) => { const to = pulled(s, from, dx, dy); return { id: s.id, dx: 0, dy: 0, dw: to.w - from.w, dh: to.h - from.h }; };
    let taken = false;
    gesture(e, (dx, dy) => {
      if (filling.current === s.id) { if (Math.abs(dx) + Math.abs(dy) < 3) return; takeOut(); taken = true; }
      setTileDrag(how === "move" ? { id: s.id, dx, dy, dw: 0, dh: 0 } : size(dx, dy));
    },
      (dx, dy) => {
        setTileDrag(null);
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        if (taken) handleInSight(from.y + dy);
        edit((d) => {
          const t = d.surfaces.find((x) => x.id === s.id);
          if (!t) return;
          if (how === "move") { t.x = snap(t.x + dx); t.y = snap(t.y + dy); }
          else { const to = pulled(t, from, dx, dy); Object.assign(t, surfaceBox(t, to.w, to.h)); }
        }, `${how === "move" ? "Moved" : "Resized"} ${s.title}`);
      });
  };
  /** Several picked pieces put where `at` says, as one step: canvas pieces and app windows alike. */
  const placePicked = (at: ReadonlyMap<string, { x: number; y: number }>, label: string) => {
    const boxes = Object.fromEntries(hostedRef.current.flatMap((w) => {
      const to = at.get(w.id), box = engineBoxesRef.current[w.id];
      return to && box ? [[w.id, { ...box, x: snap(to.x), y: snap(to.y) }]] : [];
    }));
    setEngineBoxes((before) => ({ ...before, ...boxes }));
    edit((d) => {
      for (const t of d.surfaces) { const to = at.get(t.id); if (to) { t.x = snap(to.x); t.y = snap(to.y); } }
      const wins = d.windows ?? (d.windows = []);
      for (const [id, box] of Object.entries(boxes)) { placeWindow(wins, id, box); }
    }, label);
  };
  /** One of several picked pieces dragged: all of them go with it (S-C5a). */
  const moveTogether = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    const ids = pickedWith(id);
    const from = new Map(ids.flatMap((x) => { const b = boxOf(x); return b ? [[x, b] as const] : []; }));
    const windows = Object.fromEntries(Object.entries(engineBoxesRef.current).filter(([x]) => ids.includes(x)));
    gesture(e, (dx, dy) => {
      setTileDrag({ id, dx, dy, dw: 0, dh: 0, ids });
      setEngineBoxes((before) => ({ ...before, ...Object.fromEntries(Object.entries(windows).map(([x, b]) => [x, { ...b, x: b.x + dx, y: b.y + dy }])) }));
    }, (dx, dy) => {
      setTileDrag(null);
      if (Math.abs(dx) + Math.abs(dy) < 3) { setEngineBoxes((before) => ({ ...before, ...windows })); return; }
      placePicked(new Map([...from].map(([x, b]) => [x, { x: b.x + dx, y: b.y + dy }])), `Moved ${ids.length} pieces`);
    });
  };
  /** The picked pieces and where each is, for the menu they share. */
  const pickedBoxes = () => [...canvasRef.current.surfaces.map((t) => t.id), ...hostedRef.current.map((w) => w.id)]
    .filter((id) => pickedRef.current.includes(id)).flatMap((id) => { const b = boxOf(id); return b ? [{ id, ...b }] : []; });
  /** Several picked pieces lined up by their left or top edges, or put in rows (Tidy), as one step (S-C5a; several.ts). */
  const arrangePicked = (how: Arrange) => {
    const list = pickedBoxes();
    if (list.length < 2) return;
    const at = arranged(list, how);
    placePicked(at, how === "tidy" ? `Tidied ${list.length} pieces` : `Lined up ${list.length} pieces`);
    setView(viewOf(list.map((b) => ({ ...b, ...at.get(b.id)! }))) ?? viewRef.current, true);
  };
  /** Closing several picked pieces asks once for all of them, naming what is not saved (S-C5a, S-W8). */
  const closePicked = () => {
    const ids = pickedRef.current;
    const pieces = [
      ...canvasRef.current.surfaces.filter((t) => ids.includes(t.id)).map((t) => ({ title: t.title, close: () => onRemoveSurface(t) })),
      ...hostedRef.current.filter((w) => ids.includes(w.id)).map((w) => ({ key: w.key, title: pieceName(w.id), close: () => onCloseWork?.(w.key) })),
    ];
    if (pieces.length) void closeManyAsking(pieces).then((closed) => { if (closed) setPicked([]); });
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
    /* What is drawn, not what is stored. A phone draws a window to its screen (`drawn`), while the stored box may be one a larger
       screen made: pulling from the stored width grew a number nobody could see, and the height with it, so the window only
       got taller. The pull starts from the size on screen and stops where the screen does. */
    const room = phone && phoneSize && !map ? phoneSize.width - PHONE_PAD * 2 : Infinity;
    const box = drawn(stored);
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
        edit((d) => { const wins = d.windows ?? (d.windows = []); placeWindow(wins, id, { w, h }, { front: true }); }, `Resized ${windowName(id)}`);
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
    const spots = tidyBoxes(items, { width: Math.max(1600, (roomNow()?.width ?? USUAL.w) * 2) });
    interacted.current = true;
    edit((d) => {
      const wins = d.windows ?? (d.windows = []);
      for (const w of hostedRef.current) {
        const at = spots.get(w.id), box = engineBoxesRef.current[w.id];
        if (at && box) placeWindow(wins, w.id, { x: snap(at.x), y: snap(at.y), w: box.w, h: box.h });
      }
      for (const x of d.surfaces) {
        const at = spots.get(x.id), was = items.find((i) => i.id === x.id);
        if (!at || !was) continue;
        const dx = snap(at.x - was.x), dy = snap(at.y - was.y);
        x.x += dx; x.y += dy;
        for (const p of d.panels) if (p.context === x.id && p.state !== "dim") { p.x += dx; p.y += dy; }
      }
    }, "Tidied the layout");
    const boxes = [...spots].map(([id, at]) => { const it = items.find((i) => i.id === id)!; return { x: at.x, y: at.y, w: it.w, h: it.h }; });
    fill(null, () => setView(viewOf(boxes) ?? viewRef.current, true));
  };

  /* The window being worked in: its controls are there while it is, and gone when the work moves to the board or another window. */
  const [activeWin, setActiveWin] = useState<string | null>(null);
  /* The piece worked on last, which the dock's Maximise is about: pressed, gone to, or just arrived while no window was being worked in. */
  const [worked, setWorked] = useState<string | null>(null);
  useEffect(() => { if (latest.current !== cameLast.current) { cameLast.current = latest.current; if (!activeWin) setWorked(latest.current); } }, [activeWin, engineBoxes, canvas.surfaces, full]);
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
      if (id) {
        setActiveWin((before) => (before === id ? before : id));
        setWorked(id);
        // Working in one editor lets go of several picked pieces, as a click on the canvas does.
        setPicked((was) => (was.length ? [] : was));
      }
      // The work has moved off the board (into the conversation, a dialog): no window is being worked in.
      else if (el && el !== document.body && !el.closest(".pa-board, .pa-board-menu")) setActiveWin(null);
    }, 400);
    return () => window.clearInterval(look);
  }, []);
  /* A phone has no full-screen takeover: a maximised app is the Focus card, filling the room above the conversation's
     sheet and following it as the sheet is dragged (useFilled, phoneRoom). The board itself is not changed, so leaving
     puts the window back exactly where it was. */
  const fills = (id: string) => full === id;
  const isMaxed = fills;
  /* A window's own Full screen: the board's Maximise, on a phone too. The shared flag says a tool has the room, so the
     conversation's sheet gives way (App.tsx). Through a ref, so the frames' value stays put. */
  const fullRef = useRef<(id: string, next: boolean) => void>(() => undefined);
  fullRef.current = (id, next) => {
    if (next !== isMaxed(id)) fill(next ? id : null);
    // The shared flag: a tool has the room, so the conversation's sheet gives way (App.tsx).
    setFullscreen(next);
  };
  const onWindowFull = useCallback((id: string, next: boolean) => fullRef.current(id, next), []);
  /* Its menu is open: that is the piece being worked in, though a right-click inside an editor's frame is no press the page hears. */
  const onWindowMenu = useCallback((id: string) => { setActiveWin(id); setWorked(id); }, []);
  /** Maximise and Restore (S-W4): a double-click on a piece's name, its menu, its handle in the header and the dock. */
  const toggleMax = (id: string) => {
    const work = hostedRef.current.find((w) => w.id === id);
    if (!work) { fill(isMaxed(id) ? null : id); return; }
    onWindowFull(id, !isMaxed(id));
    onJumpWork?.(work.mode);
  };
  /** The piece the dock's Maximise is about: the one that has the room, else the one worked on last. */
  const topPiece = () => full ?? [worked, canvas.focus, canvas.surfaces.at(-1)?.id, hosted.at(-1)?.id]
    .find((id) => !!id && [...canvas.surfaces, ...hosted].some((x) => x.id === id)) ?? null;
  /* Each piece's menu says Restore while it is maximised (read when the menu opens, lib/pieceBus.ts). Every render:
     setPieceStatus does nothing when nothing changed. */
  useEffect(() => {
    for (const work of hostedRef.current) setPieceStatus(work.key, { maxed: isMaxed(work.id) });
  });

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
    if (s.board.cards.some((c) => c.live === from)) { answer(`${title} is on ${s.title} already.`); return; }
    edit((d) => {
      const t = d.surfaces.find((x) => x.id === board);
      if (!t?.board) return;
      const made = addLiveCard(t.board, { live: from, title });
      if (typeof made !== "string") t.board = made.board;
    }, `Put a live card of ${title} on ${s.title}`);
    answer(`${title} is on ${s.title} as a live card.`);
  };
  /* Which apps this server has and has switched on: an app that is not there is not offered, since sending to it could
     only open a window that says so. Unknown until it is read (and then everything is offered, as before). */
  const [usable, setUsable] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let live = true;
    readJson<any>("/api/settings").then((s: { tools?: { installed?: Record<string, boolean>; config?: Record<string, { enabled?: boolean } | undefined> } }) => {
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
      if (over && src) { const a = accepts(src, { kind: over.mode }); if (a.how === "none") answer(a.why); }
    };
    dot.addEventListener("pointermove", move); dot.addEventListener("pointerup", up); dot.addEventListener("pointercancel", up);
  };
  /** The nodes on a piece: a white dot at the middle of each of its four sides (S-L1). Dragged onto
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
    if (refused) { answer(refused); return; }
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
      answer(range ? "Those cells can go into a document or a presentation: open one on the canvas first."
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
    if (range) { answer(`${windowName(to.id)} can't show those cells live.`); return; }
    if (appsFor(from).includes(to.mode)) { onLink?.(from, to.mode); return; }
    const src = sourceOf(from);
    if (src) { const a = accepts(src, { kind: to.mode }); answer(a.how === "none" ? a.why : `${windowName(to.id)} can't take it.`); }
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
  /** To the piece a link comes from, from the line's menu or a double-click on what it put there. */
  const toSource = (id: string) => { const source = hosted.find((w) => w.id === id); if (source) { handle.current?.jump(source.id); onJumpWork?.(source.mode); } };
  const boardActs = useRef({ toggleMax, onCloseWork, startLinking, toSource });
  boardActs.current = { toggleMax, onCloseWork, startLinking, toSource };
  /* Each piece's menu offers Link to… only while its work has somewhere to go (S-M6): told by the board, which knows. */
  const linkAbleKey = hosted.map((w) => `${w.key}:${onLink ? linkChoices(w.id).length > 0 : false}`).join("|");
  useEffect(() => {
    for (const part of linkAbleKey.split("|")) { const i = part.lastIndexOf(":"); if (i > 0) setPieceStatus(part.slice(0, i) as PieceKey, { links: part.slice(i + 1) === "true" }); }
  }, [linkAbleKey]);
  /** How many other pieces show this window's work (its joins out), for the close question (S-W8). */
  const joinsNow = useRef(canvas.joins ?? []);
  joinsNow.current = canvas.joins ?? [];
  useEffect(() => {
    const offs = hostedRef.current.filter((w) => isWindowless(w.mode)).map((work) => onPieceAction(work.key, (action, arg) => {
      const a = boardActs.current;
      const title = (pieceStatusOf(work.key).name || workName(hostedRef.current.find((w) => w.id === work.id) ?? work)).replace(/\.(docx|pptx|xlsx|pdf)$/i, "");
      if (action === "max") { a.toggleMax(work.id); return true; }
      if (action === "close") { void closeAsking(work.key, title, joinsNow.current.filter((j) => j.from === work.id).length, () => a.onCloseWork?.(work.key)); return true; }
      if (action === "rename") { setPieceStatus(work.key, { renaming: true }); return true; }
      if (action === "linkto") { boardActs.current.startLinking(work.id); return true; }
      if (action === "linkpart" && typeof arg === "string" && PART_RANGE.test(arg)) { boardActs.current.startLinking(work.id, arg); return true; }
      if (action === "source" && typeof arg === "string") { boardActs.current.toSource(arg.split("#")[0]!); return true; }
      return false;
    }));
    return () => offs.forEach((off) => off());
  }, [windowlessKey]);

  // ------------------------------------------------------ windows joined --
  /* A join (joins.ts) is the person's own: one window dragged onto another and let go. It is drawn as a thick solid
     arrow from the window whose work goes in to the one it goes into (S-L5; linkLine.ts), unlike a sent copy, which leaves
     no line. Drawn under the windows, so it never takes a click meant for one. */
  const drawnBox = (id: string): WorkBox | undefined => (id === full && filled ? filled.box : engineBoxes[id] && drawn(engineBoxes[id]));
  /** Every piece on the board, where it is drawn, for the lines to go round. */
  const standing = !canvas.joins?.length ? [] : [...canvas.surfaces.map((s) => s.id), ...hosted.map((w) => w.id)].flatMap((id) => { const box = boxOf(id); return box ? [{ id, box }] : []; });
  // One end at least is out of sight while a piece fills the room (S-W7), and the line with it.
  const joinLines = (full ? [] : canvas.joins ?? []).flatMap((j, i, all) => {
    const a = drawnBox(j.from), b = drawnBox(j.to);
    /* Several parts of one sheet in one window (LK-5) share the line: each has its own chip, one step along it from the last. */
    const nth = all.slice(0, i).filter((o) => o.from === j.from && o.to === j.to).length;
    if (!a || !b) return [];
    // It goes round a piece standing between the two: a line under one would say nothing of where it goes.
    const between = standing.filter((p) => p.id !== j.from && p.id !== j.to).map((p) => p.box);
    return [{ key: joinKeyOf(j), from: j.from, to: j.to, part: j.part, line: linkLine(a, b, z, nth, between) }];
  });
  /* A join whose source window is closed (S-L9, LK-10): the receiver keeps the table as it was last, and says so on its top
     edge, "Sheets closed"; opening Sheets again draws the line and the table follows it again. */
  const closedJoins = (canvas.joins ?? []).flatMap((j) => {
    const b = drawnBox(j.to);
    if (!b || (full && full !== j.to) || hosted.some((w) => w.id === j.from)) return [];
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
    if (e.button !== 0) return;
    // Several pieces (S-C5a), as with the canvas's own: Shift+click picks one more, and one of several picked moves them all.
    if (e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      if (document.activeElement instanceof HTMLIFrameElement) document.activeElement.blur();
      pickToo(work.id);
      return;
    }
    if ((e.target as HTMLElement).closest("button,a,input,select,textarea")) return;
    if (pickedWith(work.id).length) { moveTogether(e, work.id); return; }
    if ((e.target as HTMLElement).closest("[role='button']")) return;
    if (picked.length) setPicked([]);
    e.preventDefault(); e.stopPropagation(); interacted.current = true; holdBoard(true);
    raiseIt(work.id);
    const start = { x: e.clientX, y: e.clientY, zoom: viewRef.current.zoom };
    /* Hovering to join: held over a window it can be joined into for a moment, that window lights and says what letting
       go does; let go there and the two are joined (the dragged window goes back where it was). Moving off, or Escape,
       and nothing is joined. */
    const targets = hostedRef.current.filter((w) => canJoin(work.id, w.id)).map((w) => w.id);
    let over: string | null = null, armed = false, dwell = 0, taken = false;
    if (targets.length) {
      setJoinDrag({ from: work.id, over: null, armed: false });
      // Escape has to reach this page: an editor's frame that has the keys would keep it.
      if (document.activeElement instanceof HTMLIFrameElement) document.activeElement.blur();
    }
    const overAt = (event: PointerEvent): string | null => {
      const r = root.current?.getBoundingClientRect(), v = viewRef.current;
      if (!r) return null;
      const x = v.x + (event.clientX - r.left) / v.zoom, y = v.y + (event.clientY - r.top) / v.zoom;
      return targets.find((id) => { const b = boxOf(id); return b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }) ?? null;
    };
    const move = (event: PointerEvent) => {
      if (filling.current === work.id) { if (Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) < 3) return; takeOut(); taken = true; }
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
      window.removeEventListener("keydown", key, true);
      window.clearTimeout(dwell); holdBoard(false);
      if (targets.length) setJoinDrag(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation();
      end(); letGoOf();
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
      if (taken) handleInSight(box.y + dy);
    };
    const letGoOf = followPointer(e, root.current, move, up);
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
        const sx = r.width / 2, sy = r.height / 3;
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
      <div className={`pa-world${glide ? " is-glide" : ""}${full ? " is-full" : ""}`} style={{ transform: `translate(${-view.x * z}px, ${-view.y * z}px) scale(${z})`, ["--pa-z" as string]: z }}>
        {joinLines.length > 0 && <>
          <svg className="pa-joins" width="1" height="1" aria-hidden="true">
            {joinLines.map((l) => (
              <g key={l.key} className={`pa-join${litEnd(l.from) || litEnd(l.to) ? " is-lit" : ""}`} data-join={l.key}>
                <path d={l.line.d} vectorEffect="non-scaling-stroke" />
                <circle cx={l.line.from.x} cy={l.line.from.y} r={l.line.end} />
                <polygon points={l.line.arrow} />
              </g>
            ))}
          </svg>
          {joinLines.map((l) => (
            <button type="button" key={l.key} className={`pa-join-chip${litEnd(l.from) || litEnd(l.to) ? " is-lit" : ""}`} data-join={l.key}
              style={{ left: l.line.at.x, top: l.line.at.y, transform: `translate(-50%, -50%) scale(${l.line.icon / z})` }}
              title={`${l.part ? `The cells ${partName(l.part)} of ` : ""}${windowName(l.from)} ${l.part ? "are" : "is"} linked into ${windowName(l.to)}. Click for Go to source, Make a copy or Unlink.`}
              aria-label={`Join of ${l.part ? `${partName(l.part)} of ` : ""}${windowName(l.from)} into ${windowName(l.to)}`} aria-haspopup="menu"
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openJoinMenu(e, l.from, l.to, l.part)} onContextMenu={(e) => openJoinMenu(e, l.from, l.to, l.part)}>
              {/* The grouped dots, no words: a click or right-click opens the line's menu. */}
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
          const at = drawnBox(work.id) ?? box;
          const z = canvas.windows?.find((w) => w.id === work.id)?.z ?? 0;
          const windowless = isWindowless(work.mode);
          return <section key={work.id} className={`pw-engine${windowless ? " is-windowless" : ""}${fills(work.id) ? " is-max" : ""}${activeWin === work.id ? " is-active" : ""}${picked.includes(work.id) ? " is-picked" : ""}${touched.has(work.key) ? " is-touched" : ""}`} data-engine={work.mode} data-name={work.title}
            data-link={linking ? (linking === work.id ? undefined : linkingTakes?.has(work.mode) || linkingJoins?.has(work.id) ? "takes" : "no")
              : !link || link.from === work.id ? undefined : link.over === work.id ? "over" : linkTakes?.has(work.mode) || linkJoins?.has(work.id) ? "takes" : "no"}
            data-join={!joinDrag ? undefined : joinDrag.from === work.id ? (joinDrag.over ? "dragging" : undefined)
              : !canJoin(joinDrag.from, work.id) ? undefined : joinDrag.over === work.id ? (joinDrag.armed ? "armed" : "near") : "takes"}
            data-work={work.id} data-piece-title={work.title} style={{ left: at.x, top: at.y, width: at.w, height: at.h, zIndex: z + 1 }} aria-label={`${work.title} work surface`}
            /* Working in a window is not holding the view (only panning, zooming or dragging is): Follow still brings the
               agent's next window into view after the person has pressed a button in this one. */
            onPointerDownCapture={(e) => { if (e.isTrusted) { onJumpWork?.(work.mode); raiseIt(work.id); } setActiveWin(work.id); setWorked(work.id); }}
            onPointerEnter={() => setHoverWin(work.id)} onPointerLeave={() => setHoverWin((was) => (was === work.id ? null : was))}
            >
            {windowless && <PieceHandle mode={work.key} title={workName(work)} icon={workIcon(work.mode)} zoom={view.zoom} room={at.w * view.zoom} bar={fills(work.id) ? bar : null} maxed={isMaxed(work.id)} onGrab={(e) => moveWindow(e, work, box)}
              onMenu={(x, y) => { if (!pickedWith(work.id).length) return false; openManyMenu(x, y); return true; }}
              onMaximize={() => toggleMax(work.id)} />}
            {windowless && !fills(work.id) && pieceEdges((e) => moveWindow(e, work, box))}
            {!fills(work.id) && !pickedWith(work.id).length && sideDots(work.id, work.title)}
            {/* In link mode a click anywhere on the window picks it, its editor's frame included, which would keep the click. */}
            {linking && linking !== work.id && (
              <button type="button" className="pw-link-catch" tabIndex={-1} aria-label={`Link to ${work.title}`}
                onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); pickLinked(work); }} />
            )}
            {joinDrag && joinDrag.over === work.id && (
              <div className={`pa-join-drop${joinDrag.armed ? " is-armed" : ""}`} role="status">
                <span>{joinDrag.armed ? joinOffer(joinDrag.from, work.id) : "Hold here to join"}</span>
              </div>
            )}
            <div className="pw-engine-body"><EngineFrameScope id={work.id} full={isMaxed(work.id)} onFull={onWindowFull} onMenu={onWindowMenu}>{work.content}</EngineFrameScope></div>
            {!pickedWith(work.id).length && <i className="pa-resize" role="presentation" title="Drag to resize" onPointerDown={engineResize(work.id)} />}
          </section>;
        })}</div>
        {canvas.surfaces.map((s) => {
          const d = tileDrag && (tileDrag.id === s.id || tileDrag.ids?.includes(s.id)) ? tileDrag : null;
          const at = s.id === full && filled ? filled.box : drawnSurface(s);
          return (
          <section
            key={s.id}
            className={`pa-surface is-${s.kind} is-windowless${canvas.focus === s.id ? " is-focus" : ""}${picked.includes(s.id) ? " is-picked" : ""}${d ? " is-moving" : ""}${isMaxed(s.id) ? " is-max" : ""}${lit?.has(s.id) ? " is-touched" : ""}`}
            data-surface={s.id}
            data-piece-title={s.title}
            data-link={linking ? (linking === s.id ? undefined : linkingBoards?.has(s.id) ? "takes" : "no")
              : !link || link.from === s.id ? undefined : link.over === s.id ? "over" : linkBoards?.has(s.id) ? "takes" : "no"}
            tabIndex={0}
            style={{ left: at.x + (d?.dx ?? 0), top: at.y + (d?.dy ?? 0), width: at.w + (d?.dw ?? 0), height: at.h + (d?.dh ?? 0) }}
            onPointerDown={(e) => {
              // In link mode a lit board takes the work as a live card, wherever on it the click lands.
              if (linking && linkingBoards?.has(s.id)) { e.preventDefault(); e.stopPropagation(); const from = linking; setLinking(null); cardInto(from, s.id); return; }
              if (!(e.target as HTMLElement).closest("button")) {
                if (e.isTrusted) onJumpWork?.("panacea");
                if (canvas.focus !== s.id) onFocus(s.id);
                setWorked(s.id);
              }
              // A finger held on the piece picks it and opens its menu.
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
              // On the piece itself (not a cell or a field in it): F2 renames it, Delete closes it (asking first, S-W8), the keys
              // its menu shows beside Rename and Close (S-S4).
              if (e.target === e.currentTarget && !phone) {
                if (e.key === "F2") { e.preventDefault(); setRenamingSurface(s.id); return; }
                const several = pickedWith(s.id);
                if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); if (several.length) closePicked(); else closePiece(s); return; }
                // Arrows move it a grid step, Shift+arrows size it (S-Y1); each press is one undoable step.
                const step = ARROWS[e.key];
                if (step && !e.ctrlKey && !e.metaKey && !e.altKey) {
                  e.preventDefault(); e.stopPropagation();
                  // Filling the room it has no place or size to change.
                  if (isMaxed(s.id)) return;
                  const size = e.shiftKey;
                  if (several.length && !size) { placePicked(new Map(pickedBoxes().map((b) => [b.id, { x: b.x + step[0] * GRID, y: b.y + step[1] * GRID }])), `Moved ${several.length} pieces`); return; }
                  edit((d) => {
                    const t = d.surfaces.find((x) => x.id === s.id);
                    if (!t) return;
                    // A photo has one size, not a width and a height of its own: either arrow makes it a step bigger or smaller.
                    if (size && t.kind === "image") Object.assign(t, surfaceBox(t, t.w + (step[0] + step[1]) * GRID, Infinity));
                    else if (size) { t.w = Math.max(MIN_TILE.w, snap(t.w + step[0] * GRID)); t.h = Math.max(MIN_TILE.h, snap(t.h + step[1] * GRID)); }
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
            {/* A piece has no title bar (docs/PANACEA-SPEC.md, section 3): a handle while the person is in it, and everything else in
                its right-click menu. A phone has the same handle, shown once a tap picks the piece (S-F1, S-W2, NA-9); its menu is
                the long press. */}
            <SurfaceHandle name={s.title} meta={KINDS[s.kind].meta(s)} icon={s.kind === "image" ? <IconImage size={14} /> : s.kind === "data" ? <IconTable size={14} /> : s.board?.diagram === "flowchart" ? <IconOrg size={14} /> : <IconGrid size={14} />}
              zoom={view.zoom} room={at.w * view.zoom} bar={isMaxed(s.id) ? bar : null} maxed={isMaxed(s.id)} renaming={renamingSurface === s.id} onClose={() => closePiece(s)}
              onRenamed={(name) => { setRenamingSurface(null); if (name) edit((d) => { const t = d.surfaces.find((x) => x.id === s.id); if (t) t.title = name.slice(0, 80); }, `Renamed ${s.title} to ${name}`); }}
              onGrab={surfaceGesture(s, "move")} onMenu={(x, y) => menuOn(s.id, x, y)}
              onMaximize={() => toggleMax(s.id)} />
            {!phone && s.kind !== "board" && !isMaxed(s.id) && pieceEdges(surfaceGesture(s, "move"))}
            {!isMaxed(s.id) && !pickedWith(s.id).length && sideDots(s.id, s.title)}
            <div className="pa-surface-body">
              <SurfaceView surface={s} onSize={(px) => onSurfaceSize(s, px)} />
            </div>
            {!pickedWith(s.id).length && <i className="pa-resize" role="presentation" title="Drag to resize" onPointerDown={surfaceGesture(s, "size")} />}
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
            onMenu={(cx, cy) => openPanelMenuAt(p.id, cx, cy)}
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
        {map && !full && !linking && view.zoom <= FAR_ZOOM && <FarCovers onGo={(id) => bringIn([id])} pieces={pieceIds.split("|").flatMap((id) => { const box = boxOf(id); return box ? [{ id, title: windowName(id), box }] : []; })} />}
      </div>
      {boardMenu && (() => {
        const at = boardMenu.at;
        const piece = (id: string) => () => { const r = blankPiece(id); if (r) onPick(r, at); };
        const pieces = canvas.surfaces.length + hosted.length;
        const items: BoardMenuItem[] = [
          // New is four short groups, the same list everywhere (lib/panacea/newWork.ts, S-C3a). An app this server does not
          // have, or has switched off, is left out; a kind with nothing to start from here is left out too.
          { label: "New", icon: <IconPlus size={15} />, items: NEW_GROUPS.flatMap((g) => [...g.entries.flatMap((e) => {
            const act = e.kind === "board" ? piece(BOARD_PIECE)
              : e.kind === "flowchart" ? piece(FLOWCHART_PIECE)
              : e.kind === "docx" || e.kind === "xlsx" || e.kind === "pptx" ? (onNewFile ? () => onNewFile(e.kind as NewFileKind) : null)
              : onNewWork && (e.mode === "panacea" || usable[e.mode] !== false) ? () => onNewWork?.(e) : null;
            if (!act) return [];
            const icon = e.kind === "board" ? <IconGrid size={15} /> : e.kind === "flowchart" ? <IconOrg size={15} /> : e.kind === "table" ? <IconTable size={15} /> : workIcon(e.mode);
            return [{ label: e.label, icon, act, heading: g.name }];
          }),
          // A control on the canvas (S-A3), the last of Think & data: the picker of the library's panels, here (S-C3).
          ...(g.name === "Think & data" ? [{ label: "Control…", icon: <IconSliders size={15} />, act: () => setSummon({ sx: boardMenu.sx, sy: boardMenu.sy, at }), keys: shortcut("add"), heading: g.name }] : [])]) },
          ...(onOpenFile ? [{ label: "Open a file…", icon: <IconFolder size={15} />, act: onOpenFile }] : []),
          // What Ctrl+V does on the canvas, from the menu (S-C3): a picture or file becomes a piece, rows a table, words a page.
          { label: "Paste", icon: <IconPaste size={15} />, act: () => onPasteHere(at), keys: shortcut("paste") },
          // The canvas kept as a file (S-C3c): in this menu, not on the screen, once there is work to keep. It opens again with
          // Open a file….
          ...(onSaveCanvas && canvas.surfaces.length + canvas.panels.length > 0 ? [{ label: "Save canvas", icon: <IconSave size={15} />, act: onSaveCanvas, keys: shortcut("save") }] : []),
          // Only while there are any (S-X11: no bar of their own). Undo is each piece's own, in its menu (decision 3).
          ...(putAway.length ? [{ label: `Put away (${putAway.length})`, icon: <IconRotateCcw size={15} />, items: putAway.slice(0, 12) }] : []),
          ...(history?.removed.length ? [{ label: `Removed (${history.removed.length})`, icon: <IconRotateCcw size={15} />, items: history.removed.map((r) => ({ label: `Bring back ${r.label}`, act: r.act })) }] : []),
          // Moving around the work only once there is work to move around (CLAUDE.md: controls appear when the work needs them).
          ...(pieces > 0 ? [{ label: "View", icon: <IconEye size={15} />, items: [
            { label: "Show all work", icon: <IconFrame size={15} />, act: () => handle.current?.fit() },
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
          ...(source ? [{ label: `Go to ${windowName(from)}`, icon: <IconArrowRight size={15} />, act: () => { close(); toSource(source.id); } }] : []),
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
          onMax={() => toggleMax(s.id)}
          onRemove={() => closePiece(s)}
          onRename={() => setRenamingSurface(s.id)}
          onDuplicate={onDuplicateSurface ? () => onDuplicateSurface(s) : undefined}
          onSend={(mode) => onLink?.(s.id, mode)}
          onLinkTo={onLink && (appsFor(s.id).length || liveFor(s.id).length || boardsFor(s.id).length) ? () => startLinking(s.id) : undefined}
          undo={history?.steps[s.id]?.undo ?? null} redo={history?.steps[s.id]?.redo ?? null}
          onUndo={() => history?.onUndo(s.id)} onRedo={() => history?.onRedo(s.id)}
          onClose={closePieceMenu} />;
      })()}
      {manyMenu && (() => {
        const own = canvas.surfaces.filter((t) => picked.includes(t.id)), windows = hosted.filter((w) => picked.includes(w.id));
        const count = own.length + windows.length;
        if (count < 2) return null;
        const ids = own.map((t) => t.id), whole = !windows.length;
        return <SeveralMenu x={manyMenu.x} y={manyMenu.y} count={count} onArrange={arrangePicked} onClosePieces={closePicked} onClose={() => setManyMenu(null)}
          onCopy={whole && onCopySurfaces ? (cut) => { onCopySurfaces(ids, cut); if (cut) setPicked([]); } : undefined}
          onDuplicate={whole && onDuplicateSurface ? () => { for (const t of own) onDuplicateSurface(t); } : undefined} />;
      })()}
      {panelMenu && (() => {
        const p = canvas.panels.find((x) => x.id === panelMenu.id);
        return p ? <PanelMenu panel={p} x={panelMenu.x} y={panelMenu.y} actions={panelActions} several={selected.size > 1 && selected.has(p.id) ? selected.size : 0} group={onPanels} onClose={() => setPanelMenu(null)} /> : null;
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
        /* One entry per piece (S-C1a, CV-3): up to four are buttons of their own, more fold into the Pieces list, grouped by kind. */
        const unsavedSet = new Set(unsavedModes.split("|"));
        const dockPieces: DockPiece[] = [
          ...canvas.surfaces.map((surface) => ({ id: surface.id, label: surface.title,
            group: surface.kind === "board" ? "Boards" : surface.kind === "image" ? "Photos" : surface.kind === "data" ? "Tables" : surface.kind === "doc" ? "Pages" : "Other",
            icon: surface.kind === "board" ? surface.board?.diagram === "flowchart" ? <IconOrg size={17} /> : <IconGrid size={17} /> : workIcon(surface.kind === "image" ? "photo" : surface.kind === "data" ? "sheets" : surface.kind === "doc" ? "pages" : "widget"),
            unsaved: false, jump: () => { handle.current?.jump(surface.id); onFocus(surface.id); onJumpWork?.("panacea"); } })),
          /* Several documents open at once (CV-16) are told apart by their files: "memo.docx (Documents)". */
          ...hosted.map((work) => ({ id: work.id, label: hosted.filter((w) => w.mode === work.mode).length > 1 ? workName(work) : work.title, hint: workName(work), group: WORKSPACE_MODES[work.mode].name, icon: workIcon(work.mode),
            unsaved: unsavedSet.has(work.key), jump: () => { handle.current?.jump(work.id); onJumpWork?.(work.mode); } })),
        ];
        /* On a phone the header's ... menu is the way to the board and to every app, over a card as well as over the board. */
        if (phone) {
          return <PhoneWorkMenu host={phoneMenuHost} pieces={dockPieces} focused={full}
            follow={{ on: following, waiting: followWaiting, act: () => { theirs.current = following; onFollow?.(); } }}
            onBoard={() => { fill(null); onJumpWork?.("panacea"); }}
            onGo={(p) => { p.jump(); }} />;
        }
        const back = () => onJumpWork?.(followTarget ?? "panacea");
        const top = topPiece();
        return <WorkDock phone={phone} tucked={!!full} host={navigationHost} pieces={dockPieces}
          max={top ? { name: pieceName(top), on: isMaxed(top), act: () => toggleMax(top) } : null}
          follow={onFollow ? { on: following, waiting: followWaiting, act: () => { theirs.current = following; onFollow(); } } : null}
          onZoomOut={() => { handle.current?.zoomOut(); back(); }} onShowAll={() => { handle.current?.fit(); back(); }} />;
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
          <FloatingMenu className="pa-link-menu pa-chrome" label="Link to" x={linkMenu.x} y={linkMenu.y}>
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
          </FloatingMenu>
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

/** What a piece's work is called, for its handle and the button that jumps to it: the file's or the song's own name, which
    each piece tells the piece bus ("Budget.xlsx"), with the app's name when it has none yet. */
function workName(work: HostedWork): string {
  const name = (pieceStatusOf(work.key).name ?? "").trim();
  return name && name !== work.title ? `${name} (${work.title})` : work.title;
}
