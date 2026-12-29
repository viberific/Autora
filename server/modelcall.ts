/**
 * What one call to the turn's model asks for, and what happens after it fails: the decisions inside the turn's `askModel`
 * (server/turn/askmodel.ts), kept here as plain functions so they can be read and tested without a turn around them. askModel does what
 * they decide (waits, moves the chat to another provider, says the error); these only decide.
 */
import type { CoolReason, Route } from "./router";
import { coolReasonFor } from "./router";
import type { Effort } from "./modelprofile";

/** How many times to re-ask after a transient refusal, and how long to wait.
    Free tiers answer 503 "high demand" often enough that one spike would
    otherwise read, in the thread, as the app being broken.
    A long agent turn makes dozens of calls in a few minutes, which is exactly
    what trips a per-minute rate limit, so the waits stretch to most of a
    minute before the turn gives up (the waits: llm.ts retryDelay, which also honours a vendor's Retry-After). */
export const MODEL_RETRIES = 5;
/** Of those, how many may be for a model that went quiet (llm.ts StallError). Each one has already cost the stall
    guard's whole wait, minutes rather than seconds, so after this many the person is told rather than kept waiting. */
const STALL_RETRIES = 2;

/** The output limit a model that refuses the usual one (server/turn/constants.ts MAX_OUTPUT_TOKENS) is asked again at. */
export const FALLBACK_OUTPUT_TOKENS = 2048;
/** A 400 that is the vendor saying the output limit asked for is too high. */
const OUTPUT_LIMIT_REFUSED = /max_tokens|max_completion_tokens|maxOutputTokens|max_output_tokens|output token/i;
/** Codes worth asking again for: rate limits, overload, and the generic 500. */
const TRANSIENT = new Set([429, 500, 502, 503, 504]);

/* How hard the main model thinks, for a model that takes the hint (Claude's effort, OpenAI's reasoning effort).
   Unset, it is chosen per model and per turn (autoEffort in server/modelprofile.ts); AUTORA_EFFORT=low|medium|high
   overrides that for every turn. Unwatched work (a research worker, folding old turns, a remark) always asks for low. */
export function effortFromEnv(raw = process.env.AUTORA_EFFORT): Effort | undefined {
  const v = (raw || "").trim().toLowerCase();
  return v === "low" || v === "medium" || v === "high" ? v : undefined;
}

/**
 * Whether what a model "said" is only the vendor's own failure line, streamed as if it were the answer.
 *
 * A subscription CLI prints its limit as its reply and then reports the failure: Claude Code streams
 * "You've hit your weekly limit · resets Dec 29, 9pm (America/Edmonton)" as answer text. Kept, that text counts as
 * delivered -- so the provider is never set aside and the message never goes to the next model. Recognised here, it is
 * taken back and the attempt counts as having said nothing (R17, 2026-12-29).
 */
export function saidEchoOf(said: string, detail: string): boolean {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const a = flat(said);
  if (!a) return false;
  const b = flat(detail);
  if (!b) return false;
  /* The failure quotes what the vendor said, and that is what was streamed (usually cut short). */
  if (b.includes(a)) return true;
  /* Or the whole of the failure was streamed as the answer. */
  return b.length >= 12 && a.includes(b);
}

interface Failure {
  /** The vendor's HTTP status, or null when there was none (a network failure, a model that went quiet). */
  status: number | null;
  /** The error's message. */
  detail: string;
  /** The model went quiet (llm.ts StallError). */
  stalled: boolean;
  /** How many of the turn's attempts so far went quiet, this one included. */
  stalls: number;
  /** Characters of this answer already in the thread: once anything is, asking again would say it twice. */
  delivered: number;
  /** This attempt's number, from 0. */
  attempt: number;
  /** The output limit was already lowered once this turn. */
  limitRetried: boolean;
  /** The output limit this attempt asked for. */
  outputTokens: number;
  /** The chat may move to another provider (Automatic, or the person's fallback order). */
  mayMove: boolean;
  /** Talk mode's voice holds the turn: it is never moved mid-sentence. */
  talkFast: boolean;
}

type AfterFailure =
  /** Ask again at FALLBACK_OUTPUT_TOKENS: the limit was ours to get wrong, so the attempt is not spent. */
  | { shrink: true }
  /** `cool`: set this provider aside for that reason (and move on, if another can answer); `retryable`: otherwise ask
      the same one again after the back-off. Neither: say the error. */
  | { shrink: false; retryable: boolean; cool: CoolReason | null };

/** What a failed model call leads to. */
export function afterFailure(f: Failure): AfterFailure {
  if (
    f.delivered === 0 && !f.limitRetried && f.status === 400 &&
    f.outputTokens > FALLBACK_OUTPUT_TOKENS && OUTPUT_LIMIT_REFUSED.test(f.detail)
  ) return { shrink: true };
  const retryable =
    f.delivered === 0 &&
    f.attempt < MODEL_RETRIES &&
    (!f.stalled || f.stalls <= STALL_RETRIES) &&
    (f.status === null || TRANSIENT.has(f.status));
  /* This provider cannot answer for a while -- its limit, its quota or credit, its key, the model is gone, or it did not
     answer at all -- so it is set aside and the turn moves to the next provider that can, before anything was said, as
     with any retry. Not answering: a model that went quiet moves at once (each stall has already cost minutes), a vendor
     failing on its side once its retries are spent. A request that went quiet (`stalled`) did not answer; a vendor failing
     on its side (5xx, 408) or refusing with an "overloaded" / concurrency message is busy, not down -- the short `busy`
     step-aside says so. */
  const silent = f.stalled || (!retryable && (f.status === null || f.status === 408 || f.status >= 500));
  const cool = f.mayMove && f.delivered === 0 && !f.talkFast
    ? coolReasonFor(f.status, f.detail) ?? (silent ? (f.stalled ? "silent" : "busy") : null)
    : null;
  return { shrink: false, retryable, cool };
}

interface ThinkingAsk {
  /** The answering model takes an effort at all (modelprofile.ts takesEffort). */
  takes: boolean;
  route: Pick<Route, "thinking" | "effort" | "pinned">;
  /** AUTORA_EFFORT, when set (effortFromEnv). */
  fromEnv: Effort | undefined;
  /** The level picked for this model when the route leaves it to the model (modelprofile.ts autoEffort). */
  auto: () => Effort | undefined;
  /** Talk mode's voice, or a Fast turn, holds the turn and has not handed it over. */
  quiet: boolean;
}

/**
 * How hard the model is asked to think. The turn's route (server/router.ts): Fast asks it not to think, at the least
 * effort; Think asks for the route's effort, or the level picked for this model when the route leaves it to the model.
 * AUTORA_EFFORT still overrides a thinking turn's level, unless the person pinned one. Only a model that takes an effort is
 * sent one. The voice (or a Fast turn) answers without thinking -- that is the whole of the wait it saves; once the work is
 * handed over, the reasoning model thinks as much as it likes.
 */
export function thinkingFor(a: ThinkingAsk): { effort?: Effort; thinking?: "off" } {
  const asked = ((): { effort?: Effort; thinking?: "off" } => {
    if (a.route.thinking === "off") return { thinking: "off", ...(a.takes ? { effort: "low" as const } : {}) };
    const effort = (a.route.pinned ? a.route.effort : undefined) ?? a.fromEnv ?? a.route.effort ?? a.auto();
    return effort && a.takes ? { effort } : {};
  })();
  return { ...asked, ...(a.quiet ? { thinking: "off" as const } : {}) };
}
