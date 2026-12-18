/**
 * Automatic's router model: a small, cheap model reads the message and picks how hard the answering model works.
 *
 * The person, 2026-12-18: the automatic router "seems kind of dumb, like it's looking for specific keywords ... is it
 * possible to use a really simple AI model there to do the automatic routing, and to look in [how effective a model is]
 * ... to help the router get better over time". The keyword rules (server/router.ts routeTurn) read a message by its
 * words; "can you look at why the totals are off on the March sheet" has no keyword for debugging and still is.
 *
 * So, per turn:
 *  - The rules answer first, at once, as before. Where they are not guessing (the person chose a level or said "think
 *    hard" / "quickly", small talk, a go-ahead, stopped work carried on, a job nobody waits on: `rulesAreSure`), they
 *    stand and no model is asked.
 *  - Otherwise the background model (the cheap one: Settings' background model, or a cheaper sibling of the main one) is
 *    asked for the gear, with what the rules guessed and how the model each gear runs on has been doing here
 *    (server/modelscore.ts, its own mistakes only, never harness failures). It answers in a line of JSON.
 *  - It has ROUTE_JUDGE_MS to answer. Late, failed, unreadable, or less sure than MIN_CONFIDENCE, and the rules' route is
 *    used: the call can never hold a turn up for longer than that, and never stops one.
 *
 * Off with AUTORA_ROUTE_JUDGE=off (the end-to-end tests, whose scripted model answers each call in turn).
 */
import { GEAR_NAMES, judgedRoute, rulesAreSure, type Gear, type Route, type RouteInput } from "./router";

/** How long the router model has, from the moment it is asked. */
export const ROUTE_JUDGE_MS = Math.max(300, Number(process.env.AUTORA_ROUTE_JUDGE_MS) || 1_500);
/** Below this, its pick is a guess no better than the rules'. */
export const MIN_CONFIDENCE = 0.6;

/** The models the gears run on, and how each has been doing, for the prompt. */
export interface GearModel {
  gears: Gear[];
  label: string;
  score?: number;
  evidence?: number;
  confident?: boolean;
}

export type Ask = (system: string, prompt: string, signal: AbortSignal) => Promise<string>;

export const JUDGE_SYSTEM =
  "You route one chat turn for an AI assistant: choose how hard the answering model should think. " +
  "Gears: fast = no thinking (small talk, a one-line fact, a small named edit); " +
  "light = a little (a routine task, a short lookup, a simple rewrite); " +
  "standard = normal multi-step work (building, editing several things, a question that needs reading first); " +
  "deep = hard work (debugging, root causes, design and trade-offs, maths, several asks at once, a long brief). " +
  "Pick the cheapest gear that will do the job well. If a gear's model has been doing badly lately, prefer a neighbouring gear. " +
  'Reply with one line of JSON only: {"gear":"fast|light|standard|deep","confidence":0.0-1.0,"why":"under eight words"}';

export function judgePrompt(input: RouteInput, rules: Route, models: readonly GearModel[]): string {
  const text = String(input.text ?? "").trim();
  const shown = text.length > 1500 ? `${text.slice(0, 1200)}\n[...]\n${text.slice(-300)}` : text;
  const lines = [
    `Message:\n<<<\n${shown}\n>>>`,
    `Files attached: ${input.attachments ?? 0}.`,
    input.previous ? `The chat's last turn ran in: ${input.previous}${input.previousFailed ? ", and it went wrong" : ""}.` : "",
    `Keyword rules guessed: ${rules.gear} (${rules.reason}).`,
  ];
  if (models.length) {
    lines.push("Models by gear, with how each has been doing here (0 to 1, from its own mistakes and successes):");
    for (const m of models) {
      const standing = typeof m.score === "number"
        ? `${Math.round(m.score * 100) / 100}${m.confident ? "" : " (little data yet)"}`
        : "no data yet";
      lines.push(`- ${m.gears.join("/")}: ${m.label}, ${standing}`);
    }
  }
  return lines.filter(Boolean).join("\n");
}

/** The router model's answer, or null when it is not one. */
export function parseJudge(text: string): { gear: Gear; confidence: number; why: string } | null {
  const found = /\{[\s\S]*?\}/.exec(String(text ?? ""));
  if (!found) return null;
  let raw: any;
  try { raw = JSON.parse(found[0]); } catch { return null; }
  const gear = String(raw?.gear ?? "").trim().toLowerCase();
  if (!GEAR_NAMES.includes(gear as Gear)) return null;
  const confidence = Number(raw?.confidence);
  if (!Number.isFinite(confidence)) return null;
  const why = String(raw?.why ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "it read the message";
  return { gear: gear as Gear, confidence: Math.max(0, Math.min(1, confidence)), why };
}

export interface Judged {
  route: Route;
  /** Who chose: the router model, or the rules (and why the model was not used). */
  by: "model" | "rules";
  note: string;
  ms: number;
}

/**
 * The route for a turn: the router model's, when it answers in time and sure enough, else the rules'. Never throws, and
 * never takes longer than `timeoutMs` plus a moment.
 */
export async function judgeRoute(opts: {
  input: RouteInput;
  rules: Route;
  models?: readonly GearModel[];
  ask: Ask | null;
  timeoutMs?: number;
  now?: () => number;
}): Promise<Judged> {
  const now = opts.now ?? Date.now;
  const began = now();
  const rulesOnly = (note: string): Judged => ({ route: opts.rules, by: "rules", note, ms: now() - began });
  if (!opts.ask) return rulesOnly("no router model");
  if (rulesAreSure(opts.input)) return rulesOnly("the rules were sure");
  const limit = opts.timeoutMs ?? ROUTE_JUDGE_MS;
  const abort = new AbortController();
  let timer: NodeJS.Timeout | null = null;
  const late = new Promise<"late">((resolve) => { timer = setTimeout(() => { abort.abort(); resolve("late"); }, limit); });
  try {
    const answer = await Promise.race([
      opts.ask(JUDGE_SYSTEM, judgePrompt(opts.input, opts.rules, opts.models ?? []), abort.signal).catch(() => null),
      late,
    ]);
    if (answer === "late") return rulesOnly(`the router model took over ${limit} ms`);
    if (answer === null) return rulesOnly("the router model failed");
    const picked = parseJudge(answer);
    if (!picked) return rulesOnly("the router model's answer was unreadable");
    if (picked.confidence < MIN_CONFIDENCE) return rulesOnly(`the router model was unsure (${picked.confidence})`);
    return { route: judgedRoute(picked.gear, picked.why, opts.input, opts.rules), by: "model", note: picked.why, ms: now() - began };
  } finally {
    if (timer) clearTimeout(timer);
    abort.abort();
  }
}
