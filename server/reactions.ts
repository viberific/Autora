/**
 * Reactions on messages: the person's on a reply, and the agent's on what the person said.
 *
 * A thumb (up or down) already does two things: it is the person's own word on whether the turn worked, and it is one
 * strong signal for the model that answered (server/modelscore.ts). A reaction widens that: the person can also say a
 * reply made them happy, sad or angry, and the agent can answer what the person said with the same faces -- a smile at
 * a good instruction, a sad face at bad news, an angry one at a broken command.
 *
 * Three things read a reaction:
 *  - the thread: it is drawn on the message it is on;
 *  - the next turn: what the person reacted with, and what the agent itself reacted with, is put in front of the model
 *    (server.ts reactionBriefing), so a smile or a sad face steers the conversation the way a word would;
 *  - the model scores: a thumb up or down (whether from a rating or a reaction) counts for the model that answered, and
 *    is filed under the area of work the turn was about, for the Settings page's efficacy view.
 *
 * Kept in the chat's own log beside the turn it is about, like the rating: no other store, and nothing to lose on a
 * reload. One reaction per side per message: a second click replaces it, and clicking the same face again takes it back.
 */
import type { Express, Request, Response } from "express";
import { forgetModelSignal, recordModelSignal, turnModel } from "./modelscore";
import type { EmitEvent, Session } from "./session-types";
import { REACTION_FACES, type ReactionFace } from "../src/lib/types";

const REACTION_KIND = "msg.reaction";
const REACTION_CLEAR_KIND = "msg.reaction.cleared";

type Who = "user" | "agent";
const isFace = (v: unknown): v is ReactionFace => typeof v === "string" && (REACTION_FACES as readonly string[]).includes(v);
const isWho = (v: unknown): v is Who => v === "user" || v === "agent";

/** A reaction as the thread reads it: one face, and who put it there. */
interface Reaction { by: Who; face: ReactionFace }

/** The seqs of every turn in a log: one per `turn.user`. */
function turnSeqs(events: readonly { kind: string; seq: number }[]): Set<number> {
  const out = new Set<number>();
  for (const e of events) if (e.kind === "turn.user") out.add(Number(e.seq));
  return out;
}

const replyOf = (p: Record<string, any>) => {
  const reply = Number(p.reply);
  return Number.isInteger(reply) && reply > 0 ? reply : undefined;
};

/** The key a reaction is filed under: the reply when it is on one, else the turn's own message. */
const keyOf = (turn: number, reply?: number) => `${turn}:${reply ?? 0}`;

/**
 * Fold one reaction event into what stands on each message, keyed by `turn:reply` (reply 0 for the person's own
 * message). A clear takes that side's reaction off; setting one replaces it.
 */
export function foldReaction(into: Map<string, Map<Who, Reaction>>, kind: string, p: Record<string, any>): void {
  const turn = Number(p.turn);
  if (!Number.isInteger(turn) || turn <= 0) return;
  const key = keyOf(turn, replyOf(p));
  if (kind === REACTION_CLEAR_KIND) {
    const standing = into.get(key);
    if (!standing) return;
    if (isWho(p.by)) standing.delete(p.by);
    else standing.clear();
    if (standing.size === 0) into.delete(key);
  } else if (kind === REACTION_KIND && isFace(p.face) && isWho(p.by)) {
    const standing = into.get(key) ?? new Map<Who, Reaction>();
    standing.delete(p.by);
    standing.set(p.by, { by: p.by, face: p.face });
    into.set(key, standing);
  }
}

/** Every message's reactions, last word winning, a clear removing one. Read from the log in order. */
export function reactionsFrom(
  events: readonly { kind: string; payload?: Record<string, any> }[],
): Map<string, Reaction[]> {
  const standing = new Map<string, Map<Who, Reaction>>();
  for (const e of events) foldReaction(standing, e.kind, e.payload ?? {});
  const out = new Map<string, Reaction[]>();
  for (const [key, who] of standing) if (who.size > 0) out.set(key, [...who.values()]);
  return out;
}

type ReactionCall =
  | { ok: true; clear: true; turn: number; reply?: number; by?: Who }
  | { ok: true; clear: false; turn: number; reply?: number; by: Who; face: ReactionFace }
  | { ok: false; status: number; error: string };

/** What to write down, or why nothing is written. Kept apart from the route so it can be tested without a server. */
export function reactionCall(body: unknown, turnOf: Set<number>): ReactionCall {
  const b = (body ?? {}) as Record<string, unknown>;
  const turn = Number(b.turn);
  if (!Number.isInteger(turn) || turn <= 0) return { ok: false, status: 400, error: "Which turn? Give the turn's number." };
  if (!turnOf.has(turn)) return { ok: false, status: 404, error: "That turn is not in this chat." };
  let on: { reply?: number } = {};
  if (b.reply !== undefined) {
    const reply = Number(b.reply);
    if (!Number.isInteger(reply) || reply <= turn) return { ok: false, status: 400, error: "Which reply? Give the reply's number, after its turn's." };
    on = { reply };
  }
  const clear = b.face === null || b.clear === true;
  if (clear) {
    return { ok: true, clear: true, turn, ...on, ...(isWho(b.by) ? { by: b.by } : {}) };
  }
  if (!isFace(b.face)) return { ok: false, status: 400, error: `A face is one of ${REACTION_FACES.join(", ")}.` };
  /* The person reacts to a reply; the agent reacts to what the person said. Not the other way round: a reaction on
     one's own message would be a note to oneself, and the thread has nowhere to show it. */
  const by: Who = b.by === "agent" ? "agent" : "user";
  if (by === "user" && on.reply === undefined) return { ok: false, status: 400, error: "The person reacts to a reply: give the reply's number." };
  if (by === "agent" && on.reply !== undefined) return { ok: false, status: 400, error: "The agent reacts to the person's message: leave the reply out." };
  return { ok: true, clear: false, turn, ...on, by, face: b.face };
}

function reactionEvent(call: Extract<ReactionCall, { ok: true }>):
  | { kind: typeof REACTION_CLEAR_KIND; payload: { turn: number; reply?: number; by?: Who } }
  | { kind: typeof REACTION_KIND; payload: { turn: number; reply?: number; by: Who; face: ReactionFace } } {
  const on = call.reply === undefined ? {} : { reply: call.reply };
  return call.clear
    ? { kind: REACTION_CLEAR_KIND, payload: { turn: call.turn, ...on, ...(call.by ? { by: call.by } : {}) } }
    : { kind: REACTION_KIND, payload: { turn: call.turn, ...on, by: call.by, face: call.face } };
}

export function reactionRoutes(app: Express, deps: {
  sessions: Map<string, Session>;
  emitEvent: EmitEvent;
}) {
  const { sessions, emitEvent } = deps;

  /* POST /api/sessions/:id/reaction { turn, reply?, by?, face } or { turn, reply?, clear: true }
     A face is thumbs_up, thumbs_down, happy, sad or angry. The person's goes on a reply (give `reply`), the agent's on
     the person's own message (leave it out). A thumb either way also counts for the model that answered, under the
     area of work the turn was about, the same as a rating does. */
  app.post("/api/sessions/:id/reaction", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const call = reactionCall(req.body, turnSeqs(session.events));
    if (!call.ok) return res.status(call.status).json({ error: call.error });
    const made = reactionEvent(call);
    emitEvent(session, made.kind, call.by === "agent" ? "agent" : "user", made.payload);
    /* A thumb counts for the model that answered: changed or taken back, the earlier one is replaced, never added to.
       A mood (happy, sad, angry) is the person's feeling about the reply, not a verdict on the model, so it is not
       scored -- only the thumbs are. */
    const ref = `${session.id}:reaction:${call.turn}:${call.reply ?? 0}:${call.by ?? "user"}`;
    if (call.clear) forgetModelSignal(ref);
    else if (call.face === "thumbs_up" || call.face === "thumbs_down") {
      const by = turnModel(session.events, call.turn);
      if (by) recordModelSignal(by.provider, by.model, call.face === "thumbs_up" ? "thumbs_up" : "thumbs_down", { gear: by.gear, area: by.area, ref });
    }
    const reaction = call.clear ? null : { by: call.by, face: call.face };
    res.json({ ok: true, turn: call.turn, ...(call.reply === undefined ? {} : { reply: call.reply }), reaction });
  });

  /* GET /api/sessions/:id/reactions -- every reaction standing in the chat, keyed `turn:reply`. */
  app.get("/api/sessions/:id/reactions", (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const out: Record<string, Reaction[]> = {};
    for (const [key, list] of reactionsFrom(session.events)) out[key] = list;
    res.json({ reactions: out });
  });
}

/**
 * The agent's own reaction to what the person said (the `react` tool). The turn being answered is the newest turn.user
 * in the log: a reaction is on that message, never on the agent's own reply (the person's to give).
 */
export function agentReact(session: Session, emitEvent: EmitEvent, span: string, face: string | null): { ok: boolean; summary: string } {
  const turn = [...session.events].reverse().find((e) => e.kind === "turn.user");
  if (!turn) return { ok: false, summary: "There is no message of the person's to react to yet." };
  if (face === null) {
    emitEvent(session, "msg.reaction.cleared", "agent", { turn: turn.seq, by: "agent" }, span);
    return { ok: true, summary: "Took your reaction back." };
  }
  if (!isFace(face)) return { ok: false, summary: `A face is one of ${REACTION_FACES.join(", ")}, or null to take it back.` };
  emitEvent(session, "msg.reaction", "agent", { turn: turn.seq, by: "agent", face }, span);
  return { ok: true, summary: `Reacted ${face} to the person's message.` };
}

/** What each face says, as the model reads it. */
const FACE_MEANING: Record<ReactionFace, string> = {
  thumbs_up: "a thumbs up (it worked)",
  thumbs_down: "a thumbs down (it did not work)",
  happy: "happy (pleased)",
  sad: "sad (disappointed)",
  angry: "angry (frustrated)",
};

/**
 * What the person's and the agent's reactions say, in a line for the model at the start of the next turn: the last few
 * only, so an old smile does not colour a new question. Empty when nothing was reacted with.
 */
export function reactionBriefing(events: readonly { kind: string; seq: number; payload?: any }[]): string {
  const all = reactionsFrom(events);
  if (all.size === 0) return "";
  const recent = [...all.entries()].slice(-4);
  const lines: string[] = [];
  for (const [key, list] of recent) {
    const [turn, reply] = key.split(":").map(Number);
    for (const r of list) {
      const what = r.by === "user" ? "The person reacted" : "You reacted";
      const where = reply ? `to your reply on turn ${turn}` : `to the person's message on turn ${turn}`;
      lines.push(`${what} ${FACE_MEANING[r.face]} ${where}.`);
    }
  }
  return lines.length > 0 ? `Reactions in this chat, newest last (they steer how you answer):\n${lines.join("\n")}` : "";
}
