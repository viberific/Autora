/** Panacea's modes share one workspace; engine names and routes stay internal. */
export type WorkspaceMode = "panacea" | "pages" | "sheets" | "slides" | "pdf" | "photo" | "video" | "studio" | "cad" | "game" | "app" | "browser" | "widget" | "phone";
export type NativeWorkspaceActions = { createFlowchart: () => Promise<void> };

export const WORKSPACE_MODES: Record<WorkspaceMode, { name: string; context: string }> = {
  panacea: { name: "Canvas", context: "The canvas every piece sits on. Right-click it (press and hold on a phone) for New, Open a file…, Paste and View." },
  pages: { name: "Documents", context: "Write and format a Word document, or open a PDF here to read, fill, sign and mark it up. Every tool is in its right-click menu; Open and Save are on its handle." },
  sheets: { name: "Spreadsheets", context: "Work with cells, formulas and charts. Every tool is in its right-click menu, which follows the cells picked; Open and Save are on its handle." },
  slides: { name: "Presentations", context: "Design slides with text and objects. Every tool is in its right-click menu, which follows what is picked; Open and Save are on its handle." },
  /* A PDF is part of Pages (docs/PANACEA-SPEC.md, S-D4): the same app to the person, with the PDF editor's tools while a PDF is open. */
  pdf: { name: "Documents (PDF)", context: "A PDF open in Pages: read, edit, fill, sign and organize pages. Every tool is in its menu: a right-click on a desktop, a press and hold on the page on a phone." },
  photo: { name: "Images", context: "Edit layers, masks, filters and brushes. Every tool is in its right-click menu; the look and mood stay yours." },
  video: { name: "Video", context: "Arrange footage, audio, titles and subtitles. Select a clip in the timeline; its tools are in the right-click menu." },
  studio: { name: "Music", context: "Compose with tracks, instruments, a piano roll and mixer. Your melody stays yours; the agent can handle timing and balance." },
  cad: { name: "3D", context: "Shape, group and inspect a model, and give its parts materials, textures, hair and light. Select a part, face or edge to work with its controls." },
  game: { name: "Games", context: "Make scenes, objects and abilities, and play your game. The agent handles wiring; the world and story stay yours." },
  app: { name: "Apps & code", context: "Try the running app, select elements and leave review comments. The agent works on code and connections in the background." },
  browser: { name: "Web", context: "Use the live web page or let the agent drive. Take control for sign-ins and hand it back when you are done." },
  phone: { name: "Phone", context: "Use the phone or let the agent drive. Tap the screen yourself; Take control while you do." },
  widget: { name: "Explainers", context: "Explore an interactive explanation. Its controls run inside a sandbox, separate from the app." },
};

/** Phone engine state uses file kinds; the workspace uses the work being done. */
export function workspaceMode(kind: string): WorkspaceMode | null {
  if (kind === "docx") return "pages";
  if (kind === "xlsx") return "sheets";
  if (kind === "pptx") return "slides";
  return Object.hasOwn(WORKSPACE_MODES, kind) ? kind as WorkspaceMode : null;
}

/**
 * A piece of an app's work on the canvas. Most apps have one, named by the app's mode (`pages`); Documents can have several
 * open at once (CV-16, docs/PANACEA-SPEC.md S-C7), and the second and later are `pages~2`, `pages~3`... The board's id for a
 * piece is `engine:<key>`.
 */
export type PieceKey = string;
export const pieceKey = (mode: WorkspaceMode, slot = 1): PieceKey => (slot > 1 ? `${mode}~${slot}` : mode);
/** The app a piece is of; null for a key that names none. */
export function pieceMode(key: string): WorkspaceMode | null {
  const mode = key.replace(/~\d+$/, "");
  return Object.hasOwn(WORKSPACE_MODES, mode) ? mode as WorkspaceMode : null;
}
/** Which of its app's pieces it is: 1 for the first, and for an app that has only one. */
export const pieceSlot = (key: string): number => Number(/~(\d+)$/.exec(key)?.[1] ?? 1);

export function workspaceSurface(mode: WorkspaceMode): string {
  return mode === "pages" ? "docx" : mode === "sheets" ? "xlsx" : mode === "slides" ? "pptx" : mode;
}

/** The id of the place in the app's header where the canvas shows its own controls (its name, whether it is saved,
    Load, Save): App.tsx keeps the slot, PanaceaWindow draws into it, so there is one bar at the top and not two. */
export const CANVAS_BAR_SLOT = "top-canvas-slot";
/** And the one a maximised piece's handle stands in, after the chat's name (components/panacea/headerSlot.ts). */
export const PIECE_BAR_SLOT = "top-piece-slot";
/** A phone's work menu (the board and every app open, Board's dock): the header's top right, so it is in reach over a card too. */
export const PHONE_MENU_SLOT = "top-phone-menu";
