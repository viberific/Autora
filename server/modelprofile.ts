/**
 * What one model takes, beyond what every model takes.
 *
 * The agent loop speaks in one neutral shape (ChatCall in ./llm), and each vendor's
 * request is built from it. Most of a call means the same to every model; a few
 * knobs do not. This says, per model, which of them it takes and in what form, so
 * an optimisation for one model switches on when that model is chosen and stays
 * off for the rest:
 *
 *   effort       how hard to think. A caller says "low" for work nobody watches (a
 *                research worker's lookups, folding old turns, a remark); Claude
 *                takes it as `output_config.effort`, OpenAI's reasoning models as
 *                `reasoning_effort`, Gemini 2.5 and later (Google's own API) as a
 *                thinking budget, OpenRouter as `reasoning.effort` for the models
 *                behind it that reason, and a model that has none is sent nothing.
 *                `takesEffort` is the one answer to "does it?": the router asks it,
 *                so the header never claims a level the model was not sent.
 *   temperature  the newest Claude models refuse one (Opus 4.7 and later, Sonnet
 *                and Haiku 5 and later, Fable, Mythos) and OpenAI's reasoning
 *                models ignore or refuse it; for those it is left out and the
 *                model's own default stands.
 *
 *   thinking off a turn that asks for no thinking (ChatCall.thinking "off": the quick turns, edits asked from a
 *                document) gets the model's own way of not thinking where it has one: Claude Sonnet 5.5 takes
 *                `thinking: {type: "between_tools"}`, Sonnet 5 and Haiku 5.5 `{type: "disabled"}`; OpenAI's
 *                GPT-5.1 and later take reasoning effort "none", GPT-5 itself "minimal". Claude Opus 5.5 and
 *                Fable cannot be stopped from thinking (they refuse it), and Opus 5 answers worse with it off,
 *                so those are only asked for the least effort; Opus 4.8 and older think only when asked.
 *
 * The fallback for every model, known or not, is learning: a vendor that refuses
 * one of these with a 400 that names it is asked again without it, and that model
 * is not sent it again (learnRefusal). A model this table has never heard of works
 * the first time and costs one extra request at most.
 */

export type Effort = "low" | "medium" | "high";

interface ModelProfile {
  /** How this model takes the effort hint, or null when it takes none. */
  effort: "anthropic" | "openai" | "gemini" | "openrouter" | null;
  /** Whether to send a temperature at all. */
  temperature: boolean;
}

/** Family and version out of a Claude id: "claude-opus-4-7" -> opus 4.7, "claude-sonnet-5-5" -> sonnet 5.5,
    "anthropic/claude-sonnet-4.5" (OpenRouter's spelling) -> sonnet 4.5. Null for an id that is not Claude's. */
export function claudeVersion(model: string): { family: string; version: number } | null {
  const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d{1,2})(?!\d))?/i.exec(model);
  if (!m) return null;
  return { family: m[1].toLowerCase(), version: Number(m[2]) + (m[3] ? Number(m[3]) / 10 : 0) };
}

/** OpenAI's reasoning models: GPT-5 and later, and the o-series. They take `max_completion_tokens` and reasoning
    effort, and refuse a temperature. The one rule for it: llm.ts asks here too. */
const OPENAI_REASONING = /^(gpt-(?:[5-9]|\d{2,})|o[1-9])/i;
export const isOpenAiReasoningModel = (model: string): boolean => OPENAI_REASONING.test(model);

/** Whether a Claude model takes an effort: Opus from 4.5, Sonnet from 4.6, Haiku from 5, and every Fable and Mythos. */
function claudeTakesEffort(claude: { family: string; version: number }): boolean {
  const { family, version } = claude;
  return family === "fable" || family === "mythos" || version >= 5 ||
    (family === "opus" && version >= 4.5) || (family === "sonnet" && version >= 4.6);
}

/** Gemini's version out of its id: "gemini-2.5-pro" -> 2.5, "google/gemini-3-flash" -> 3. Google's "-latest" aliases
    follow the newest line, which thinks, so they count as current. Null for an id that is not Gemini's. */
export function geminiVersion(model: string): number | null {
  if (/gemini-(?:flash|pro|flash-lite)-latest/i.test(model)) return 99;
  const m = /gemini-(\d+)(?:\.(\d+))?/i.exec(model);
  return m ? Number(m[1]) + (m[2] ? Number(m[2]) / 10 : 0) : null;
}

/** A model behind a gateway (OpenRouter's "vendor/model") that reasons and takes an effort: the gateway passes
    `reasoning.effort` on to each vendor in that vendor's own form. */
function gatewayModelTakesEffort(model: string): boolean {
  const bare = model.replace(/^[\w.-]+\//, "");
  const claude = claudeVersion(bare);
  if (claude) return claudeTakesEffort(claude);
  if (OPENAI_REASONING.test(bare)) return true;
  const gemini = geminiVersion(bare);
  if (gemini !== null) return gemini >= 2.5;
  return /^grok-(?:3-mini|[4-9]|\d{2,})/i.test(bare);
}

const isOpenRouter = (provider: string, baseUrl: string) => provider === "openrouter" || /(^|\/\/|\.)openrouter\.ai/.test(baseUrl);

/** What `model`, reached through `provider` (and `baseUrl`), takes. */
export function modelProfile(provider: string, model: string, baseUrl = ""): ModelProfile {
  const claude = claudeVersion(model);
  if (provider === "anthropic" && claude) {
    const { family, version } = claude;
    const newest = family === "fable" || family === "mythos" || version >= 5 || (family === "opus" && version >= 4.7);
    return { effort: claudeTakesEffort(claude) ? "anthropic" : null, temperature: !newest };
  }
  const openai = provider === "openai" || /(^|\/\/)api\.openai\.com/.test(baseUrl);
  if (openai && OPENAI_REASONING.test(model)) return { effort: "openai", temperature: false };
  /* Google's own API: 2.5 and later think, with a budget the effort sets (geminiThinkingBudget). */
  if (provider === "gemini" && (geminiVersion(model) ?? 0) >= 2.5) return { effort: "gemini", temperature: true };
  if (isOpenRouter(provider, baseUrl) && gatewayModelTakesEffort(model)) return { effort: "openrouter", temperature: true };
  return { effort: null, temperature: true };
}

/** The thinking budget, in tokens, Gemini is given for an effort (Google's API takes a budget, not a level). */
export function geminiThinkingBudget(effort: Effort): number {
  return effort === "low" ? 1024 : effort === "medium" ? 8192 : 24_576;
}

/**
 * Whether a call to this model is sent an effort at all: the answer the router and the header go by. A subscription CLI
 * takes one on its command line (Claude Code's `--effort`, agy's model suffix); an API model takes one when its profile
 * says so and it has not refused it (learnRefusal). A model nobody has listed takes none until it is listed.
 */
export function takesEffort(provider: string, model: string, baseUrl = ""): boolean {
  if (provider === "claude-cli" || provider === "gemini-cli") return true;
  return effectiveProfile(provider, model, baseUrl).effort !== null;
}

/**
 * The effort a turn's own calls ask for when the person set none (AUTORA_EFFORT overrides): picked per model, so the
 * best work per token is the default and nobody has to know the knob exists. Small talk thinks least on any model that
 * takes the hint. For work, a model whose default is already the efficient level keeps it (Opus 5.5, Haiku 5.5 and
 * OpenAI's reasoning models default to medium); Sonnet 5 and later default to high, and medium is where Anthropic
 * finds agentic coding holds its quality for fewer tokens. Undefined: send nothing, the model's default stands.
 */
export function autoEffort(provider: string, model: string, turn: "chat" | "work", baseUrl = ""): Effort | undefined {
  /* A subscription CLI thinks hard by default and is slow for it (a minute a reply): medium unless the person chose. */
  if (provider === "claude-cli" || provider === "gemini-cli") return turn === "chat" ? "low" : "medium";
  if (!effectiveProfile(provider, model, baseUrl).effort) return undefined;
  if (turn === "chat") return "low";
  const claude = claudeVersion(model);
  if (provider === "anthropic" && claude?.family === "sonnet" && claude.version >= 5) return "medium";
  return undefined;
}

/**
 * How long a model may say nothing before its call is given up on as stalled (./llm's stall guard).
 *
 * `firstMs` is the wait for the first event of the answer, `idleMs` the longest gap between two after that. A vendor
 * that is busy can hold a request open and send nothing but keep-alive comments (DeepSeek does so for up to ten
 * minutes before it drops the connection), and with no limit the turn sat there spinning for as long as the socket
 * stayed open. Streamed thinking counts as speaking, so a model that thinks out loud is never cut short for it.
 *
 * Two kinds of model are quiet by nature and get longer: OpenAI's reasoning models, which think without streaming a
 * word of it, and a local server, which may spend minutes reading a long prompt on a small machine's processor.
 * AUTORA_MODEL_WAIT_S and AUTORA_MODEL_IDLE_S override both figures for every model.
 */
interface QuietLimits {
  firstMs: number;
  idleMs: number;
}

const QUIET_DEFAULT: QuietLimits = { firstMs: 120_000, idleMs: 90_000 };
const QUIET_REASONING: QuietLimits = { firstMs: 600_000, idleMs: 600_000 };
const QUIET_LOCAL: QuietLimits = { firstMs: 600_000, idleMs: 300_000 };

function secondsFromEnv(name: string): number | undefined {
  const n = Number.parseInt((process.env[name] || "").trim(), 10);
  return Number.isFinite(n) && n >= 1 ? n * 1000 : undefined;
}

export function quietLimits(provider: string, model: string, baseUrl = ""): QuietLimits {
  const local = provider === "local" || /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(baseUrl);
  /* OpenRouter spells them "openai/o3", "openai/gpt-5.1". */
  const hidden = isOpenAiReasoningModel(model.replace(/^openai\//i, ""));
  const base = local ? QUIET_LOCAL : hidden ? QUIET_REASONING : QUIET_DEFAULT;
  return {
    firstMs: secondsFromEnv("AUTORA_MODEL_WAIT_S") ?? base.firstMs,
    idleMs: secondsFromEnv("AUTORA_MODEL_IDLE_S") ?? base.idleMs,
  };
}

/** Request fields a model refused, by "provider|baseUrl|model". */
type Refusable = "effort" | "temperature" | "thinking" | "leastEffort";
const refused = new Map<string, Set<Refusable>>();
const keyOf = (provider: string, baseUrl: string, model: string) => `${provider}|${baseUrl}|${model}`;

/** The profile with what this model has refused taken off it. */
export function effectiveProfile(provider: string, model: string, baseUrl = ""): ModelProfile {
  const base = modelProfile(provider, model, baseUrl);
  const no = refused.get(keyOf(provider, baseUrl, model));
  if (!no) return base;
  return { effort: no.has("effort") ? null : base.effort, temperature: base.temperature && !no.has("temperature") };
}

/** Whether this model refused being asked not to think (Gemini 2.5 Pro refuses a budget of nothing): it is then left to
    think as it does by default. */
export function refusedThinkingOff(provider: string, model: string, baseUrl = ""): boolean {
  return Boolean(refused.get(keyOf(provider, baseUrl, model))?.has("thinking"));
}

/** How a Claude model reached on Anthropic's own API is asked not to think, or null where it has no way to be (see the top). */
export function anthropicThinkingOff(provider: string, model: string, baseUrl = ""): { type: "disabled" | "between_tools" } | null {
  const claude = claudeVersion(model);
  if (provider !== "anthropic" || !claude || refused.get(keyOf(provider, baseUrl, model))?.has("thinking")) return null;
  if (claude.family === "sonnet" && claude.version === 5.5) return { type: "between_tools" };
  if ((claude.family === "sonnet" && claude.version === 5) || (claude.family === "haiku" && claude.version >= 5)) return { type: "disabled" };
  return null;
}

/** The reasoning effort below "low" an OpenAI reasoning model takes for a turn with no thinking, or undefined for none. */
export function openAiLeastEffort(provider: string, model: string, baseUrl = ""): "none" | "minimal" | undefined {
  if (effectiveProfile(provider, model, baseUrl).effort !== "openai" || refused.get(keyOf(provider, baseUrl, model))?.has("leastEffort")) return undefined;
  if (/^gpt-5(?![.\d])/i.test(model)) return "minimal";
  if (/^gpt-(?:5\.\d|[6-9]|\d{2,})/i.test(model)) return "none";
  return undefined;
}

/**
 * Whether a vendor's refusal names a field this request sent from the profile: if so it is remembered, and the
 * caller sends the request again without it. Only a 400 that says which field: anything else is a real failure.
 */
export function learnRefusal(
  provider: string, model: string, baseUrl: string,
  status: number | null, message: string, sent: { effort: boolean; temperature: boolean; thinking?: boolean; leastEffort?: boolean },
): boolean {
  if (status !== 400) return false;
  /* The ways of not thinking first: a refused "none" falls back to "low", not to no effort at all, and a refused
     `thinking` to the least effort alone. */
  const field: Refusable | null = sent.leastEffort && /effort|reasoning/i.test(message) ? "leastEffort"
    : sent.thinking && /thinking/i.test(message) ? "thinking"
    : sent.effort && /effort|output_config|reasoning|thinking.?budget|thinkingConfig/i.test(message) ? "effort"
    : sent.temperature && /temperature|sampling/i.test(message) ? "temperature" : null;
  if (!field) return false;
  const key = keyOf(provider, baseUrl, model);
  const set = refused.get(key) ?? new Set();
  if (set.has(field)) return false;
  set.add(field);
  refused.set(key, set);
  console.warn(`[llm] ${provider}/${model} refused ${field}; it is left out from now on`);
  learned?.();
  return true;
}

/* OpenAI models reached through the Responses API (/v1/responses) instead of chat completions: GPT-6 and later, which
   take function tools on chat completions only with reasoning switched off ("To use function tools, use /v1/responses
   or set reasoning_effort to 'none'"), and any other OpenAI model that has answered chat completions that way. Every
   other model keeps chat completions, as before. */
const RESPONSES_MODELS = /^gpt-(?:[6-9]|\d{2,})/i;
const viaResponses = new Set<string>();

/** Whether this call goes to OpenAI's Responses API. Only OpenAI itself serves it; a gateway is never assumed to. */
export function usesResponsesApi(provider: string, model: string, baseUrl = ""): boolean {
  const openai = provider === "openai" || /(^|\/\/)api\.openai\.com/.test(baseUrl);
  if (!openai) return false;
  return RESPONSES_MODELS.test(model) || viaResponses.has(keyOf(provider, baseUrl, model));
}

/** Whether a chat-completions refusal says to use the Responses API; if so it is remembered for this model. */
export function learnResponsesApi(provider: string, model: string, baseUrl: string, status: number | null, message: string): boolean {
  const openai = provider === "openai" || /(^|\/\/)api\.openai\.com/.test(baseUrl);
  if (!openai || status !== 400 || !/\/v1\/responses|responses api/i.test(message)) return false;
  const key = keyOf(provider, baseUrl, model);
  if (viaResponses.has(key)) return false;
  viaResponses.add(key);
  console.warn(`[llm] ${provider}/${model} asked for the Responses API; it is used from now on`);
  learned?.();
  return true;
}

/** For tests: forget what was learned. */
export function forgetRefusals(): void {
  refused.clear();
  viaResponses.clear();
}

/* ---- what was learned, kept across a restart -----------------------------------------------------------------
   A refusal costs a failed request to learn. Held only in memory, every restart (and on Umbrel every update is one)
   paid it again on each model, and Automatic's header said an effort the model then refused. server.ts keeps it in
   the state folder: `restoreLearned` at start, `onLearned` to save after each lesson. */

interface Learned {
  refused: Record<string, Refusable[]>;
  responses: string[];
}

const REFUSABLE: ReadonlySet<string> = new Set<Refusable>(["effort", "temperature", "thinking", "leastEffort"]);
let learned: (() => void) | null = null;

/** Everything learned so far, as plain data. */
export function learnedProfiles(): Learned {
  return {
    refused: Object.fromEntries([...refused].map(([k, v]) => [k, [...v]])),
    responses: [...viaResponses],
  };
}

/** Take back what an earlier run learned (anything malformed is skipped), and say whom to tell of the next lesson. */
export function restoreLearned(saved: Partial<Learned> | null | undefined, onLearned?: () => void): void {
  for (const [key, fields] of Object.entries(saved?.refused ?? {})) {
    if (typeof key !== "string" || !Array.isArray(fields)) continue;
    const ok = fields.filter((f): f is Refusable => REFUSABLE.has(f));
    if (ok.length) refused.set(key, new Set([...(refused.get(key) ?? []), ...ok]));
  }
  for (const key of Array.isArray(saved?.responses) ? saved.responses : []) if (typeof key === "string") viaResponses.add(key);
  if (onLearned) learned = onLearned;
}
