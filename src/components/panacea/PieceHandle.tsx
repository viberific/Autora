import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pieceAction, setPieceStatus, usePieceStatus } from "../../lib/pieceBus";
import { pieceMode, type PieceKey } from "../../lib/workspace";
import { keptAsFile } from "../../lib/panacea/fileOrder";
import { shortcut } from "../../lib/panacea/keys";
import { SAID_AFTER, useLasting } from "../../lib/lasting";
import { IconFolder, IconMaximize, IconMinimize, IconSave, IconX } from "../Icons";

/**
 * A piece's handle, its header (docs/PANACEA-SPEC.md, S-W2): a piece has no title bar, and this slim pill is there while
 * the person is in it (pointer over it, focus inside it, the last one touched) and gone when they are not. It holds the
 * piece's icon and name (a click renames it; a drag moves the piece), "Saving…" or "Not saved" when there is something to
 * say, the agent's working pulse, and the only first-click controls a piece has: Open a file… and Save for work kept as a
 * file, and Close (×) on every piece. A right-click on it opens the piece's menu, where everything else is. It sits just
 * outside the piece's top-left corner and keeps its size however far the board is zoomed. A maximised piece has the whole
 * area, so there it stands in the app's header, over that corner, with Restore beside its Close (S-W4). One handle for every
 * piece: PieceHandle for an app's piece, SurfaceHandle for one the board draws itself (a photo, a table, a board).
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

/** The narrowest a handle is held to, so its name can still be read; and how wide a piece is before what it is fits beside its name. */
const HANDLE_MIN = 132, META_ROOM = 230;
/** How much of its name is kept in the app's header when that is full (lib/rowfit.ts). */
const BAR_NAME = 96;

type HandleProps = {
  name: string;
  icon: ReactNode;
  zoom: number;
  /** How wide its piece is on the screen, in pixels: the handle keeps to it, so it does not lie over the next piece's. */
  room: number;
  /** What the piece is, beside its name (a photo's size, a table's rows); left out when there is no room for both. */
  meta?: string;
  saving?: boolean;
  unsaved?: boolean;
  /** What the agent is doing on it, while it is. */
  working?: string;
  /** Rename was chosen in its menu: the name becomes a field. */
  renaming: boolean;
  onRenameShown: () => void;
  /** The new name, or null when the rename was left. */
  onRenamed: (name: string | null) => void;
  /** A press on the handle that is not on one of its controls: the board moves the piece. */
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
  /** Its menu: at the pointer, or under the handle from the keyboard (Shift+F10, the menu key). */
  onMenu: (x: number, y: number, fromKeys: boolean) => void;
  /** A double-click on the name: maximise the piece, or give it back (S-W4). */
  onMaximize?: () => void;
  /** Its place in the app's header (headerSlot.ts), while the piece is maximised. */
  bar?: HTMLElement | null;
  /** False there while the piece can still be maximised (an app that fills a phone's room, S-F1a): its button says that. */
  maxed?: boolean;
  /** Work kept as a file: Open a file… and Save, the file's own first-click controls (S-W2). */
  file?: { open: () => void; save: () => void };
  /** The ×: close the piece; the board asks first when it holds work that is not kept (S-W8). */
  onClose: () => void;
  /** A piece the board draws keeps its presses to itself: the canvas under it does not start a selection. */
  stop?: boolean;
  className?: string;
};

function Handle(p: HandleProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; onName: boolean } | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const nameClick = useNameClicks(() => setDraft(p.name), p.onMaximize);
  const saving = useLasting(!!p.saving, SAID_AFTER);
  const { renaming, onRenameShown, name } = p, grows = p.maxed !== true;
  useEffect(() => {
    if (!renaming) return;
    setDraft(name);
    onRenameShown();
  }, [renaming, name, onRenameShown]);
  const commit = (keep: boolean) => {
    const next = (draft ?? "").trim();
    setDraft(null);
    p.onRenamed(keep && next && next !== p.name ? next : null);
  };
  const menuKey = (e: React.KeyboardEvent) => {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault(); e.stopPropagation();
      const b = root.current?.getBoundingClientRect();
      p.onMenu(b ? b.left + 12 : 24, b ? b.bottom + 4 : 24, true);
    }
  };
  const pill = (
    <div
      ref={root}
      className={`pw-handle${p.bar ? " is-bar" : ""}${p.className ? ` ${p.className}` : ""}${p.working ? " is-working" : ""}${draft !== null ? " is-renaming" : ""}${p.unsaved ? " is-unsaved" : ""}`}
      role="toolbar"
      aria-label={`${p.name}: drag to move, right-click for its menu`}
      style={p.bar ? undefined : { transform: `scale(${1 / p.zoom})`, ...(draft === null && !p.working ? { maxWidth: Math.max(HANDLE_MIN, p.room * p.zoom), minWidth: "min-content" } : {}), ["--tap" as string]: "44px" }}
      onPointerDown={(e) => {
        press.current = null;
        if (p.stop) e.stopPropagation();
        if (draft !== null || (e.target as HTMLElement).closest("button, input")) return;
        // Only the main button names or maximises: a right-click is the menu, and Shift+click picks the piece with others (S-C5a).
        press.current = { x: e.clientX, y: e.clientY, onName: e.button === 0 && !e.shiftKey && !!(e.target as HTMLElement).closest(".pw-handle-name") };
        p.onGrab(e);
      }}
      onPointerUp={(e) => {
        const at = press.current;
        press.current = null;
        // A press on the name that did not travel is a click (rename) or the second of a double-click (maximise). One that
        // travelled moved the piece.
        if (at?.onName && Math.hypot(e.clientX - at.x, e.clientY - at.y) < 4) nameClick();
      }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); p.onMenu(e.clientX, e.clientY, false); }}
      onKeyDown={menuKey}
    >
      <span className="pw-handle-ico" aria-hidden="true">{p.icon}</span>
      {draft === null ? (
        <span
          className="pw-handle-name"
          data-name-room={p.bar ? BAR_NAME : undefined}
          tabIndex={0}
          role="button"
          title={p.bar && !grows ? "Click to rename, double-click to restore; drag to take it out" : p.onMaximize ? "Click to rename, double-click to maximise; drag to move" : "Click to rename; drag to move"}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); setDraft(p.name); } }}
        >{p.name}</span>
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
      {saving ? <span className="pw-handle-state">Saving…</span> : p.unsaved ? <span className="pw-handle-state is-warn">Not saved</span> : p.meta && p.room >= META_ROOM ? <span className="pa-surface-meta pw-handle-state" data-gives-way={p.bar ? "1" : undefined}>{p.meta}</span> : null}
      {/* A failed save is said aloud, politely, once (S-Y2): the region is always there, so a screen reader hears the change. */}
      <span className="sr-only" role="status" aria-live="polite">{p.unsaved ? `${p.name} is not saved.` : ""}</span>
      {p.working && <span className="pw-handle-work" role="status"><i aria-hidden="true" />{p.working}</span>}
      {p.file && (
        <>
          {/* In a phone's full header the name comes first: these two are in the piece's menu as well. Not Save while it is due. */}
          <button type="button" className="pw-handle-btn" data-gives-way={p.bar ? "3" : undefined} aria-label="Open a file…" title="Open a file…" onClick={p.file.open}><IconFolder size={14} /></button>
          <button type="button" className={`pw-handle-btn${p.unsaved ? " is-due" : ""}`} data-gives-way={p.bar && !p.unsaved ? "3" : undefined} aria-label="Save" title={`Save (${shortcut("save")})`} onClick={p.file.save}><IconSave size={14} /></button>
        </>
      )}
      {(p.bar || p.onMaximize) && <button type="button" className="pw-handle-btn" aria-label={`${grows ? "Maximise" : "Restore"} ${p.name}`} title={grows ? "Maximise" : "Restore"} onClick={p.onMaximize}>
        {grows ? <IconMaximize size={14} /> : <IconMinimize size={14} />}</button>}
      <button type="button" className="pw-handle-btn is-close" aria-label={`Close ${p.name}`} title="Close" onClick={p.onClose}><IconX size={14} /></button>
    </div>
  );
  return p.bar ? createPortal(pill, p.bar) : pill;
}

/** The handle of an app's piece (Documents, Music, a phone…): its state from the piece's status, its actions to the piece. */
export function PieceHandle({ mode, title, icon, zoom, room, bar, maxed, onGrab, onMaximize, onMenu }: {
  /** The piece: its app's mode, or `pages~2` for a second document (PieceKey). */
  mode: PieceKey;
  title: string;
  icon: ReactNode;
  zoom: number;
  room: number;
  bar?: HTMLElement | null;
  maxed?: boolean;
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
  onMaximize?: () => void;
  /** The board's own menu for it, when it is one of several picked pieces: true when that opened instead of the piece's. */
  onMenu?: (x: number, y: number) => boolean;
}) {
  const status = usePieceStatus(mode);
  const stem = (status.name || title).replace(/\.(docx|pptx|xlsx|pdf)$/i, "");
  const kind = pieceMode(mode);
  const renameShown = useCallback(() => setPieceStatus(mode, { renaming: false }), [mode]);
  const file = useMemo(() => (kind && keptAsFile(kind)
    ? { open: () => { pieceAction(mode, "load"); }, save: () => { pieceAction(mode, "save"); } }
    : undefined), [kind, mode]);
  return (
    <Handle name={stem} icon={icon} zoom={zoom} room={room} bar={bar} maxed={maxed} saving={status.saving} unsaved={status.unsaved} working={status.working}
      renaming={!!status.renaming} onRenameShown={renameShown}
      onRenamed={(next) => { if (next) pieceAction(mode, "rename-to", next); }}
      onGrab={onGrab} onMenu={(x, y) => { if (!onMenu?.(x, y)) pieceAction(mode, "menu"); }} onMaximize={onMaximize}
      file={file} onClose={() => { pieceAction(mode, "close"); }} />
  );
}

/** The handle of a piece the board draws itself (a photo, a table, a board): kept with the canvas, so no Open or Save. */
export function SurfaceHandle({ name, meta, icon, zoom, room, bar, maxed, renaming, onRenamed, onGrab, onMenu, onMaximize, onClose }: {
  name: string;
  meta: string;
  icon: ReactNode;
  zoom: number;
  room: number;
  bar?: HTMLElement | null;
  maxed?: boolean;
  renaming: boolean;
  onRenamed: (name: string | null) => void;
  onGrab: (e: ReactPointerEvent<HTMLElement>) => void;
  /** Its menu at a point; from the keyboard, at the handle. */
  onMenu: (x: number, y: number) => void;
  onMaximize?: () => void;
  onClose: () => void;
}) {
  const noop = useCallback(() => {}, []);
  return (
    <Handle name={name} meta={meta} icon={icon} zoom={zoom} room={room} bar={bar} maxed={maxed} renaming={renaming} onRenameShown={noop} onRenamed={onRenamed}
      onGrab={onGrab} onMaximize={onMaximize} onClose={onClose} stop className="pa-surface-handle" onMenu={onMenu} />
  );
}
