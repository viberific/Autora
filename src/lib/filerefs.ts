/**
 * File references in the message box: a "/" at the start of a word offers the person's saved files (Artifacts) by
 * name, and picking one attaches it to the message and writes its name where the "/word" was.
 *
 * A "/" at the very start of the box is also a slash command (lib/commands.ts); the one menu offers the commands that
 * fit first and the files after them. A path ("/etc/hosts") stops matching at its second slash, and a slash inside a
 * word ("and/or", "https://") is never a reference.
 *
 * Kept free of React so what matches what can be tested on its own.
 */

export type Referable = { id: string; name: string; mime: string; size: number; ts: number };

/** The "/word" being typed just before the caret: where its slash is and what has been typed after it. */
export function fileRefAt(text: string, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(^|\s)\/([^\s/]{0,60})$/.exec(before);
  if (!m) return null;
  return { from: before.length - m[2].length - 1, query: m[2] };
}

/** The files a query could be: names that start with it first, then names with it inside, each newest first.
    A bare "/" lists the newest. Files already on the message are left out. */
export function fileMatches<T extends Referable>(files: readonly T[], query: string, exclude: ReadonlySet<string> = new Set(), max = 6): T[] {
  const q = query.toLowerCase();
  const newest = files.filter((f) => !exclude.has(f.id)).slice().sort((a, b) => b.ts - a.ts);
  const starts = newest.filter((f) => f.name.toLowerCase().startsWith(q));
  const rest = q ? newest.filter((f) => !starts.includes(f) && f.name.toLowerCase().includes(q)) : [];
  return [...starts, ...rest].slice(0, max);
}

/** The text with the "/word" at `from` replaced by the file's name and a space, and where the caret goes. */
export function applyFileRef(text: string, caret: number, from: number, name: string): { text: string; caret: number } {
  const insert = `${name} `;
  const after = text.slice(caret);
  return { text: `${text.slice(0, from)}${insert}${after.startsWith(" ") ? after.slice(1) : after}`, caret: from + insert.length };
}
