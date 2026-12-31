/**
 * Which tools stand in a phone's bar (docs/PANACEA-SPEC.md, S-F2b): the one row a long hold brings, over the conversation, in every tool. Shared by the
 * page's own menus (panacea/BoardMenu.tsx) and the editors' (frames/menu.ts).
 */
export const BAR = 7;

/** The first seven of what is wanted now, in their order. Undo has the last place while there is a step, as a phone has no key for it; Redo and Save only
    fill places nothing else wants. `end` says which of the three one is, or null for a tool of the work (one the person pinned is always that). */
export function barOf<T>(row: readonly T[], end: (it: T) => "undo" | "redo" | "save" | null): T[] {
  const own = row.filter((it) => !end(it)), last = (which: string) => row.filter((it) => end(it) === which);
  const undo = last("undo");
  return [...own.slice(0, BAR - undo.length), ...undo, ...last("redo"), ...last("save")].slice(0, BAR);
}
