import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { pieceAction, setPieceStatus, usePieceStatus } from "../../lib/pieceBus";
import type { WorkspaceMode } from "../../lib/workspace";

/**
 * A piece's handle (docs/PANACEA-SPEC.md, S-W2): a piece has no title bar, and this slim pill is there while the person is
 * in it (pointer over it, focus inside it, the last one touched) and gone when they are not. It holds the name (a click
 * renames it; a drag moves the piece), "Saving…" or "Not saved" when there is something to say, the agent's working pulse,
 * and the node that links the piece to another. A right-click on it opens the piece's menu. It sits just outside the
 * piece's top-left corner and keeps its size however far the board is zoomed.
 */
export function PieceHandle({ mode, title, icon, zoom, node, onGrab }: {
  mode: WorkspaceMode;
  title: string;
  icon: ReactNode;
  zoom: number;
  node: ReactNode;
  /** A press on the handle that is not on one of its controls: the board moves the piece. */
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const status = usePieceStatus(mode);
  const stem = (status.name || title).replace(/\.(docx|pptx|xlsx|pdf)$/i, "");
  const [draft, setDraft] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; onName: boolean } | null>(null);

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
        press.current = { x: e.clientX, y: e.clientY, onName: !!(e.target as HTMLElement).closest(".pw-handle-name") };
        onGrab(e);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        // A press on the name that did not travel is a click: rename. One that travelled moved the piece.
        if (p?.onName && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) setDraft(stem);
      }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); pieceAction(mode, "menu"); }}
    >
      <span className="pw-handle-ico" aria-hidden="true">{icon}</span>
      {draft === null ? (
        <span
          className="pw-handle-name"
          tabIndex={0}
          role="button"
          title="Click to rename; drag to move"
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
      {status.working && <span className="pw-handle-work" role="status"><i aria-hidden="true" />{status.working}</span>}
      {node}
    </div>
  );
}
