import { useSyncExternalStore } from "react";
import type { WorkspaceMode } from "./workspace";

/** One change to a piece, as its History says it (server/piecehistory.ts). */
export interface HistoryRow {
  n: number;
  at: number;
  /** `link`: a live link brought its part up to date. */
  who: "agent" | "person" | "link";
  what: string;
  /** What was there just before is still kept, so it can be gone back to. */
  back: boolean;
  /** Where that is to be had as a file (Documents, Sheets, Slides and PDF). */
  file?: string;
}

/** Whose history is open: a piece of a chat, and which of its windows of that kind. */
export interface PieceHistory { session: string; mode: WorkspaceMode; slot?: number }
let shown: PieceHistory | null = null;
const listeners = new Set<() => void>();

/**
 * History, from a piece's File menu (S-G7): opens the list over the piece, and puts it away when it is open already or given null. One place
 * draws it, whatever the piece (components/HistoryList.tsx, mounted once in App).
 */
export function showHistory(of: PieceHistory | null): void {
  shown = of && shown && of.session === shown.session && of.mode === shown.mode && of.slot === shown.slot ? null : of;
  for (const l of listeners) l();
}
export const useShownHistory = (): PieceHistory | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => shown);
