import type { WorkspaceMode } from "../workspace";

/**
 * What "New" means, everywhere (docs/PANACEA-SPEC.md, S-C3a): four groups, each a short list. The canvas's right-click
 * New shows them; `panacea_open`'s description names the same list. A new kind of work joins the group it belongs to.
 *
 * Most entries start blank work with no turn (a new file, or the app opened on its own blank work). Apps and Web
 * have nothing to show until something is put in them, so their entry starts the sentence for Autora in the chat box.
 */
export type NewKind = "docx" | "xlsx" | "pptx" | "photo" | "video" | "studio" | "cad" | "game" | "app" | "animation" | "board" | "flowchart" | "table" | "browser";

export interface NewEntry {
  kind: NewKind;
  label: string;
  /** The window it opens in (its icon). */
  mode: WorkspaceMode;
  /** The start of a sentence to Autora, for the kinds with nothing to show until something is put in them. */
  ask?: string;
}

export const NEW_GROUPS: ReadonlyArray<{ name: string; entries: readonly NewEntry[] }> = [
  { name: "Write", entries: [
    { kind: "docx", label: "Document", mode: "pages" },
    { kind: "xlsx", label: "Spreadsheet", mode: "sheets" },
    { kind: "pptx", label: "Slides", mode: "slides" },
  ] },
  { name: "Media", entries: [
    { kind: "photo", label: "Image", mode: "photo" },
    { kind: "video", label: "Video", mode: "video" },
    { kind: "studio", label: "Music", mode: "studio" },
    { kind: "animation", label: "Animation", mode: "panacea" },
  ] },
  { name: "Build", entries: [
    { kind: "cad", label: "3D model", mode: "cad" },
    { kind: "game", label: "Game", mode: "game" },
    { kind: "app", label: "App…", mode: "app", ask: "Build me an app that " },
  ] },
  { name: "Think & data", entries: [
    { kind: "board", label: "Board", mode: "panacea" },
    { kind: "flowchart", label: "Flowchart", mode: "panacea" },
    { kind: "table", label: "Table", mode: "panacea" },
    { kind: "browser", label: "Web page…", mode: "browser", ask: "Open the web page " },
  ] },
];

/** The route that opens an app on its own blank work, with no turn; null for a kind started another way. What the chat had in
    that app is kept in Artifacts first, and the answer names it (`kept`). */
export function openRoute(kind: NewKind, session: string): string | null {
  const s = encodeURIComponent(session);
  switch (kind) {
    case "photo": return `/api/photo/${s}/open?new=1`;
    case "studio": return `/api/studio/${s}/open?new=1`;
    case "cad": return `/api/cad/${s}/open?new=1`;
    case "game": return `/api/game/${s}/open?new=1`;
    case "video": return `/api/opencut/open?session=${s}&new=1`;
    default: return null;
  }
}

/** Put the start of a sentence in the chat box (App.tsx listens), for the person to finish and send. */
export const DRAFT_EVENT = "autora:draft";
export function startSentence(text: string): void {
  window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: text }));
}
