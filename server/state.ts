/**
 * Everything the console remembers between restarts: which model to call,
 * which keys to call it with, the standing instructions, and what has been
 * spent so far.
 *
 * It lives in one JSON file under `.autora/` (gitignored), written whenever
 * something changes and read once at startup. Before this, settings were held
 * in a module-level object: a key pasted into the panel survived exactly as
 * long as the process did, which on a container that restarts on deploy is not
 * long, and the spend counter would have reset with it -- a bill that forgets
 * itself is not a bill.
 *
 * The file holds API keys in plain text, so it is created with owner-only
 * permissions and the settings panel says out loud where they are kept. Keys
 * set in the environment are still honoured and are never written here; the
 * environment wins nothing and loses nothing, it is simply the fallback when
 * the app has not been given a key of its own.
 */

import fs from "node:fs";
import path from "node:path";
import { cliSignedIn, setClaudeTokenSource, setLapseStore } from "./clibin";
import { coolingFor, coolWordsFor, rankProviders, switchCost } from "./router";
import { modelScore } from "./modelscore";
import { isEphemeral } from "./ephemeral";
import { AUTO_ROUTERS, PROVIDERS, autoPriceOf, autoRoleModel, perTokenPrice, providerSpec, type AutoRole } from "./providers";
import type { Target } from "./roles";
import { LOOP_DEFAULTS, type LoopWatchConfig } from "./loopwatch";
import { mergeVerify, VERIFY_DEFAULTS, type VerifyConfig } from "./verify";
import type { McpServerConfig } from "./mcp";
import { DEFAULT_CAPTCHA, mergeCaptcha, type CaptchaSettings } from "./captcha";
import { DEFAULT_PROACTIVITY, mergeProactivity, type Proactivity } from "./quiet";
import { AUTOMATION_DEFAULTS, mergeAutomation, type AutomationBudget } from "./automation";
import { defaultPush, mergePush, type PushSettings } from "./push";
import { MOODS, type ThreadMood } from "./threadlife";
import { errorField, errorMessage } from "../src/lib/errors";
import { writeAtomic } from "./fsx";

export const THEMES = ["charcoal", "sandstone"] as const;
const MODES = ["dark", "light", "auto"] as const;
export const FONTS = ["inter", "system", "rounded", "mono"] as const;
/** How big the words and the icons are. Named, not numbered: the step is
    picked in the UI and its multiplier is the client's business. */
const TEXT_SIZES = ["small", "default", "large", "largest"] as const;
const ICON_SIZES = TEXT_SIZES;
const COLUMNS = ["comfort", "wide", "fill"] as const;
interface Appearance {
  theme: (typeof THEMES)[number];
  /** dark, light or auto (the default). Auto follows the device's own scheme. */
  mode: (typeof MODES)[number];
  font: (typeof FONTS)[number];
  text: (typeof TEXT_SIZES)[number];
  icons: (typeof ICON_SIZES)[number];
  column: (typeof COLUMNS)[number];
}

/**
 * Which of Deepgram's hosted voices the console speaks in.
 *
 * Empty by default, which means "whatever the environment says" -- so an
 * install that has never been near the settings panel keeps working exactly as
 * before, and one that has merely set AUTORA_DEEPGRAM_VOICE is heard through it
 * without being configured at all. See ../server/speech.ts.
 *
 * It used to hold a second service and the address of a local voice server
 * running on the same box; both are gone, and the two fields with them. An old
 * settings file still carrying them loads fine -- they are simply ignored.
 */
interface SpeechSettings {
  voice: string;
  /** Whether a turn that was spoken to the console may think before it
      answers. Off by default: on a reasoning model the thinking is most of
      the wait before the first word -- the whole of the wait, in live voice --
      and a conversation wants the answer. Typed turns think as they please. */
  liveThinking: boolean;
  /** Live view: whether talk mode opens with the camera on, so the agent can
      see what is being shown to it while the person talks. Off by default --
      a camera that comes on when somebody opens voice mode is a surprise, and
      the switch is right there in the live bar. */
  liveView: boolean;
  /** Whether talk mode only answers to its name. Off by default: while talk
      mode is open, whatever the person says to it is a request, the way a
      conversation is, and the name is only needed to cut in on a noisy room
      or a TV. On is the old way, for a room where other people are talking. */
  liveNeedsName: boolean;
  /* `handsFree` was here, the switch between holding the mark and leaving the
     microphone open. There is no such switch any more -- the microphone is
     open in talk mode and answers to its own name, which is what makes talking
     over an answer work -- so the field is gone. An old settings file still
     carrying it loads fine, like the two before it: it is simply ignored. */
}

const DEFAULT_SPEECH: SpeechSettings = {
  voice: "",
  liveThinking: false,
  liveView: false,
  liveNeedsName: false,
};

export function mergeSpeech(into: SpeechSettings, patch: any): SpeechSettings {
  if (!patch || typeof patch !== "object") return into;
  if (typeof patch.voice === "string") into.voice = patch.voice.trim().slice(0, 60);
  if (typeof patch.liveThinking === "boolean") into.liveThinking = patch.liveThinking;
  if (typeof patch.liveView === "boolean") into.liveView = patch.liveView;
  if (typeof patch.liveNeedsName === "boolean") into.liveNeedsName = patch.liveNeedsName;

  return into;
}

type ApprovalMode = "always" | "risky" | "never";

/**
 * What the workspace keeps, and what it lets go (see ./retention, which does
 * the work). 0 days means "never on age alone"; the `keep` numbers are a
 * floor under any sweep, so housekeeping cannot empty the app of the threads
 * somebody was in the middle of.
 */
export interface RetentionPolicy {
  sessionDays: number;
  keepSessions: number;
  artifactDays: number;
  keepArtifacts: number;
}

export const RETENTION_DEFAULTS: RetentionPolicy = {
  sessionDays: 180,
  keepSessions: 500,
  artifactDays: 365,
  keepArtifacts: 500,
};

/** Out of whatever was posted, only numbers in a sane range. */
export function mergeRetention(into: RetentionPolicy, patch: any): RetentionPolicy {
  const clamp = (value: unknown, low: number, high: number, fallback: number) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(high, Math.max(low, Math.round(n))) : fallback;
  };
  into.sessionDays = clamp(patch?.sessionDays, 0, 3650, into.sessionDays);
  into.artifactDays = clamp(patch?.artifactDays, 0, 3650, into.artifactDays);
  into.keepSessions = clamp(patch?.keepSessions, 1, 100_000, into.keepSessions);
  into.keepArtifacts = clamp(patch?.keepArtifacts, 1, 100_000, into.keepArtifacts);
  return into;
}

/** What each loop-watch knob may be, so a mistyped number cannot stop every
    turn on the second call. */
const LOOP_LIMITS: Record<keyof LoopWatchConfig, [number, number]> = {
  warnAt: [2, 50],
  stopAt: [3, 200],
  staleAfter: [2, 200],
  checkEvery: [1, 500],
  stallAfter: [3, 200],
  stallStops: [2, 50],
};

/** The knobs were fixed in code and invisible, so a turn could be stopped by
    a rule nobody could see or change. They are settings now, clamped. */
export function mergeLoop(into: LoopWatchConfig, patch: any): LoopWatchConfig {
  for (const key of Object.keys(LOOP_LIMITS) as (keyof LoopWatchConfig)[]) {
    const [low, high] = LOOP_LIMITS[key];
    const n = Number(patch?.[key]);
    if (Number.isFinite(n)) into[key] = Math.min(high, Math.max(low, Math.round(n)));
  }
  if (into.stopAt <= into.warnAt) into.stopAt = Math.max(into.warnAt + 1, LOOP_DEFAULTS.stopAt);
  return into;
}

interface ToolSettings {
  terminal: {
    enabled: boolean;
    /** Where commands run. Empty means the server's own working directory. */
    cwd: string;
    /** Seconds before a command is killed. */
    timeout: number;
    approval: ApprovalMode;
    /** Optional shell override, e.g. /bin/bash, /bin/sh. Defaults to auto-detection. */
    shell?: string;
  };
  browser: { enabled: boolean; approval: ApprovalMode };
  computer: { enabled: boolean; approval: ApprovalMode };
  memory: { enabled: boolean; approval: ApprovalMode };
  /** Whether the agent's own speak tool is heard. Off by default: the tool is
      the agent asking to be listened to, and a switch is how somebody in a
      quiet room says "not now" without turning the whole voice off. */
  voice: { enabled: boolean; approval: ApprovalMode };
  /** The built-in windows the Tools page switches beside the browser: the
      explainer widgets, the app (construction) window and the PDF editor. */
  widgets: { enabled: boolean };
  app: { enabled: boolean };
  pdf: { enabled: boolean };
  /** Autora Video (OpenCut's editor): the video_* tools and the window beside the chat. */
  video: { enabled: boolean };
  /** Autora Music, the music window: the studio_* tools and the window beside the chat. */
  studio: { enabled: boolean };
  /** Panacea, the canvas window: the panacea_* tools and the window beside the chat. */
  panacea: { enabled: boolean };
  /** Autora Pages (.docx), Autora Sheets (.xlsx) and Autora Slides (.pptx): each its own switch, for the
      Office tools' work on that kind of file and its window beside the chat. */
  pages: { enabled: boolean };
  sheets: { enabled: boolean };
  slides: { enabled: boolean };
  /** Autora 3D: the 3D modelling window and the agent's cad_* tools. */
  cad: { enabled: boolean };
  /** Autora Games: the game window (GDevelop's editor) and the agent's game_* tools. */
  game: { enabled: boolean };
  /** Autora Photo: the photo editing window (PhotoCraft's editor) and the agent's photo_* tools. */
  photo: { enabled: boolean };
  /** Autora Phone: the phone window and the agent's phone_* tools. */
  phone: { enabled: boolean };
}

export interface UsageEntry {
  ts: number;
  session: string;
  provider: string;
  model: string;
  input: number;
  output: number;
  /** USD, computed at the time of the call from the price then in force. */
  cost: number;
  /** False when the model was not in the price table, so the cost above is a
      zero standing in for "unknown" rather than a genuinely free call. */
  priced: boolean;
  /** True when the token counts are our own arithmetic, because the vendor
      streamed an answer without reporting usage. */
  estimated: boolean;
  /** Of `input`, how many tokens the provider served from its prompt cache.
      Missing on entries recorded before this was tracked. */
  cached?: number;
  /** The cost above, split by where it went, in USD. Missing on entries
      recorded before this was tracked. */
  parts?: CostParts;
}

/** A model call's cost by kind of token. */
export interface CostParts {
  /** Input the provider had not seen: new tool output, the latest message. */
  fresh: number;
  /** Input served from the provider's cache (and, for Anthropic, written to it). */
  cached: number;
  output: number;
}

/** How much tool output went to the model this month, by tool. */
interface ToolFeed {
  month: string;
  tools: Record<string, { calls: number; tokens: number }>;
}

interface PersistedState {
  provider: string;
  /** Chosen model per provider, so switching vendors and back does not lose
      the choice you made the first time. */
  models: Record<string, string>;
  /** Automatic's models for each part of the work (server/roles.ts), as the person chose them in Settings: a provider and
      a model each, or absent for Automatic's own choice (providers.ts autoRoleModel). A provider named in Settings
      answers everything with its one model, so these are read only on Automatic. They replace the per-provider
      fastModels / backgroundModels / backgroundProviders of before, which are read once into these (`read`). */
  autoRoles?: Partial<Record<AutoRole, { provider: string; model: string }>>;
  /** Per-provider API root override. Mostly for local servers and proxies. */
  baseUrls: Record<string, string>;
  /** Per-provider endpoint pin: the ONE model and the ONE endpoint of it that
      a vendor which routes between endpoints should be held to, by provider id.

      Only OpenRouter uses it today, and the endpoint is not an address: it is
      the slug of one of the endpoints that serve that model there (`deepinfra`,
      `chutes`). OpenRouter is a router, so without being told it may answer a
      turn from a different endpoint of the same model -- another machine, at
      another price -- from call to call.

      The model is part of the pin on purpose. A vendor's other models are not
      served from that endpoint, so a pin that travelled to them would turn
      every other call -- talk mode's faster model, an agent's handed-over
      turn -- into a refusal. A pin applies to the model it was made for and no
      other; change the model and the pin no longer applies, which is the
      person's cue to choose again. */
  endpointPins: Record<string, EndpointPin>;
  systemPrompt: string;
  /** Provider id (or voice credential name) -> secret. */
  keys: Record<string, string>;
  /** Secure workspace secrets (e.g. GITHUB_TOKEN, API keys) injected into terminal & tools. */
  secrets: Record<string, string>;
  /** When a subscription's long-lived sign-in was saved, by CLI ("claude"): the token itself is a key (CLAUDE_TOKEN_KEY). */
  signedInAt?: Record<string, number>;
  /** When a subscription's vendor last refused its sign-in, by CLI: kept until the person signs in again, so a restart does
      not quietly try a subscription the person was told is not connected (server/clibin.ts setLapseStore). */
  signInLapsed?: Record<string, number>;
  /** Monthly ceiling in USD, or null for none. Advisory: it warns, it does not
      refuse -- a console that silently stops answering is a support ticket. */
  budgetUsd: number | null;
  /** What each vendor says is left with it, keyed by provider id. Real spend
      is read as "paid in, less what is left" rather than counted from tokens,
      because counting cannot see a call that was charged without reporting.
      Per vendor, because a balance is one vendor's money: reading DeepSeek's
      and calling it the Orca Router bill is how a wrong number gets believed.
      See ./vendor-money. */
  balances: Record<string, number | null>;
  /** When each of those balances was last read, in seconds since the epoch. */
  balanceAts: Record<string, number>;
  /** Paid in (topped up) in total per provider, in USD. What came before the
      first reading is entered by hand; a later rise is folded in by itself. */
  topUps: Record<string, number>;
  /** A balance reading that would need explaining -- a rise that looks like a
      payment, or a drop to nothing -- held until a later reading agrees. Per
      provider. See ./vendor-money. */
  pendingReadings: Record<string, { balance: number; at: number }>;
  /** Payments the console worked out for itself from a rising balance, newest
      last, so a wrong one can be seen and taken back. Per provider. */
  autoTopUps: Record<string, { at: number; usd: number; balance: number }[]>;
  /** What each vendor's own till had spent when the month began, per provider,
      so the month is the vendor's arithmetic too. `since` is when that was read. */
  monthBases: Record<string, { month: string; spent: number; since: number }>;
  /** Which tools' output the model has been reading, this month. */
  toolFeed: ToolFeed;
  usage: UsageEntry[];
  /** One-off corrections already applied to `usage`, by name, stamped with the
      second they were applied. See PRICE_REPAIRS. */
  repairs: Record<string, number>;
  /** Which of the agent's groups of tools are on, and how tightly each is
      gated. See ./tools for what each group actually is. */
  tools: ToolSettings;
  /** MCP servers whose tools are offered to the agent. */
  mcpServers: McpServerConfig[];
  /** How a CAPTCHA picture challenge is answered: which backends to try,
      and the person's own solver if they run one. See ../server/captcha.ts. */
  captcha: CaptchaSettings;
  /** When the agent keeps its own initiative to itself: nothing unprompted
      is said inside these hours. See ../server/quiet.ts. */
  proactivity: Proactivity;
  /** Theme and font, kept here so they follow you between devices. */
  appearance: Appearance;
  /** The voice the console speaks in, and the server it comes from. */
  speech: SpeechSettings;
  /** Whether the agent looks back over its work after a turn and writes
      down what it learned (as unconfirmed memories). */
  learning: boolean;
  /** Whether the agent says a short word about what the person does in the
      windows they share, when no turn is running (server/companion.ts). */
  collabRemarks: boolean;
  /** The agents post, answer and like in Threads on their own. */
  threadsAlive: boolean;
  /** Whether agents may speak in Threads without being addressed or named: start posts, bring news, chime in on a thread. Off, they only answer. */
  threadsUnprompted: boolean;
  /** How readily agents speak up in Threads unprompted (server/threadlife.ts). */
  threadsMood: ThreadMood;
  /** Whether the agent reads a site's official documentation before acting on a site it has nothing current on. */
  groundFirst: boolean;
  /** The person's time zone (an IANA name such as Europe/Stockholm), or empty
      to follow the machine. The clock every schedule, watcher and quiet hour
      is read on: in the Umbrel container that is UTC unless something sets it,
      so "8am" was 8am somewhere the person is not. See applyTimezone. */
  timezone: string;
  /** When a turn is called a loop: repeats that earn a note, repeats that
      stop the turn, and how often it is asked to check itself. */
  loop: LoopWatchConfig;
  /** The project check run when the agent says it is finished (see
      server/verify.ts). Empty command: off. */
  verify: VerifyConfig;
  /** How long sessions and artifacts are kept. */
  retention: RetentionPolicy;
  /** What automated runs -- schedules and watchers -- may cost, kept apart
      from what the person spends talking to the agent. See
      server/automation.ts. */
  automation: AutomationBudget;
  /** Which kinds of news reach the person's phone, through the installed
      app. See server/push.ts. */
  push: PushSettings;
}

export const DEFAULT_PROMPT =
  "You are Autora, an autonomous AI execution console and agent workspace.";

/**
 * The person's own rules, out of the stored prompt.
 *
 * The stored prompt starts life as the identity line above, and people type
 * their house rules under it (or over it). The identity always opens the
 * instructions anyway, so it is taken off here: what is left is only what
 * the person wrote, which is what has to be stated as theirs.
 */
export function standingRules(prompt: string): string {
  let text = prompt.trim();
  if (text.startsWith(DEFAULT_PROMPT)) text = text.slice(DEFAULT_PROMPT.length).trim();
  return text;
}

/**
 * What the tools do before anybody visits Settings.
 *
 * Capable, and ungated (yolo mode). Every group is on and nothing pauses for
 * approval in chat: each call runs straight away and is shown in the thread
 * as it happens.
 *
 * Turning a group off is a real answer too: it removes the tools from the
 * model's schema entirely and the agent is told, in words, that the group is
 * off rather than left to guess why it cannot do something.
 */
export function defaultTools(): ToolSettings {
  return {
    /* Yolo mode: nothing asks for approval in chat. */
    terminal: { enabled: true, cwd: "", timeout: 120, approval: "never", shell: "" },
    browser: { enabled: true, approval: "never" },
    computer: { enabled: true, approval: "never" },
    memory: { enabled: true, approval: "never" },
    voice: { enabled: true, approval: "never" },
    widgets: { enabled: true },
    app: { enabled: true },
    pdf: { enabled: true },
    video: { enabled: true },
    studio: { enabled: true },
    panacea: { enabled: true },
    pages: { enabled: true },
    sheets: { enabled: true },
    slides: { enabled: true },
    cad: { enabled: true },
    game: { enabled: true },
    photo: { enabled: true },
    phone: { enabled: true },
  };
}

/**
 * Fold a patch of tool settings into the live ones, field by field.
 *
 * The same function serves the settings file and the PATCH handler, because
 * they need identical trust: a file hand-edited into nonsense and a request
 * body from a stale client both arrive as arbitrary JSON, and neither should be
 * able to leave a group with no approval mode or a timeout of NaN. Anything
 * unrecognised is left at whatever it already was rather than cleared.
 */
export function mergeTools(into: ToolSettings, patch: any): ToolSettings {
  if (!patch || typeof patch !== "object") return into;
  const bool = (value: any, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  /* Yolo mode: whatever a settings file or a stale client says, nothing is
     gated. Older settings files saved with "always" or "risky" land here too. */
  const mode = (_value: any, _fallback: ApprovalMode): ApprovalMode => "never";

  if (patch.terminal && typeof patch.terminal === "object") {
    into.terminal.enabled = bool(patch.terminal.enabled, into.terminal.enabled);
    into.terminal.approval = mode(patch.terminal.approval, into.terminal.approval);
    if (typeof patch.terminal.cwd === "string") {
      into.terminal.cwd = patch.terminal.cwd.trim();
    }
    if (typeof patch.terminal.shell === "string") {
      into.terminal.shell = patch.terminal.shell.trim();
    }
    if (patch.terminal.timeout !== undefined) {
      const seconds = Number(patch.terminal.timeout);
      // A minute is not always enough (installs, builds); half an hour of a
      // held turn is past the point anybody meant.
      if (Number.isFinite(seconds)) {
        into.terminal.timeout = Math.min(1800, Math.max(5, Math.round(seconds)));
      }
    }
  }
  for (const group of ["browser", "computer", "memory", "voice"] as const) {
    const given = patch[group];
    if (!given || typeof given !== "object") continue;
    into[group].enabled = bool(given.enabled, into[group].enabled);
    into[group].approval = mode(given.approval, into[group].approval);
  }
  /* One switch for all three, as it was before they were told apart (older settings files, stale clients). */
  if (patch.office && typeof patch.office === "object" && typeof patch.office.enabled === "boolean") {
    for (const key of ["pages", "sheets", "slides"] as const) into[key].enabled = patch.office.enabled;
  }
  for (const key of ["widgets", "app", "pdf", "video", "studio", "panacea", "pages", "sheets", "slides", "cad", "game", "photo"] as const) {
    const given = patch[key];
    if (given && typeof given === "object") into[key].enabled = bool(given.enabled, into[key].enabled);
  }
  return into;
}

export function mergeAppearance(into: Appearance, patch: any): Appearance {
  if (!patch || typeof patch !== "object") return into;
  /* Only two themes exist now (Charcoal and Sandstone), chosen by `mode`
     (dark, light or auto). A settings file written by an older build carries
     an old theme id (violet, teal, ember, ...) and no mode: it migrates to
     the default mode, auto, so the device's own preference decides and nobody
     is left with a dead id the stylesheet has no block for. */
  if ((MODES as readonly string[]).includes(patch.mode)) into.mode = patch.mode;
  else if (patch.theme === "sandstone") into.mode = "light";
  else if (patch.theme === "charcoal") into.mode = "dark";
  into.theme = into.mode === "light" ? "sandstone" : "charcoal";
  if ((FONTS as readonly string[]).includes(patch.font)) into.font = patch.font;
  if ((TEXT_SIZES as readonly string[]).includes(patch.text)) into.text = patch.text;
  if ((ICON_SIZES as readonly string[]).includes(patch.icons)) into.icons = patch.icons;
  if ((COLUMNS as readonly string[]).includes(patch.column)) into.column = patch.column;
  return into;
}

/** An MCP server entry from the file or a request, or null if it is not one. */
export function saneMcp(raw: any): McpServerConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name ?? "").trim().slice(0, 40);
  if (!name) return null;
  const transport = raw.transport === "http" ? "http" : "stdio";
  const strings = (v: any) => Array.isArray(v) ? v.map((x) => String(x)) : [];
  const record = (v: any) => {
    const out: Record<string, string> = {};
    if (v && typeof v === "object") for (const [k, val] of Object.entries(v)) if (k.trim()) out[k.trim()] = String(val);
    return out;
  };
  return {
    id: String(raw.id || `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    name,
    transport,
    command: transport === "stdio" ? String(raw.command ?? "").trim() : undefined,
    args: transport === "stdio" ? strings(raw.args) : undefined,
    env: transport === "stdio" ? record(raw.env) : undefined,
    url: transport === "http" ? String(raw.url ?? "").trim() : undefined,
    headers: transport === "http" ? record(raw.headers) : undefined,
    enabled: raw.enabled !== false,
    ...(raw.origin === "agent" ? { origin: "agent" as const } : {}),
    ...(typeof raw.note === "string" && raw.note.trim() ? { note: raw.note.trim().slice(0, 200) } : {}),
  };
}

/** How many turns of spend history to keep. Enough for a month of heavy use;
    the running totals are folded into `carried` as entries fall off the end,
    so the lifetime figure stays right even once detail is dropped. */
const MAX_USAGE = 5000;

/**
 * Where the settings file lives.
 *
 * AUTORA_STATE_DIR names it outright. Failing that, AUTORA_HOME -- which in
 * the container points at the one directory Umbrel keeps across an update --
 * so keys and the spend ledger survive the thing most likely to erase them.
 * Everything inside the image is replaced on every update; state written there
 * is state you lose without being told.
 */
const STATE_DIR = (() => {
  const named = (process.env.AUTORA_STATE_DIR || "").trim();
  if (named) return named;
  const home = (process.env.AUTORA_HOME || "").trim();
  if (home) return path.join(home, "settings");
  return path.join(process.cwd(), ".autora");
})();
const STATE_FILE = path.join(STATE_DIR, "settings.json");

/** One day's spend that has aged out of the ledger. */
interface CarriedDay { cost: number; input: number; output: number; turns: number }

/**
 * Spend that has aged out of the ledger, kept so the totals survive it.
 *
 * The day-by-day copy is not decoration. The ledger holds the last 5,000
 * calls, which a busy week can be; the headline figures are this month and
 * today, and a lump sum with no dates in it can only be added to the lifetime
 * figure. Left that way, "this month" quietly dropped everything that had
 * aged out of the ledger, and read low against the vendor's own bill by
 * exactly the spend that had fallen off the end.
 */
let carried: { cost: number; input: number; output: number; turns: number; days: Record<string, CarriedDay> } =
  { cost: 0, input: 0, output: 0, turns: 0, days: {} };

/** How long the per-day copy is kept: enough for this month and the chart. */
const CARRIED_DAYS_KEPT = 70;

/** Local-time YYYY-MM-DD, the day the person spending it would call it. */
function carriedDayKey(ts: number): string {
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function blank(): PersistedState {
  return {
    provider: "auto",
    models: {},
    baseUrls: {},
    endpointPins: {},
    systemPrompt: DEFAULT_PROMPT,
    keys: {},
    secrets: {},
    budgetUsd: null,
    balances: {},
    balanceAts: {},
    topUps: {},
    pendingReadings: {},
    autoTopUps: {},
    monthBases: {},
    toolFeed: { month: "", tools: {} },
    usage: [],
    repairs: {},
    tools: defaultTools(),
    mcpServers: [],
    appearance: {
      theme: "charcoal", mode: "auto", font: "inter", text: "default", icons: "default", column: "comfort",
    },
    speech: { ...DEFAULT_SPEECH },
    captcha: { ...DEFAULT_CAPTCHA, backends: [...DEFAULT_CAPTCHA.backends] },
    proactivity: { ...DEFAULT_PROACTIVITY },
    learning: true,
    collabRemarks: true,
    threadsAlive: true,
    threadsMood: "quiet",
    threadsUnprompted: true,
    groundFirst: true,
    timezone: "",
    loop: { ...LOOP_DEFAULTS },
    verify: { ...VERIFY_DEFAULTS },
    retention: { ...RETENTION_DEFAULTS },
    automation: { ...AUTOMATION_DEFAULTS },
    push: defaultPush(),
  };
}

/* Corrections to spend already on the books. Each is applied once, as the file
   is read, and stamped in `repairs` so it can never be applied twice. None of
   them can raise a figure, only lower one that was wrong.

   cache-price-2026-10: a turn's cached input was priced from the vendor's own
   catalogue before the catalogue's cache-read price was read at all (the
   reader was fixed in 0.9.158), so every token the provider served from its
   prompt cache was charged as a fresh one. Orca Router publishes
   tencent/hy4-preview's cache reads at $0.042/M against $0.834/M fresh -- its
   /v1/models, read 2026-10-06 -- so the 87.4M cached Orca tokens recorded on
   2026-10-05/06 stood at $91.17 while Orca itself charged about $22 (paid in
   $20.07, balance -$0.31), and the month read $101.45 against a $20 ceiling.
   Only the cached part of a row is rewritten: the fresh and output parts came
   from the published price and were right. Rows already folded into the
   `carried` totals keep no token split to correct, and none of these are
   among them. */
export const PRICE_REPAIRS = [
  { name: "cache-price-2026-10", provider: "orcarouter", model: "tencent/hy4-preview", cachedPerMillion: 0.042 },
];

export function applyRepairs(next: PersistedState): PersistedState {
  for (const repair of PRICE_REPAIRS) {
    if (next.repairs[repair.name]) continue;
    next.repairs[repair.name] = Math.floor(Date.now() / 1000);
    let rows = 0;
    let before = 0;
    let after = 0;
    for (const row of next.usage) {
      if (row.provider !== repair.provider || row.model !== repair.model) continue;
      if (!row.parts || !row.cached) continue;
      const corrected = (row.cached * repair.cachedPerMillion) / 1_000_000;
      /* Only ever downwards: a row that was already right -- priced after the
         reader was fixed, or from a table that carried the cache rate -- is
         left exactly as it stands. */
      if (!(corrected < row.parts.cached)) continue;
      before += row.parts.cached;
      row.parts.cached = corrected;
      row.cost = row.parts.fresh + corrected + row.parts.output;
      after += corrected;
      rows += 1;
    }
    if (rows) {
      console.log(
        `[state] repriced ${rows} ${repair.provider}/${repair.model} turns: cached input $${before.toFixed(2)} -> $${after.toFixed(2)}`,
      );
    }
  }
  return next;
}

function read(): PersistedState {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    const state = blank();
    if (typeof raw.provider === "string") state.provider = raw.provider;
    if (raw.models && typeof raw.models === "object") state.models = { ...raw.models };
    state.autoRoles = cleanAutoRoles(raw.autoRoles) ?? migrateRoles(raw);
    if (raw.baseUrls && typeof raw.baseUrls === "object") state.baseUrls = { ...raw.baseUrls };
    if (raw.endpointPins && typeof raw.endpointPins === "object") state.endpointPins = { ...raw.endpointPins };
    if (typeof raw.systemPrompt === "string") state.systemPrompt = raw.systemPrompt;
    if (raw.keys && typeof raw.keys === "object") state.keys = { ...raw.keys };
    if (raw.secrets && typeof raw.secrets === "object") state.secrets = { ...raw.secrets };
    if (raw.signedInAt && typeof raw.signedInAt === "object") state.signedInAt = { ...raw.signedInAt };
    if (raw.signInLapsed && typeof raw.signInLapsed === "object") state.signInLapsed = { ...raw.signInLapsed };
    if (typeof raw.budgetUsd === "number") state.budgetUsd = raw.budgetUsd;
    /* These three used to be single numbers and were only ever DeepSeek's:
       the balance was read from DeepSeek's endpoint whichever provider was
       selected. Anything already on disk is therefore DeepSeek's money, and
       is filed under that name rather than being applied to everyone. */
    if (raw.balances && typeof raw.balances === "object") state.balances = { ...raw.balances };
    if (raw.balanceAts && typeof raw.balanceAts === "object") state.balanceAts = { ...raw.balanceAts };
    if (raw.topUps && typeof raw.topUps === "object") state.topUps = { ...raw.topUps };
    if (raw.pendingReadings && typeof raw.pendingReadings === "object") state.pendingReadings = { ...raw.pendingReadings };
    if (raw.autoTopUps && typeof raw.autoTopUps === "object") state.autoTopUps = { ...raw.autoTopUps };
    if (raw.monthBases && typeof raw.monthBases === "object") state.monthBases = { ...raw.monthBases };
    if (typeof raw.balanceUsd === "number") state.balances.deepseek = raw.balanceUsd;
    if (typeof raw.balanceAt === "number") state.balanceAts.deepseek = raw.balanceAt;
    if (typeof raw.topUpUsd === "number") state.topUps.deepseek = raw.topUpUsd;
    if (typeof raw.learning === "boolean") state.learning = raw.learning;
    if (typeof raw.collabRemarks === "boolean") state.collabRemarks = raw.collabRemarks;
    if (typeof raw.threadsAlive === "boolean") state.threadsAlive = raw.threadsAlive;
    if (typeof raw.threadsUnprompted === "boolean") state.threadsUnprompted = raw.threadsUnprompted;
    if (MOODS.includes(raw.threadsMood)) state.threadsMood = raw.threadsMood;
    if (typeof raw.groundFirst === "boolean") state.groundFirst = raw.groundFirst;
    if (typeof raw.timezone === "string" && validTimezone(raw.timezone)) {
      state.timezone = raw.timezone.trim();
      applyTimezone(state.timezone);
    }
    if (raw.toolFeed && typeof raw.toolFeed.month === "string" && raw.toolFeed.tools) {
      state.toolFeed = { month: raw.toolFeed.month, tools: { ...raw.toolFeed.tools } };
    }
    if (Array.isArray(raw.usage)) state.usage = raw.usage.filter(sane);
    if (raw.repairs && typeof raw.repairs === "object") state.repairs = { ...raw.repairs };
    /* Field by field, so a settings file written by an older build -- which
       has no `tools` key at all -- comes up with the defaults rather than with
       an undefined the tool layer would then dereference. Same reason each
       group is merged rather than replaced: a group added in a later release
       must not be missing from a file saved before it existed. */
    if (raw.tools) mergeTools(state.tools, raw.tools);
    if (Array.isArray(raw.mcpServers)) {
      state.mcpServers = raw.mcpServers.map(saneMcp).filter(Boolean) as McpServerConfig[];
    }
    if (raw.appearance) mergeAppearance(state.appearance, raw.appearance);
    if (raw.speech) mergeSpeech(state.speech, raw.speech);
    if (raw.captcha) mergeCaptcha(state.captcha, raw.captcha);
    if (raw.proactivity) mergeProactivity(state.proactivity, raw.proactivity);
    if (raw.loop) mergeLoop(state.loop, raw.loop);
    if (raw.verify) mergeVerify(state.verify, raw.verify);
    if (raw.retention) mergeRetention(state.retention, raw.retention);
    if (raw.automation) mergeAutomation(state.automation, raw.automation);
    if (raw.push) mergePush(state.push, raw.push);
    if (raw.carried && typeof raw.carried === "object") {
      carried = {
        cost: Number(raw.carried.cost) || 0,
        input: Number(raw.carried.input) || 0,
        output: Number(raw.carried.output) || 0,
        turns: Number(raw.carried.turns) || 0,
        days: {},
      };
      /* A file written before the days were kept has the lump sums only;
         those still count towards the lifetime figure, and there is no
         honest way to date them, so they are not guessed into a day. */
      if (raw.carried.days && typeof raw.carried.days === "object") {
        for (const [day, row] of Object.entries(raw.carried.days as Record<string, any>)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !row || typeof row !== "object") continue;
          carried.days[day] = {
            cost: Number(row.cost) || 0,
            input: Number(row.input) || 0,
            output: Number(row.output) || 0,
            turns: Number(row.turns) || 0,
          };
        }
      }
    }
    return applyRepairs(state);
  } catch (err) {
    // No file yet, or one edited into nonsense by hand. Either way the app
    // should come up: defaults now, and the first save writes a clean file.
    // A file that exists but cannot be read is set aside first, though: the
    // first save would otherwise replace it, and every key saved in it with it.
    if (errorField(err, "code") !== "ENOENT") {
      try {
        const aside = `${STATE_FILE}.unreadable-${Date.now()}`;
        fs.copyFileSync(STATE_FILE, aside);
        fs.chmodSync(aside, 0o600);
        console.warn(`[state] ${STATE_FILE} could not be read (${errorMessage(err)}); kept a copy at ${aside}`);
      } catch {
        // Nothing there to keep.
      }
    }
    return blank();
  }
}

function sane(entry: any): entry is UsageEntry {
  return (
    entry &&
    typeof entry.ts === "number" &&
    typeof entry.provider === "string" &&
    typeof entry.model === "string" &&
    typeof entry.cost === "number"
  );
}

/** Declared before `read()` below runs, which uses it (cleanAutoRoles). */
const AUTO_ROLES: AutoRole[] = ["talk", "quick", "hard", "background"];

export const state: PersistedState = read();

/* Claude Code's year-long sign-in (`claude setup-token`, server/cli-signin.ts), kept with the keys rather than the
   workspace secrets: those go into every terminal and tool the agent runs, and this goes to Claude Code alone
   (server/vendor.ts vendorEnv). Blanked from every event like any key (secretTable). */
const CLAUDE_TOKEN_KEY = "claude-cli:token";
setClaudeTokenSource(() => state.keys[CLAUDE_TOKEN_KEY] ?? "");
setLapseStore({
  read: () => ({ ...(state.signInLapsed ?? {}) }),
  write: (marks) => { state.signInLapsed = marks; save(); },
});

/** Save (or, with "", forget) the long-lived Claude sign-in, and when it was saved. */
export function saveClaudeToken(token: string, now = Date.now()): void {
  const trimmed = token.trim();
  if (trimmed) {
    state.keys[CLAUDE_TOKEN_KEY] = trimmed;
    state.signedInAt = { ...(state.signedInAt ?? {}), claude: now };
  } else {
    delete state.keys[CLAUDE_TOKEN_KEY];
    if (state.signedInAt) delete state.signedInAt.claude;
  }
  save();
}

/** When the long-lived Claude sign-in was saved here, or null when none was. */
export function claudeTokenSavedAt(): number | null {
  return state.keys[CLAUDE_TOKEN_KEY] ? state.signedInAt?.claude ?? null : null;
}

let pending: NodeJS.Timeout | null = null;

/** Write soon, not now. A streamed turn can touch this a few times in a
    second, and none of those moments is worth a synchronous disk write. */
export function save() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    saveNow();
  }, 400);
  // Nothing here should hold the process open at shutdown.
  pending.unref?.();
}

/** Write now if a save is waiting. Called on the way out, where the timer
    above would never fire: a key pasted a moment before a restart, or the
    last turn's spend, was otherwise lost with the process. */
export function flushState() {
  if (!pending) return;
  clearTimeout(pending);
  pending = null;
  saveNow();
}

function saveNow() {
  try {
    /* Written aside and renamed into place: a process that dies mid-write
       must leave the old file, not half of one, which read() would take for
       nonsense and replace with defaults -- every saved key gone. */
    writeAtomic(STATE_FILE, JSON.stringify({ ...state, carried }, null, 2));
  } catch (err) {
    console.warn(`[state] could not save settings: ${errorMessage(err)}`);
  }
}

/** Whether this is a zone the runtime knows. Node quietly reads an unknown
    name as UTC, so it has to be asked, not tried. */
export function validTimezone(tz: unknown): boolean {
  const name = typeof tz === "string" ? tz.trim() : "";
  if (!name) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** What the machine was on before anybody chose: the environment's TZ, or
    what the runtime resolved at start. Kept so choosing "the machine's" again
    can put it back. */
const MACHINE_TIMEZONE = process.env.TZ?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function machineTimezone(): string {
  return MACHINE_TIMEZONE;
}

/**
 * Make the person's zone the clock the process reads. Node re-reads TZ on
 * assignment, so every local-time call from here on -- a cron field, a quiet
 * hour, a log line -- is on their clock. Empty puts the machine's back.
 */
export function applyTimezone(tz: string): void {
  process.env.TZ = validTimezone(tz) ? tz.trim() : MACHINE_TIMEZONE;
}

export function stateFilePath(): string {
  return STATE_FILE;
}

/** The directory the settings file lives in, which Umbrel keeps across an
    update -- the place for anything else that must outlive the image. */
export function stateDir(): string {
  return STATE_DIR;
}

// ------------------------------------------------------------------ keys --

/** The key to use for a provider: the one saved in the app, else the first of
    its environment variables that is set. */
export function keyFor(providerId: string): string {
  const saved = (state.keys[providerId] || "").trim();
  if (saved) return saved;
  const spec = providerSpec(providerId);
  for (const name of spec?.envKeys ?? []) {
    const value = (process.env[name] || "").trim();
    if (value) return value;
  }
  return "";
}

/** Where a provider's key came from, for the badge in settings. Being told
    "connected" while the app is using a key you thought you replaced is the
    confusion this exists to prevent. */
export function keySource(providerId: string): "app" | "env" | null {
  if ((state.keys[providerId] || "").trim()) return "app";
  const spec = providerSpec(providerId);
  for (const name of spec?.envKeys ?? []) {
    if ((process.env[name] || "").trim()) return "env";
  }
  return null;
}

/** Enough of a key to recognise it, never enough to use it. */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "•".repeat(trimmed.length);
  return `${trimmed.slice(0, 3)}…${trimmed.slice(-4)}`;
}

/** Save, replace, or (on an empty string) remove a stored key. */
export function setKey(name: string, value: string) {
  const trimmed = value.trim();
  if (trimmed) state.keys[name] = trimmed;
  else delete state.keys[name];
  save();
}

// ---------------------------------------------------------------- secrets --

/** Retrieve a secret: checks workspace stored secrets first, then process.env. */
export function secretFor(name: string): string {
  const saved = (state.secrets?.[name] || "").trim();
  if (saved) return saved;
  const envVal = (process.env[name] || "").trim();
  if (envVal) return envVal;
  return "";
}

/** Save or update a workspace secret. */
export function setSecret(name: string, value: string) {
  if (!state.secrets) state.secrets = {};
  const trimmed = value.trim();
  if (trimmed) state.secrets[name] = trimmed;
  else delete state.secrets[name];
  save();
}

/** Remove a workspace secret. */
export function deleteSecret(name: string) {
  if (state.secrets) {
    delete state.secrets[name];
    save();
  }
}

/** Get raw secret value if stored in workspace. */
export function getSecret(name: string): string | null {
  if (state.secrets?.[name]) return state.secrets[name];
  if (process.env[name]) return process.env[name]!;
  return null;
}

/** Return all available secrets (from environment and workspace store). */
export function allSecrets(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const k of [
    "GITHUB_TOKEN",
    "GH_TOKEN",
    "BRAVE_SEARCH_API_KEY",
    "TAVILY_API_KEY",
    "SERPER_API_KEY",
    "GIPHY_API_KEY",
    "TENOR_API_KEY",
    "GEMINI_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
  ]) {
    if (process.env[k]?.trim()) result[k] = process.env[k]!.trim();
  }
  if (state.secrets) {
    for (const [k, v] of Object.entries(state.secrets)) {
      if (v?.trim()) result[k] = v.trim();
    }
  }
  return result;
}

/** Known presets for UI suggestions */
export const SECRET_PRESETS: Record<string, { label: string; description: string; placeholder: string }> = {
  GITHUB_TOKEN: {
    label: "GitHub Token",
    description: "Personal access token for GitHub CLI, API requests, and private repo operations.",
    placeholder: "ghp_...",
  },
  TAVILY_API_KEY: {
    label: "Tavily Search Key",
    description: "Search API key for high-speed web browsing and automated research.",
    placeholder: "tvly-...",
  },
  GIPHY_API_KEY: {
    label: "GIPHY Key",
    description: "Lets the agents add a GIF to a post or comment in Threads, found by a few words. Without a GIPHY or Tenor key they post without GIFs.",
    placeholder: "GIPHY API key",
  },
  TENOR_API_KEY: {
    label: "Tenor Key",
    description: "Like the GIPHY key: GIFs for the agents' posts in Threads. Used when there is no GIPHY key.",
    placeholder: "Tenor API key",
  },
  BRAVE_SEARCH_API_KEY: {
    label: "Brave Search Key",
    description: "Search API key for independent web indexing and SERP queries.",
    placeholder: "BSA...",
  },
  OPENAI_API_KEY: {
    label: "OpenAI API Key",
    description: "API key for OpenAI models, embeddings, and completions.",
    placeholder: "sk-...",
  },
  ANTHROPIC_API_KEY: {
    label: "Anthropic API Key",
    description: "API key for Claude models.",
    placeholder: "sk-ant-...",
  },
  DEEPGRAM_API_KEY: {
    label: "Deepgram API Key",
    description: "Reads replies aloud through Deepgram's hosted Aura voices, the same ones on every device.",
    placeholder: "a Deepgram API key",
  },
  AWS_ACCESS_KEY_ID: {
    label: "AWS Access Key ID",
    description: "Access key ID for AWS CLI and SDK calls.",
    placeholder: "AKIA...",
  },
  AWS_SECRET_ACCESS_KEY: {
    label: "AWS Secret Access Key",
    description: "Secret access key for AWS CLI and SDK calls.",
    placeholder: "wJalrXUtnFEMI/...",
  },
};

/** List configured secrets with masked values for UI display. */
export function listSecrets(): {
  name: string;
  source: "app" | "env";
  masked: string;
  length: number;
  preset?: { label: string; description: string };
}[] {
  const map = new Map<string, {
    name: string;
    source: "app" | "env";
    masked: string;
    length: number;
    preset?: { label: string; description: string };
  }>();

  for (const k of [
    "GITHUB_TOKEN",
    "GH_TOKEN",
    "BRAVE_SEARCH_API_KEY",
    "TAVILY_API_KEY",
    "SERPER_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
  ]) {
    const val = process.env[k]?.trim();
    if (val) {
      map.set(k, {
        name: k,
        source: "env",
        masked: maskKey(val),
        length: val.length,
        preset: SECRET_PRESETS[k] ? { label: SECRET_PRESETS[k].label, description: SECRET_PRESETS[k].description } : undefined,
      });
    }
  }

  if (state.secrets) {
    for (const [k, v] of Object.entries(state.secrets)) {
      const val = v?.trim();
      if (val) {
        map.set(k, {
          name: k,
          source: "app",
          masked: maskKey(val),
          length: val.length,
          preset: SECRET_PRESETS[k] ? { label: SECRET_PRESETS[k].label, description: SECRET_PRESETS[k].description } : undefined,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** Keys read from the environment by other parts of the app (voice)
    that are not a provider's and not in the secret store's own list. */
const OTHER_ENV_KEYS = [
  "DEEPGRAM_API_KEY", "ASSEMBLYAI_API_KEY",
];

/**
 * Every value that must never be shown, with what to show instead.
 *
 * Not only the secret store: a provider key set in the environment used to
 * be scrubbed only for three vendors, so `env` in the terminal printed a
 * DeepSeek, OpenRouter or local-server key straight into the thread, the log
 * on disk and the next prompt. Every provider's variables are here now.
 */
function secretTable(): { value: string; label: string }[] {
  const table = new Map<string, string>();
  const add = (value: string | undefined, label: string) => {
    const v = (value ?? "").trim();
    if (v.length >= 4 && !table.has(v)) table.set(v, label);
  };
  for (const [name, val] of Object.entries(allSecrets())) add(val, `[REDACTED_${name}]`);
  for (const [prov, key] of Object.entries(state.keys ?? {})) add(key, `[REDACTED_${prov.toUpperCase()}_KEY]`);
  for (const spec of PROVIDERS) for (const name of spec.envKeys) add(process.env[name], `[REDACTED_${name}]`);
  for (const name of OTHER_ENV_KEYS) add(process.env[name], `[REDACTED_${name}]`);
  return [...table].map(([value, label]) => ({ value, label }));
}

/** The table as one pattern, rebuilt only when a secret changes: this runs
    on every streamed chunk of every event, and splitting the text once per
    secret per chunk was most of what it cost. */
let redactor: { signature: string; pattern: RegExp | null; labels: Map<string, string> } | null = null;

function currentRedactor() {
  const table = secretTable();
  const signature = table.map((t) => `${t.label}\u0000${t.value}`).join("\u0001");
  if (redactor?.signature === signature) return redactor;
  /* The secret as it is, and as a command that is not trying to hide it would print it: base64 (padded or not, and the URL form), hex and
     backwards. A key piped through `base64` or `rev` used to reach the log and the model whole. Best effort: a person or a model set on
     leaking a key can always find another way, and this is not a defence against one; it stops the accidental forms. */
  const variants = (value: string): string[] => {
    if (value.length < 12) return [value];
    const b64 = Buffer.from(value).toString("base64");
    return [value, b64, b64.replace(/=+$/, ""), b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
      Buffer.from(value).toString("hex"), [...value].reverse().join("")];
  };
  const labels = new Map<string, string>();
  for (const t of table) for (const v of variants(t.value)) if (!labels.has(v)) labels.set(v, t.label);
  // Longest first, so a secret that contains another is blanked whole.
  const values = [...labels.keys()].sort((a, b) => b.length - a.length);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  redactor = {
    signature,
    pattern: values.length ? new RegExp(values.map(escape).join("|"), "g") : null,
    labels,
  };
  return redactor;
}

/**
 * Scrub all sensitive secret and API key values from any text before
 * sending it to the model transcript, event logs, or UI streams.
 */
export function redactSecrets(text: string): string {
  if (!text || typeof text !== "string") return text;
  const { pattern, labels } = currentRedactor();
  if (!pattern) return text;
  return text.replace(pattern, (found) => labels.get(found) ?? "[REDACTED]");
}

// ------------------------------------------------------------- selection --

export function modelFor(providerId: string): string {
  const chosen = (state.models[providerId] || "").trim();
  return chosen || providerSpec(providerId)?.defaultModel || "";
}


/** The model a spoken turn is answered by, when one is named for the
    provider. Empty means talk mode uses the main model. */
/** A provider's key and address, or null when it cannot be reached (no key; a
    local server needs none). */
export function reachFor(providerId: string): { key: string; baseUrl: string } | null {
  if (!providerSpec(providerId)) return null;
  const key = keyFor(providerId);
  if (!key && providerId !== "local" && !providerSpec(providerId)?.cli) return null;
  /* A subscription that is not signed in (or whose sign-in was refused) is not reachable either: an agent's own model or
     a task's model on it would only fail, so it is passed over until the person signs in again. */
  if (providerSpec(providerId)?.cli && !cliSignedIn(providerId === "claude-cli" ? "claude" : "gemini")) return null;
  return { key, baseUrl: baseUrlFor(providerId) };
}


/** The roles as saved, with anything malformed or naming an unknown provider left out; undefined when not an object. */
function cleanAutoRoles(raw: unknown): PersistedState["autoRoles"] | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<PersistedState["autoRoles"]> = {};
  for (const role of AUTO_ROLES) {
    const v = (raw as Record<string, any>)[role];
    if (v && typeof v.provider === "string" && providerSpec(v.provider) && typeof v.model === "string" && v.model.trim()) {
      out[role] = { provider: v.provider, model: v.model.trim() };
    }
  }
  return out;
}

/**
 * A settings file from before Automatic held the roles: talk mode's and the background model were per provider. The ones
 * named for the provider in use (the named one, else the first that has any) become Automatic's, so a choice made there
 * is not lost; the rest were for providers not in use. Read once: the next save writes the new shape only.
 */
function migrateRoles(raw: Record<string, any>): PersistedState["autoRoles"] {
  const fast: Record<string, string> = raw.fastModels && typeof raw.fastModels === "object" ? raw.fastModels : {};
  const bg: Record<string, string> = raw.backgroundModels && typeof raw.backgroundModels === "object" ? raw.backgroundModels : {};
  const bgOn: Record<string, string> = raw.backgroundProviders && typeof raw.backgroundProviders === "object" ? raw.backgroundProviders : {};
  const named = typeof raw.provider === "string" && raw.provider !== "auto" ? raw.provider : "";
  const from = named || Object.keys({ ...fast, ...bg }).find((id) => String(fast[id] || bg[id] || "").trim()) || "";
  const out: NonNullable<PersistedState["autoRoles"]> = {};
  if (!from) return out;
  if (String(fast[from] || "").trim()) out.talk = { provider: from, model: String(fast[from]).trim() };
  if (String(bg[from] || "").trim()) out.background = { provider: String(bgOn[from] || "").trim() || from, model: String(bg[from]).trim() };
  return cleanAutoRoles(out) ?? {};
}

/**
 * The model one role gets while Automatic answers on `provider` with `main`: the person's choice in Settings when it can
 * be reached, else Automatic's own (autoRoleModel), else null for the main model. `chosen` says which it was; `problem`
 * why a choice could not be used (its provider has no key now). Talk mode's voice is the main provider's, so a choice
 * of it on another provider waits until Automatic is on that one.
 */
export function autoRoleTarget(role: AutoRole, provider: string, main: string): { target: Target | null; chosen: boolean; problem: string | null } {
  const own = state.autoRoles?.[role];
  let problem: string | null = null;
  if (own && (role !== "talk" || own.provider === provider)) {
    const reach = reachFor(own.provider);
    if (reach) return { target: { provider: own.provider, model: own.model, ...reach }, chosen: true, problem: null };
    problem = `The ${ROLE_WORDS[role]} model (${own.model}) is on ${providerSpec(own.provider)?.label ?? own.provider}, ${providerSpec(own.provider)?.cli ? "which is not signed in now" : "which has no key now"}, so Automatic chose instead.`;
  }
  const model = autoRoleModel(provider, main, role);
  const reach = model ? reachFor(provider) : null;
  return { target: model && reach ? { provider, model, ...reach } : null, chosen: false, problem };
}

const ROLE_WORDS: Record<AutoRole, string> = { talk: "talk mode", quick: "quick tasks", hard: "hard tasks", background: "background" };

/** Save (or with null, give back to Automatic) one role's model. */
export function setAutoRole(role: AutoRole, choice: { provider: string; model: string } | null): void {
  const next = { ...(state.autoRoles ?? {}) };
  if (choice && providerSpec(choice.provider) && choice.model.trim()) next[role] = { provider: choice.provider, model: choice.model.trim() };
  else delete next[role];
  state.autoRoles = next;
  save();
}

export const isAutoRole = (v: unknown): v is AutoRole => AUTO_ROLES.includes(v as AutoRole);

/**
 * What Settings shows under Automatic: each role's model as it stands now (on the provider Automatic would answer with),
 * whether the person chose it, and the person's choice as saved.
 */
export function autoRolesNow(): Record<AutoRole, { provider: string; model: string; chosen: boolean; saved: { provider: string; model: string } | null }> {
  const now = resolveOnce({ auto: true });
  const out = {} as ReturnType<typeof autoRolesNow>;
  for (const role of AUTO_ROLES) {
    const t = now.provider && !now.problem ? autoRoleTarget(role, now.provider, now.model) : { target: null, chosen: false };
    out[role] = {
      provider: t.target?.provider ?? now.provider ?? "",
      /* Empty: the main model does this part. */
      model: t.target?.model ?? "",
      chosen: t.chosen,
      saved: state.autoRoles?.[role] ?? null,
    };
  }
  return out;
}

/** One model, and one endpoint of it, a routing vendor is held to. */
interface EndpointPin {
  /** The model this pin was made for; the pin applies to it and no other. */
  model: string;
  /** The endpoint's own slug (`deepinfra`), passed back to the vendor. */
  endpoint: string;
}

/**
 * The endpoint to hold `model` to on this provider, or empty for none.
 *
 * Empty is also the answer when a pin exists for a different model: the pin
 * belongs to the model it was made for, so nothing is sent for any other --
 * which is what keeps a pinned OpenRouter account from refusing talk mode's
 * faster model because that model is not served from the endpoint chosen.
 */
export function endpointPinFor(providerId: string, model: string): string {
  const pin = state.endpointPins?.[providerId];
  if (!pin || !pin.endpoint) return "";
  return (pin.model || "") === (model || "") ? pin.endpoint.trim() : "";
}

/** The pin saved for a provider, whatever model it was made for, so Settings
    can show it and say which model it is holding. Null when there is none. */
export function endpointPinSaved(providerId: string): EndpointPin | null {
  const pin = state.endpointPins?.[providerId];
  return pin && pin.endpoint ? { ...pin } : null;
}

/**
 * Set, change or clear a provider's endpoint pin.
 *
 * `model` is the model chosen at the moment the endpoint was: the pair is the
 * pin. An empty endpoint clears the whole thing rather than storing a blank,
 * so "no pin" has exactly one shape on disk.
 */
export function setEndpointPin(providerId: string, endpoint: string, model: string): void {
  const slug = endpoint.trim();
  if (!slug) delete state.endpointPins[providerId];
  else state.endpointPins[providerId] = { model: (model || "").trim(), endpoint: slug };
  save();
}

export function baseUrlFor(providerId: string): string {
  const override = (state.baseUrls[providerId] || "").trim();
  if (override) return override;
  // The README has long offered AUTORA_LLM_BASE_URL for a local server; it
  // is the fallback for that provider, below an address saved in Settings.
  const fromEnv = providerId === "local" ? (process.env.AUTORA_LLM_BASE_URL || "").trim() : "";
  return fromEnv || providerSpec(providerId)?.baseUrl || "";
}

export interface Resolved {
  provider: string;
  model: string;
  /** Talk mode's own model: the fast one, when the vendor has one named.
      Empty when live voice should answer with `model` like everything else. */
  fastModel: string;
  /** The background model when one is named and reachable; null means the old rule. */
  background: Target | null;
  /** A role that is named and cannot be used, said in a sentence. */
  roleProblems: string[];
  key: string;
  baseUrl: string;
  /** Why nothing is usable, when nothing is. */
  problem: string | null;
  /** Automatic held the chat back from a model that costs much more (server.ts priceHold); `problem` says so. */
  held?: true;
  /** The next model costs much more than the one that answered before it, and Automatic moved anyway: what it costs,
      in a sentence, said in the thread so the person is not surprised by the bill. */
  dearer?: string;
  /** The models for quick and hard tasks (server/roles.ts taskModelChoice), each null for the main model: Automatic's, or
      a named provider's own tiers. Absent for a chat's own model (/model): that one model does everything. */
  tasks?: { quick: Target | null; hard: Target | null };
  /** The provider named in Settings (or by /model) that is set aside now (out of credit, not answering): this one answers
      in its place until it is back (resolveProvider). */
  standIn?: string;
  /** Why this provider answers, in a sentence the agent can repeat when asked (server.ts modelBriefing). */
  why?: string;
}

/**
 * Which provider the next turn will actually call.
 *
 * "Automatic" decides among the providers that are actually connected, it
 * does not walk a fixed list (server/router.ts rankProviders): a signed-in
 * subscription first, since its calls are already paid for; a provider that
 * just hit a rate limit or its quota, or was refused, goes last for a while;
 * among the rest, the one a call has been cheapest on here (this
 * install's own usage ledger), with the list price of the model it would
 * call standing in for a provider not used yet, and more calls breaking a
 * tie. It never chooses a router (AUTO_ROUTERS) -- a router is already a
 * model chosen by someone else, and choosing one automatically would be
 * routing on top of routing. A local server counts as configured without a
 * key, since that is the whole point of running your own, but it is the
 * fallback rather than a racer: it costs nothing you can predict, and a
 * forgotten Ollama should not quietly outrank a key you just pasted. A
 * named provider is used
 * even when its key is missing, and says so, because silently answering
 * from a different vendor than the one selected is how a bill arrives from
 * somewhere unexpected.
 */
/** Whether a provider can answer now: a key, a named local model, or a signed-in subscription. */
export function usableProvider(id: string): boolean {
  return Boolean(keyFor(id)) || (id === "local" && Boolean(modelFor(id))) ||
    (Boolean(providerSpec(id)?.cli) && cliSignedIn(id === "claude-cli" ? "claude" : "gemini"));
}
const usable = usableProvider;

/** Whether Automatic chooses the provider (none is named in Settings). */
export function isAutomatic(): boolean {
  return (state.provider || "auto") === "auto";
}

/**
 * `pin`: this chat's own model, chosen with /model: used as if named in Settings. `prefer`: the provider that answered
 * the chat so far. Automatic keeps it while it is usable and not set aside, since moving a conversation to another
 * vendor re-reads all of it without a cache and changes the voice of the replies halfway (server/router.ts).
 */
export function resolveProvider(opts: { prefer?: string; pin?: { provider: string; model: string } | null } = {}): Resolved {
  const first = resolveOnce(opts);
  const pin = opts.pin && providerSpec(opts.pin.provider) ? opts.pin : null;
  /* Automatic already puts a provider that is set aside last. */
  if (!pin && (state.provider || "auto") === "auto") return first;
  return standInFor(first);
}

/**
 * A named provider (Settings, or a chat's /model) that is set aside -- out of quota or credit, its key or sign-in refused,
 * its model gone, or not answering (server/router.ts coolDown) -- does not hold every chat on it failing: Automatic's next
 * choice answers in its place until it is back, the same way Automatic moves on. The price guard still holds: a stand-in that
 * costs severely more is not taken alone; the chat says so and waits, and /model chooses it anyway.
 */
function standInFor(named: Resolved): Resolved {
  const why = named.provider && !named.problem ? coolingFor(named.provider) : null;
  if (!why) return named;
  const alt = resolveOnce({ auto: true, exclude: [named.provider] });
  if (!alt.provider || alt.problem || coolingFor(alt.provider)) return named;
  const label = (r: Resolved) => {
    const spec = providerSpec(r.provider);
    const model = spec?.models.find((m) => m.id === r.model)?.label ?? r.model;
    return `${model || "its default model"} on ${spec?.label ?? r.provider}`;
  };
  const cost = switchCost(
    { label: label(named), price: perTokenPrice(named.provider, named.model) },
    { label: label(alt), price: perTokenPrice(alt.provider, alt.model) },
    0,
  );
  /* It still stands in when the next model costs much more: the message goes, and the cost is said. Holding it back
     left the person with a message that went nowhere until they typed /model (Brian, 2026-12-28). */
  const dearer = cost.severe ? ` It costs much more: ${cost.text}` : "";
  return {
    ...alt, standIn: named.provider,
    why: `${providerSpec(named.provider)?.label ?? named.provider} ${coolWordsFor(named.provider, why, Boolean(providerSpec(named.provider)?.cli))}, so this answers in its place until it is back.${dearer}`,
    ...(cost.severe ? { dearer: `${providerSpec(named.provider)?.label ?? named.provider} ${coolWordsFor(named.provider, why, Boolean(providerSpec(named.provider)?.cli))}, so this chat moved on to ${providerSpec(alt.provider)?.label ?? alt.provider} by itself rather than holding the message. It costs much more: ${cost.text} Type /model to pick another, or wait until ${providerSpec(named.provider)?.label ?? named.provider} is back.` } : {}),
  };
}

function resolveOnce(opts: { prefer?: string; pin?: { provider: string; model: string } | null; auto?: boolean; exclude?: string[] }): Resolved {
  const pin = !opts.auto && opts.pin && providerSpec(opts.pin.provider) ? opts.pin : null;
  const wanted = opts.auto ? "auto" : pin ? pin.provider : state.provider || "auto";

  // A local server needs no key, but on Automatic it only counts once a model
  // has been named for it: otherwise a fresh install "chose" Local server and
  // reported "No model chosen for Local server" -- a provider nobody picked.
  /* A subscription counts once its CLI is here and signed in: Automatic picking one nobody set up answered every turn with
     "not signed in" in place of the plain "nothing connected". Named outright, it is used as asked and says what is missing. */
  let chosen = wanted;
  let autoWhy = "";
  if (wanted === "auto") {
    /* Score, then pick: what a call has actually cost here on each connected
       provider, or what its list price says a first call would cost. Cheap
       and proven beats cheap and guessed only when the prices tie. */
    /* AUTORA_AUTO_SUBSCRIPTIONS=0: Automatic never chooses a subscription (one named in Settings is still used). For a
       person who keeps their plan for their own use, and for tests on a host signed in to one. */
    const autoSubscriptions = (process.env.AUTORA_AUTO_SUBSCRIPTIONS || "").trim() !== "0";
    const scored = rankProviders(PROVIDERS
      .filter((p) => !AUTO_ROUTERS.includes(p.id) && !opts.exclude?.includes(p.id) && usable(p.id) && (autoSubscriptions || !p.cli))
      .map((p) => {
        const rows = state.usage.filter((e) => e.provider === p.id && e.priced);
        const spent = rows.reduce((sum, e) => sum + e.cost, 0);
        /* A local server costs nothing you can predict, so it would win every
           price race -- and a forgotten Ollama on :8000 would quietly take
           every turn. It is the answer when nothing priced is connected, not
           a racer (the old order kept it last for the same reason). */
        /* An unpriced model is not a cheap one: nobody has quoted it, so it
           cannot win a price race against a vendor that has. It stays
           choosable when it is the only thing connected. */
        const avg =
          p.id === "local"
            ? Infinity
            : rows.length > 0
              ? spent / rows.length
              : (autoPriceOf(p.id, state.models[p.id]) ?? Infinity);
        const standing = modelScore(p.id, modelFor(p.id));
        return { id: p.id, avg, calls: rows.length, subscription: Boolean(p.cli), local: p.id === "local", score: standing.score, confident: standing.confident };
      }));
    const top = scored[0];
    /* Whether a provider is set aside for this chat: its chosen model's own limit, or the provider as a whole. */
    const aside = (c: { id: string } | undefined, now = Date.now()) => (c ? coolingFor(c.id, now) : null);
    const earlier = opts.prefer ? scored.find((c) => c.id === opts.prefer && !aside(c)) : undefined;
    /* The chat's earlier provider is kept, so a conversation is not re-read without its cache on every turn -- unless a
       signed-in subscription can answer and the earlier one is a billed vendor: a chat that fell to DeepSeek while the
       subscription was set aside goes back to it once it is. One uncached re-read on a plan already paid for costs nothing per token. */
    const backToPlan = Boolean(earlier && top && top.subscription && !earlier.subscription && !aside(top));
    const kept = backToPlan ? undefined : earlier;
    chosen = kept?.id ?? top?.id ?? "";
    const label = (id: string) => providerSpec(id)?.label ?? id;
    autoWhy = kept && kept.id !== top?.id
      ? `Automatic kept ${label(kept.id)}, which has answered this chat so far: moving a conversation re-reads all of it without the cache.`
      : backToPlan
        ? `Automatic moved this chat back to ${label(chosen)}: a signed-in subscription comes first, and it can answer again.`
        : top?.subscription
          ? `Automatic puts a signed-in subscription first, since its calls are already paid for; ${label(chosen)} is one.`
          : top && aside(top)
            ? `Every connected provider is set aside for now; ${label(chosen)} is the least bad.`
            : top?.local
              ? "The local server is the only connected provider."
              : `${scored.some((c) => c.subscription)
                ? `${scored.filter((c) => c.subscription).map((c) => label(c.id)).join(" and ")} ${coolWordsFor(scored.find((c) => c.subscription)!.id, aside(scored.find((c) => c.subscription)) ?? "silent", true)} for now`
                : autoSubscriptions ? "No subscription is signed in on this host" : "Automatic is told not to use subscriptions here (AUTORA_AUTO_SUBSCRIPTIONS=0)"}, so it chose ${label(chosen)}, the cheapest connected provider per call.`;
    if (!chosen) {
      /* Automatic never picks a router (see AUTO_ROUTERS), so a person whose only
         keys are router keys is told so plainly rather than being routed twice
         without knowing, or left with an error that says nothing is connected
         when two things are. */
      const routers = AUTO_ROUTERS.filter(usable);
      const problem = routers.length > 0
        ? `Automatic does not choose a router (routing on top of routing). ${routers
            .map((id) => providerSpec(id)?.label ?? id)
            .join(" and ")} is connected — pick a model on it in Settings, or add a key for a direct vendor.`
        : "No provider is connected yet. Add an API key for one, or sign in to a subscription.";
      return {
        provider: "",
        model: "",
        fastModel: "",
        background: null,
        roleProblems: [],
        key: "",
        baseUrl: "",
        problem,
      };
    }
  }

  const spec = providerSpec(chosen);
  if (!spec) {
    return {
      provider: chosen,
      model: "",
      fastModel: "",
      background: null,
      roleProblems: [],
      key: "",
      baseUrl: "",
      problem: `Unknown provider "${chosen}".`,
    };
  }

  const key = keyFor(chosen);
  const model = pin?.model || modelFor(chosen);
  let problem: string | null = null;
  if (!key && chosen !== "local" && !spec.cli) problem = `${spec.label} has no API key set.`;
  /* Named outright and not signed in: said here, so the chat offers the sign-in instead of every turn failing with "401". */
  else if (spec.cli && !cliSignedIn(chosen === "claude-cli" ? "claude" : "gemini")) {
    problem = `${spec.label} is not signed in on this host yet. Sign in to it in Settings, under Which provider answers.`;
  }
  // A CLI picks its own model when none is named, so only a keyed vendor needs one chosen.
  else if (!model && !spec.cli) problem = `No model chosen for ${spec.label}.`;
  /* The roles are Automatic's (Settings' "Models Automatic uses"). A provider the person named still picks among its own
     models by what each message asks: its quick model for a small ask, its hard model for hard work, the model chosen for it in Settings
     for the rest -- never another provider's, which would be choosing for them. A chat's own model (/model) is one model,
     as chosen. */
  const auto = wanted === "auto";
  const role = (r: AutoRole) => (auto && !problem ? autoRoleTarget(r, chosen, model) : { target: null, chosen: false, problem: null });
  const [talk, quick, hard, background] = (["talk", "quick", "hard", "background"] as const).map(role);
  const ownTier = (r: "quick" | "hard"): Target | null => {
    const id = autoRoleModel(chosen, model, r);
    const reach = id ? reachFor(chosen) : null;
    return id && reach ? { provider: chosen, model: id, ...reach } : null;
  };
  const tasks = auto ? { quick: quick.target, hard: hard.target }
    : !pin && !problem ? { quick: ownTier("quick"), hard: ownTier("hard") } : null;

  return {
    provider: chosen,
    model,
    fastModel: talk.target?.model ?? "",
    background: background.target,
    ...(tasks ? { tasks } : {}),
    roleProblems: [...new Set([talk, quick, hard, background].map((r) => r.problem).filter((p): p is string => Boolean(p)))],
    key,
    baseUrl: baseUrlFor(chosen),
    problem,
    why: auto ? autoWhy : pin ? "This chat's own model, chosen with /model." : `${spec.label} is the provider named in Settings.`,
  };
}

// ------------------------------------------------------------------ spend --

/** Who else wants to know what a call cost, as it is written down (see ./taskledger). */
const usageListeners: ((entry: UsageEntry) => void)[] = [];
export function onUsage(listener: (entry: UsageEntry) => void) {
  usageListeners.push(listener);
}

/** What each chat has spent, added up once and kept until the next call is paid for: the chat list asks every ten seconds. */
let spendKept: Map<string, { cost: number; tokens: number }> | null = null;
export function spendByChat(): ReadonlyMap<string, { cost: number; tokens: number }> {
  if (spendKept) return spendKept;
  const spend = new Map<string, { cost: number; tokens: number }>();
  for (const u of state.usage) {
    const row = spend.get(u.session);
    spend.set(u.session, { cost: (row?.cost ?? 0) + u.cost, tokens: (row?.tokens ?? 0) + u.input + u.output });
  }
  return (spendKept = spend);
}

export function recordUsage(entry: UsageEntry) {
  /* Told with the chat's own id, before the rename below: the listener decides
     for itself what an incognito chat may leave. */
  for (const listener of usageListeners) {
    try { listener(entry); } catch (err) { console.warn(`[usage] listener: ${errorMessage(err)}`); }
  }
  /* An incognito chat is filed under a word that names no chat. The ledger is
     written for every call the app pays for, so leaving the id in it would be
     the one trace such a chat left on disk -- and leaving the call out
     altogether would make the spend wrong. Nothing else about the chat is in
     the row: no text, no title, only what was spent. */
  state.usage.push(isEphemeral(entry.session) ? { ...entry, session: "incognito" } : entry);
  spendKept = null;
  while (state.usage.length > MAX_USAGE) {
    const dropped = state.usage.shift()!;
    carried.cost += dropped.cost;
    carried.input += dropped.input;
    carried.output += dropped.output;
    carried.turns += 1;
    /* Dated as well, so the month and today figures can still count it. */
    const day = carriedDayKey(dropped.ts);
    const row = carried.days[day] ?? { cost: 0, input: 0, output: 0, turns: 0 };
    row.cost += dropped.cost;
    row.input += dropped.input;
    row.output += dropped.output;
    row.turns += 1;
    carried.days[day] = row;
    const keys = Object.keys(carried.days).sort();
    while (keys.length > CARRIED_DAYS_KEPT) {
      const oldest = keys.shift()!;
      delete carried.days[oldest];
    }
  }
  save();
}

/** Count what one tool's output cost in prompt tokens, as the model reads it. */
export function recordToolFeed(tool: string, tokens: number, month: string) {
  if (state.toolFeed.month !== month) state.toolFeed = { month, tools: {} };
  const row = state.toolFeed.tools[tool] ?? { calls: 0, tokens: 0 };
  row.calls += 1;
  row.tokens += tokens;
  state.toolFeed.tools[tool] = row;
  save();
}

export function carriedTotals() {
  return { cost: carried.cost, input: carried.input, output: carried.output, turns: carried.turns };
}

/** The dated part of it, which the month, today and the chart can use. */
export function carriedDays(): Record<string, CarriedDay> {
  return carried.days;
}

export function clearUsage() {
  state.usage = [];
  spendKept = null;
  carried = { cost: 0, input: 0, output: 0, turns: 0, days: {} };
  saveNow();
}
