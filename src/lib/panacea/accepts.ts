import { WORKSPACE_MODES, type WorkspaceMode } from "../workspace";
import { takersOf, type SentFile } from "./flows";

/**
 * What accepts what (docs/PANACEA-SPEC.md S-L6, Q13): the one table that says what happens
 * when the work of one piece is let go on another, read by the board (which receivers light up, what a drop does, why a
 * drop is refused), by the canvas as it is read back from disk (joins.ts: a saved join the table no longer allows is
 * dropped) and so by the server and the agent.
 *
 * A pair is one of:
 *   - live: the receiver shows the source's work and follows it, read-only (S-L2, S-L3). Today: a sheet into a document
 *     (its table in the text) or a deck (its table on a slide of its own), kept so by server/officejoin.ts; a photo into a
 *     document, a deck or a PDF (the picture), and a document's words onto a slide, kept so by server/linkedwork.ts; and any of
 *     these onto a board as a live card (BoardView), which reads the piece as it is now.
 *   - copy: the source's saved file is opened in the receiver once, and no line is left (S-L8's Send to). These rows are
 *     not written out: they are what the receiving app's own Load opens (flows.ts `takersOf`, loadable.ts), so an app that
 *     learns to open a file can be sent it with no change here.
 *   - planned: agreed in Q13 but not built; refused, saying so, and never lit as a receiver.
 * Anything else is refused with a reason, in one line, never silently.
 */

/** A piece by what it is: an app's window (its workspace mode) or a native surface on the canvas. */
export type SurfaceKind = "image" | "data" | "doc" | "board" | "animation";
export type PieceKind = WorkspaceMode | SurfaceKind;
const SURFACE_KINDS: readonly string[] = ["image", "data", "doc", "board", "animation"];
export const isSurfaceKind = (k: string): k is SurfaceKind => SURFACE_KINDS.includes(k);

/** How the receiver shows what it was given. */
type Shown = "table" | "picture" | "text" | "card" | "file";

interface PairSpec {
  state: "live" | "planned";
  shown: Shown;
  /** Said on the receiver while the work is held over it (live), or why it is refused (planned). */
  offer: string;
}

/** What a person calls one, for sentences. */
const NOUN: Record<SurfaceKind, string> = { image: "a photo", data: "a table", doc: "a page of words", board: "a board", animation: "an animation" };

/** A piece's name in a sentence: its app's name, or what its kind is called. */
export const kindName = (k: PieceKind): string =>
  isSurfaceKind(k) ? NOUN[k] : k === "panacea" ? "the canvas" : WORKSPACE_MODES[k]?.name ?? k;

const live = (shown: Shown, offer: string): PairSpec => ({ state: "live", shown, offer });
const planned = (shown: Shown, what: string): PairSpec => ({ state: "planned", shown, offer: `${what} isn't built yet.` });

/**
 * The live and planned pairs, source kind then receiver kind (Q13's first pass: a sheet's range or chart into Documents or
 * Slides; a picture into Documents, Slides, PDF or Video; a document's words into Slides or a board; anything onto a board
 * as a live card).
 */
const PAIRS: Partial<Record<PieceKind, Partial<Record<PieceKind, PairSpec>>>> = {
  sheets: {
    pages: live("table", "Let go to join: this sheet's table goes into the document, and follows the sheet"),
    slides: live("table", "Let go to join: this sheet's table goes on a slide of its own at the end of the deck, and follows the sheet"),
    board: live("card", "Let go to put a live card of this sheet on the board: its first rows, following the sheet"),
  },
  data: {
    pages: planned("table", "A table from the canvas in a document"),
    slides: planned("table", "A table from the canvas on a slide"),
    board: live("card", "Let go to put a live card of this table on the board: its first rows, following the table"),
  },
  image: {
    pages: planned("picture", "A linked picture in a document"),
    slides: planned("picture", "A linked picture on a slide"),
    pdf: planned("picture", "A linked picture in a PDF"),
    board: live("card", "Let go to put a live card of this picture on the board, following it"),
  },
  photo: {
    pages: live("picture", "Let go to link: this picture goes into the document, and follows the photo"),
    slides: live("picture", "Let go to link: this picture goes on a slide of its own at the end of the deck, and follows the photo"),
    pdf: live("picture", "Let go to link: this picture goes on a page of its own at the end of the PDF, and follows the photo"),
    board: live("card", "Let go to put a live card of this picture on the board, following it"),
  },
  pages: {
    slides: live("text", "Let go to link: this document's words go on a slide of their own at the end of the deck, and follow the document"),
    board: live("card", "Let go to put a live card of this document on the board: its first lines, following the document"),
  },
  doc: {
    slides: planned("text", "Words from the canvas on a slide"),
    board: live("card", "Let go to put a live card of these words on the board, following them"),
  },
};

/** The table's entry for a pair, when it has one (live or planned). */
export function pairOf(from: PieceKind, to: PieceKind): PairSpec | null {
  return PAIRS[from]?.[to] ?? null;
}

/** The pairs the table holds, for the handbook and the tests: every live and planned row. */
export function pairRows(): Array<{ from: PieceKind; to: PieceKind } & PairSpec> {
  return Object.entries(PAIRS).flatMap(([from, tos]) =>
    Object.entries(tos ?? {}).map(([to, spec]) => ({ from: from as PieceKind, to: to as PieceKind, ...spec! })));
}

type Acceptance =
  | { how: "live"; shown: Shown; offer: string }
  | { how: "copy"; shown: "file"; offer: string }
  | { how: "none"; why: string };

/**
 * What letting the work of `from` go on `to` does. `file` is what `from` sends as a one-time copy (its saved file), null
 * when it sends none. A live pair wins over a copy: the link is the default (S-L2).
 */
export function accepts(from: { kind: PieceKind; file?: SentFile | null }, to: { kind: PieceKind }): Acceptance {
  if (from.kind === to.kind && !isSurfaceKind(from.kind)) return { how: "none", why: `It's already ${kindName(to.kind)}'s.` };
  const pair = pairOf(from.kind, to.kind);
  if (pair?.state === "live") return { how: "live", shown: pair.shown, offer: pair.offer };
  const fromMode: WorkspaceMode = isSurfaceKind(from.kind) ? "panacea" : from.kind;
  if (from.file && !isSurfaceKind(to.kind) && takersOf(from.file, fromMode).includes(to.kind)) {
    return { how: "copy", shown: "file", offer: `Let go to open a copy in ${kindName(to.kind)}` };
  }
  if (pair) return { how: "none", why: pair.offer };
  if (!from.file && !pairsFrom(from.kind).length) return { how: "none", why: `${cap(kindName(from.kind))} has nothing it can send yet.` };
  return { how: "none", why: `${cap(kindName(to.kind))} can't take ${from.file ? from.file.name : `${kindName(from.kind)}'s work`}.` };
}

/** The receivers a source's work can be let go on now: its live pairs. (Copies are listed by `takersOf`, by app.) */
export function pairsFrom(from: PieceKind): PieceKind[] {
  return Object.entries(PAIRS[from] ?? {}).filter(([, p]) => p?.state === "live").map(([to]) => to as PieceKind);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The send gesture as it was asked before the table had live pairs: a window's mode and the file it sends. */
export function sendAccepts(from: { mode: WorkspaceMode; file: SentFile | null }, to: { mode: WorkspaceMode }): Acceptance {
  return accepts({ kind: from.mode, file: from.file }, { kind: to.mode });
}
