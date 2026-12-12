import { useEffect, useRef, useState, type ReactNode } from "react";

/** One piece in the dock: its name, its group (the kind it is), its icon, whether it has work not saved, and the jump. */
export interface DockPiece { id: string; label: string; /** What its button's tip says, when more than its name (a window's file). */ hint?: string; group: string; icon: ReactNode; unsaved: boolean; jump: () => void }

/** Up to this many pieces each have a button of their own in the dock; past it they fold into the Pieces list (S-C1a, CV-3). */
export const DOCK_ICONS = 4;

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
 * Each entry jumps to its piece; a dot marks work not saved. Escape, a pick or a press elsewhere puts it away.
 */
export function DockPieces({ pieces }: { pieces: DockPiece[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", key, true); };
  }, [open]);
  const words = q.trim().toLowerCase();
  const shown = words ? pieces.filter((p) => `${p.label} ${p.group}`.toLowerCase().includes(words)) : pieces;
  const groups = [...new Set(shown.map((p) => p.group))];
  const unsaved = pieces.some((p) => p.unsaved);
  return (
    <div className="pw-jump-pieces" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={`Pieces (${pieces.length})`}
        title={`All ${pieces.length} pieces, by kind`} onClick={() => { setOpen((o) => !o); setQ(""); }}>
        <span className="pw-jump-count">{pieces.length}</span>{unsaved && <span className="pw-jump-unsaved" aria-hidden="true" />}
      </button>
      {open && (
        <div className="pw-jump-list" role="dialog" aria-label="Pieces">
          <input ref={field} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a piece"
            aria-label="Find a piece"
            onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { shown[0].jump(); setOpen(false); } }} />
          {groups.map((g) => (
            <section key={g} aria-label={g}>
              <h4>{g}</h4>
              {shown.filter((p) => p.group === g).map((p) => (
                <button type="button" key={p.id} data-jump={p.id} aria-label={`Jump to ${p.label}`}
                  title={`Jump to ${p.hint ?? p.label}${p.unsaved ? " (not saved)" : ""}`} onClick={() => { p.jump(); setOpen(false); }}>
                  {p.icon}<span>{p.label}</span>{p.unsaved && <span className="pw-jump-unsaved" title="Not saved" />}
                </button>
              ))}
            </section>
          ))}
          {!shown.length && <p className="pw-jump-none">No piece is called that.</p>}
        </div>
      )}
    </div>
  );
}
