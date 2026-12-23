import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AutoraMark } from "./AutoraMark";
import { TAB_H, TAB_SLOP, loadSpot, saveSpot, spotAt, type EdgeSpot } from "../lib/edgeTab";

/**
 * Autora while a tool has the whole of a phone's screen (docs/PANACEA-SPEC.md, S-F7; the takeover in panacea/Board.tsx): a slim tab against the
 * screen's edge, as the canvas's dock has while a piece is maximised (panacea/WorkDock.tsx). Nothing hovers over the tool.
 *
 *  - A tap brings in what is around the work: the header, with the piece's name, Save, Restore and Close, and the conversation at the foot.
 *    The tab is gone meanwhile, as the message box is there (App.tsx): its grip, or a touch in the work, sends them away and the tab is back.
 *  - A finger slides it along the edge, or over to the other one, when it is in the way.
 *  - What is said meanwhile passes over the foot of the work (DocBubbles.tsx); a dot on the tab says there is something to read.
 *
 */
export function AutoraTab({ onOpen, busy, waiting, say }: {
  onOpen: () => void;
  /** The agent is at work. */
  busy: boolean;
  /** A question or a permission is waiting on the person. */
  waiting: boolean;
  /** What the agent last said, as written. */
  say: string;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<EdgeSpot>(loadSpot);
  const press = useRef<{ id: number; x: number; y: number; hold: number; moved: boolean } | null>(null);
  const [held, setHeld] = useState(false);
  /** A slide ends with a click on the tab too: that one is not a tap. */
  const slid = useRef(false);

  // What was said before the tab was there, the conversation being in sight, is not news.
  const [read] = useState(say);
  const unread = !busy && say !== read;

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, hold: e.clientY - e.currentTarget.getBoundingClientRect().top, moved: false };
    slid.current = false;
    // Held from the press: a quick flick leaves the tab before the first move arrives, and must still slide it.
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = press.current, at = room.current?.getBoundingClientRect();
    if (!p || !at || p.id !== e.pointerId || (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < TAB_SLOP)) return;
    p.moved = true;
    setHeld(true);
    setSpot(spotAt(e.clientX, e.clientY - p.hold, at));
  }, []);
  const onPointerEnd = useCallback(() => {
    slid.current = !!press.current?.moved;
    press.current = null;
    setHeld(false);
  }, []);
  useEffect(() => { if (!held) saveSpot(spot); }, [held, spot]);
  const onClick = useCallback(() => {
    if (slid.current) { slid.current = false; return; }
    onOpen();
  }, [onOpen]);

  return (
    <div className="autora-tab-room" ref={room}>
      <button
        type="button"
        className={`autora-tab${held ? " is-held" : ""}`}
        data-side={spot.side}
        style={{ top: `calc((100% - ${TAB_H}px) * ${spot.at})` }}
        aria-label="Show the conversation and the header"
        title="Autora, Save, Restore and Close (slide it along the edge to move it)"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={onClick}
      >
        <AutoraMark size={34} state={waiting ? "waiting" : busy ? "building" : "rest"} />
        {(unread || waiting) && <i className="autora-tab-dot" aria-hidden="true" />}
      </button>
    </div>
  );
}
