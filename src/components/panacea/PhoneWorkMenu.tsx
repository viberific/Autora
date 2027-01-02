import { useEffect, useRef, useState } from "react";
import { usePhoneChatRows, useSayMoreShown } from "../../lib/phoneChat";
import { createPortal } from "react-dom";
import { IconCheck, IconEye, IconEyeOff, IconGrid, IconMoreH } from "../Icons";
import { useNamedPieces } from "../../lib/namedPieces";
import type { DockPiece } from "./DockPieces";

/**
 * A phone's work menu: the "..." at the top right of the header. Lists the board and every app and piece open, so the
 * person can go to any of them from wherever they are (over a card that fills the room, or over the board), and Follow.
 * Tapping an app flies the camera to it and slots its card into the room above the conversation's sheet.
 */
export function PhoneWorkMenu({ host, pieces, focused, follow, onBoard, onGo }: {
  host: HTMLElement | null;
  pieces: DockPiece[];
  /** The piece filling the room now, if one is. */
  focused: string | null;
  follow: { on: boolean; waiting: boolean; act: () => void };
  onBoard: () => void;
  onGo: (piece: DockPiece) => void;
}) {
  const [open, setOpen] = useState(false);
  const chat = usePhoneChatRows();
  useSayMoreShown();
  useNamedPieces(pieces);
  const wrap = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", key, true); };
  }, [open]);
  const groups = [...new Set(pieces.map((p) => p.group))];
  const go = (act: () => void) => { setOpen(false); act(); };
  const button = (
    <div className="phone-work-menu" ref={wrap}>
      <button type="button" className="btn icon ghost phone-work-btn" aria-haspopup="menu" aria-expanded={open}
        aria-label="The board, every app, and this chat" title="The board, every app, and this chat" onClick={() => setOpen((was) => !was)}>
        <IconMoreH size={18} />
      </button>
      {open && createPortal(
        <div ref={menu} className="phone-work-list pa-chrome" role="menu" aria-label="The board, every app, and this chat">
          <button type="button" role="menuitem" className={`phone-work-row${focused === null ? " is-on" : ""}`} onClick={() => go(onBoard)}>
            <IconGrid size={16} /><span>The board</span>{focused === null && <IconCheck size={13} />}
          </button>
          {groups.map((g) => (
            <section key={g} aria-label={g}>
              <h4>{g}</h4>
              {pieces.filter((p) => p.group === g).map((p) => (
                <button type="button" role="menuitem" key={p.id} className={`phone-work-row${focused === p.id ? " is-on" : ""}`}
                  data-go={p.id} aria-label={`Go to ${p.label}`} onClick={() => go(() => onGo(p))}>
                  {p.icon}<span>{p.label}</span>{p.unsaved && <span className="pw-jump-unsaved" aria-hidden="true" />}
                  {focused === p.id && <IconCheck size={13} />}
                </button>
              ))}
            </section>
          ))}
          {!pieces.length && <p className="pw-jump-none">Nothing is open yet.</p>}
          {chat && <section aria-label="This chat" onClick={() => setOpen(false)}><h4>This chat</h4>{chat}</section>}
          <button type="button" role="menuitemcheckbox" aria-checked={follow.on} className={`phone-work-row phone-work-follow${follow.on ? " is-on" : ""}`}
            onClick={() => go(follow.act)}>
            {follow.on ? <IconEye size={16} /> : <IconEyeOff size={16} />}
            <span>Follow Autora</span>
            {follow.on && <span className="phone-work-follow-note">{follow.waiting ? "waiting" : "on"}</span>}
          </button>
        </div>, document.body)}
    </div>
  );
  return host ? createPortal(button, host) : button;
}
