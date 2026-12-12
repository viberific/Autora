/**
 * Joins: the person dragged one app's window onto another's and let go, saying "this belongs in that". Unlike a flow
 * (flows.ts: a dashed arrow the app draws by itself when one app's file was used by another), a join is made by the
 * person, is drawn as a thick solid connector between the two windows, and is live: the work of the first is shown in
 * the second and kept up to date there (server/officejoin.ts). It stays until the person unjoins it.
 *
 * Phase 1 has one direction: a spreadsheet (Autora Sheets) joined into a document (Autora Pages), whose table then
 * follows the sheet. A pair not in `JOINABLE` is not offered.
 *
 * Pure: plain JSON in and out, saved with the canvas (canvas.ts), shared by the server and the page.
 */

export interface Join {
  /** The window whose work goes in, and the window it goes into: board ids, `engine:<mode>`. */
  from: string;
  to: string;
  at: number;
}

/** Which window can be joined into which. */
const JOINABLE: Readonly<Record<string, readonly string[]>> = {
  "engine:sheets": ["engine:pages"],
};

const MAX_JOINS = 16;

export function canJoin(from: string, to: string): boolean {
  return from !== to && (JOINABLE[from]?.includes(to) ?? false);
}

/** The mark a joined table carries in the document it went into (its alt-text description), to be found again. */
export const joinMark = (from: string) => `autora-join:${from}`;

export function readJoins(raw: unknown): Join[] {
  if (!Array.isArray(raw)) return [];
  const out: Join[] = [];
  for (const item of raw.slice(0, MAX_JOINS)) {
    const r = item as Record<string, unknown> | null;
    const from = typeof r?.from === "string" ? r.from : "";
    const to = typeof r?.to === "string" ? r.to : "";
    if (!canJoin(from, to) || out.some((j) => j.from === from && j.to === to)) continue;
    out.push({ from, to, at: typeof r?.at === "number" && Number.isFinite(r.at) ? r.at : 0 });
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
  if (!canJoin(from, to)) return `${name(from)} can't go into ${name(to)}.`;
  if (joinLoops(list, from, to)) return `Not joined: ${name(to)} already goes into ${name(from)}, so this would go round in a loop.`;
  return null;
}

/** The join made; the same two windows joined again is the same join. A join that would close a loop is not made. */
export function addJoin(list: readonly Join[], join: Join): Join[] {
  if (joinRefusal(list, join.from, join.to)) return [...list];
  return [...list.filter((j) => !(j.from === join.from && j.to === join.to)), join].slice(-MAX_JOINS);
}

export function removeJoin(list: readonly Join[], from: string, to: string): Join[] {
  return list.filter((j) => !(j.from === from && j.to === to));
}

/** What letting go does, said on the window it would go into while a window is held over it. */
const OFFERS: Readonly<Record<string, string>> = {
  "engine:sheets>engine:pages": "Let go to join: this sheet's table goes into the document, and follows the sheet",
};
export const joinOffer = (from: string, to: string): string => OFFERS[`${from}>${to}`] ?? "Let go to join";
