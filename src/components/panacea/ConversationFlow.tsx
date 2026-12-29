import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { SHEET_MOVED, useAtFoot, useFoldedNow, useSheetAskedNow, useSheetHeight, type PreviewLine, type Sheet } from "./chatLayout";
import { CHAT, CHAT_FOOT, setChatHeight, setChatWidth, usePane } from "../../lib/panes";
import { AutoraMark } from "../AutoraMark";
import { IconUser } from "../Icons";
import { ResizeHandle } from "../ResizeHandle";
import { useSideways } from "../../lib/screen";
import { glideSheet } from "./sheetGlide";
import { sheetHeights } from "./sheetHeights";
import { beginSheetDrag as beginDrag, dragSheet as dragFinger, endSheetGesture as endGesture, HANDLE_H, SHEET_PAD, type SheetDrag, type DragDeps } from "./sheetDrag";
import "./ConversationFlow.css";

interface ConversationFlowProps {
  conversation: ReactNode;
  entry: ReactNode;
  todos?: ReactNode;
  workNavigation?: ReactNode;
  conversationLabel?: string;
  /** Nothing has been said yet: a phone's sheet is only as tall as its message box, with no empty glass above it. */
  empty?: boolean;
  /** A phone's sheet is retracted to its entry strip (Canvas only). On a desktop the conversation is never retracted. */
  collapsed?: boolean;
  /** A phone: opens or retracts the sheet. */
  onToggle?: () => void;
  /** A phone, over a tool that has the whole screen: the sheet has a grip in sight, and a tap on it puts the sheet away. */
  onPutAway?: () => void;
  /** A phone: the conversation is a glass sheet over the foot of the canvas instead of a column beside it. */
  phone?: boolean;
  /** A question or permission is waiting: the sheet may not be lowered below half. */
  locked?: boolean;
  /** The last thing or two said, shown on a phone while the sheet is retracted; a tap opens the sheet. */
  preview?: readonly PreviewLine[];
  /** How many steps and memory notes the newest turn holds that the preview leaves out. */
  hiddenSteps?: number;
}

/** Where a touch never moves the sheet: the entry box, where you type. */
const NO_SHEET_DRAG = "textarea, input, select, [contenteditable], .conversation-flow__entry";

/** What paint() needs of the sheet's surroundings, measured once when it starts to move rather than every frame. */
/** `foot` is the gap under the sheet, `nav` the canvas's buttons, which stand on it. */
interface SheetGeometry { parentH: number; half: number; peek: number; min: number; foot: number; nav: HTMLElement | null }

const LEVELS = ["Canvas only", "Half", "Full"] as const;
const FULL = LEVELS.length - 1;
const workButtons = (parent: HTMLElement | null) => parent?.querySelector<HTMLElement>(":scope > .conversation-flow__work-navigation") ?? null;
/** What a move needs to know, read once for every frame of it. `rest` is the folded sheet's height, where it is known. */
function measureSheet(root: HTMLElement, rest: number | null): SheetGeometry {
  const room = root.parentElement?.getBoundingClientRect();
  const parentH = room?.height ?? 0;
  const { half, peek } = sheetHeights(parentH);
  const entry = root.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 90;
  return {
    parentH, half, peek, min: Math.min(rest ?? (HANDLE_H + entry + SHEET_PAD), half),
    foot: (room?.bottom ?? 0) - root.getBoundingClientRect().bottom, nav: workButtons(root.parentElement),
  };
}

/** Tells the canvas how much of its foot the sheet covers: `--flow-sheet-h` keeps the board's bottom row above it,
    and SHEET_MOVED frames the work again. */
function settleBoard(root: HTMLElement, cover: number, width: number, column: boolean) {
  const parent = root.parentElement;
  if (!parent) return;
  parent.style.setProperty("--flow-side-w", column ? `${Math.round(width)}px` : "0px");
  parent.style.setProperty("--flow-sheet-h", `${cover}px`);
  workButtons(parent)?.style.removeProperty("--flow-sheet-h");
  window.dispatchEvent(new Event(SHEET_MOVED));
}
/** Writes how far open the sheet is on the two things that read it: the retracted strip's preview, which fades in as
    the sheet closes, and the conversation itself, which fades out over the last stretch of the way down (2026-12-29).
    Written on those elements rather than as a custom property on the sheet's root, which would invalidate style for
    everything inside it on every frame of a move. */
function paintOpenness(root: HTMLElement, p: number) {
  const preview = root.querySelector<HTMLElement>(".conversation-flow__preview");
  if (preview) preview.style.setProperty("--flow-p", p.toFixed(3));
  /* The preview is fully in at p = 0.556 (its opacity is 1 - p * 1.8), so the messages fade out over exactly that last
     stretch: the two cross-fade, rather than the bubbles being cut off by the sheet's top edge. */
  const list = root.querySelector<HTMLElement>(".conversation-flow__conversation");
  if (list) list.style.opacity = p >= 0.556 ? "" : Math.max(0, p * 1.8).toFixed(3);
}

/** Pins the message list and the column for the whole of a move (ConversationFlow.css): the list at the tallest sheet
    less the message box, so the older messages are already drawn in the strip that opens, and the column out of flow at
    the tall height so the sheet's animated height does not re-lay the thread out on every frame (measured: 265-286ms
    of style recalc per move against 14ms with the column out of flow). */
function pinForGlide(root: HTMLElement, tall: number | undefined, entry: number, listHeight: number) {
  const pinned = tall ? Math.max(0, Math.round(tall - entry)) : listHeight;
  if (pinned > 0) root.style.setProperty("--flow-glide-h", `${pinned}px`);
}

/** Writes how far open the sheet is on the steps behind the conversation, stepped in twelfths: each write re-lays the
    thread out (their max-height follows --flow-q), and a write every frame cost 7-9 dropped frames a move against 4-5
    stepped (measured at normal speed). Only a change is written, so a move makes about a dozen layout passes, not one
    per frame. */
function paintSteps(root: HTMLElement, q: number, last: { current: number }) {
  const step = Math.round(q * 12) / 12;
  if (step === last.current) return;
  last.current = step;
  for (const detail of root.querySelectorAll<HTMLElement>(".flow-detail")) detail.style.setProperty("--flow-q", step.toFixed(3));
}

/** Whether a finger at this x is on the sheet's left half, the only side whose swipes open and close it. */
function onSheetSide(root: HTMLElement, x: number) {
  const box = root.getBoundingClientRect();
  return x - box.left <= box.width / 2;
}

/** Hosts the live Thread and native composer without taking ownership of either: a column set into the left of the page on a desktop,
    from the header to the foot, whose right edge pulls (along the foot at the full width where the window is too narrow and upright
    for two columns); a glass sheet floating over the foot of the canvas on a phone. */
export function ConversationFlow({
  conversation,
  entry,
  todos,
  workNavigation,
  conversationLabel = "Conversation with Autora",
  collapsed = false,
  onToggle,
  onPutAway,
  phone = false,
  empty = false,
  locked = false,
  preview,
  hiddenSteps = 0,
}: ConversationFlowProps) {
  const conversationId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const atFoot = useAtFoot(), pulled = usePane(atFoot ? "foot" : "column");
  /* Only a phone's sheet retracts: on a desktop the conversation is always there. A fold or an opening is answered at
     once, before App's own copy of it arrives: App's re-render of the whole app landed on the first frames of the move
     (measured: 81ms of React and 64ms of layout under a 4x throttle). */
  const justFolded = useFoldedNow();
  /* An ask that has just been made (a tap on the strip) opens the sheet at once, before App's own copy of it arrives. */
  const justAsked = useSheetAskedNow();
  const shut = phone && (justFolded ?? collapsed) && !justAsked;
  // A retracted sheet hides the history: focus inside it moves to the sheet's handle rather than being lost.
  useEffect(() => {
    const history = historyRef.current;
    if (shut && history?.contains(document.activeElement)) handleRef.current?.focus({ preventScroll: true });
  }, [shut]);

  // Phone sheet: Canvas only (the retracted conversation), half, full. A tap steps up and wraps to the canvas;
  // a drag or the arrow keys move one level. Lowering to the canvas goes through the same refusal as Retract.
  // A question or permission waiting holds it at half at least, whatever height it was left at.
  /* The height is the sheet's own store (chatLayout.ts), not app state: a level change used to re-render the whole app
     in the middle of the glide (measured: 137ms of one frame under a 4x throttle), which is what dropped frames on the
     flick from half to full. Only this component subscribes, so a move re-renders nothing else. */
  const [stored, setStored] = useSheetHeight();
  /* The sheet has three heights now: canvas only (retracted), half and full. "A little" (a third of the screen) is gone:
     it was the stop the sheet got caught at between retracted and half. */
  const level = shut ? 0 : Math.max(locked ? 1 : 0, stored === "full" ? FULL : 1);
  const shownSheet: Sheet = level === FULL ? "full" : "half";
  /** On a phone on its side the open conversation is a column at the left, whatever height its sheet was pulled to, and its right edge
      puts it away; folded, or with nothing said yet, it is the message box along the foot (S-F1a). */
  const beside = useSideways() && phone && !shut && !empty;
  // The sheet glides between heights. The new level is laid out at once; the root's own height is then animated from
  // where it was, so the conversation slides rather than snaps. While it moves (a glide or a finger) the sheet lies
  // over a canvas that never changes size (`data-gliding`, ConversationFlow.css), so only the sheet is
  // laid out each frame: resizing the canvas and the editors in it every frame is what made the sheet stutter.
  const lastBox = useRef<DOMRect | null>(null);
  const restBox = useRef<number | null>(null);
  const gliding = useRef(false);
  const sheetDrag = useRef<SheetDrag | null>(null);
  const geometry = useRef<SheetGeometry | null>(null);
  /** Redraws the faded top edge of the message list; it waits while the sheet moves (see the effect that sets it). */
  const refreshEdge = useRef<() => void>(() => undefined);
  /** Puts the message list on its newest message. */
  const toNewest = (root: HTMLElement) => {
    const list = root.querySelector<HTMLElement>(".thread");
    if (list) list.scrollTop = list.scrollHeight;
  };
  /** The sheet starts to move: measure its surroundings once, for every frame of the move.
   *
   *  `tall` is the height the sheet is laid out at for the whole move (the taller of where it was and where it is
   *  going): the message list is pinned to that rather than to the height it had when the move began, so the messages
   *  fill the sheet as it is revealed instead of leaving empty glass above them until it settles (R15, 2026-12-29). */
  const startMoving = (root: HTMLElement, tall?: number) => {
    /* Measured BEFORE data-gliding goes on: the rule that pins the list (ConversationFlow.css) would otherwise be in
       force for the measurement, report the collapsed height (0px) and pin the messages away for the whole move — only
       the message box stayed on screen until the finger let go. */
    const list = root.querySelector<HTMLElement>(".conversation-flow__conversation");
    const listHeight = list ? Math.round(list.getBoundingClientRect().height) : 0;
    const entry = root.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 0;
    geometry.current = measureSheet(root, restBox.current);
    gliding.current = true;
    pinForGlide(root, tall, entry, listHeight);
    root.dataset.gliding = "";
  };  /** The sheet lies over the canvas, so the board never changes size with it: once the sheet is at rest the board is
      told how much of its foot is covered (--flow-sheet-h keeps its bottom row above the sheet) and that the room
      above has changed (SHEET_MOVED: it frames the work again). */
  const settledAt = useRef(-1);
  const settled = (root: HTMLElement, moved = false) => {
    const parent = root.parentElement;
    if (!parent) return;
    const at = root.getBoundingClientRect(), column = root.classList.contains("is-beside");
    const cover = column || !at.height ? 0 : Math.round(Math.max(0, parent.getBoundingClientRect().bottom - at.top));
    // After a move the board is always told, even back at the height it last heard of.
    if (!moved && cover === settledAt.current) return;
    settledAt.current = cover;
    settleBoard(root, cover, at.width, column);
  };
  const stopMoving = (root: HTMLElement) => {
    gliding.current = false;
    delete root.dataset.gliding;
    root.style.removeProperty("height");
    root.style.removeProperty("--flow-glide-h");
    geometry.current = null;
    paintDone(root);
    const parent = root.parentElement;
    const at = root.getBoundingClientRect();
    const bottom = parent?.getBoundingClientRect().bottom ?? 0;
    toNewest(root);
    refreshEdge.current();
    const column = root.classList.contains("is-beside");
    const cover = column || !at.height ? 0 : Math.round(Math.max(0, bottom - at.top));
    settledAt.current = cover;
    settleBoard(root, cover, at.width, column);
  };
  // How far open the sheet is, as two numbers on the root for the stylesheet: p runs 0 to 1 from canvas only to a little
  // (the preview gives way to the messages), q from half to full (the steps fade in and the list sets off from the
  // top). At rest they follow the level; while the sheet moves they follow its height, frame by frame.
  const levelRef = useRef(level);
  levelRef.current = level;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const frame = useRef(0);
  /* Where a glide is in its own animation, so paint() reads the height being shown: during a glide the box is the tall
     one the clip cuts down, which held --flow-p and --flow-q at 1 for the whole move. */
  const glideSpan = useRef<{ from: number; to: number; progress: () => number } | null>(null);
  const lastQ = useRef(-1);
  const paintDone = (root: HTMLElement) => {
    const at = levelRef.current;
    const p = at === 0 ? "0" : "1";
    const q = at === FULL ? "1" : "0";
    root.style.setProperty("--flow-p", p);
    root.style.setProperty("--flow-q", q);
    /* Written on the same elements paint() writes: a value left on the preview from a move outranks the root's, and the
       collapsed strip's opacity is 1 - --flow-p * 1.8, so a stale 1 faded it to nothing (2026-12-29). */
    paintOpenness(root, at === 0 ? 0 : 1);
    /* Through paintSteps, not a write of its own: the last glide frame has already put the resting value on the steps,
       so this writes nothing at all when the sheet settles where the move ended (15 style writes over the whole thread
       were the settle frame's cost, measured 57-63ms on a 42-message thread). */
    paintSteps(root, at === FULL ? 1 : 0, lastQ);
  };
  const paint = (root: HTMLElement) => {
    const at = geometry.current;
    if (!at) return;
    const { parentH, half, peek, min, foot, nav } = at;
    // Every read comes before every write, so a frame lays the sheet out once, not once per measurement.
    const span = glideSpan.current;
    const h = sheetDrag.current?.active
      ? sheetDrag.current.h
      : span ? span.from + (span.to - span.from) * span.progress() : root.getBoundingClientRect().height;
    const p = peek > min ? Math.max(0, Math.min(1, (h - min) / (peek - min))) : 1;
    const q = parentH > half ? Math.max(0, Math.min(1, (h - half) / (parentH - half))) : 0;
    /* Written on the few elements that read them, not on the sheet's root: a custom property on the root invalidates style
       for everything inside it, which is the whole conversation on every frame of a move. */
    paintOpenness(root, p);
    paintSteps(root, q, lastQ);
    // The canvas's buttons ride on the sheet: told on themselves, so nothing else is styled again each frame.
    nav?.style.setProperty("--flow-sheet-h", `${Math.round(Math.max(0, h + foot))}px`);
    // The messages stay on the newest at every height: the sheet grows and shrinks above them, it never scrolls them.
    // Only when the list is not pinned for the move: while it moves the list keeps its height (data-gliding), so its
    // scroll position is already at the newest and reading scrollHeight every frame forced a layout of the whole
    // thread (measured: 1184ms of a 40-frame drag on a 6x-throttled phone, the single largest cost of the drag).
    if (!gliding.current) toNewest(root);
    // The card above the sheet follows it as it is pulled, not only once it has settled.
    window.dispatchEvent(new Event(SHEET_MOVED));
    /* The focused card's height, written straight to the card so it follows the sheet without React re-rendering the whole
       board on every frame of the drag (measured: 1018ms of a 40-frame drag on a 6x-throttled phone). The card's own
       place is the same 8px inset the sheet stands in (useFilled.ts, INSET). It is set again by React when the sheet rests. */
    const board = root.parentElement;
    const card = board?.querySelector<HTMLElement>(".pw-engine.is-max, .pa-surface.is-max");
    if (card) card.style.height = `${Math.max(120, Math.round(parentH - foot - h - 16))}px`;
    /* The top fade is measured from the list's own top edge, so it is redrawn as the sheet moves. During a glide the
       list is pinned and its top edge holds still, so the fade is already right: recomputing it every frame was most of
       the style work of a glide (145ms over one move). */
    if (sheetDrag.current?.active) refreshEdge.current();
  };
  const follow = () => {
    cancelAnimationFrame(frame.current);
    const tick = () => {
      const root = rootRef.current;
      if (!root) return;
      if (gliding.current) { paint(root); frame.current = requestAnimationFrame(tick); } else paintDone(root);
    };
    frame.current = requestAnimationFrame(tick);
  };
  /** The sheet glides from where it was to where it is now (sheetGlide.ts keeps the animation itself). */
  const glide = (root: HTMLElement, from: DOMRect, to: DOMRect) =>
    glideSheet(root, from, to, { startMoving, follow, gliding, sheetDrag, stopMoving, lastBox, glideSpan });
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !phone) return;
    if (!gliding.current) paintDone(root);
  }, [phone, level]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !phone || typeof ResizeObserver === "undefined") return;
    const parent = root.parentElement;
    const watch = new ResizeObserver(() => {
      if (gliding.current) return;
      lastBox.current = root.getBoundingClientRect();
      if (root.classList.contains("is-collapsed")) restBox.current = lastBox.current.height;
      settled(root);
    });
    watch.observe(root);
    return () => {
      watch.disconnect();
      settledAt.current = -1;
      parent?.style.removeProperty("--flow-sheet-h");
      parent?.style.removeProperty("--flow-side-w");
      window.dispatchEvent(new Event(SHEET_MOVED));
    };
  }, [phone]);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !phone) { lastBox.current = null; return; }
    const from = lastBox.current;
    const to = root.getBoundingClientRect();
    lastBox.current = to;
    if (!from) return;
    return glide(root, from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- glide only reads refs and the DOM
  }, [phone, level]);

  const setLevel = (target: number) => {
    // A question or permission waiting keeps the sheet at half or above: it needs the room.
    const next = Math.max(locked ? 1 : 0, Math.min(FULL, target));
    if (next === level) return;
    if (next === 0) { onToggle?.(); return; }
    if (shut) onToggle?.();
    setStored(next === FULL ? "full" : "half");
  };
  const cycle = () => setLevel(level === FULL ? (locked ? 1 : 0) : level + 1);
  /** What the finger's part of the sheet needs from here (sheetDrag.ts). */
  const dragDeps: DragDeps = { rootRef, sheetDrag, restBox, locked, level, lastBox, startMoving, stopMoving, follow, glide, setLevel };
  const beginSheetDrag = (y: number) => beginDrag(dragDeps, y);
  const dragSheet = (y: number) => dragFinger(dragDeps, y);
  const endSheetGesture = () => endGesture(dragDeps);
  // The sheet is split down the middle. A swipe on its left half only ever moves the sheet (anywhere but where you
  // type): it never scrolls, not even when the sheet cannot follow (up once it is full, down once it is retracted),
  // so every move there is claimed from the first one, before the browser can start a pan of its own. On its right
  // half a swipe only scrolls the conversation and never moves the sheet. Moves are applied once per frame, not once
  // per touch event: a phone reports touches faster than it draws. Touch events, not pointer events, because a pan
  // the browser takes up is cancelled from under pointer events.
  const touchRef = useRef({ begin: beginSheetDrag, drag: dragSheet, end: endSheetGesture });
  touchRef.current = { begin: beginSheetDrag, drag: dragSheet, end: endSheetGesture };
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !phone) return;
    let from = 0;
    let mode: "idle" | "pending" | "drag" = "idle";
    let pendingY: number | null = null;
    let tick = 0;
    const flush = () => {
      tick = 0;
      if (pendingY == null) return;
      const y = pendingY;
      pendingY = null;
      touchRef.current.drag(y);
    };
    const onStart = (event: TouchEvent) => {
      const target = event.target as HTMLElement | null;
      mode = "idle";
      if (event.touches.length !== 1 || !target || target.closest(NO_SHEET_DRAG)) return;
      /* The handle has its own pointer handlers (onPointerDown/Move/Up below), so a press on it is theirs: running both
         began the same drag twice, and the second begin read the tall box the first had just set (R16, 2026-12-29). */
      if (target.closest(".conversation-flow__handle")) return;
      if (!onSheetSide(root, event.touches[0].clientX)) return;
      from = event.touches[0].clientY;
      mode = "pending";
    };
    const onMove = (event: TouchEvent) => {
      if (mode === "idle") return;
      if (event.cancelable) event.preventDefault();
      const y = event.touches[0].clientY;
      if (mode === "pending") {
        if (Math.abs(y - from) < 3) return;
        mode = "drag";
        touchRef.current.begin(from);
      }
      pendingY = y;
      if (!tick) tick = requestAnimationFrame(flush);
    };
    const onEnd = () => {
      if (mode === "drag") {
        cancelAnimationFrame(tick);
        flush();
        touchRef.current.end();
      }
      mode = "idle";
    };
    root.addEventListener("touchstart", onStart, { passive: true });
    root.addEventListener("touchmove", onMove, { passive: false });
    root.addEventListener("touchend", onEnd);
    root.addEventListener("touchcancel", onEnd);
    return () => {
      cancelAnimationFrame(tick);
      root.removeEventListener("touchstart", onStart);
      root.removeEventListener("touchmove", onMove);
      root.removeEventListener("touchend", onEnd);
      root.removeEventListener("touchcancel", onEnd);
    };
  }, [phone]);
  const keySheet = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") setLevel(level + 1);
    else if (event.key === "ArrowDown") setLevel(level - 1);
    else if (event.key === "Home") setLevel(0);
    else if (event.key === "End") setLevel(FULL);
    else if (event.key === "Enter" || event.key === " ") cycle();
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    let frame = 0;
    let messages: HTMLElement[] = [];
    let dirty = true;
    const faded = new Set<HTMLElement>();
    /* Whether a message holds a fixed overlay (a maximised widget, an expanded picture): it stays unmasked. Read from the
       DOM once per message and kept until the thread changes, not per frame: walking every child of every visible message
       with getComputedStyle was 95 calls a frame while the sheet was dragged, and that is what made the drag stutter. */
    let fixedIn = new WeakMap<HTMLElement, boolean>();
    let lastHistoryHeight = -1;
    const hasFixed = (message: HTMLElement) => {
      let held = fixedIn.get(message);
      if (held === undefined) {
        held = Array.from(message.querySelectorAll("*")).some((node) => getComputedStyle(node).position === "fixed");
        fixedIn.set(message, held);
      }
      return held;
    };
    const update = () => {
      frame = 0;
      /* While the sheet glides the list is pinned, so its top edge does not move and the fade is already right: measuring
         every message each frame was 160 forced style+layout passes (92ms) over one glide. A finger drag still tracks. */
      if (gliding.current && !sheetDrag.current?.active) return;
      const thread = history.querySelector<HTMLElement>(".thread");
      if (!thread) return;
      if (dirty) {
        messages = Array.from(thread.querySelectorAll<HTMLElement>(".msg"));
        fixedIn = new WeakMap();
        dirty = false;
      }
      /* Every read first, then every write: a style written between two measurements makes the browser lay the sheet out
         again for the next one. */
      const historyHeight = history.getAttribute("aria-hidden") !== "true" ? history.getBoundingClientRect().height : null;
      const edge = thread.getBoundingClientRect().top;
      // Messages follow DOM order. Find the live top edge without measuring every old turn.
      let low = 0;
      let high = messages.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (messages[middle].getBoundingClientRect().bottom <= edge) low = middle + 1;
        else high = middle;
      }
      const next = new Set<HTMLElement>();
      const starts = new Map<HTMLElement, number>();
      for (let index = low; index < messages.length; index += 1) {
        const message = messages[index];
        const rect = message.getBoundingClientRect();
        if (rect.top >= edge + 36) break;
        // Fade only the bubble's top strip, never a long reply's entire visible body.
        // A focused control or fixed overlay stays unmasked, including its focus ring.
        if (message.contains(document.activeElement) || hasFixed(message)) continue;
        starts.set(message, edge - rect.top);
        next.add(message);
      }
      /* Only when it has changed: this property sets the conversation's own height (ConversationFlow.css), so rewriting
         it every frame of a move invalidated style for the whole thread (measured: 70-96ms per frame at 4x). */
      if (historyHeight !== null && historyHeight !== lastHistoryHeight) {
        lastHistoryHeight = historyHeight;
        history.style.setProperty("--flow-history-height", `${historyHeight}px`);
      }
      for (const [message, start] of starts) {
        message.style.setProperty("--flow-edge-mask", `linear-gradient(to bottom, transparent ${start}px, var(--text) ${start + 36}px)`);
      }
      for (const message of faded) {
        if (!next.has(message)) message.style.removeProperty("--flow-edge-mask");
      }
      faded.clear();
      for (const message of next) faded.add(message);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    refreshEdge.current = schedule;
    const mutation = new MutationObserver(() => {
      dirty = true;
      schedule();
    });
    mutation.observe(history, { childList: true, subtree: true, characterData: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(history);
    history.addEventListener("scroll", schedule, true);
    history.addEventListener("focusin", schedule);
    history.addEventListener("focusout", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      mutation.disconnect();
      resize.disconnect();
      history.removeEventListener("scroll", schedule, true);
      history.removeEventListener("focusin", schedule);
      history.removeEventListener("focusout", schedule);
      refreshEdge.current = () => undefined;
      for (const message of faded) message.style.removeProperty("--flow-edge-mask");
      history.style.removeProperty("--flow-history-height");
    };
  }, []);

  const navigation = workNavigation != null && (
    <div className="conversation-flow__work-navigation" role="group" aria-label="Workspace navigation">
      {workNavigation}
    </div>
  );
  /** A desktop's column: what the person has pulled it to (null: its own size), and the seam they pull. */
  const chosen = phone ? null : pulled;
  const limits = atFoot ? CHAT_FOOT : CHAT, setChosen = atFoot ? setChatHeight : setChatWidth;

  return (
    <>
    <div
      ref={rootRef}
      className={`conversation-flow${shut ? " is-collapsed" : ""}${empty ? " is-empty" : ""}${phone ? " is-sheet" : " is-docked"}${phone && !shut ? ` is-${shownSheet}` : ""}${!phone && atFoot ? " is-at-foot" : ""}${onPutAway ? " has-grip" : ""}${beside ? " is-beside" : ""}`}
      style={chosen === null ? undefined : { "--flow-size": `${chosen}px` } as CSSProperties}
    >
      {phone && beside && (
        <button className="conversation-flow__fold" type="button" aria-label="Fold the conversation" title="Fold the conversation" onClick={onPutAway ?? onToggle}><span aria-hidden="true" /></button>
      )}
      {phone && !beside && (
        <div
          className="conversation-flow__handle"
          ref={handleRef}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Conversation size"
          aria-valuemin={0}
          aria-valuemax={FULL}
          aria-valuenow={level}
          aria-valuetext={LEVELS[level]}
          onKeyDown={keySheet}
          onPointerDown={(event) => {
            const root = rootRef.current;
            if (!root || (!onPutAway && !onSheetSide(root, event.clientX))) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            beginSheetDrag(event.clientY);
          }}
          onPointerMove={(event) => dragSheet(event.clientY)}
          onPointerUp={() => {
            const tapped = sheetDrag.current?.active === false;
            endSheetGesture();
            if (tapped) onPutAway?.();
          }}
          onPointerCancel={endSheetGesture}
        >
          <span aria-hidden="true" />
        </div>
      )}
      <div className="conversation-flow__column">
        <section
          className="conversation-flow__conversation"
          id={conversationId}
          ref={historyRef}
          aria-label={conversationLabel}
          aria-hidden={shut || undefined}
          {...(shut ? { inert: "" } : {})}
        >
          {conversation}
        </section>
        <div className="conversation-flow__entry-area">
          {phone && onToggle && preview && preview.length > 0 && (
            <button
              className="conversation-flow__preview"
              type="button"
              onClick={onToggle}
              aria-controls={conversationId}
              tabIndex={shut ? 0 : -1}
              aria-label={`Open the conversation. ${preview.map((line) => `${line.who}: ${line.text}`).join(" ")}`}
            >
              {preview.map((line, index) => (
                <span className="conversation-flow__preview-line" key={index} aria-hidden="true">
                  <i className={`conversation-flow__who is-${line.who === "You" ? "you" : "agent"}`}>{line.who === "You" ? <IconUser size={11} /> : <AutoraMark size={16} />}</i>
                  {line.text}
                </span>
              ))}
              {hiddenSteps > 0 && (
                <span className="conversation-flow__preview-more" aria-hidden="true">
                  {hiddenSteps} {hiddenSteps === 1 ? "step" : "steps"} and memory notes hidden · tap to see
                </span>
              )}
            </button>
          )}
          {todos != null && <div className="conversation-flow__todos">{todos}</div>}
          <div className="conversation-flow__entry">{entry}</div>
        </div>
      </div>
    </div>
    {!phone && <ResizeHandle className="is-chat" label="Resize the conversation" grows={atFoot ? "up" : "right"} min={limits.min} max={limits.max}
      value={chosen ?? limits.fallback} onChange={setChosen} onReset={() => setChosen(null)} />}
    {navigation}
    </>
  );
}
