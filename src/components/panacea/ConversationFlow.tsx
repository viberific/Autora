import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useAtFoot, useCanvasBare, useFoldedNow, useSheetAskedNow, useSheetHeight, type PreviewLine, type Sheet } from "./chatLayout";
import { CHAT, CHAT_FOOT, setChatHeight, setChatWidth, usePane } from "../../lib/panes";
import { AutoraMark } from "../AutoraMark";
import { IconUser } from "../Icons";
import { ResizeHandle } from "../ResizeHandle";
import { useSideways } from "../../lib/screen";
import { sheetMotion, type SheetMotion } from "./sheetMotion";
import "./ConversationFlow.css";

interface ConversationFlowProps {
  conversation: ReactNode;
  entry: ReactNode;
  todos?: ReactNode;
  workNavigation?: ReactNode;
  conversationLabel?: string;
  /** Nothing has been said yet: a phone's sheet is only as tall as its message box, with no empty glass above it. */
  empty?: boolean;
  /** Nothing has been said, though there is something to read (how to connect a model): the canvas keeps its usual share. */
  unsaid?: boolean;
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

const LEVELS = ["Canvas only", "Half", "Full"] as const;
const FULL = LEVELS.length - 1;
/** Where the stylesheet can put the folded history away whole (content-visibility: hidden), it is out of reach of a finger, Tab and
    a screen reader by that alone. `inert` does the same but is inherited: every message was styled again on each fold and opening. */
const PUT_AWAY = typeof CSS !== "undefined" && CSS.supports("content-visibility", "hidden");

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
  unsaid = false,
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
  /* With nothing on the canvas yet it is at full, until the person lowers it or work arrives (S-F1a): half a screen of empty canvas is
     of no use to anyone. What they chose over their work is kept for when there is some. */
  const bare = useCanvasBare() && !empty && !unsaid;
  const [lowered, setLowered] = useState(false);
  useEffect(() => { if (!bare) setLowered(false); }, [bare]);
  const level = shut ? 0 : Math.max(locked ? 1 : 0, (bare ? !lowered : stored === "full") ? FULL : 1);
  const shownSheet: Sheet = level === FULL ? "full" : "half";
  /** On a phone on its side the open conversation is a column at the left, whatever height its sheet was pulled to, and its right edge
      puts it away; folded, or with nothing said yet, it is the message box along the foot (S-F1a). */
  const beside = useSideways() && phone && !shut && !empty;
  // Under a finger and gliding between its heights, the sheet is sheetMotion.ts's: nothing here renders while it moves.
  const motion = useRef<SheetMotion | null>(null);
  const host = useRef({ level, locked, empty, setLevel: (_target: number) => undefined as void });
  const placed = workNavigation != null;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !phone || typeof ResizeObserver === "undefined") return;
    const sheet = sheetMotion(root, {
      level: () => host.current.level, locked: () => host.current.locked, empty: () => host.current.empty,
      setLevel: (target) => host.current.setLevel(target),
    });
    motion.current = sheet;
    return () => { motion.current = null; sheet.stop(); };
  }, [phone]);
  const was = useRef({ level, empty });
  useLayoutEffect(() => {
    const moved = was.current.level !== level || was.current.empty !== empty;
    was.current = { level, empty };
    if (moved) motion.current?.toLevel();
  }, [level, empty]);
  useLayoutEffect(() => { if (placed) motion.current?.place(); }, [placed, phone]);

  const setLevel = (target: number) => {
    // A question or permission waiting keeps the sheet at half or above: it needs the room.
    const next = Math.max(locked ? 1 : 0, Math.min(FULL, target));
    if (next === level) return;
    if (next === 0) { onToggle?.(); return; }
    if (shut) onToggle?.();
    if (bare) setLowered(next !== FULL);
    else setStored(next === FULL ? "full" : "half");
  };
  // Written in the render, before any effect: the change of level it answers is a layout effect's.
  host.current = { level, locked, empty, setLevel };
  const cycle = () => setLevel(level === FULL ? (locked ? 1 : 0) : level + 1);
  // The sheet is split down the middle. A swipe on its left half only ever moves the sheet (anywhere but where you
  // type): it never scrolls, not even when the sheet cannot follow (up once it is full, down once it is retracted),
  // so every move there is claimed from the first one, before the browser can start a pan of its own. On its right
  // half a swipe only scrolls the conversation and never moves the sheet. Moves are applied once per frame, not once
  // per touch event: a phone reports touches faster than it draws. Touch events, not pointer events, because a pan
  // the browser takes up is cancelled from under pointer events.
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
      motion.current?.drag(y);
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
        motion.current?.press(from);
      }
      pendingY = y;
      if (!tick) tick = requestAnimationFrame(flush);
    };
    const onEnd = () => {
      if (mode === "drag") {
        cancelAnimationFrame(tick);
        flush();
        motion.current?.release();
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
      className={`conversation-flow${shut ? " is-collapsed" : ""}${empty ? " is-empty" : ""}${phone ? " is-sheet" : " is-docked"}${phone && !shut ? ` is-${shownSheet}` : ""}${!phone && atFoot ? " is-at-foot" : ""}${onPutAway ? " has-grip" : ""}${beside ? " is-beside" : ""}${bare ? " is-roomy" : ""}`}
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
            motion.current?.press(event.clientY);
          }}
          onPointerMove={(event) => motion.current?.drag(event.clientY)}
          onPointerUp={() => { if (motion.current?.release()) onPutAway?.(); }}
          onPointerCancel={() => motion.current?.release()}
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
          {...(shut && !PUT_AWAY ? { inert: "" } : {})}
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
