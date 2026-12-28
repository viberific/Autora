/**
 * Reactions on messages, folded from the chat's log (src/lib/derive.ts, server/reactions.ts): one per side per message,
 * keyed `turn:reply` (reply 0 for the person's own message). The person reacts to a reply; the agent to what the person
 * said.
 */
import type { ReactionFace } from "./types";

/** A reaction standing on a message: one face, and who put it there. */
export type Reaction = { by: "user" | "agent"; face: ReactionFace };

/** Every message's reactions while the log is read in order: `turn:reply` -> who -> the face they gave. */
type ReactionStanding = Map<string, Map<"user" | "agent", Reaction>>;

export const reactionMap = (): ReactionStanding => new Map();

const keyOf = (turn: number, reply: unknown) => `${turn}:${Number.isInteger(reply) && (reply as number) > 0 ? reply : 0}`;

/** One reaction event folded in: setting one replaces that side's, a clear takes it off. */
export function foldReaction(
  standing: ReactionStanding,
  kind: string,
  p: { turn?: number; reply?: number; by?: string; face?: ReactionFace },
): void {
  const turn = Number(p.turn);
  if (!Number.isInteger(turn) || turn <= 0) return;
  const key = keyOf(turn, p.reply);
  if (kind === "msg.reaction.cleared") {
    const held = standing.get(key);
    if (!held) return;
    if (p.by === "agent" || p.by === "user") held.delete(p.by);
    else held.clear();
    if (held.size === 0) standing.delete(key);
    return;
  }
  if (kind !== "msg.reaction" || !p.face) return;
  const by = p.by === "agent" ? "agent" : "user";
  const held = standing.get(key) ?? new Map();
  held.set(by, { by, face: p.face });
  standing.set(key, held);
}

/** What stands on each message once the whole log has been read. */
export const reactionsOut = (standing: ReactionStanding): Map<string, Reaction[]> =>
  new Map([...standing].map(([key, who]) => [key, [...who.values()]]));
