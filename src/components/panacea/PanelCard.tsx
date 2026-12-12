import { memo, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { treeLive } from "../../lib/panacea/wiring";
import type { Panel } from "../../lib/panacea/canvas";
import { IconMoreH, IconX } from "../Icons";
import { Atom } from "./Atoms";

export interface PanelActions {
  /** Pointer down on the title bar: a move begins (or Shift picks it). */
  grab: (panel: Panel, e: ReactPointerEvent<HTMLElement>) => void;
  /** Pointer down on the right edge: a resize begins. */
  widen: (panel: Panel, e: ReactPointerEvent<HTMLElement>) => void;
  pin: (panel: Panel) => void;
  close: (panel: Panel) => void;
  /** Not this: put it away and teach Panacea not to offer it. */
  notThis: (panel: Panel) => void;
  keep: (panel: Panel) => void;
  discard: (panel: Panel) => void;
  wake: (panel: Panel) => void;
  /** "You write" / "Autora writes": who fills its text and list fields. */
  writes: (panel: Panel) => void;
}


export const PANEL_WHO: Record<Panel["by"], string> = { agent: "Autora placed it", person: "You placed it", rule: "It came with the work" };

/**
 * A panel on the canvas: a light widget, its name and Close and then its controls (S-A3, CV-17; Brian's answer 6). Why it
 * is here, Not this, Pin and who writes its words are in its own menu: a right-click on its name, the menu key or Shift+F10
 * there, or the "⋯" a finger gets on a picked one. A draft (a bespoke piece being worked out) offers Keep in library and
 * Discard; a dim one (the work moved on) wakes with a click.
 */
export const PanelCard = memo(function PanelCard({ panel, selected, fresh, offset, width, actions, picked, onMenu, onPress, onTravel, onRelease, onCancel, onClickCapture }: {
  panel: Panel;
  selected: boolean;
  fresh: boolean;
  picked: boolean;
  /** Its own menu, at a point on the screen. */
  onMenu: (x: number, y: number) => void;
  onPress: (e: ReactPointerEvent<HTMLElement>) => void;
  onTravel: (e: ReactPointerEvent<HTMLElement>) => void;
  onRelease: (e: ReactPointerEvent<HTMLElement>) => void;
  onCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onClickCapture: (e: ReactMouseEvent<HTMLElement>) => void;
  /** While being dragged: how far it has moved, in canvas pixels. */
  offset: { dx: number; dy: number } | null;
  /** While being widened. */
  width: number | null;
  actions: PanelActions;
}) {
  const draft = panel.state === "draft";
  const dim = panel.state === "dim";
  const style = {
    left: panel.x,
    top: panel.y,
    width: width ?? panel.w,
    ...(panel.h ? { height: panel.h } : {}),
    ...(offset ? { transform: `translate(${offset.dx}px, ${offset.dy}px)` } : {}),
  };
  return (
    <div
      className={`pa-panel is-${panel.state}${selected ? " is-selected" : ""}${picked ? " is-picked" : ""}${fresh ? " is-fresh" : ""}${offset ? " is-moving" : ""}${panel.pinned ? " is-pinned" : ""}`}
      data-panel={panel.id}
      style={style}
      // A finger held picks it, and the "⋯" on it offers the menu (lib/touchSelect.ts).
      onPointerDown={(e) => { if (dim) { e.stopPropagation(); actions.wake(panel); return; } onPress(e); }}
      onPointerMove={onTravel}
      onPointerUp={onRelease}
      onPointerCancel={onCancel}
      onClickCapture={onClickCapture}
      aria-label={`${panel.title}${draft ? " (draft)" : dim ? " (faded)" : ""}`}
      role="group"
    >
      <header
        className="pa-head"
        tabIndex={dim ? -1 : 0}
        onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button")) return; actions.grab(panel, e); }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMenu(e.clientX, e.clientY); }}
        onKeyDown={(e: ReactKeyboardEvent<HTMLElement>) => {
          if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
          e.preventDefault(); e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          onMenu(r.left + 12, r.bottom);
        }}
      >
        <span className="pa-title">{panel.title}</span>
        {draft && <span className="pa-draft-tag">Draft</span>}
        {panel.writes === "agent" && <span className="pa-draft-tag" title="Autora may fill its words; change it in its menu">Autora writes</span>}
        <span className="pa-head-acts">
          {picked && <button type="button" className="pa-more" aria-label={`Menu for ${panel.title}`} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom); }}><IconMoreH size={13} /></button>}
          <button type="button" data-act="close" aria-label="Put away" onClick={() => actions.close(panel)}><IconX size={11} /></button>
        </span>
      </header>
      {/* A panel from before its app was connected (lib/panacea/wiring.ts): said, rather than left to look like it works. */}
      {!treeLive(panel.tree) && (
        <div className="pa-offer is-top pa-unwired">
          <span>Not connected to its app yet: these controls change nothing. Put it away, or use the app's own window.</span>
          <span className="pa-offer-acts"><button type="button" className="pa-btn" data-act="close" onClick={() => actions.close(panel)}>Put away</button></span>
        </div>
      )}
      <div className="pa-body" ref={(el) => el?.toggleAttribute("inert", dim || !treeLive(panel.tree))}>
        <Atom node={panel.tree} panel={panel} />
      </div>
      {draft && (
        <footer className="pa-offer">
          <span>Made for this. Tell Autora what to change, or keep it.</span>
          <span className="pa-offer-acts">
            <button type="button" className="pa-btn is-accent" data-act="keep" onClick={() => actions.keep(panel)}>Keep in library</button>
            <button type="button" className="pa-btn" data-act="discard" onClick={() => actions.discard(panel)}>Discard</button>
          </span>
        </footer>
      )}
      {!dim && <i className="pa-resize" aria-hidden="true" onPointerDown={(e) => actions.widen(panel, e)} />}
    </div>
  );
});
