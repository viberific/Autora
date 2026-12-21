import { useStore, windowStore } from "./store";

/**
 * The PDF window's state on this page (server/pdfdesk.ts): whether a PDF is
 * open beside the conversation, and the objects on it. The pages themselves
 * are fetched by the window when `baseRev` changes.
 */
type DeskObject = { id: string; type: string; pageNumber: number; [key: string]: unknown };

/** One change by the agent, waiting for the person to accept or decline it. */
type DeskMark = { id: string; kind: "add" | "edit" | "remove" | "page"; itemId?: string; page: number; label: string };

/** An earlier state of the file. */
type DeskVersion = { n: number; label: string; at: number; by: "agent" | "person"; name: string };

type DeskState = {
  open: boolean;
  name?: string;
  /** The artifact the flattened file is in, once there is one. */
  working?: string | null;
  baseRev?: number;
  rev?: number;
  items?: DeskObject[];
  since?: number;
  problem?: string | null;
  marks?: DeskMark[];
  versions?: DeskVersion[];
  /** The editor asked to open a file (its own File > Open): the window shows Autora's picker. 0 when it has not. */
  ask?: number;
};

const store = windowStore<DeskState>({ open: false });

export const setDeskState = store.set;
export const resetDesk = store.reset;

/** The state, or with `pick` only the part a component reads, so it redraws only when that part changes (see lib/store.ts). */
export function useDeskState<T = DeskState>(pick?: (state: DeskState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}
