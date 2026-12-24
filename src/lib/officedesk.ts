import { channel, useStore, windowStore } from "./store";

/**
 * The Office windows' state on this page (server/officedesk.ts): the Autora Pages, Slides and Sheets documents open
 * beside the conversation -- one window and one tab each, all of them at once -- and which version of each. A Pages
 * document is fetched by its window when `loadRev` changes; the others are reached by the window's frame reloading.
 */
type WordVersion = { n: number; label: string; at: number; by: "agent" | "person"; name: string };

export type OfficeKind = "docx" | "pptx" | "xlsx";

type OfficeWindowState = {
  open: boolean;
  kind: OfficeKind;
  /** Which of its app's windows (Pages can have several documents open: CV-16); 1 for the first. */
  slot?: number;
  name?: string;
  /** The artifact the document is kept in, once there is one. */
  working?: string | null;
  /** The file it was opened from: what it is until something in it changes. */
  source?: string | null;
  /** Goes up on every change by anyone. */
  rev?: number;
  /** Goes up when the agent changed the document: the window loads it again. */
  loadRev?: number;
  /** Goes up with every change to the document's bytes: what a page compares its copy with. */
  body?: number;
  /** The page of Autora that made the latest change, when a person did (src/lib/page.ts). */
  from?: string;
  since?: number;
  problem?: string | null;
  versions?: WordVersion[];
  /** Pages: who writes the document's words (docs/PANACEA-SPEC.md, S-G1). */
  writes?: "person" | "agent";
  /** A new file with nothing in it yet. */
  begun?: boolean;
};

type OfficeState = { open: boolean; windows: OfficeWindowState[] };

const NONE: OfficeState = { open: false, windows: [] };
const store = windowStore<OfficeState>(NONE, (next) => {
  const said = next as Partial<OfficeState> | null;
  return said && typeof said === "object" && Array.isArray(said.windows)
    ? { open: said.windows.length > 0, windows: said.windows as OfficeWindowState[] }
    : NONE;
});

export const setOfficeState = store.set;
export const resetOffice = store.reset;

/** Every window open beside the conversation, oldest first; or with `pick` only the part a component reads, so it
    redraws only when that part changes (see lib/store.ts). */
export function useOfficeState<T = OfficeState>(pick?: (state: OfficeState) => T): T {
  return useStore(store.on, store.now, store.closed, pick);
}

/** The window for one app -- what a page that shows Autora Pages, Slides or Sheets reads -- or null when it is shut. */
export function useOfficeWindow(kind: OfficeKind, slot = 1): OfficeWindowState | null {
  const all = useOfficeState();
  return all.windows.find((w) => w.kind === kind && (w.slot ?? 1) === slot) ?? null;
}

/** What a PowerPoint or Excel engine sent its editor page (webContents.send), for the window to pass on. */
type OfficePush = { rev: number; channel: string; args: unknown; page?: string };
const pushes = channel<OfficePush>();

export function emitOfficePush(m: unknown) {
  const msg = m as Partial<OfficePush> | null;
  if (!msg || typeof msg.channel !== "string" || typeof msg.rev !== "number") return;
  pushes.emit(msg as OfficePush);
}

export const onOfficePush = pushes.on;

/** The connection came back. What an engine told this page meanwhile was missed: a deck is taken again as it is now. */
const back = channel<void>();
export const officeBack = () => back.emit();
export const onOfficeBack = back.on;
