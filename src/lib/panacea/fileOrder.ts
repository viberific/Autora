import type { WorkspaceMode } from "../workspace";

/**
 * The one File group (docs/PANACEA-SPEC.md, S-W3), as ids, in its one order: four blocks, each piece leaving out what it
 * cannot do and never reordering. Every menu follows it: the page's (components/panacea/pieceMenu.tsx `fileGroup`), the
 * Documents, Sheets and Slides menu in their frame (office/shim/menu-map.js, `file`) and the PDF's
 * (spectra-editor/src/autora/piece-menu.ts). tests/piece-menu-shape.test.ts holds them to it.
 */
const FILE_BLOCKS: readonly (readonly string[])[] = [
  // ① The file: the same three as the handle (S-W2), and New.
  ["save", "load", "new", "close"],
  // ② Its history.
  ["undo", "redo", "versions"],
  // ③ The piece.
  ["rename", "duplicate", "linkto", "linkpart", "max", "pages"],
  // ④ A copy of it elsewhere.
  ["download", "saveas", "export", "pdf", "print", "csv", "images", "properties"],
];
export const FILE_ORDER: readonly string[] = FILE_BLOCKS.flat();

/** The words every piece's File group uses (S-W3): never Remove, Load, Full screen. */
export const FILE_WORDS = {
  save: "Save", load: "Open a file…", close: "Close", undo: "Undo", redo: "Redo", versions: "History", rename: "Rename",
  duplicate: "Duplicate", linkto: "Link to…", max: "Maximise", restore: "Restore",
} as const;

/** The kinds of work kept as a file: their handle has Open and Save (S-W2). The rest (Phone, Apps, Web, Explainers, and the
    canvas's photos, tables and boards, which are kept with the canvas) have only their name and Close. */
const FILE_KINDS: ReadonlySet<WorkspaceMode> = new Set<WorkspaceMode>(["pages", "sheets", "slides", "pdf", "studio", "video", "game", "cad", "photo"]);
export const keptAsFile = (mode: WorkspaceMode): boolean => FILE_KINDS.has(mode);
