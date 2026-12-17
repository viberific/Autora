/**
 * Flows: automations built from blocks that read as plain English.
 *
 * A flow is a "when" and a list of steps. Each step is one block, and each block is a sentence with blanks in it:
 * "Get the text of [https://…] and call it [page text]", "If [page text] [has changed]", "Notify me: [the page
 * changed]". What a block produces gets a name, and any later blank can use it by writing the name in braces:
 * {page text}. That is the whole language: no code, no syntax beyond the braces.
 *
 * Everything here is deterministic -- it runs the same way every time and costs nothing -- except the two blocks in
 * the AI group, which say so on their face. The point of the page is to move work that does not need a model off the
 * model (docs/AUTOMATIONS.md).
 *
 * Shared by the page (the editor draws these) and the server (server/flows.ts runs them, and the agent's tool and the
 * draft-from-a-sentence model read the catalogue from here), so a block cannot mean one thing on screen and another
 * when it runs. No DOM and no Node here.
 */

export type BlockKind =
  | "get_page" | "get_data" | "read_file" | "run_command"
  | "between" | "find" | "pick" | "replace" | "set" | "math" | "count" | "append" | "change_case"
  | "if" | "for_each" | "repeat" | "wait" | "stop"
  | "remember" | "forget"
  | "notify" | "write_file" | "send_request" | "run_flow" | "log"
  | "ask_ai" | "ask_agent";

export type Category = "get" | "change" | "decide" | "keep" | "do" | "ai";

export interface FlowStep {
  id: string;
  kind: BlockKind;
  /** The blanks, by name. Text may hold {values}. */
  args: Record<string, string>;
  /** "if": what happens when it holds. "for_each" and "repeat": what happens each time. */
  then?: FlowStep[];
  /** "if": what happens otherwise. */
  else?: FlowStep[];
  /** Switched off: kept where it is, skipped when the flow runs. */
  off?: boolean;
}

export type FlowWhen =
  | { kind: "manual" }
  | { kind: "schedule"; cron: string }
  | { kind: "webhook" };

/** One line of what a run did: a block, how it went, and what it made. */
export interface TraceLine {
  step: string;
  ok: boolean;
  text: string;
  /** The start of the value it produced, if any. */
  value?: string;
  ms: number;
}

export interface FlowRun {
  id: string;
  at: number;
  finished: number | null;
  reason: "schedule" | "manual" | "webhook" | "test" | "flow" | "agent";
  ok: boolean;
  error: string | null;
  /** What the run said it did, block by block. */
  trace: TraceLine[];
  /** What its AI blocks cost, in US dollars. 0 for a flow with none. */
  spent: number;
  /** The chat an "ask the agent" block opened, if it had one. */
  session?: string | null;
}

/** A flow as the page and the agent see it. */
export interface FlowView {
  id: string;
  name: string;
  enabled: boolean;
  when: FlowWhen;
  steps: FlowStep[];
  created: number;
  updated: number;
  by: "person" | "agent";
  last_run: number | null;
  next_run: number | null;
  cron_error: string | null;
  running: boolean;
  runs: FlowRun[];
  /** What it keeps between runs, by name (values starting with "seen:" are its own). */
  memory: Record<string, string>;
  /** For a flow that starts from a web address: where to send the request, and enough of the secret to recognise. */
  hook?: { url: string; token_hint: string } | null;
}

// ------------------------------------------------------------------ blanks --

export type BlankKind =
  /** Words, which may hold {values}. */
  | "text"
  /** Several lines of words. */
  | "long"
  /** A shell command or a pattern: words, shown in the code face. */
  | "code"
  /** One of a few fixed words. */
  | "choice"
  /** What a block calls the value it makes: a plain name, no braces. */
  | "name"
  /** A value from earlier, usually one of the names above it: {page text}. */
  | "value"
  | "number"
  /** Another automation, by id. */
  | "flow";

export interface Blank {
  key: string;
  kind: BlankKind;
  placeholder?: string;
  choices?: { value: string; label: string }[];
  /** What a new block starts with. */
  initial?: string;
  /** May be left empty. */
  optional?: boolean;
  /** Shown only when another blank has one of these values. */
  when?: { key: string; is: string[] };
}

export type Part = string | Blank;

export interface BlockDef {
  kind: BlockKind;
  category: Category;
  /** What it is called in the list of blocks. */
  title: string;
  /** The sentence, words and blanks in order. */
  parts: Part[];
  /** The blank holding the name of what it makes. */
  saves?: string;
  /** Lanes of blocks inside it. */
  lanes?: ("then" | "else")[];
  /** Wakes a model: costs money each run, and the result can differ. */
  ai?: boolean;
  /** One line on what it does, for the list. */
  hint: string;
  /** More words that should find it in the list's search. */
  words?: string;
}

const t = (key: string, placeholder?: string, initial?: string, optional?: boolean): Blank =>
  ({ key, kind: "text", placeholder, initial, optional });
const v = (key: string, initial = "", placeholder = "a value"): Blank => ({ key, kind: "value", initial, placeholder });
const n = (key: string, initial: string): Blank => ({ key, kind: "name", initial });

const CONDITIONS: { value: string; label: string; unary?: boolean }[] = [
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "is", label: "is" },
  { value: "is_not", label: "is not" },
  { value: "more", label: "is more than" },
  { value: "less", label: "is less than" },
  { value: "starts", label: "starts with" },
  { value: "ends", label: "ends with" },
  { value: "matches", label: "matches the pattern" },
  { value: "changed", label: "has changed since last time", unary: true },
  { value: "same", label: "is the same as last time", unary: true },
  { value: "empty", label: "is empty", unary: true },
  { value: "not_empty", label: "is not empty", unary: true },
];
const BINARY = CONDITIONS.filter((c) => !c.unary).map((c) => c.value);

export const BLOCKS: BlockDef[] = [
  // ---- get: bring something in
  {
    kind: "get_page", category: "get", title: "Get a web page", saves: "save",
    hint: "The words on a web page, without the code around them.", words: "website url fetch scrape download site text",
    parts: ["Get the text of", t("url", "https://example.com/page"), "and call it", n("save", "page text")],
  },
  {
    kind: "get_data", category: "get", title: "Get data from an address", saves: "save",
    hint: "What an address answers, as it is: JSON from an API, a feed, a file.", words: "api json fetch http download rss",
    parts: ["Get the data at", t("url", "https://api.example.com/items"), "and call it", n("save", "data")],
  },
  {
    kind: "read_file", category: "get", title: "Read a file", saves: "save",
    hint: "A file's words, or the list of what is in a folder.", words: "open folder directory disk",
    parts: ["Read", t("path", "/data/notes.txt"), "and call it", n("save", "file text")],
  },
  {
    kind: "run_command", category: "get", title: "Run a command", saves: "save",
    hint: "A shell command on this machine, and what it prints.", words: "shell terminal script bash program",
    parts: ["Run", { key: "command", kind: "code", placeholder: "df -h /" }, "and call what it prints", n("save", "output")],
  },
  // ---- change: work on what you have
  {
    kind: "between", category: "change", title: "Take the text between", saves: "save",
    hint: "Cut out the part between two pieces of text you know will be there.", words: "extract cut slice section part",
    parts: ["Take the text between", t("start", "Price:"), "and", t("end", "USD", "", true), "in", v("source", "{page text}"),
      "and call it", n("save", "snippet")],
  },
  {
    kind: "find", category: "change", title: "Find in text", saves: "save",
    hint: "Pull a number, the lines that mention something, or what a pattern matches.", words: "search extract number price regex line match grep",
    parts: [
      "Find",
      {
        key: "what", kind: "choice", initial: "number", choices: [
          { value: "number", label: "the first number" },
          { value: "numbers", label: "every number" },
          { value: "line", label: "the first line with" },
          { value: "lines", label: "every line with" },
          { value: "pattern", label: "what matches the pattern" },
        ],
      },
      { key: "text", kind: "text", placeholder: "in stock", when: { key: "what", is: ["line", "lines"] } },
      { key: "pattern", kind: "code", placeholder: "v(\\d+\\.\\d+)", when: { key: "what", is: ["pattern"] } },
      "in", v("source", "{page text}"), "and call it", n("save", "found"),
    ],
  },
  {
    kind: "pick", category: "change", title: "Pick a field from data", saves: "save",
    hint: "One field of JSON data, by its path: items.0.price.", words: "json field property key path value",
    parts: ["Pick", t("path", "items.0.price"), "from", v("source", "{data}"), "and call it", n("save", "picked")],
  },
  {
    kind: "replace", category: "change", title: "Replace text", saves: "save",
    hint: "Swap every copy of some text for something else.", words: "swap substitute remove clean",
    parts: ["Replace", t("find", "old"), "with", t("with", "new", "", true), "in", v("source"), "and call it", n("save", "text")],
  },
  {
    kind: "change_case", category: "change", title: "Tidy text", saves: "save",
    hint: "Trim spaces, change capitals, or keep only the first lines.", words: "trim uppercase lowercase capitals first lines shorten",
    parts: [
      {
        key: "how", kind: "choice", initial: "trim", choices: [
          { value: "trim", label: "Trim the spaces from" },
          { value: "upper", label: "Make capitals of" },
          { value: "lower", label: "Make small letters of" },
          { value: "first", label: "Keep the first lines of" },
          { value: "last", label: "Keep the last lines of" },
        ],
      },
      v("source"),
      { key: "lines", kind: "number", initial: "5", when: { key: "how", is: ["first", "last"] } },
      "and call it", n("save", "tidy"),
    ],
  },
  {
    kind: "set", category: "change", title: "Set a value", saves: "save",
    hint: "Give something a name to use later: a sentence with values in it, a number, an address.", words: "variable let make name assign",
    parts: ["Set", n("save", "note"), "to", { key: "text", kind: "long", placeholder: "{page text} at {time}" }],
  },
  {
    kind: "math", category: "change", title: "Work out a sum", saves: "save",
    hint: "Arithmetic on numbers and values: + - * / and round(), min(), max().", words: "math calculate add subtract multiply divide percent total number",
    parts: ["Work out", { key: "sum", kind: "code", placeholder: "{price} * 1.2" }, "and call it", n("save", "result")],
  },
  {
    kind: "count", category: "change", title: "Count", saves: "save",
    hint: "How many lines, words, characters or items there are.", words: "length how many total size number",
    parts: [
      "Count the",
      {
        key: "unit", kind: "choice", initial: "lines", choices: [
          { value: "lines", label: "lines" }, { value: "words", label: "words" },
          { value: "characters", label: "characters" }, { value: "items", label: "items" },
        ],
      },
      "in", v("source"), "and call it", n("save", "count"),
    ],
  },
  {
    kind: "append", category: "change", title: "Add to a list", saves: "name",
    hint: "Add a line to the end of a value: collect things as a loop goes round.", words: "append collect join list gather",
    parts: ["Add", t("text", "{item}"), "to the end of", n("name", "list")],
  },
  // ---- decide: which way to go
  {
    kind: "if", category: "decide", title: "If … otherwise", lanes: ["then", "else"],
    hint: "Go one way when something holds and another when it does not.", words: "condition when check compare branch decide",
    parts: [
      "If", v("left", "{page text}"),
      { key: "op", kind: "choice", initial: "changed", choices: CONDITIONS.map(({ value, label }) => ({ value, label })) },
      { key: "right", kind: "text", placeholder: "a value", when: { key: "op", is: BINARY } },
    ],
  },
  {
    kind: "for_each", category: "decide", title: "For each", saves: "save", lanes: ["then"],
    hint: "Do the blocks inside once for every line, word or item.", words: "loop each every iterate repeat list",
    parts: [
      "For each",
      {
        key: "unit", kind: "choice", initial: "line", choices: [
          { value: "line", label: "line" }, { value: "word", label: "word" }, { value: "item", label: "item" },
        ],
      },
      "in", v("source"), "call it", n("save", "item"),
    ],
  },
  {
    kind: "repeat", category: "decide", title: "Repeat", lanes: ["then"],
    hint: "Do the blocks inside a number of times. {round} says which time it is.", words: "loop times again",
    parts: ["Repeat", { key: "times", kind: "number", initial: "3" }, "times"],
  },
  {
    kind: "wait", category: "decide", title: "Wait",
    hint: "Pause before the next block, up to ten minutes.", words: "pause sleep delay later",
    parts: [
      "Wait", { key: "amount", kind: "number", initial: "30" },
      { key: "unit", kind: "choice", initial: "seconds", choices: [{ value: "seconds", label: "seconds" }, { value: "minutes", label: "minutes" }] },
    ],
  },
  {
    kind: "stop", category: "decide", title: "Stop here",
    hint: "End the run here, as done or as failed.", words: "end exit quit halt finish fail",
    parts: [
      "Stop here and call it",
      { key: "how", kind: "choice", initial: "done", choices: [{ value: "done", label: "done" }, { value: "failed", label: "failed" }] },
      { key: "message", kind: "text", placeholder: "why (optional)", optional: true },
    ],
  },
  // ---- keep: between runs
  {
    kind: "remember", category: "keep", title: "Remember for next time", saves: "name",
    hint: "Keep a value after the run ends. Next run, {its name} starts with it.", words: "save store persist keep memory last",
    parts: ["Remember", v("text"), "as", n("name", "last value")],
  },
  {
    kind: "forget", category: "keep", title: "Forget",
    hint: "Let go of something remembered.", words: "clear delete reset remove memory",
    parts: ["Forget", n("name", "last value")],
  },
  // ---- do: act on the world
  {
    kind: "notify", category: "do", title: "Notify me",
    hint: "A notice in the app's corner, and on your phone if it is set up.", words: "alert message tell push phone send ping",
    parts: ["Notify me:", { key: "message", kind: "long", placeholder: "{automation}: the page changed" }],
  },
  {
    kind: "write_file", category: "do", title: "Write to a file",
    hint: "Add a line to a file, or replace what is in it.", words: "save log append csv record store disk",
    parts: [
      {
        key: "how", kind: "choice", initial: "append", choices: [
          { value: "append", label: "Add to the end of" }, { value: "replace", label: "Replace what is in" },
        ],
      },
      t("path", "/data/prices.csv"), "with", { key: "text", kind: "long", placeholder: "{today},{price}" },
    ],
  },
  {
    kind: "send_request", category: "do", title: "Send a request", saves: "save",
    hint: "Call a web address: a webhook, an API, a chat bot. {its name status} holds the answer's code.", words: "webhook post http api slack discord call",
    parts: [
      "Send a",
      {
        key: "method", kind: "choice", initial: "POST", choices: ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({ value: m, label: m })),
      },
      "request to", t("url", "https://hooks.example.com/…"),
      { key: "body", kind: "long", placeholder: "{\"text\": \"{message}\"}", optional: true, when: { key: "method", is: ["POST", "PUT", "PATCH"] } },
      "and call the answer", n("save", "response"),
    ],
  },
  {
    kind: "run_flow", category: "do", title: "Run another automation",
    hint: "Start another of your automations from here, and wait for it.", words: "call chain start trigger other",
    parts: ["Run the automation", { key: "flow", kind: "flow" }],
  },
  {
    kind: "log", category: "do", title: "Write in the run's log",
    hint: "A line in this run's history, for you to read later.", words: "note print debug record",
    parts: ["Write in the log:", t("text", "{page text}")],
  },
  // ---- AI: the two that wake a model
  {
    kind: "ask_ai", category: "ai", title: "Ask AI", saves: "save", ai: true,
    hint: "One question to a model, no tools: summarise, classify, translate. Costs a little each run.", words: "model llm summarise summarize classify translate rewrite gpt claude gemini",
    parts: [
      "Ask AI", { key: "question", kind: "long", placeholder: "Summarise this in three lines" },
      "about", { ...v("source", "", "nothing (optional)"), optional: true }, "and call the answer", n("save", "answer"),
    ],
  },
  {
    kind: "ask_agent", category: "ai", title: "Have the agent do it", saves: "save", ai: true,
    hint: "A whole turn by the agent, with its tools, in a chat of its own. For what cannot be written as blocks.", words: "agent chat task turn research llm",
    parts: ["Have the agent", { key: "task", kind: "long", placeholder: "look at {page text} and tell me what is new" },
      "and call its reply", n("save", "agent reply")],
  },
];

const BY_KIND = new Map(BLOCKS.map((b) => [b.kind, b]));
export const blockDef = (kind: string): BlockDef | undefined => BY_KIND.get(kind as BlockKind);

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: "get", label: "Get" },
  { id: "change", label: "Change" },
  { id: "decide", label: "Decide" },
  { id: "keep", label: "Keep" },
  { id: "do", label: "Do" },
  { id: "ai", label: "AI" },
];

/** Whether a blank shows for these values. Every step carries a value for every blank (newStep, cleanSteps). */
export function shows(blank: Blank, args: Record<string, string>): boolean {
  return !blank.when || blank.when.is.includes(args[blank.when.key] ?? "");
}

// ----------------------------------------------------------------- making --

let seq = 0;
export function newStepId(): string {
  seq = (seq + 1) % 1e6;
  return `s${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** A new block of a kind, with its blanks at their starting values. */
export function newStep(kind: BlockKind): FlowStep {
  const def = blockDef(kind);
  const args: Record<string, string> = {};
  for (const p of def?.parts ?? []) if (typeof p !== "string") args[p.key] = p.initial ?? "";
  const step: FlowStep = { id: newStepId(), kind, args };
  if (def?.lanes?.includes("then")) step.then = [];
  if (def?.lanes?.includes("else")) step.else = [];
  return step;
}

// ------------------------------------------------------------------ reading --

const quote = (s: string) => (s.trim() ? `"${s.trim()}"` : "…");

/** One block as a sentence, the way the "Read it" view and the agent see it. */
export function sentence(step: FlowStep, flowName?: (id: string) => string | undefined): string {
  const def = blockDef(step.kind);
  if (!def) return `(an unknown block: ${step.kind})`;
  const words: string[] = [];
  for (const p of def.parts) {
    if (typeof p === "string") { words.push(p); continue; }
    if (!shows(p, step.args)) continue;
    const value = step.args[p.key] ?? "";
    if (p.kind === "choice") words.push(p.choices?.find((c) => c.value === value)?.label ?? value);
    else if (p.kind === "name") words.push(`{${value.trim() || "it"}}`);
    else if (p.kind === "flow") words.push(quote(flowName?.(value) ?? value));
    else if (p.optional && !value.trim()) {
      // "about" nothing reads better gone than as "…".
      if (words.length && /^(about|with|and)$/.test(words[words.length - 1])) words.pop();
    } else words.push(p.kind === "value" || p.kind === "number" ? value.trim() || "…" : quote(value));
  }
  return words.join(" ").replace(/\s+/g, " ").replace(/ :/g, ":").trim();
}

/** The whole flow as indented sentences: what the "Read it" view shows and the agent is told. */
export function flowText(when: FlowWhen, steps: FlowStep[], flowName?: (id: string) => string | undefined): string {
  const out: string[] = [whenSentence(when)];
  const walk = (list: FlowStep[], depth: number) => {
    for (const s of list) {
      const pad = "  ".repeat(depth);
      out.push(`${pad}${s.off ? "(off) " : ""}${sentence(s, flowName)}`);
      const def = blockDef(s.kind);
      if (def?.lanes?.includes("then")) {
        if (s.kind === "if") out.push(`${pad}  then:`);
        walk(s.then ?? [], depth + 2);
      }
      if (def?.lanes?.includes("else") && (s.else?.length ?? 0) > 0) {
        out.push(`${pad}  otherwise:`);
        walk(s.else ?? [], depth + 2);
      }
    }
  };
  walk(steps, 1);
  return out.join("\n");
}

export function whenSentence(when: FlowWhen): string {
  if (when.kind === "manual") return "When I press Run";
  if (when.kind === "webhook") return "When its web address is called";
  return `When it is ${cronWords(when.cron)}`;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad2 = (x: number) => String(x).padStart(2, "0");

/** A schedule as a person says it, for the shapes the editor makes; anything else keeps its cron. */
export function cronWords(cron: string): string {
  const s = scheduleOf(cron);
  const at = (h: number, m: number) => `${pad2(h)}:${pad2(m)}`;
  switch (s.kind) {
    case "minutes": return s.every === 1 ? "every minute" : `every ${s.every} minutes`;
    case "hourly": return s.minute === 0 ? "every hour" : `every hour at ${pad2(s.minute)} past`;
    case "daily": return `every day at ${at(s.hour, s.minute)}`;
    case "weekdays": return `every weekday at ${at(s.hour, s.minute)}`;
    case "weekly": return `every ${DAY_NAMES[s.day]} at ${at(s.hour, s.minute)}`;
    case "monthly": return `on day ${s.day} of every month at ${at(s.hour, s.minute)}`;
    default: return `on the schedule ${cron.trim() || "(none)"}`;
  }
}

/** The schedules the "when" block offers, as words; cron is how they are kept. */
export type Schedule =
  | { kind: "minutes"; every: number }
  | { kind: "hourly"; minute: number }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekdays"; hour: number; minute: number }
  | { kind: "weekly"; day: number; hour: number; minute: number }
  | { kind: "monthly"; day: number; hour: number; minute: number }
  | { kind: "custom"; cron: string };

export const MINUTE_STEPS = [1, 5, 10, 15, 30];

export function scheduleOf(cron: string): Schedule {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return { kind: "custom", cron };
  const [mi, ho, dom, mon, dow] = parts;
  const num = (x: string, hi: number) => (/^\d+$/.test(x) && Number(x) <= hi ? Number(x) : null);
  if (mon !== "*") return { kind: "custom", cron };
  const step = /^\*\/(\d+)$/.exec(mi);
  if (ho === "*" && dom === "*" && dow === "*") {
    if (mi === "*") return { kind: "minutes", every: 1 };
    if (step && MINUTE_STEPS.includes(Number(step[1]))) return { kind: "minutes", every: Number(step[1]) };
  }
  const minute = num(mi, 59);
  if (minute === null) return { kind: "custom", cron };
  if (ho === "*" && dom === "*" && dow === "*") return { kind: "hourly", minute };
  const hour = num(ho, 23);
  if (hour === null) return { kind: "custom", cron };
  if (dom === "*" && dow === "*") return { kind: "daily", hour, minute };
  if (dom === "*" && dow === "1-5") return { kind: "weekdays", hour, minute };
  const day = num(dow, 6);
  if (dom === "*" && day !== null) return { kind: "weekly", day, hour, minute };
  const date = num(dom, 31);
  if (dow === "*" && date !== null && date >= 1) return { kind: "monthly", day: date, hour, minute };
  return { kind: "custom", cron };
}

export function cronOfSchedule(s: Schedule): string {
  switch (s.kind) {
    case "minutes": return s.every === 1 ? "* * * * *" : `*/${s.every} * * * *`;
    case "hourly": return `${s.minute} * * * *`;
    case "daily": return `${s.minute} ${s.hour} * * *`;
    case "weekdays": return `${s.minute} ${s.hour} * * 1-5`;
    case "weekly": return `${s.minute} ${s.hour} * * ${s.day}`;
    case "monthly": return `${s.minute} ${s.hour} ${s.day} * *`;
    default: return s.cron;
  }
}

// ----------------------------------------------------------------- values --

/** Values every run has, whatever its blocks are. */
export const BUILT_INS: { name: string; hint: string }[] = [
  { name: "today", hint: "the date, 2026-12-17" },
  { name: "time", hint: "the time, 08:00" },
  { name: "now", hint: "the date and time" },
  { name: "weekday", hint: "Monday, Tuesday…" },
  { name: "automation", hint: "this automation's name" },
  { name: "run number", hint: "how many times it has run" },
];

/** The names a block may use: the built-ins, what the blocks before it made, the loop it is inside, and what the
    flow remembers between runs. In the order a person would look for them: nearest first. */
export function valuesBefore(when: FlowWhen, steps: FlowStep[], targetId: string | null, remembered: string[] = []): string[] {
  const found: string[] = [];
  const walk = (list: FlowStep[], inherited: string[]): boolean => {
    const here = [...inherited];
    for (const s of list) {
      if (s.id === targetId) { found.push(...here); return true; }
      const def = blockDef(s.kind);
      const inner = [...here];
      if (s.kind === "for_each") inner.push((s.args.save || "item").trim(), "position");
      if (s.kind === "repeat") inner.push("round");
      if (s.kind === "if" && (s.args.op === "changed" || s.args.op === "same")) inner.push("what changed");
      if (walk(s.then ?? [], inner) || walk(s.else ?? [], inner)) return true;
      if (def?.saves && s.kind !== "for_each") {
        const name = (s.args[def.saves] ?? "").trim();
        if (name) here.push(name);
        if (s.kind === "send_request" && name) here.push(`${name} status`);
      }
      if (s.kind === "if" && (s.args.op === "changed" || s.args.op === "same")) here.push("what changed");
    }
    if (targetId === null) found.push(...here);
    return false;
  };
  walk(steps, []);
  const base = BUILT_INS.map((b) => b.name);
  if (when.kind === "webhook") base.push("webhook body");
  const all = [...found.reverse(), ...remembered, ...base];
  return [...new Set(all.filter(Boolean))];
}

/** Every {name} in a piece of text. */
export function refsIn(text: string): string[] {
  return [...text.matchAll(/\{([^{}\n]{1,60})\}/g)].map((m) => m[1].trim());
}

// ------------------------------------------------------------ validating --

const KINDS = new Set(BLOCKS.map((b) => b.kind));
const MAX_STEPS = 400;
const MAX_DEPTH = 8;

/**
 * Whatever came in -- the page, the agent, a model's draft -- made into steps that can be run: unknown kinds dropped,
 * blanks kept to their own keys and lengths, ids made where missing or repeated. Never throws.
 */
export function cleanSteps(raw: unknown): FlowStep[] {
  const seen = new Set<string>();
  let count = 0;
  const clean = (list: unknown, depth: number): FlowStep[] => {
    if (!Array.isArray(list) || depth > MAX_DEPTH) return [];
    const out: FlowStep[] = [];
    for (const item of list) {
      if (count >= MAX_STEPS) break;
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const kind = String(r.kind ?? "") as BlockKind;
      if (!KINDS.has(kind)) continue;
      const def = blockDef(kind)!;
      const given = r.args && typeof r.args === "object" ? (r.args as Record<string, unknown>) : r;
      const args: Record<string, string> = {};
      for (const p of def.parts) {
        if (typeof p === "string") continue;
        let value = given[p.key];
        if (value === undefined || value === null) value = p.initial ?? "";
        let s = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
        s = s.slice(0, p.kind === "long" || p.kind === "code" ? 8000 : 2000);
        if (p.kind === "choice" && p.choices && !p.choices.some((c) => c.value === s)) s = p.initial ?? p.choices[0].value;
        if (p.kind === "name") s = s.replace(/[{}]/g, "").trim().slice(0, 40);
        args[p.key] = s;
      }
      let id = typeof r.id === "string" && /^[\w-]{1,40}$/.test(r.id) ? r.id : newStepId();
      if (seen.has(id)) id = newStepId();
      seen.add(id);
      count += 1;
      const step: FlowStep = { id, kind, args };
      if (r.off === true) step.off = true;
      if (def.lanes?.includes("then")) step.then = clean(r.then, depth + 1);
      if (def.lanes?.includes("else")) step.else = clean(r.else, depth + 1);
      out.push(step);
    }
    return out;
  };
  return clean(raw, 0);
}

export function cleanWhen(raw: unknown): FlowWhen {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.kind === "schedule") return { kind: "schedule", cron: String(r.cron ?? "0 8 * * *").trim().slice(0, 120) || "0 8 * * *" };
  if (r.kind === "webhook") return { kind: "webhook" };
  return { kind: "manual" };
}

/** Every block in a flow, depth first. */
export function eachStep(steps: FlowStep[], fn: (s: FlowStep) => void): void {
  for (const s of steps) {
    fn(s);
    eachStep(s.then ?? [], fn);
    eachStep(s.else ?? [], fn);
  }
}

/** Whether a flow wakes a model when it runs. */
export function usesAi(steps: FlowStep[]): boolean {
  let found = false;
  eachStep(steps, (s) => { if (!s.off && blockDef(s.kind)?.ai) found = true; });
  return found;
}

/** What is missing before a flow can run, said per block, so the editor can mark the block and the agent can fix it. */
export function problems(steps: FlowStep[]): { step: string; text: string }[] {
  const out: { step: string; text: string }[] = [];
  eachStep(steps, (s) => {
    if (s.off) return;
    const def = blockDef(s.kind);
    if (!def) return;
    for (const p of def.parts) {
      if (typeof p === "string" || p.optional || !shows(p, s.args)) continue;
      if (p.kind === "choice") continue;
      if (!(s.args[p.key] ?? "").trim()) out.push({ step: s.id, text: `"${def.title}" needs ${p.placeholder ? `something like ${p.placeholder}` : "this filled in"}.` });
    }
  });
  return out;
}

// -------------------------------------------------- what a model is told --

/** The block language, for a model: the agent's tool and the draft from a sentence both read this. */
export function catalogueForModel(): string {
  const lines = BLOCKS.map((b) => {
    const fields = b.parts.filter((p): p is Blank => typeof p !== "string").map((p) => {
      const choice = p.choices ? `=${p.choices.map((c) => c.value).join("|")}` : "";
      return `${p.key}${p.optional ? "?" : ""}${choice}`;
    });
    const lanes = b.lanes ? ` lanes: ${b.lanes.join(", ")}` : "";
    return `- ${b.kind} (${fields.join(", ")})${lanes}${b.ai ? " [wakes a model: costs money each run]" : ""}: ${b.hint}`;
  });
  return [
    "A flow is { name, when, steps }. when is {kind:\"schedule\", cron:\"<five-field cron>\"}, {kind:\"webhook\"} or {kind:\"manual\"}.",
    "A step is { kind, args: { <field>: \"text\" }, then?: [steps], else?: [steps] }. Every field is a string.",
    "A field may use a value made earlier by writing its name in braces: {page text}. Built in: " +
      `${BUILT_INS.map((b) => `{${b.name}}`).join(", ")}; {webhook body} when started by its web address; inside for_each the item's name and {position}; inside repeat {round}; after an if on changed/same, {what changed}. ` +
      "A value kept with remember is there under its name next run.",
    "if conditions (op): " + CONDITIONS.map((c) => `${c.value}${c.unary ? " (no right side)" : ""}`).join(", ") + ". " +
      "\"changed\" compares the left value with what it was the last time this block ran (the first run only remembers it).",
    "The save field is the name of what a block makes; keep it short and in plain words.",
    "Blocks:",
    ...lines,
  ].join("\n");
}

// --------------------------------------------------------------- templates --

export interface Template {
  id: string;
  title: string;
  hint: string;
  when: FlowWhen;
  steps: () => FlowStep[];
}

const step = (kind: BlockKind, args: Record<string, string>, lanes: { then?: FlowStep[]; else?: FlowStep[] } = {}): FlowStep => {
  const made = newStep(kind);
  Object.assign(made.args, args);
  if (lanes.then) made.then = lanes.then;
  if (lanes.else) made.else = lanes.else;
  return made;
};

export const TEMPLATES: Template[] = [
  {
    id: "page-change", title: "Tell me when a page changes", hint: "Looks at a page every morning and tells you if it is different.",
    when: { kind: "schedule", cron: "0 8 * * *" },
    steps: () => [
      step("get_page", { url: "https://example.com", save: "page text" }),
      step("if", { left: "{page text}", op: "changed" }, {
        then: [step("notify", { message: "{automation}: the page changed.\n{what changed}" })],
      }),
    ],
  },
  {
    id: "price-drop", title: "Watch a price", hint: "Pulls a price off a page every hour and tells you when it drops below a number.",
    when: { kind: "schedule", cron: "0 * * * *" },
    steps: () => [
      step("get_page", { url: "https://example.com/product", save: "page text" }),
      step("between", { start: "Price", end: "", source: "{page text}", save: "price text" }),
      step("find", { what: "number", source: "{price text}", save: "price" }),
      step("if", { left: "{price}", op: "less", right: "100" }, {
        then: [step("notify", { message: "The price is down to {price}." })],
      }),
    ],
  },
  {
    id: "site-up", title: "Check a site is up", hint: "Calls a site every five minutes and tells you when it does not answer.",
    when: { kind: "schedule", cron: "*/5 * * * *" },
    steps: () => [
      step("send_request", { method: "GET", url: "https://example.com", save: "site" }),
      step("if", { left: "{site status}", op: "is_not", right: "200" }, {
        then: [
          step("if", { left: "{last status}", op: "is_not", right: "{site status}" }, {
            then: [step("notify", { message: "{automation}: the site answered {site status}." })],
          }),
        ],
      }),
      step("remember", { text: "{site status}", name: "last status" }),
    ],
  },
  {
    id: "log-number", title: "Keep a daily log", hint: "Writes a number from a page into a file every day, for a chart later.",
    when: { kind: "schedule", cron: "0 9 * * *" },
    steps: () => [
      step("get_data", { url: "https://api.example.com/stats", save: "data" }),
      step("pick", { path: "total", source: "{data}", save: "total" }),
      step("write_file", { how: "append", path: "/data/daily.csv", text: "{today},{total}" }),
    ],
  },
  {
    id: "digest", title: "Morning summary with AI", hint: "Reads a page each morning and sends you three lines on it. Uses AI.",
    when: { kind: "schedule", cron: "30 7 * * 1-5" },
    steps: () => [
      step("get_page", { url: "https://news.example.com", save: "page text" }),
      step("ask_ai", { question: "Summarise the most important news here in three short lines.", source: "{page text}", save: "summary" }),
      step("notify", { message: "{summary}" }),
    ],
  },
  {
    id: "hook-notify", title: "Pass a webhook on to me", hint: "Gives you a web address; whatever calls it becomes a notice.",
    when: { kind: "webhook" },
    steps: () => [step("notify", { message: "{automation}: {webhook body}" })],
  },
];
