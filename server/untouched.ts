/**
 * A chat nobody has used yet: opened with New chat and left again. New chat goes back to the newest of those rather than
 * adding another to the list (docs/REVIEW-2027-01.md, J-Q3).
 *
 * Untouched means all of it: no name given, nothing said, no setting changed, no file and no work on its canvas. What the
 * chat's tools keep is in files named after the chat, so any such file outside the chat's own log counts as work.
 */
import fs from "node:fs";
import { listArtifacts } from "./artifacts";
import { folderOfChat } from "./folders";
import type { Session } from "./session-types";
import { stateDir } from "./state";

/** Names of everything the tools have filed: the data folder and the folders directly in it, the chats' logs left out. */
function filed(): string[] {
  const names: string[] = [];
  for (const top of fs.readdirSync(stateDir(), { withFileTypes: true })) {
    names.push(top.name);
    if (!top.isDirectory() || top.name === "sessions") continue;
    try { names.push(...fs.readdirSync(`${stateDir()}/${top.name}`)); } catch { /* not ours to read */ }
  }
  return names;
}

/** The newest chat nobody has used, or null. `held`: chats this person has words waiting in, kept in their browser. */
export function untouchedChat(sessions: Iterable<Session>, isDefaultTitle: (title: string) => boolean, held: readonly string[]): Session | null {
  const some = [...sessions].filter((s) => !s.incognito && !s.busy && !s.pinned && (s.origin ?? "person") === "person" && isDefaultTitle(s.title)
    && s.counts.turns === 0 && s.counts.tools === 0 && s.counts.events <= 3 && !held.includes(s.id) && !folderOfChat(s.id));
  if (some.length === 0) return null;
  const names = filed();
  const made = new Set(listArtifacts().map((a) => a.session));
  return some.sort((a, b) => b.createdAt - a.createdAt)
    .find((s) => !made.has(s.id) && !names.some((n) => n.includes(s.id)) && s.events.every((e) => e.kind === "session.started")) ?? null;
}
