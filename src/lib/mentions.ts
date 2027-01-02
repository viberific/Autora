/**
 * @-mentions in the message box: typing "@" offers the agents, the pieces on the canvas, the saved files and the
 * notebooks by name. A message that names an agent is put to that agent (the server starts it; see `mentionedAgents` in
 * server/agents.ts). A file or a notebook goes on the message as an attachment, its name in the sentence; a piece is
 * named in the sentence, as Autora reads the canvas itself.
 *
 * Kept free of React so what matches what can be tested on its own.
 */

type Named = { id: string; name: string; role: string };
/** `role` is the line beside the name: an agent's job, a piece's kind, a file's size. */
export type Mentionable = Named & { kind: "agent" | "piece" | "notebook" } | Named & { kind: "file"; mime: string; size: number };

/** The "@word" being typed just before the caret: where it starts and what has been typed after the @. */
export function mentionAt(text: string, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(^|[^\w@.])@([\w-]{0,30})$/.exec(before);
  if (!m) return null;
  return { from: before.length - m[2].length - 1, query: m[2] };
}

/** The names a query could be: those whose name starts with it first, then those with it inside a name or role. */
export function mentionMatches<T extends Named>(agents: readonly T[], query: string, max = 6): T[] {
  const q = query.toLowerCase();
  const starts = agents.filter((a) => a.name.toLowerCase().startsWith(q));
  const rest = q
    ? agents.filter((a) => !starts.includes(a) && (a.name.toLowerCase().includes(q) || a.role.toLowerCase().includes(q)))
    : [];
  return [...starts, ...rest].slice(0, max);
}

/** The text with the "@word" at `from` replaced by the whole name and a space, and where the caret goes. Only an agent keeps
    its @: that is what hands it the message. */
export function applyMention(text: string, caret: number, from: number, name: string, kind: Mentionable["kind"] = "agent"): { text: string; caret: number } {
  const insert = `${kind === "agent" ? "@" : ""}${name} `;
  const after = text.slice(caret);
  return { text: `${text.slice(0, from)}${insert}${after.startsWith(" ") ? after.slice(1) : after}`, caret: from + insert.length };
}
