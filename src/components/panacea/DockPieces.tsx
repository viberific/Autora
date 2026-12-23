import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** One piece in the dock: its name, its group (the kind it is), its icon, whether it has work not saved, and the jump. */
export interface DockPiece { id: string; label: string; /** What its button's tip says, when more than its name (a window's file). */ hint?: string; group: string; icon: ReactNode; unsaved: boolean; jump: () => void }

/** Up to this many pieces each have a button of their own in the dock; past it they fold into the Pieces list (S-C1a, CV-3). */
export const DOCK_ICONS = 4;

/** The Pieces list, in pixels: as wide and as tall as it gets, and the gap it keeps from the window's edges. */
const LIST_W = 248, LIST_H = 420, EDGE = 12;

/** A piece's own jump button, with a dot while its work is not saved. */
export function DockButton({ piece }: { piece: DockPiece }) {
  return (
    <button type="button" data-jump={piece.id} title={`Jump to ${piece.hint ?? piece.label}${piece.unsaved ? " (not saved)" : ""}`}
      aria-label={`Jump to ${piece.label}`} onClick={piece.jump}>
      {piece.icon}{piece.unsaved && <span className="pw-jump-unsaved" aria-hidden="true" />}
    </button>
  );
}

/**
 * More than four pieces: one Pieces button, which opens a list grouped by kind with a search field at its top (S-C1a).
 * Each entry jumps to its piece; a dot marks work not saved. Escape, a pick or a press elsewhere puts it away. The list is
 * drawn on the page itself, beside the button and inside the window, because the dock scrolls and would cut it off.
 */
export function DockPieces({ pieces }: { pieces: DockPiece[] }) {
  /** Where the list stands, from the window's right and top edges; null while it is shut. */
  const [at, setAt] = useState<{ right: number; top: number } | null>(null);
  const [q, setQ] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const open = at !== null;
  const close = (back = false) => { setAt(null); if (back) button.current?.focus(); };
  const show = () => {
    const b = button.current!.getBoundingClientRect();
    const height = Math.min(LIST_H, window.innerHeight - EDGE * 2);
    // Beside the button, or under it where the dock lies along the top of a maximised piece.
    if (button.current!.closest(".is-row")) setAt({ right: Math.max(EDGE, window.innerWidth - b.right), top: b.bottom + 10 });
    else setAt({ right: window.innerWidth - b.left + 10, top: Math.max(EDGE, Math.min(b.top, window.innerHeight - EDGE - height)) });
    setQ("");
  };
  useEffect(() => {
    if (!open) return;
    // A finger opened it to read the list: the keyboard comes up once the field is tapped.
    if (!window.matchMedia("(pointer: coarse)").matches) field.current?.focus();
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!list.current?.contains(t) && !button.current?.contains(t)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(true); } };
    const moved = () => close();
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", moved);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", key, true); window.removeEventListener("resize", moved); };
  }, [open]);
  const words = q.trim().toLowerCase();
  const shown = words ? pieces.filter((p) => `${p.label} ${p.group}`.toLowerCase().includes(words)) : pieces;
  const groups = [...new Set(shown.map((p) => p.group))];
  const unsaved = pieces.some((p) => p.unsaved);
  /** Up and Down go through the field and the pieces under it. */
  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const stops = [...list.current!.querySelectorAll<HTMLElement>("input, button")];
    const next = stops.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1);
    stops[Math.max(0, Math.min(stops.length - 1, next))]?.focus();
  };
  return (
    <>
      <button ref={button} type="button" className={`pw-jump-pieces${open ? " is-open" : ""}`} aria-expanded={open} aria-haspopup="dialog" aria-label={`Pieces (${pieces.length})`}
        title={`All ${pieces.length} pieces, by kind`} onClick={(e) => { if (open) { e.stopPropagation(); close(); } else { e.stopPropagation(); show(); } }}>
        <span className="pw-jump-count">{pieces.length}</span>{unsaved && <span className="pw-jump-unsaved" aria-hidden="true" />}
      </button>
      {at && createPortal(
        <div ref={list} className="pw-jump-list pa-chrome" role="dialog" aria-label="Pieces" onKeyDown={arrows}
          style={{ right: at.right, top: at.top, maxHeight: Math.min(LIST_H, window.innerHeight - at.top - EDGE), width: Math.min(LIST_W, window.innerWidth - at.right - EDGE) }}>
          <input ref={field} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a piece"
            aria-label="Find a piece"
            onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { shown[0].jump(); close(); } }} />
          {groups.map((g) => (
            <section key={g} aria-label={g}>
              <h4>{g}</h4>
              {shown.filter((p) => p.group === g).map((p) => (
                <button type="button" key={p.id} data-jump={p.id} aria-label={`Jump to ${p.label}`}
                  title={`Jump to ${p.hint ?? p.label}${p.unsaved ? " (not saved)" : ""}`} onClick={() => { p.jump(); close(); }}>
                  {p.icon}<span>{p.label}</span>{p.unsaved && <span className="pw-jump-unsaved" title="Not saved" />}
                </button>
              ))}
            </section>
          ))}
          {!shown.length && <p className="pw-jump-none">No piece is called that.</p>}
        </div>, document.body)}
    </>
  );
}
