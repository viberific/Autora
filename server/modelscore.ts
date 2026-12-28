/**
 * How well each model has been doing here, from what actually happened rather than from thumbs alone.
 *
 * The person, 2026-12-18: the effectiveness scores must "not just rely on thumbs up. If something fails, then it should
 * say so. If something works, it should say so", and "it has to be able to tell what is a harness failure and what is a
 * model failure ... I don't want the model selection to be affected by that." So:
 *
 *  - Every signal here is the model's own doing: a tool it named that does not exist, arguments that did not fit, a call
 *    cut off or garbled, the same failed call made again, going round in circles, a risky step nobody asked for that the
 *    person then turned down, the person stopping a reply or asking for it again, a thumb either way, and on the good
 *    side a tool call that worked and a turn that finished cleanly.
 *  - What broke on Autora's side (a server that dropped, a timeout, a crash, the network) never comes here: it goes to
 *    the harness log (server/harnesslog.ts). Nor does anything whose cause is unclear.
 *  - A few signals cannot swing it: each model starts from a prior worth PRIOR_WEIGHT good-ish outcomes, and old signals
 *    count for less (half of their weight every HALF_LIFE_DAYS), so last month's bad week fades and one bad turn is one
 *    bad turn. A score is only `confident` once enough recent evidence stands behind it; the router (server/routejudge.ts,
 *    server/router.ts rankProviders) leans on confident scores alone.
 */
import { readDoc, saveDoc } from "./store";

export type Signal =
  | "tool_ok" | "turn_ok" | "thumbs_up"
  | "thumbs_down" | "wrong_tool" | "bad_args" | "bad_call" | "repeat" | "loop" | "guarded" | "stopped" | "redo";

/** What each signal says, and how much. A tool call that worked is weak evidence (most do); a thumb is strong. */
const WEIGHT: Record<Signal, { good: boolean; w: number; label: string }> = {
  tool_ok: { good: true, w: 0.15, label: "tool calls that worked" },
  turn_ok: { good: true, w: 1, label: "replies finished cleanly" },
  thumbs_up: { good: true, w: 2.5, label: "thumbs up" },
  thumbs_down: { good: false, w: 3, label: "thumbs down" },
  wrong_tool: { good: false, w: 1, label: "named a tool that does not exist" },
  bad_args: { good: false, w: 0.7, label: "arguments that did not fit" },
  bad_call: { good: false, w: 0.7, label: "calls cut off or garbled" },
  repeat: { good: false, w: 1.2, label: "the same failed call again" },
  loop: { good: false, w: 2.5, label: "went round in circles" },
  guarded: { good: false, w: 1, label: "risky steps you turned down" },
  stopped: { good: false, w: 0.6, label: "replies you stopped" },
  redo: { good: false, w: 1.5, label: "replies you asked to redo" },
};
export const SIGNALS = Object.keys(WEIGHT) as Signal[];
const isSignal = (v: unknown): v is Signal => typeof v === "string" && v in WEIGHT;

/** Where a model starts: as if it had this much evidence at PRIOR_SCORE. */
const PRIOR_SCORE = 0.75;
const PRIOR_WEIGHT = 6;
/** Old outcomes count half as much after this long. */
const HALF_LIFE_DAYS = 14;
/** Below this much (decayed) evidence, a score is shown but not acted on. */
const CONFIDENT_AT = 8;
/** Kept per model; outcomes past MAX_AGE say nothing. */
const KEEP = 600;
const MAX_AGE_S = 120 * 24 * 3600;

interface Entry {
  ts: number;
  s: Signal;
  /** The gear the turn ran in (server/router.ts), when known. */
  g?: string;
  /** The area of work the turn was about (server/modelscore.ts areaOf): a chat, 3D, code, a document, the web... */
  a?: string;
  /** Replaces an earlier entry with the same ref (a rating changed or taken back). */
  ref?: string;
}

/* Read on first use, not at load: server/state.ts imports this file, and the state directory is not known until it has
   loaded. */
let loaded: Record<string, Entry[]> | null = null;
const bookOf = (): Record<string, Entry[]> => (loaded ??= readDoc<Record<string, Entry[]>>("model-scores") ?? {});
const save = () => saveDoc("model-scores", () => bookOf());


const keyOf = (provider: string, model: string) => `${provider}/${model || "default"}`;
const now = () => Math.floor(Date.now() / 1000);

/** Write down one outcome the model was responsible for. */
export function recordModelSignal(
  provider: string | null | undefined,
  model: string | null | undefined,
  signal: Signal,
  opts: { gear?: string; area?: string; at?: number; ref?: string } = {},
): void {
  if (!provider || !isSignal(signal)) return;
  const key = keyOf(provider, String(model ?? ""));
  const at = opts.at ?? now();
  let list = bookOf()[key] ?? [];
  if (opts.ref) list = list.filter((e) => e.ref !== opts.ref);
  list.push({ ts: at, s: signal, ...(opts.gear ? { g: opts.gear } : {}), ...(opts.area ? { a: opts.area } : {}), ...(opts.ref ? { ref: opts.ref } : {}) });
  bookOf()[key] = list.filter((e) => at - e.ts <= MAX_AGE_S).slice(-KEEP);
  save();
}

/** Take back what a ref wrote (a thumb taken back), wherever it was written. */
export function forgetModelSignal(ref: string): void {
  let changed = false;
  for (const key of Object.keys(bookOf())) {
    const kept = bookOf()[key]!.filter((e) => e.ref !== ref);
    if (kept.length !== bookOf()[key]!.length) { bookOf()[key] = kept; changed = true; }
  }
  if (changed) save();
}

interface ModelScore {
  provider: string;
  model: string;
  /** 0 to 1: the share of (decayed, weighted) outcomes that went well, pulled toward the prior when there are few. */
  score: number;
  /** How much recent evidence stands behind it. */
  evidence: number;
  /** Enough evidence to act on. */
  confident: boolean;
  /** How many of each signal, undecayed, over the kept window. */
  counts: Partial<Record<Signal, number>>;
  /** How it has done in each area of work (a chat, 3D, code, a document, the web...), for the Settings efficacy view. */
  areas: ModelArea[];
  lastTs: number;
}

/** One model's standing in one area of work. */
export interface ModelArea {
  area: string;
  score: number;
  evidence: number;
  confident: boolean;
  /** The thumbs in this area: up, and down. The clearest word a person can give. */
  thumbsUp: number;
  thumbsDown: number;
}

function scoreOf(entries: readonly Entry[], at: number): { score: number; evidence: number } {
  let good = 0;
  let total = 0;
  for (const e of entries) {
    const w = WEIGHT[e.s];
    if (!w) continue;
    const age = Math.max(0, at - e.ts) / 86400;
    const d = Math.pow(0.5, age / HALF_LIFE_DAYS) * w.w;
    total += d;
    if (w.good) good += d;
  }
  return { score: (PRIOR_SCORE * PRIOR_WEIGHT + good) / (PRIOR_WEIGHT + total), evidence: total };
}

/** One model's standing, overall or in one gear (falling back to overall when the gear has too little to say). */
export function modelScore(provider: string, model: string, opts: { gear?: string; at?: number } = {}): ModelScore {
  const at = opts.at ?? now();
  const all = bookOf()[keyOf(provider, model)] ?? [];
  let use = all;
  if (opts.gear) {
    const inGear = all.filter((e) => e.g === opts.gear);
    if (scoreOf(inGear, at).evidence >= CONFIDENT_AT) use = inGear;
  }
  const { score, evidence } = scoreOf(use, at);
  const counts: Partial<Record<Signal, number>> = {};
  for (const e of use) counts[e.s] = (counts[e.s] ?? 0) + 1;
  /* Each area of work the model has been given, scored the same way as the whole: enough evidence to act on, and the
     thumbs either way counted plainly. Sorted best first, then by how much stands behind it. */
  const byArea = new Map<string, Entry[]>();
  for (const e of all) if (e.a) byArea.set(e.a, [...(byArea.get(e.a) ?? []), e]);
  const areas: ModelArea[] = [...byArea.entries()]
    .map(([area, list]) => {
      const s = scoreOf(list, at);
      return {
        area, score: Math.round(s.score * 1000) / 1000, evidence: Math.round(s.evidence * 10) / 10,
        confident: s.evidence >= CONFIDENT_AT,
        thumbsUp: list.filter((e) => e.s === "thumbs_up").length,
        thumbsDown: list.filter((e) => e.s === "thumbs_down").length,
      };
    })
    .sort((a, b) => Number(b.confident) - Number(a.confident) || b.score - a.score);
  return {
    provider, model, score: Math.round(score * 1000) / 1000, evidence: Math.round(evidence * 10) / 10,
    confident: evidence >= CONFIDENT_AT, counts, areas, lastTs: use.at(-1)?.ts ?? 0,
  };
}

/** Every model with something written down, best first. */
export function modelScores(at = now()): ModelScore[] {
  return Object.keys(bookOf())
    .filter((key) => (bookOf()[key]?.length ?? 0) > 0)
    .map((key) => {
      const cut = key.indexOf("/");
      const model = key.slice(cut + 1);
      return modelScore(key.slice(0, cut), model === "default" ? "" : model, { at });
    })
    .sort((a, b) => Number(b.confident) - Number(a.confident) || b.score - a.score);
}

/** What a signal is called on the page. */
export const signalLabel = (s: Signal): string => WEIGHT[s]?.label ?? s;
export const signalIsGood = (s: Signal): boolean => Boolean(WEIGHT[s]?.good);

/**
 * The model that answered a turn, and the gear it ran in, read from the chat's log: the last usage.turn between the
 * turn's own message and the next one.
 */
export function turnModel(
  events: ReadonlyArray<{ seq: number; kind: string; payload?: any }>,
  turnSeq: number,
): { provider: string; model: string; gear?: string; area?: string } | null {
  let found: { provider: string; model: string } | null = null;
  let gear: string | undefined;
  const used: string[] = [];
  for (const e of events) {
    if (e.seq <= turnSeq) continue;
    if (e.kind === "turn.user") break;
    if (e.kind === "turn.route" && typeof e.payload?.gear === "string") gear = e.payload.gear;
    if (e.kind === "tool.call" && typeof e.payload?.name === "string") used.push(e.payload.name);
    if (e.kind === "usage.turn" && typeof e.payload?.provider === "string" && e.payload.provider) {
      found = { provider: e.payload.provider, model: String(e.payload.model ?? "") };
    }
  }
  if (!found) return null;
  const area = areaOf(events, turnSeq, used);
  return { ...found, ...(gear ? { gear } : {}), ...(area ? { area } : {}) };
}

/**
 * The area of work a turn was about, from the tools it used and what the person asked: a chat, 3D, code, a document,
 * a picture, the web, a game, music. Used to file a thumb under an area, so the Settings page can say which model is
 * good at what. Null when nothing in the turn says: an area is only named when the work plainly was one.
 */
export function areaOf(
  events: ReadonlyArray<{ seq: number; kind: string; payload?: any }>,
  turnSeq: number,
  used: readonly string[] = [],
): string | null {
  const tools = used.length > 0 ? used : events.filter((e) => e.seq > turnSeq && e.kind === "tool.call" && typeof e.payload?.name === "string").map((e) => String(e.payload.name));
  const has = (prefix: string) => tools.some((t) => t.startsWith(prefix));
  if (has("cad_")) return "3D";
  if (has("photo_") || has("image_generate")) return "pictures";
  if (has("game_") || has("gdevelop")) return "games";
  if (has("studio_")) return "music";
  if (has("video_")) return "video";
  if (has("office_")) return "documents";
  if (has("pdf_")) return "PDFs";
  if (has("browser_") || has("web_search") || has("my_fetch_page")) return "the web";
  if (has("terminal") || has("edit_file") || has("read_file") || has("code_search")) return "code";
  if (has("memory_") || has("skill") || has("todo") || has("requirements")) return "chat";
  return null;
}

/**
 * A message that turns the last reply down: "no, that's wrong", "try again", "not what I asked". Read conservatively,
 * at the start of the message only, so "no rush" or "try again tomorrow if it's busy" still mostly pass: only a message
 * that opens by rejecting the reply counts as a redo.
 */
const REDO = /^\s*(?:(?:no|nope|nah)\b[,.!\s]+(?:that'?s|this is|it'?s|you)\b|that'?s (?:wrong|not (?:right|it|what i))|this is wrong|wrong\b|try (?:that )?again\b|redo\b|do (?:it|that) again\b|not what i (?:asked|wanted|meant)|you (?:didn'?t|did not) (?:do|answer|read|listen)|you got (?:it|that) wrong|that didn'?t work|still (?:wrong|broken|not working))/i;
export const asksForRedo = (text: string): boolean => REDO.test(String(text ?? ""));

/** For the tests: start from nothing. */
export function resetModelScores(): void {
  for (const key of Object.keys(bookOf())) delete bookOf()[key];
  save();
}
