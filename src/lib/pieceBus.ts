import { useSyncExternalStore } from "react";
import type { PieceKey } from "./workspace";

/**
 * A piece's own actions and state, between the parts that draw it (docs/PANACEA-SPEC.md, sections 3 and 4).
 *
 * A piece of work has no title bar: its name and state are on its handle (Board.tsx) and its actions (Save, Rename,
 * Close...) are in its right-click menu, which for a hosted editor is drawn inside the editor's frame (office/shim/rail.js).
 * Those actions are done by whoever owns them: the app's window (OfficeWindow: save, load, versions...) or the board
 * (maximise, close, link). This is how a menu entry in one reaches the other, keyed by the piece (its mode, or `pages~2` for
 * a second document: lib/workspace.ts, PieceKey).
 */
export type PieceAction =
  | "save" | "rename" | "new" | "load" | "versions" | "download" | "pdf" | "print" | "control" | "linkto" | "max" | "close"
  /** A copy of the file kept in Artifacts (S-W6). */
  | "duplicate"
  /** A part of a sheet (the cells picked, as the argument) linked on its own (LK-5). */
  | "linkpart"
  /** A double-click on what is linked in: go to the piece it comes from (the argument, as a join names it; S-L3). */
  | "source"
  /** Who writes a document's words: the person, or Autora (docs/PANACEA-SPEC.md, S-G1). */
  | "writes"
  /** Open the piece's menu (a right-click on its handle, outside the editor's frame). */
  | "menu"
  /** The handle's name was edited: the piece is called this now. */
  | "rename-to"
  /** A phone's document: back from the editor to the pictures of its pages (DO-7). */
  | "pages";

type Handler = (action: PieceAction, arg?: unknown) => boolean | void;
const handlers = new Map<PieceKey, Set<Handler>>();

/** Do the actions this part owns for the piece; return true from the handler for an action it took. */
export function onPieceAction(mode: PieceKey, handler: Handler): () => void {
  let set = handlers.get(mode);
  if (!set) handlers.set(mode, (set = new Set()));
  set.add(handler);
  return () => { set.delete(handler); };
}

/** Ask for an action on a piece. False when nobody owns it (the piece is not open). */
export function pieceAction(mode: PieceKey, action: PieceAction, arg?: unknown): boolean {
  for (const h of [...(handlers.get(mode) ?? [])]) if (h(action, arg) === true) return true;
  return false;
}

/** What the handle says about a piece: only "Saving…" or "Not saved" are ever said (S-W5), and the working pulse (S-G8). */
interface PieceStatus {
  saving?: boolean; unsaved?: boolean; working?: string; renaming?: boolean; /** The file's name, for the handle. */ name?: string;
  /** Whether its work can go into another piece now (the one table, accepts.ts): its menu offers Link to… only then (S-M6). Set by the board. */
  links?: boolean;
  /** Maximised on the board: its menu offers Restore in place of Maximise. Set by the board. */
  maxed?: boolean;
}
const statuses = new Map<PieceKey, PieceStatus>();
const listeners = new Set<() => void>();
const EMPTY: PieceStatus = {};

export function setPieceStatus(mode: PieceKey, status: PieceStatus): void {
  const was = statuses.get(mode) ?? EMPTY;
  const next = { ...was, ...status };
  if (JSON.stringify(next) === JSON.stringify(was)) return;
  statuses.set(mode, next);
  for (const l of [...listeners]) l();
}

export const pieceStatusOf = (mode: PieceKey): PieceStatus => statuses.get(mode) ?? EMPTY;

export function usePieceStatus(mode: PieceKey): PieceStatus {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => statuses.get(mode) ?? EMPTY,
    () => EMPTY,
  );
}

/** The pieces with work not saved, as one key ("pages|studio"), for the dock's dots (S-C1a). */
export function useUnsavedModes(): string {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => [...statuses].filter(([, s]) => s.unsaved).map(([m]) => m).sort().join("|"),
    () => "",
  );
}
