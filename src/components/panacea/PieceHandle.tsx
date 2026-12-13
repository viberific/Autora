import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { pieceAction, setPieceStatus, usePieceStatus } from "../../lib/pieceBus";
import type { PieceKey } from "../../lib/workspace";

/**
 * A piece's handle (docs/PANACEA-SPEC.md, S-W2): a piece has no title bar, and this slim pill is there while the person is
 * in it (pointer over it, focus inside it, the last one touched) and gone when they are not. It holds the name (a click
 * renames it; a drag moves the piece), "Saving…" or "Not saved" when there is something to say, the agent's working pulse,
 * and the node that links the piece to another. A right-click on it opens the piece's menu. It sits just outside the
 * piece's top-left corner and keeps its size however far the board is zoomed.
 */
/**
 * A press on the name that did not travel is a click. One click renames, after a moment; a second click inside that moment
 * makes it a double-click, which maximises the piece or gives it back (S-W4) and renames nothing.
 */
function useNameClicks(rename: () => void, maximise: (() => void) | undefined) {
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      if (maximise) maximise(); else rename();
      return;
    }
    timer.current = window.setTimeout(() => { timer.current = null; rename(); }, maximise ? 300 : 0);
  };
}

export function PieceHandle({ mode, title, icon, zoom, node, onGrab, onMaximize }: {
  /** The piece: its app's mode, or `pages~2` for a second document (PieceKey). */
  mode: PieceKey;
  title: string;
  icon: ReactNode;
  zoom: number;
  node: ReactNode;
  /** A press on the handle that is not on one of its controls: the board moves the piece. */
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
  /** A double-click on the name: maximise the piece, or give it back (S-W4). */
  onMaximize?: () => void;
}) {
  const status = usePieceStatus(mode);
  const stem = (status.name || title).replace(/\.(docx|pptx|xlsx|pdf)$/i, "");
  const [draft, setDraft] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; onName: boolean } | null>(null);
  const nameClick = useNameClicks(() => setDraft(stem), onMaximize);

  // Rename from the menu (File, Rename) arrives as a status flag: the name becomes a field.
  useEffect(() => {
    if (!status.renaming) return;
    setDraft(stem);
    setPieceStatus(mode, { renaming: false });
  }, [status.renaming, stem, mode]);

  const commit = (keep: boolean) => {
    const next = (draft ?? "").trim();
    setDraft(null);
    if (keep && next && next !== stem) pieceAction(mode, "rename-to", next);
  };

  return (
    <div
      className={`pw-handle${status.working ? " is-working" : ""}${draft !== null ? " is-renaming" : ""}`}
      role="toolbar"
      aria-label={`${stem}: drag to move, right-click for its menu`}
      style={{ transform: `scale(${1 / zoom})` }}
      onPointerDown={(e) => {
        if (draft !== null || (e.target as HTMLElement).closest("button, input")) return;
        // Only the main button names or maximises: a right-click is the menu, not a click on the name.
        press.current = { x: e.clientX, y: e.clientY, onName: e.button === 0 && !!(e.target as HTMLElement).closest(".pw-handle-name") };
        onGrab(e);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        // A press on the name that did not travel is a click (rename) or the second of a double-click (maximise). One that
        // travelled moved the piece.
        if (p?.onName && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) nameClick();
      }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); pieceAction(mode, "menu"); }}
    >
      <span className="pw-handle-ico" aria-hidden="true">{icon}</span>
      {draft === null ? (
        <span
          className="pw-handle-name"
          tabIndex={0}
          role="button"
          title={onMaximize ? "Click to rename, double-click to maximise; drag to move" : "Click to rename; drag to move"}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); setDraft(stem); }
            if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); pieceAction(mode, "menu"); }
          }}
        >{stem}</span>
      ) : (
        <input
          className="pw-handle-input"
          value={draft}
          autoFocus
          aria-label="Name"
          maxLength={100}
          size={Math.max(6, Math.min(36, draft.length + 1))}
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(true); }
            if (e.key === "Escape") { e.preventDefault(); commit(false); }
          }}
        />
      )}
      {status.saving ? <span className="pw-handle-state">Saving…</span> : status.unsaved ? <span className="pw-handle-state is-warn">Not saved</span> : null}
      {/* A failed save is said aloud, politely, once (S-Y2): the region is always there, so a screen reader hears the change. */}
      <span className="sr-only" role="status" aria-live="polite">{status.unsaved ? `${stem} is not saved.` : ""}</span>
      {status.working && <span className="pw-handle-work" role="status"><i aria-hidden="true" />{status.working}</span>}
      {node}
    </div>
  );
}

/**
 * The same handle for a piece the board draws itself (a photo, a table, a board): its name (a click renames it, a drag
 * moves the piece), what it is (a photo's size, a table's rows), the node, and its menu on a right-click (S-W2).
 */
export function SurfaceHandle({ name, meta, icon, zoom, node, renaming, onRenamed, onGrab, onMenu, onMaximize }: {
  name: string;
  meta: string;
  icon: ReactNode;
  zoom: number;
  node: ReactNode;
  /** Rename was chosen in its menu: the name becomes a field. */
  renaming: boolean;
  /** The new name, or null when the rename was left. */
  onRenamed: (name: string | null) => void;
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
  onMenu: (x: number, y: number) => void;
  /** A double-click on the name: maximise the piece, or give it back (S-W4). */
  onMaximize?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; onName: boolean } | null>(null);
  const nameClick = useNameClicks(() => setDraft(name), onMaximize);
  useEffect(() => { if (renaming) setDraft(name); }, [renaming, name]);
  const commit = (keep: boolean) => {
    const next = (draft ?? "").trim();
    setDraft(null);
    onRenamed(keep && next && next !== name ? next : null);
  };
  return (
    <div
      className={`pw-handle pa-surface-handle${draft !== null ? " is-renaming" : ""}`}
      role="toolbar"
      aria-label={`${name}: drag to move, right-click for its menu`}
      style={{ transform: `scale(${1 / zoom})` }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (draft !== null || (e.target as HTMLElement).closest("button, input")) return;
        // Only the main button names or maximises: a right-click is the menu, not a click on the name.
        press.current = { x: e.clientX, y: e.clientY, onName: e.button === 0 && !!(e.target as HTMLElement).closest(".pw-handle-name") };
        onGrab(e);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (p?.onName && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) nameClick();
      }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMenu(e.clientX, e.clientY); }}
    >
      <span className="pw-handle-ico" aria-hidden="true">{icon}</span>
      {draft === null ? (
        <span className="pw-handle-name" tabIndex={0} role="button" title={onMaximize ? "Click to rename, double-click to maximise; drag to move" : "Click to rename; drag to move"}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); setDraft(name); } }}>{name}</span>
      ) : (
        <input className="pw-handle-input" value={draft} autoFocus aria-label="Name" maxLength={80} size={Math.max(6, Math.min(36, draft.length + 1))}
          spellCheck={false} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setDraft(e.target.value)} onBlur={() => commit(true)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(true); } if (e.key === "Escape") { e.preventDefault(); commit(false); } }} />
      )}
      {meta && <span className="pa-surface-meta pw-handle-state">{meta}</span>}
      {node}
    </div>
  );
}
