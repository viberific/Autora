import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { onReach } from "../../lib/reach";
import { IconChevron, IconEye, IconEyeOff, IconFrame, IconMaximize, IconMinimize, IconMinus, IconMoreH, IconX } from "../Icons";
import { useNamedPieces } from "../../lib/namedPieces";
import { DOCK_ICONS, DockButton, DockPieces, type DockPiece } from "./DockPieces";

/** How long the pointer rests on the tab before the dock comes out (a pass over it on the way to a scroll bar does not bring it), how long it waits once
    left, and how long after a finger has used one of its buttons. */
const REST_MS = 90, LEFT_MS = 350, USED_MS = 2500;
/** A press on the tab this soon after the pointer brought the dock out is the one that asked for it, not one to put it away. */
const ASKED_MS = 600;

/**
 * The dock (docs/PANACEA-SPEC.md, S-C1a): at the canvas's top right, a button for each piece (past four, one list), Zoom out, Show all
 * work, Maximise for the piece worked on last, and Follow.
 *
 * It is out of the way where the work needs the room. A phone's is one small button until it is tapped. While a piece is maximised, on a
 * phone too, it waits behind the window's right edge with only its tab in sight (S-W7): the pointer resting on the tab, a tap on it or Enter brings it
 * out over the work, and it goes back once it is left. The page is told neither of a press in an editor's frame (`onReach` finds out) nor,
 * surely, of a pointer that went from the dock into one: a clear pane over the work hears the first move there, and is gone. Not on a phone,
 * where it would only take the first touch from the work.
 */
export function WorkDock({ phone, tucked, host, pieces, max, follow, onZoomOut, onShowAll }: {
  phone: boolean;
  /** A piece has the whole area. */
  tucked: boolean;
  /** Where it is drawn, over the canvas (App.tsx); in the canvas itself without one. */
  host?: HTMLElement | null;
  pieces: DockPiece[];
  /** The piece its Maximise is about, and whether it is maximised; null while there is none. */
  max: { name: string; on: boolean; act: () => void } | null;
  follow: { on: boolean; waiting: boolean; act: () => void } | null;
  onZoomOut: () => void;
  onShowAll: () => void;
}) {
  const folds = phone || tucked;
  useNamedPieces(pieces);
  const [open, setOpen] = useState(false);
  const out = folds && open;
  /** The pointer is on the dock, as far as is known: the pane that hears it leave is there. */
  const [on, setOn] = useState(true);
  const timer = useRef(0);
  const drawer = useRef<HTMLDivElement>(null), tab = useRef<HTMLButtonElement>(null);
  /** Opened with the keys: they go on to its first button. */
  const byKeys = useRef(false);
  const cameOut = useRef(0);
  const turn = useCallback((to: boolean, wait = 0) => {
    window.clearTimeout(timer.current);
    if (wait) timer.current = window.setTimeout(() => setOpen(to), wait); else setOpen(to);
  }, []);
  // A piece maximised from the dock itself has the whole area at once.
  useEffect(() => { setOpen(false); return () => window.clearTimeout(timer.current); }, [folds, tucked]);
  useEffect(() => {
    if (!out) return;
    cameOut.current = Date.now();
    if (byKeys.current) drawer.current?.querySelector<HTMLElement>(".pw-jump-dock button")?.focus();
    byKeys.current = false;
    setOn(true);
    return onReach(".pa-board", ".pw-dock", () => turn(false));
  }, [out, turn]);
  const typed = () => !!drawer.current?.querySelector(":focus-visible");
  const pointed = (to: boolean) => (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    setOn(to);
    if (to || !typed()) turn(to, to ? REST_MS : LEFT_MS);
  };
  const used = (e: ReactMouseEvent) => {
    const how = (e.nativeEvent as PointerEvent).pointerType;
    if (folds && !(e.target as Element).closest(".pw-jump-toggle, .pw-jump-tab") && (phone || how === "touch" || how === "pen")) turn(false, USED_MS);
  };
  const pressTab = (e: ReactMouseEvent) => {
    const how = (e.nativeEvent as PointerEvent).pointerType;
    byKeys.current = !how && !out;
    turn(!out || (how === "mouse" && Date.now() - cameOut.current < ASKED_MS));
  };
  const word = out ? "Hide the work buttons" : "Show the work buttons";
  const dock = (<>
    {tucked && !phone && out && on && <div className="pw-dock-away" onPointerMove={pointed(false)} onPointerDown={() => turn(false)} />}
    <div ref={drawer} className={`pw-dock${tucked ? ` is-tucked${out ? " is-out" : ""}` : ""}`} onClick={used}
      {...(tucked ? {
        onPointerEnter: pointed(true), onPointerLeave: pointed(false),
        onBlur: (e: React.FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !e.currentTarget.matches(":hover")) turn(false, LEFT_MS); },
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Escape" && out) { e.stopPropagation(); turn(false); tab.current?.focus(); } },
      } : {})}>
      {tucked && <button ref={tab} type="button" className="pw-jump-tab" aria-expanded={out} aria-label={word} title={out ? "Hide" : "Go to other work, show all of it, or restore this"} onClick={pressTab}><IconChevron size={11} /></button>}
      <nav className={`pw-jump-dock pa-chrome${phone ? ` is-phone${out || tucked ? " is-open" : ""}` : ""}`} aria-label="Jump to work" {...(tucked && !out ? ({ inert: "" } as object) : {})}>
        {phone && !tucked && <button type="button" className="pw-jump-toggle" aria-expanded={out} aria-label={word} title={out ? "Hide" : "Jump to work, zoom out, show all"}
          onClick={() => turn(!out)}>{out ? <IconX size={14} /> : <IconMoreH size={16} />}</button>}
        {pieces.length > DOCK_ICONS ? <DockPieces pieces={pieces} /> : pieces.map((p) => <DockButton key={p.id} piece={p} />)}
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={onZoomOut}><IconMinus size={16} /></button>
        <button type="button" aria-label="Show all work" title="Show all work" onClick={onShowAll}><IconFrame size={16} /></button>
        {max && <button type="button" data-max aria-label={`${max.on ? "Restore" : "Maximise"} ${max.name}`} title={`${max.on ? "Restore" : "Maximise"} ${max.name}`} onClick={max.act}>
          {max.on ? <IconMinimize size={16} /> : <IconMaximize size={16} />}</button>}
        {/* Follow lives in the dock (S-C1a, CV-2): on, the camera goes where the agent works. */}
        {follow && <button type="button" className={`pw-jump-follow${follow.on ? " is-on" : ""}${follow.on && follow.waiting ? " is-waiting" : ""}`} aria-label="Follow" aria-pressed={follow.on}
          title={!follow.on ? "Follow the agent's work" : follow.waiting ? "Follow waits while you work here, then carries on: press to stop following" : "Following the agent's work: stop following"} onClick={follow.act}>
          {follow.on ? <IconEye size={16} /> : <IconEyeOff size={16} />}</button>}
      </nav>
    </div>
  </>);
  return host ? createPortal(dock, host) : dock;
}
