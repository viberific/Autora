/**
 * Automatic's router: which provider answers, and how hard it thinks, decided by rules rather than by another model call.
 *
 * The person, 2026-12-14: Automatic "needs to be smart enough to know which models are available, to prioritize
 * subscription models, and to turn thinking on and off based on the prompt ... a big one is flipping between thinking
 * and fast. Right now Autora sucks for that." Three parts, each deterministic, so every choice can be tested and said:
 *
 *  1. The gear, per turn (`routeTurn`): Fast (no thinking) or Think at low, standard or high effort, from what the
 *     message is. What the person says outright wins ("think hard", "quickly"); then the shape of the work (a stack
 *     trace, "why", "refactor", several asks, a long message) against the shape of a small job ("rename", "fix the
 *     typo", a short question). A word that means "go on" keeps the last turn's gear: it continues that work.
 *  2. The step-up, per round (`stepUp`): a turn that turns out harder than it read (tool errors, the same call failing
 *     again, a long run of rounds) thinks harder from the next round on. It never steps down inside a turn.
 *  3. The provider (`rankProviders`, `coolDown`): a signed-in subscription first (its calls are already paid for), then
 *     keyed vendors by what a call costs, then the local server. A provider that just hit a rate limit or a quota, was
 *     refused for its key, or no longer has the model is set aside for a while, and the turn moves to the next.
 *
 * No model call is spent deciding, so the decision costs no time. A wrong gear is cheap to see (the header's thinking
 * pill says what Automatic chose and why) and to correct (pick a level there, or say "think hard" / "quickly").
 */
import type { Effort } from "./modelprofile";

/** How the turn's model works: no thinking, or thinking at an effort (`undefined` = the model's own default). */
export type Gear = "fast" | "light" | "standard" | "deep";

export interface Route {
  gear: Gear;
  /** "off" asks the model not to think (the quick turns' own switch, server/modelprofile.ts). */
  thinking: "on" | "off";
  /** The effort asked for, or undefined to leave the model's default (standard work). */
  effort?: Effort;
  /** Why, in a few plain words: shown in the header's pill. */
  reason: string;
  /** The score the rules gave the message (for tests and the log). */
  score: number;
  /** The person chose the level in this chat: Automatic does not move it. */
  pinned?: boolean;
}

/** The person's own choice for a chat, from the header's thinking pill: a level, or "off" for Fast. Unset is Automatic. */
type EffortSetting = Effort | "off";
export const GEAR_NAMES: readonly Gear[] = ["fast", "light", "standard", "deep"];
export const isEffortSetting = (v: unknown): v is EffortSetting => v === "low" || v === "medium" || v === "high" || v === "off";

interface RouteInput {
  text: string;
  /** Small talk (server/quick.ts), or a quick edit asked from a document's menu. */
  quick?: boolean;
  attachments?: number;
  /** A job or a watcher: nobody is waiting on it. */
  automated?: boolean;
  /** The turn carries on work a stop or a crash cut short. */
  resuming?: boolean;
  /** The gear the chat's last turn ran in, for "go on" and the like. */
  previous?: Gear;
  /** The last turn ended in an error, a loop or a failure. */
  previousFailed?: boolean;
  /** The person's own choice for this chat (the header's pill). */
  setting?: EffortSetting;
  /** How big the chat already is, in tokens, as the last call measured it: a long chat holds its gear (see HOLD_AT). */
  chatTokens?: number;
}

/**
 * A long chat keeps its gear. Changing whether or how hard the model thinks changes the request's settings, and a
 * vendor's prompt cache only serves a prefix sent with the same settings (Anthropic's says so outright: a new effort or
 * thinking setting drops the cached messages), so the switch re-reads the whole chat at the full input price. On a short
 * chat that costs nothing worth weighing; past this size a one-step change is not worth it, and the gear holds unless
 * the person asked for a change or the work is at least two gears away from it.
 */
export const HOLD_AT = 24_000;

const GEARS: Gear[] = ["fast", "light", "standard", "deep"];

function routeFor(gear: Gear, reason: string, score: number, pinned = false): Route {
  const shape: Record<Gear, Pick<Route, "thinking" | "effort">> = {
    fast: { thinking: "off", effort: "low" },
    light: { thinking: "on", effort: "low" },
    standard: { thinking: "on" },
    deep: { thinking: "on", effort: "high" },
  };
  return { gear, ...shape[gear], reason, score, ...(pinned ? { pinned: true } : {}) };
}

/* ---- what the person says outright ---------------------------------------------------------------------------- */

/** Asked to think: always the deep gear. */
const SAY_THINK = /\b(think (?:really |very |long and |it through|hard|harder|carefully|deeply|step by step|this through)|ultra ?think|take your time|reason (?:carefully|it out|through)|step[- ]by[- ]step|be (?:thorough|careful|rigorous)|double[- ]check (?:everything|your work)|deep dive|in depth)\b/i;
/** Asked to be quick: the fast gear, unless the message is plainly hard work as well. */
const SAY_FAST = /\b(quick(?:ly)?|fast|briefly|in brief|short answer|one (?:word|line|sentence)|tl;?dr|no need to (?:think|explain|plan)|don'?t (?:overthink|think too hard)|just (?:do it|tell me|say|answer|give me))\b/i;

/* ---- what the work is ----------------------------------------------------------------------------------------- */

/** Work that rewards thinking. Each counts once. */
const HARD: Array<[RegExp, number, string]> = [
  [/\b(debug|root cause|why (?:is|does|did|isn'?t|doesn'?t|won'?t|can'?t|am|are|would)|what'?s (?:wrong|causing)|not working|doesn'?t work|isn'?t working|broken|crash(?:es|ed|ing)?|fail(?:s|ed|ing|ure)|bug(?:s|gy)?|wrong (?:result|total|value|output|answer)s?|regression|flaky|race condition|deadlock|memory leak|stack ?trace)\b/i, 2, "debugging"],
  [/\b(architect(?:ure)?|design (?:a|the|an)|system design|data model|schema design|trade-?offs?|pros and cons|compare|evaluate|which (?:is|would be) better|best (?:way|approach|option)|strategy|roadmap|should (?:i|we) (?:use|go with|pick|choose)|which (?:one )?should (?:i|we))\b/i, 3, "a design question"],
  [/\b(refactor|clean up the code|migrat(?:e|ion)|rewrite|re-?architect|port (?:it|this|the)|upgrade (?:to|from)|restructure|optimi[sz]e|performance|speed (?:it|this) up|scal(?:e|ing|ability))\b/i, 2, "a change across the code"],
  [/\b(algorithm|complexity|prove|proof|derive|formula|equation|calculat(?:e|ion)|statistic|probabilit|regression model|forecast)\b/i, 2, "reasoning or maths"],
  [/\b(security|vulnerab|exploit|auth(?:entication|orization)|encrypt|threat model|permissions? model)\b/i, 2, "security"],
  [/\b(plan (?:out|for|the)|figure out|work out|investigate|analy[sz]e|diagnos|research|audit|review (?:the|this|my) (?:code|pr|design|architecture))\b/i, 2, "investigation"],
  [/\b(build (?:me |a |an |the )|implement|create (?:a|an) (?:app|tool|feature|game|service|api|system|integration)|set up|integrate|end[- ]to[- ]end|from scratch|write (?:a|the|some) (?:function|class|script|query|regex|migration|parser)|(?:add|write) (?:unit |integration |end[- ]to[- ]end )?tests)\b/i, 1, "building"],
];

/** Work that does not: a small, named change or a lookup. */
const LIGHT: Array<[RegExp, number, string]> = [
  [/\b(rename|typo|spelling|capitali[sz]e|reformat|format (?:it|this|the)|indent|bold|italic|underline|font|colou?r|resize|move (?:it|this|the)|delete (?:it|this|the)|remove (?:it|this|the)|swap|sort (?:it|this|the|by)|add (?:a|an|the) (?:row|column|line|comma|period|heading|title|bullet)|add page numbers|change the (?:title|name|text|heading|label|colou?r|font|size|date)(?: to)?)\b/i, 2, "a small edit"],
  [/\b(translate|summari[sz]e|shorten|reword|rephrase|proofread|spell ?check|convert (?:to|this|it)|turn (?:this|it) into)\b/i, 1, "a rewrite"],
  [/^(what|who|when|where|which|how (?:many|much|old|long|do i|do you))\b[^?]{0,80}\??$/i, 1, "a short question"],
  [/^(open|show|list|close|play|pause|stop|start|run|save|undo|redo|go to|search for|look up|send|email|share|download|export|print|upload)\b/i, 1, "a direct command"],
];

/** "Go on" and its kin: the last turn's work continues, in its gear. */
const CONTINUE = /^(?:(?:ok(?:ay)?|yes|yep|yeah|sure|go(?: ahead| on| for it)?|do it|continue|carry on|keep going|proceed|next|sounds good|great|perfect|looks good|lgtm|ship it|approved?|fine|that works|please|thanks?)\s*)+$/i;

/** A stack trace or an error dump pasted in. */
const TRACE = /(^\s+at .+[(:]\d+|Traceback \(most recent call last\)|^\w*(?:Error|Exception)\b.*:|panicked at|Segmentation fault|exit code [1-9]|npm ERR!|error\[E\d+\]|TS\d{4}:)/m;

/**
 * The gear for a turn, from the message and the chat's state. Deterministic: the same input is always the same route.
 */
export function routeTurn(input: RouteInput): Route {
  const text = String(input.text ?? "").trim();
  const setting = input.setting;
  if (setting === "off") return routeFor("fast", "you chose Fast for this chat", 0, true);
  if (setting === "low") return routeFor("light", "you chose Low for this chat", 0, true);
  if (setting === "medium") return { ...routeFor("standard", "you chose Medium for this chat", 0, true), effort: "medium" };
  if (setting === "high") return routeFor("deep", "you chose High for this chat", 0, true);

  if (SAY_THINK.test(text)) return routeFor("deep", "you asked it to think it through", 9);
  if (input.quick) return routeFor("fast", "small talk", -9);
  if (input.resuming) return routeFor(input.previous && input.previous !== "fast" ? input.previous : "standard", "carrying on interrupted work", 0);
  const plain = text.replace(/[.,!;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (CONTINUE.test(plain)) {
    const gear = input.previous ?? "standard";
    return routeFor(gear, gear === "fast" ? "a go-ahead, as before" : "a go-ahead: the work goes on", 0);
  }

  let score = 0;
  const why: string[] = [];
  const add = (n: number, reason: string) => { score += n; if (reason && !why.includes(reason)) why.push(reason); };

  for (const [pattern, weight, reason] of HARD) if (pattern.test(text)) add(weight, reason);
  for (const [pattern, weight, reason] of LIGHT) if (pattern.test(text)) add(-weight, reason);

  if (TRACE.test(text)) add(3, "an error to trace");
  const fences = (text.match(/```/g) ?? []).length / 2;
  if (fences >= 1) add(1, "code in the message");
  /* Several asks in one message: numbered or bulleted lines, or many questions. */
  const items = (text.match(/^\s*(?:\d+[.)]|[-*•])\s+\S/gm) ?? []).length;
  const questions = (text.match(/\?/g) ?? []).length;
  if (items >= 3 || questions >= 3) add(3, "several asks at once");
  else if (items === 2 || questions === 2) add(1, "two asks");

  const len = text.length;
  if (len > 1500) add(2, "a long brief");
  else if (len > 500) add(1, "a detailed ask");

  if ((input.attachments ?? 0) > 0) add(1, "files to read");
  if (input.previousFailed) add(2, "the last try went wrong");

  /* Asked to be quick: honoured unless the work is plainly hard (then it is kept light rather than off). */
  if (SAY_FAST.test(text)) {
    if (score >= 2) return routeFor("light", "asked for speed, but the work needs some thought", score);
    return routeFor("fast", "you asked for it quickly", Math.min(score, -3));
  }

  /* Nobody waits on a job, and it may run often: it thinks, but at the least effort unless it is plainly hard. */
  if (input.automated) return routeFor(score >= 3 ? "standard" : "light", "unattended work", score);

  const reason = why.slice(0, 2).join(", ") || "everyday work";
  const gear: Gear = score <= -1 ? "fast" : score === 0 ? "light" : score <= 2 ? "standard" : "deep";
  return held(routeFor(gear, reason, score), input);
}

/**
 * Whether the rules' answer is not a guess: the person chose a level or said outright how to work, the turn is small
 * talk, carries on stopped work, is a go-ahead, or is a job nobody waits on. The router model (server/routejudge.ts) is
 * not asked then: what the person said wins, and the rest is not worth a model call.
 */
export function rulesAreSure(input: RouteInput): boolean {
  const text = String(input.text ?? "").trim();
  if (input.setting || input.quick || input.resuming || input.automated) return true;
  if (SAY_THINK.test(text) || SAY_FAST.test(text)) return true;
  return CONTINUE.test(text.replace(/[.,!;:]+/g, " ").replace(/\s+/g, " ").trim());
}

/** The router model's gear, as a route the rest of the turn reads like the rules' own (held on a long chat the same way). */
export function judgedRoute(gear: Gear, why: string, input: RouteInput, rules: Route): Route {
  return held(routeFor(gear, `Automatic's router model: ${why}`, rules.score), input);
}

export type { RouteInput };

/** The route, or the last turn's gear when the chat is long and the move is one step (HOLD_AT). */
function held(route: Route, input: RouteInput): Route {
  const previous = input.previous;
  if (!previous || previous === route.gear || (input.chatTokens ?? 0) < HOLD_AT) return route;
  if (Math.abs(GEARS.indexOf(route.gear) - GEARS.indexOf(previous)) >= 2) return route;
  const size = `${Math.round((input.chatTokens ?? 0) / 1000)}k`;
  return { ...routeFor(previous, `kept as before: switching would re-read the ${size}-token chat without its cache`, route.score) };
}

/* ---- stepping up inside a turn -------------------------------------------------------------------------------- */

interface Struggle {
  /** Rounds of tool calls so far this turn. */
  rounds: number;
  /** Tool calls that failed this turn (not those held for the person). */
  errors: number;
  /** Calls refused as the same failure again. */
  repeats: number;
  /** Rounds the model came back empty or cut off and was told to go on. */
  nudges: number;
}

/**
 * The route from here on when the turn is going worse than it read, or null to keep it. Steps up one gear at a time,
 * never down, and never past a level the person pinned.
 */
export function stepUp(route: Route, s: Struggle): Route | null {
  if (route.pinned || route.gear === "deep") return null;
  const at = GEARS.indexOf(route.gear);
  let to = at;
  let reason = "";
  if (s.repeats >= 1 || s.errors >= 4) { to = Math.max(to, GEARS.indexOf("deep")); reason = s.repeats ? "the same step failed twice" : "several steps failed"; }
  else if (s.errors >= 2) { to = Math.max(to, at + 1, GEARS.indexOf("standard")); reason = "steps are failing"; }
  else if (s.errors >= 1 && route.gear === "fast") { to = GEARS.indexOf("light"); reason = "a step failed"; }
  else if (s.nudges >= 2) { to = Math.max(to, at + 1); reason = "it stalled"; }
  else if (s.rounds >= 12 && route.gear !== "standard") { to = Math.max(to, GEARS.indexOf("standard")); reason = "a longer job than it looked"; }
  else if (s.rounds >= 4 && route.gear === "fast") { to = GEARS.indexOf("light"); reason = "more work than it looked"; }
  if (to <= at) return null;
  const next = routeFor(GEARS[Math.min(to, GEARS.length - 1)]!, `stepped up: ${reason}`, route.score);
  return next;
}

/** Plain words for the header and the log. */
export function gearLabel(gear: Gear): string {
  return gear === "fast" ? "Fast" : gear === "light" ? "Thinking a little" : gear === "standard" ? "Thinking" : "Thinking hard";
}

/* ---- the provider --------------------------------------------------------------------------------------------- */

interface Candidate {
  id: string;
  /** A subscription signed in through its own command line (claude-cli, gemini-cli). */
  subscription: boolean;
  local: boolean;
  /** What a call costs here on average, or its list price, or Infinity when nobody knows. */
  avg: number;
  calls: number;
  /** The model this provider would call: a limit can be per model (a subscription's quota is), not per provider. */
  model?: string;
  /** How the model it would call has been doing here (server/modelscore.ts), 0 to 1, when there is enough to go on. */
  score?: number;
  confident?: boolean;
}

/** Below this, a model with enough evidence behind it is doing badly here: Automatic tries the others in its tier first. */
const POOR_SCORE = 0.5;
const poor = (c: Candidate) => (c.confident && typeof c.score === "number" && c.score < POOR_SCORE ? 1 : 0);

/** Why a provider was set aside, and until when (ms since the epoch). */
const cooling = new Map<string, { until: number; why: string; note?: string }>();
let onCooling: (() => void) | null = null;
/** server.ts keeps the cooldowns across a restart, so a limit that resets in hours is not forgotten on a reboot. */
export function onCoolingChange(fn: () => void): void { onCooling = fn; }

/** How long each kind of failure keeps a provider aside. */
const COOL_MS: Record<CoolReason, number> = {
  rate_limit: 10 * 60_000,
  busy: 60_000,
  quota: 60 * 60_000,
  auth: 30 * 60_000,
  model: 30 * 60_000,
  silent: 15 * 60_000,
};

/**
 * When a vendor's own message says its limit resets, as ms from `now`, or null when it does not say.
 * "Resets in 122h38m55s" (Antigravity's Gemini quota), "reset at 5pm", "resets at 14:30", "try again in 20 minutes",
 * "Retry-After: 120". A reset already past is null: the provider is tried again now.
 */
export function resetAfterMs(message: string, now = Date.now()): number | null {
  const m = message.replace(/\s+/g, " ");
  /* "Resets in 122h38m55s", "in 2 hours 30 minutes", "in 90s", "in 1 day". */
  const dur = /\b(?:resets?|try again|available|retry|wait)\b[^0-9]{0,20}(?:in\s+)?((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*){1,4})/i.exec(m);
  if (dur) {
    let ms = 0;
    for (const part of dur[1]!.matchAll(/(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)/gi)) {
      const n = Number(part[1]);
      const u = part[2]!.toLowerCase();
      ms += n * (u.startsWith("d") ? 86_400_000 : u.startsWith("h") ? 3_600_000 : u.startsWith("m") ? 60_000 : 1000);
    }
    if (ms > 0) return ms;
  }
  /* "resets at 5pm", "reset at 14:30", "resets at 2026-12-29T21:00:00Z". */
  const iso = /\b(?:resets?|reset)\b[^0-9]{0,16}(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)/i.exec(m);
  if (iso) {
    const at = Date.parse(iso[1]!.replace(" ", "T"));
    if (Number.isFinite(at) && at > now) return at - now;
  }
  /* "resets Dec 29, 9pm", "resets on Dec 29 at 9pm", "resets January 2, 14:30" -- a date then a clock time, which the
     clock branch below cannot see (it wants the time within 16 characters of "resets"). Claude's subscription says
     "You've hit your weekly limit · resets Dec 29, 9pm (America/Edmonton)" (R17, 2026-12-29). */
  const dated = /\b(?:resets?|reset|back)\b[^0-9]{0,24}(?:on\s+)?([A-Z][a-z]{2,8})\.?\s+(\d{1,2})\b[^0-9]{0,8}(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b(?:\s*\(([A-Za-z_]+\/[A-Za-z_+-]+)\))?/i.exec(m);
  if (dated) {
    const month = new Date(`${dated[1]} 1, 2000`).getMonth();
    if (Number.isFinite(month)) {
      let hour = Number(dated[3]);
      const minute = Number(dated[4] ?? 0);
      const ampm = dated[5]?.toLowerCase();
      if (ampm === "pm" && hour < 12) hour += 12;
      if (ampm === "am" && hour === 12) hour = 0;
      if (hour < 24 && minute < 60) {
        /* The vendor names its own zone ("(America/Edmonton)"): the clock time is in that zone, not the server's. Take
           the wall clock as if it were UTC, see what that instant reads in the zone, and shift by the difference; twice,
           so a DST boundary lands right too. */
        const zone = dated[6];
        const year = new Date(now).getFullYear();
        const wall = (y: number) => Date.UTC(y, month, Number(dated[2]), hour, minute, 0);
        const inZone = (y: number) => {
          let at = wall(y);
          if (!zone) return at;
          try {
            const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
            for (let pass = 0; pass < 2; pass += 1) {
              const parts = fmt.formatToParts(new Date(at));
              const num = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
              const seen = Date.UTC(num("year"), num("month") - 1, num("day"), num("hour") % 24, num("minute"), num("second"));
              at += wall(y) - seen;
            }
          } catch { /* an unknown zone: UTC stands */ }
          return at;
        };
        /* A date already past this year means next year (a weekly limit resetting on Jan 2). */
        let at = inZone(year);
        if (at <= now) at = inZone(year + 1);
        return at - now;
      }
    }
  }
  const clock = /\b(?:resets?|reset)\b[^0-9]{0,16}(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(m);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = Number(clock[2] ?? 0);
    const ampm = clock[3]?.toLowerCase();
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    if (hour < 24 && minute < 60) {
      const d = new Date(now);
      d.setHours(hour, minute, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime() - now;
    }
  }
  return null;
}
/** `busy`: the vendor is up but had no room for this request (a concurrency limit, an overloaded
    gateway, a 503) -- a short step aside, not a rate limit and not a provider that is down.
    `silent`: it did not answer at all -- it went quiet or timed out through every retry. */
export type CoolReason = "rate_limit" | "busy" | "quota" | "auth" | "model" | "silent";

/** What a provider's failure means for routing, or null when it is not the provider's to answer for (a bad request). */
export function coolReasonFor(status: number | null, message: string): CoolReason | null {
  const m = message.toLowerCase();
  if (/usage limit|quota|insufficient (?:credit|balance|funds)|credit balance|billing|payment required|out of credits|limit reached|(?:hit|reached) (?:your |the )?(?:\w+ )?limit|weekly limit|monthly limit|daily limit|session limit|5-hour limit|out of (?:usage|credits?|quota)/.test(m) || status === 402) return "quota";
  /* No room at the vendor right now: a concurrency cap, an overloaded gateway, a service briefly unavailable. It is
     not a rate limit on the account (the credit is untouched) and the provider is not down -- step aside briefly. */
  if (/concurren|simultaneous requests|at capacity|capacity limit|overloaded|service unavailable|temporarily unavailable|server is busy/.test(m)) return "busy";
  if (status === 429 || /rate.?limit|too many requests/.test(m)) return "rate_limit";
  if (status === 401 || status === 403 || /invalid (?:api )?key|unauthori[sz]ed|not signed in|authentication|permission denied/.test(m)) return "auth";
  if (status === 404 && /model/.test(m) || /model[^.]{0,40}(?:not found|does not exist|not available|unknown|deprecated|retired)|no such model|unknown model/.test(m)) return "model";
  return null;
}

/** Set a provider aside after a failure that will not clear on a retry. `message` is what the vendor said: when it
    says when its limit resets, that is how long it stays aside instead of the default wait. `model`, when given, sets
    that one model aside (the provider's other models can still answer): a subscription's quota is per model, so
    cooling the whole provider over one model's limit is what made Gemini look out of quota when it was not. */
export function coolDown(id: string, reason: CoolReason, now = Date.now(), message = ""): void {
  const reset = resetAfterMs(message, now);
  cooling.set(id, { until: now + (reset ?? COOL_MS[reason]), why: reason, ...(reset ? { note: message.slice(0, 200) } : {}) });
  onCooling?.();
}

/** Whether a provider (or one of its models, when named) is set aside now, and why. */
export function coolingFor(id: string, now = Date.now()): CoolReason | null {
  const c = cooling.get(id);
  if (!c) return null;
  if (c.until <= now) { cooling.delete(id); return null; }
  return c.why as CoolReason;
}

/** Until when a provider is set aside (ms since the epoch), or null when it is not. */
export function coolingUntil(id: string, now = Date.now()): number | null {
  const c = cooling.get(id);
  if (!c) return null;
  if (c.until <= now) { cooling.delete(id); return null; }
  return c.until;
}

/** The reset time the vendor itself named, or null when it named none (then the default wait applies and is not said
    as if it were the vendor's own). */
export function coolingReset(id: string, now = Date.now()): number | null {
  const c = cooling.get(id);
  if (!c || c.until <= now) return null;
  return c.note ? c.until : null;
}

/** A reset time in plain words, for a message: "until 9pm" when it is today, else "until Dec 29, 9pm". */
function untilWords(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? `at ${time}` : `on ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${time}`;
}

/** What has been set aside, as plain data, and taking it back after a restart: a reset time hours away must outlive
    a restart, or the limited model is tried again on the next boot. */
export function coolingSnapshot(): Record<string, { until: number; why: string; note?: string }> {
  return Object.fromEntries(cooling);
}
export function restoreCooling(saved: Record<string, { until?: unknown; why?: unknown; note?: unknown }> | null | undefined): void {
  for (const [id, v] of Object.entries(saved ?? {})) {
    if (typeof v?.why === "string" && v.why in COOL_MS && typeof v.until === "number") {
      cooling.set(id, { until: v.until, why: v.why, ...(typeof v.note === "string" ? { note: v.note } : {}) });
    }
  }
}

/** For tests, and for the person pressing Check in Settings: every provider is back in the running. */
export function clearCooling(id?: string): void {
  if (id) cooling.delete(id); else { cooling.clear(); said.clear(); }
}

/** A failure's reason in plain words. */
export function coolWords(reason: CoolReason): string {
  return reason === "quota" ? "is out of quota or credit" : reason === "rate_limit" ? "hit its rate limit"
    : reason === "busy" ? "is busy right now (too many requests at once)"
    : reason === "auth" ? "refused its sign-in or key" : reason === "silent" ? "did not answer" : "no longer has that model";
}

/** The same, for a provider known by id: a subscription has an allowance, not a credit balance, so "out of quota or
    credit" reads wrong for Gemini or Claude on their plan. */
export function coolWordsFor(id: string, reason: CoolReason, subscription = false): string {
  return subscription && reason === "quota" ? "has used its allowance for now" : coolWords(reason);
}

/** A provider's limit in one sentence, with when it comes back when that is known: "Gemini (subscription) has used its
    allowance for now (back about 9pm on Dec 31)". `until` is ms since the epoch, or null when the vendor did not say.
    For a subscription the allowance is the command-line tool's, not the vendor's own app: the Gemini app keeps working
    when Antigravity's quota is spent, and saying "Gemini is out of quota" there read as the account being limited. */
export function coolSentence(id: string, label: string, reason: CoolReason, subscription: boolean, until: number | null, now = Date.now()): string {
  const said = subscription && reason === "quota"
    ? `${label} has used its command-line allowance for now (the vendor's own app has its own)`
    : `${label} ${coolWordsFor(id, reason, subscription)}`;
  return until && until > now ? `${said}, back ${untilWords(until, now)}` : said;
}

/* ---- saying it once -------------------------------------------------------------------------------------------
   A provider that is out of credit is out of it for every chat, so the move off it is said once, not on every round
   and not again in each conversation. What was said is kept until that provider answers again, across restarts (server.ts keeps it). */

const said = new Map<string, { why: CoolReason; at: number }>();
let onSaid: (() => void) | null = null;

/** Whether this provider's trouble is news: true the first time, false until it has answered again (`providerBack`). */
export function firstToSay(id: string, why: CoolReason, now = Date.now()): boolean {
  if (said.has(id)) return false;
  said.set(id, { why, at: now });
  onSaid?.();
  return true;
}

/** The provider answered: whatever was said of it no longer holds, and it is back in the running. True when it had
    been said to be down, so the caller may say it is back. */
export function providerBack(id: string): boolean {
  cooling.delete(id);
  if (!said.delete(id)) return false;
  onSaid?.();
  return true;
}

/** What has been said, as plain data, and taking it back after a restart (with whom to tell of the next change). */
export function saidSnapshot(): Record<string, { why: CoolReason; at: number }> {
  return Object.fromEntries(said);
}
export function restoreSaid(saved: Record<string, { why?: unknown; at?: unknown }> | null | undefined, onChange?: () => void): void {
  for (const [id, v] of Object.entries(saved ?? {})) {
    if (typeof v?.why === "string" && v.why in COOL_MS && typeof v.at === "number") said.set(id, { why: v.why as CoolReason, at: v.at });
  }
  if (onChange) onSaid = onChange;
}

/**
 * Automatic's order: providers set aside go last (still choosable when nothing else is connected), then a signed-in
 * subscription, then keyed vendors by cost (cheapest first, more calls breaking a tie), then the local server. Inside each
 * of those, a model that has confidently been doing badly here (POOR_SCORE) comes after the others.
 */
export function rankProviders(list: Candidate[], now = Date.now()): Candidate[] {
  /* A provider whose model is set aside goes last, as does one set aside wholly. A limit on one model of a provider
     (a subscription's quota) leaves the provider's other models to answer, so it is only its chosen model that counts. */
  const tier = (c: Candidate) => (coolingFor(c.id, now) ? 3 : c.subscription ? 0 : c.local ? 2 : 1);
  /* Within a tier, one whose model has been doing badly here (its own mistakes only: wrong tools, loops, thumbs down,
     replies asked for again; never a harness failure) goes behind the rest, cost or not. */
  return [...list].sort((a, b) => tier(a) - tier(b) || poor(a) - poor(b) || (a.avg === b.avg ? 0 : a.avg - b.avg) || b.calls - a.calls);
}

/* ---- what a switch costs ------------------------------------------------------------------------------------ */

/** One side of a switch: its name and its price per million tokens (null: not billed per token, a subscription or local). */
interface PricedModel { label: string; price: { input: number; output: number } | null }

/** A move that costs this many times more per token is asked about first; past SEVERE_RATIO Automatic never makes it alone. */
const WARN_RATIO = 2;
const SEVERE_RATIO = 3;
/** Re-reading the chat on the new model, uncached, for the first message: past this (USD) it is asked about. */
const WARN_REREAD = 0.25;

const usd = (n: number) => (n >= 0.01 ? `$${n.toFixed(2)}` : "under a cent");
const perM = (n: number) => `$${n.toFixed(2)}`;

/**
 * What moving a chat from one model to another costs, and whether to ask first. The person, 2026-12-14: "put some sort of
 * guard in to protect from massive increases in model pricing from switching". Two costs: the new model's price per token
 * against the old one's, and the first message re-reading the whole chat on the new model with no cache. Moving off a
 * subscription (or the local server) onto a billed model starts a bill where there was none, so it is always asked about.
 * `severe`: Automatic does not make this move on its own (failover stops and says so instead).
 */
export function switchCost(from: PricedModel, to: PricedModel, chatTokens: number): { warn: boolean; severe: boolean; ratio: number | null; reread: number; text: string } {
  if (!to.price) return { warn: false, severe: false, ratio: null, reread: 0, text: "" };
  const reread = (Math.max(0, chatTokens) * to.price.input) / 1e6;
  const readLine = chatTokens >= 1000
    ? ` This chat is about ${Math.round(chatTokens / 1000)}k tokens, so the next message alone re-reads it for about ${usd(reread)} before any reply.`
    : "";
  if (!from.price) {
    return {
      warn: true, severe: reread >= WARN_REREAD || to.price.input >= 2, ratio: null, reread,
      text: `${from.label} has no per-token charge here. ${to.label} is billed for every message (${perM(to.price.input)} per million tokens read, ${perM(to.price.output)} written).${readLine}`,
    };
  }
  const ratio = Math.max(to.price.input / from.price.input, to.price.output / from.price.output);
  const times = ratio >= 1.5 ? `${ratio >= 10 ? Math.round(ratio) : Number(ratio.toFixed(1))}× as much per token as` : "about the same per token as";
  return {
    warn: ratio >= WARN_RATIO || reread >= WARN_REREAD,
    severe: ratio >= SEVERE_RATIO || reread >= WARN_REREAD * 4,
    ratio, reread,
    text: `${to.label} costs ${times} ${from.label} (${perM(to.price.input)} against ${perM(from.price.input)} per million tokens read).${readLine}`,
  };
}

/* ---- the chat's own model ------------------------------------------------------------------------------------ */

/** A chat's own model, chosen with /model: a provider and one of its models (empty for a CLI choosing its own). */
interface ModelPin { provider: string; model: string }
export const isModelPin = (v: unknown): v is ModelPin =>
  Boolean(v) && typeof (v as ModelPin).provider === "string" && Boolean((v as ModelPin).provider.trim()) &&
  typeof (v as ModelPin).model === "string" && (v as ModelPin).model.length <= 200;

/** The provider and model that answered this chat last, from its log: what Automatic keeps it on. */
export function answeredBy(events: ReadonlyArray<{ kind: string; payload?: any }>): { provider: string; model: string } | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i]!;
    /* A turn answered by Automatic's quick or hard model says nothing about the chat's main one. */
    if (e.kind === "usage.turn" && typeof e.payload?.provider === "string" && e.payload.provider && !e.payload.task_role) {
      return { provider: e.payload.provider, model: String(e.payload.model ?? "") };
    }
  }
  return null;
}

/* ---- what the chat's last turn did ---------------------------------------------------------------------------- */

/**
 * The previous turn's gear, and whether it went wrong, read from the chat's log (the newest turn.user is this turn's own
 * message and is skipped). Read from the log rather than kept in a map, so a restart or a reload changes nothing.
 */
export function lastTurnOf(events: ReadonlyArray<{ kind: string; payload?: any }>): { previous?: Gear; previousFailed?: boolean; chatTokens?: number } {
  let seenOwn = false;
  let previous: Gear | undefined;
  let failed = false;
  let chatTokens: number | undefined;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i]!;
    /* The newest call's measure of the chat, before or after this message (it is one message more either way). */
    if (e.kind === "usage.turn" && chatTokens === undefined && Number.isFinite(e.payload?.context?.used)) chatTokens = Number(e.payload.context.used);
    if (e.kind === "turn.user") {
      if (!seenOwn) { seenOwn = true; continue; }
      break;
    }
    if (!seenOwn) continue;
    if (e.kind === "turn.route" && !previous && GEARS.includes(e.payload?.gear)) previous = e.payload.gear as Gear;
    if (e.kind === "system.error" || (e.kind === "turn.agent.done" && (e.payload?.looped || e.payload?.error))) failed = true;
  }
  return { ...(previous ? { previous } : {}), ...(failed ? { previousFailed: true } : {}), ...(chatTokens !== undefined ? { chatTokens } : {}) };
}

/** The turn note that tells the agent which model it is and why Automatic (or the person) chose it, so "why not my
    subscription?" gets the real reason rather than a guess. */
export function modelBriefing(providerLabel: string, model: string, why: string): string {
  return [
    `Which model answers this turn: ${model || "the CLI's own default"} on ${providerLabel}.`,
    `Why: ${why}`,
    "If the person asks which model you are or why it was chosen, say exactly this; do not guess. To change it they type /model, or pick under Which provider answers in Settings.",
  ].join("\n");
}
