/**
 * Joins: the person dragged one app's window onto another's and let go, saying "this belongs in that". Unlike a flow
 * (flows.ts: a dashed arrow the app draws by itself when one app's file was used by another), a join is made by the
 * person, is drawn as a thick solid connector between the two windows, and is live: the work of the first is shown in
 * the second and kept up to date there (server/officejoin.ts). It stays until the person unjoins it.
 *
 * Which pairs can be joined is the one table's (accepts.ts, S-L6): its live pairs. Today that is a spreadsheet (Autora
 * Sheets) joined into a document (Autora Pages), whose table then follows the sheet. Any other pair is not offered.
 *
 * Pure: plain JSON in and out, saved with the canvas (canvas.ts), shared by the server and the page.
 */

import { WORKSPACE_MODES, type WorkspaceMode } from "../workspace";
import { pairOf, type PieceKind } from "./accepts";

export interface Join {
  /** The window whose work goes in, and the window it goes into: board ids, `engine:<mode>`. */
  from: string;
  to: string;
  at: number;
  /** A part of the source rather than the whole (S-L1, S-L4, LK-5): a cell range of a sheet, by an id that stays its own while
      the range moves (the workbook keeps a name for it, so rows put in above it move it as they would a formula's reference),
      and the range as it was picked, which names it ("B2:D9"). */
  part?: Part;
}

export interface Part { id: string; range: string }

/** A cell range a part may be: "B2:D9" on the first sheet, or "Sheet 2!B2:D9" (no whole columns or rows, no formulas). */
export const PART_RANGE = /^(?:[^!'[\]*?:/\\]{1,31}!)?\$?[A-Z]{1,3}\$?\d{1,7}:\$?[A-Z]{1,3}\$?\d{1,7}$/;
/** The same join: the same two windows and the same part (or both the whole). */
export const sameJoin = (a: Pick<Join, "from" | "to" | "part">, b: Pick<Join, "from" | "to" | "part">) =>
  a.from === b.from && a.to === b.to && (a.part?.id ?? "") === (b.part?.id ?? "");
/** One join's key, for lines and lists: its windows, and its part's id if it has one. */
export const joinKeyOf = (j: Pick<Join, "from" | "to" | "part">) => `${j.from}>${j.to}${j.part ? `#${j.part.id}` : ""}`;
/** A part's name as it is shown: its range without the sheet, unless the sheet is not the first. */
export const partName = (p: Part) => p.range.replace(/\$/g, "");

function readPart(raw: unknown): Part | undefined {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r.id !== "string" || !/^[a-z0-9]{4,16}$/.test(r.id) || typeof r.range !== "string" || !PART_RANGE.test(r.range)) return undefined;
  return { id: r.id, range: r.range };
}

/** The kind of piece a board id names: `engine:<mode>` is that app's first window. A second document (`engine:pages~2`)
    is not joined yet: server/officejoin.ts keeps the first window of each app live. */
const kindOfId = (id: string): PieceKind | null => {
  const m = /^engine:([a-z]+)$/.exec(id);
  return m && Object.hasOwn(WORKSPACE_MODES, m[1]!) ? m[1] as WorkspaceMode : null;
};

const MAX_JOINS = 16;

/** Which window can be joined into which: the pairs the one table (accepts.ts) holds as live. */
export function canJoin(from: string, to: string): boolean {
  const a = kindOfId(from), b = kindOfId(to);
  return from !== to && a !== null && b !== null && pairOf(a, b)?.state === "live";
}

/** The mark a joined table carries in the document it went into (its alt-text description), to be found again; a part's
    mark carries its id, so a sheet can show several of its parts in one document. */
export const joinMark = (from: string, part?: Part | null) => `autora-join:${from}${part ? `#${part.id}` : ""}`;

export function readJoins(raw: unknown): Join[] {
  if (!Array.isArray(raw)) return [];
  const out: Join[] = [];
  for (const item of raw.slice(0, MAX_JOINS)) {
    const r = item as Record<string, unknown> | null;
    const from = typeof r?.from === "string" ? r.from : "";
    const to = typeof r?.to === "string" ? r.to : "";
    const part = readPart(r?.part);
    // Only a sheet has parts yet.
    if (!canJoin(from, to) || (part && from !== "engine:sheets") || out.some((j) => sameJoin(j, { from, to, part }))) continue;
    out.push({ from, to, at: typeof r?.at === "number" && Number.isFinite(r.at) ? r.at : 0, ...(part ? { part } : {}) });
  }
  return out;
}

/**
 * Whether a join may write into the document its window holds now. A join belongs to the file it was made with: when
 * the person opens another file in that window, the join does not follow into it (S-L10) unless that file already has
 * the joined table (a copy of the joined document). Opening the first file again picks the join up where it was.
 */
export function joinMayWrite(madeWith: string | undefined, now: string, carriesTable: boolean): boolean {
  return madeWith === undefined || madeWith === now || carriesTable;
}

/** Whether `to`'s work already goes, by one join or a chain of them, into `from`: joining `from` into `to` would close a loop. */
export function joinLoops(list: readonly Join[], from: string, to: string): boolean {
  const seen = new Set<string>([to]);
  const next = [to];
  while (next.length) {
    const at = next.pop()!;
    for (const j of list) {
      if (j.from !== at || seen.has(j.to)) continue;
      if (j.to === from) return true;
      seen.add(j.to);
      next.push(j.to);
    }
  }
  return false;
}

/**
 * Why letting go here does not join (S-L5, S-L6): a loop, said in one line, or a pair that cannot be joined. Null when
 * the join can be made. `name` gives a window's name for the sentence.
 */
export function joinRefusal(list: readonly Join[], from: string, to: string, name: (id: string) => string = (id) => id): string | null {
  if (!canJoin(from, to)) {
    const a = kindOfId(from), b = kindOfId(to);
    const pair = a && b ? pairOf(a, b) : null;
    return pair?.state === "planned" ? pair.offer : `${name(from)} can't go into ${name(to)}.`;
  }
  if (joinLoops(list, from, to)) return `Not joined: ${name(to)} already goes into ${name(from)}, so this would go round in a loop.`;
  return null;
}

/** The join made; the same two windows joined again is the same join. A join that would close a loop is not made. */
export function addJoin(list: readonly Join[], join: Join): Join[] {
  if (joinRefusal(list, join.from, join.to)) return [...list];
  return [...list.filter((j) => !sameJoin(j, join)), join].slice(-MAX_JOINS);
}

/** The join taken away: the whole, or one part (`partId`). */
export function removeJoin(list: readonly Join[], from: string, to: string, partId?: string): Join[] {
  return list.filter((j) => !sameJoin(j, { from, to, part: partId ? { id: partId, range: "A1:A1" } : undefined }));
}

/** An id for a new part: short, and not one the list has. */
export function newPartId(list: readonly Join[]): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10).padEnd(6, "0");
    if (!list.some((j) => j.part?.id === id)) return id;
  }
}

/** What letting go does, said on the window it would go into while a window is held over it: the table's words for it. */
export const joinOffer = (from: string, to: string): string => {
  const a = kindOfId(from), b = kindOfId(to);
  return (a && b ? pairOf(a, b)?.offer : null) ?? "Let go to join";
};
