/**
 * Handing a job to a subscription CLI (Claude Code, Gemini via Antigravity).
 *
 * This is a *delegate*: a process on this host, signed in as the person, that
 * does the work and talks back. It is not the API -- no key, no per-token bill
 * -- and it is not an agent of the Organization either. What it shares with an
 * agent is that the person should be able to watch it: which vendor was called,
 * what it said while it said it, and whether it touched any files.
 *
 * THE STREAM CONTRACT. A wrapper prints JSON Lines on stdout, one object per
 * line, and exits 0 (worked), 1 (failed) or 2 (bad usage):
 *
 *   {"type":"delta","text":"..."}         a piece of the answer
 *   {"type":"status","text":"reading X"}  what it is doing now
 *   {"type":"result","text":"...",        the finished answer (full text),
 *    "files":["src/a.ts"],                optional: what it edited
 *    "usage":{"input_tokens":1,...}}      optional
 *   {"type":"error","message":"...",      why it stopped
 *    "reason":"rate_limit|auth|timeout|not_installed|other"}
 *
 * A wrapper that has not been taught to stream yet prints the answer once, at
 * the end, as plain text. That is read as a single delta -- so /data/bin/
 * gemini-call.sh works today, unchanged, and starts streaming the day it
 * learns to. A line that is not a JSON object is answer text, which is what
 * makes both shapes work through one path.
 *
 * WHAT NEVER GOES IN. No token, key, cookie or sign-in path is put in an event
 * or a returned summary: everything a wrapper says passes through redact()
 * first, so a CLI that prints its own environment cannot leak the person's
 * credentials into a transcript that is kept on disk.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeToken, cliPath } from "./clibin";
import { redactSecrets } from "./state";

type VendorId = "claude" | "gemini";

interface Vendor {
  id: VendorId;
  /** The vendor's own name, as the person would say it. */
  name: string;
  /** What it is: one line, for the model and for a failure the person reads. */
  what: string;
  /** Environment variable that can point somewhere else. */
  env: string;
  /** Where the wrapper lives by default. */
  file: string;
  /** How to get it, when it is missing. Shown in the bubble, so it is a
      sentence the person can act on, not a stack trace. */
  install: string;
}

export const VENDORS: Record<VendorId, Vendor> = {
  claude: {
    id: "claude",
    name: "Claude",
    what: "Claude Code, the subscription CLI signed in on this host",
    env: "AUTORA_CLAUDE_CLI",
    file: "/data/bin/claude-call.sh",
    install: "write /data/bin/claude-call.sh (the JSON Lines contract in server/vendor.ts)",
  },
  gemini: {
    id: "gemini",
    name: "Gemini",
    what: "Gemini through the Antigravity CLI, signed in on this host",
    env: "AUTORA_GEMINI_CLI",
    file: "/data/bin/gemini-call.sh",
    install: "write /data/bin/gemini-call.sh (the JSON Lines contract in server/vendor.ts)",
  },
};

/** The CLI each wrapper hands its job to: any one of `bins`, the first found (gemini-call.mjs prefers agy where a box has it). */
const CLI_OF: Record<VendorId, { bins: string[]; install: string }> = {
  claude: { bins: ["claude"], install: "npm install -g @anthropic-ai/claude-code" },
  gemini: { bins: ["agy", "gemini"], install: "npm install -g @google/gemini-cli" },
};

/** The wrapper this server carries (server/delegates/, copied to dist/delegates/ by the build), or null outside a checkout. */
function bundledWrapper(id: VendorId): string | null {
  for (const dir of [path.join(process.cwd(), "dist", "delegates"), path.join(process.cwd(), "server", "delegates")]) {
    const file = path.join(dir, `${id}-call.mjs`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/** Whether an executable of that name is there (cliPath). */
const onPath = (bin: string): boolean => cliPath(bin) !== null;

/** A wrapper the box keeps in its own bin folder (/data/bin/claude-call.sh, AUTORA_BIN_DIR), written before Autora carried one. */
function boxWrapper(id: VendorId): string {
  return path.join(process.env.AUTORA_BIN_DIR || "/data/bin", path.basename(VENDORS[id].file));
}

/**
 * Which wrapper to run: the one the environment names, else the one this server carries whenever its CLI is here, else one the
 * box keeps in /data/bin.
 *
 * The box's own used to come first, so an existing set-up was not taken over. But a chat turn now needs what only the carried
 * wrapper does: the answer streamed as it is written, Autora's tools bridged in, Claude Code allowed to use its own, and the
 * conversation kept between turns. A /data/bin script written before all that answered every subscription turn at the end, with
 * no tools ("I can't use tools"), and with the whole chat and the instructions re-read each time, after starting the CLI again
 * for each option it refused (the person, 2026-12-18: "extremely slow to respond ... they complain that they can't use tools").
 * A script is still run where the carried wrapper cannot be (no CLI it knows), and AUTORA_CLAUDE_CLI / AUTORA_GEMINI_CLI still
 * name one outright.
 */
function vendorPath(id: VendorId): string {
  const set = (process.env[VENDORS[id].env] ?? "").trim();
  if (set) return set;
  const own = bundledWrapper(id);
  if (own && CLI_OF[id].bins.some(onPath)) return own;
  const box = boxWrapper(id);
  if (fs.existsSync(box)) return box;
  return own ?? "";
}

/** Whether a chat's conversation can be kept by the CLI between turns (server/llm-cli.ts): Claude Code always (a wrapper that
    does not know --resume is asked again the old way), Gemini only where Autora's own wrapper runs Antigravity's agy, which
    carries a conversation on by its id. A wrapper someone wrote (named by AUTORA_GEMINI_CLI, or the /data/bin one on a box with
    no CLI the carried wrapper knows) may drop --resume without a word, and would then answer the new message alone, without
    the chat before it or Autora's instructions. */
export function vendorKeepsConversation(id: VendorId): boolean {
  if (id === "claude") return true;
  const file = vendorPath(id);
  return Boolean(file) && file === bundledWrapper(id) && onPath("agy");
}

/** Can this vendor be called at all, right now? Cheap: one stat. */
export function vendorReady(id: VendorId): { ok: boolean; path: string; detail: string } {
  const file = vendorPath(id);
  if (!file) {
    return {
      ok: false,
      path: "",
      detail:
        `No wrapper for ${VENDORS[id].name} in this build (dist/delegates/), so it cannot be called from here. ` +
        `To fix it, ${VENDORS[id].install}.`,
    };
  }
  try {
    fs.accessSync(file, fs.constants.X_OK);
    /* The bundled wrapper is only a way to call the CLI: with no CLI behind it every call would fail, so it is not ready.
       A wrapper the person pointed at themselves (AUTORA_CLAUDE_CLI) may be anything, so it is trusted as it is. */
    if (file === bundledWrapper(id) && !CLI_OF[id].bins.some(onPath)) {
      return {
        ok: false,
        path: file,
        detail: `The ${CLI_OF[id].bins[CLI_OF[id].bins.length - 1]} CLI is not installed here, so ${VENDORS[id].name} cannot be called. To fix it, ${CLI_OF[id].install}, then sign in from Settings (docs/DELEGATES.md).`,
      };
    }
    return { ok: true, path: file, detail: `${VENDORS[id].what} (${file})` };
  } catch {
    return {
      ok: false,
      path: file,
      detail:
        `No wrapper at ${file}, so ${VENDORS[id].name} cannot be called from here. ` +
        `To fix it, ${VENDORS[id].install}.`,
    };
  }
}

/* ------------------------------------------------------------- the lines -- */

type VendorLine =
  | { type: "delta"; text: string }
  | { type: "status"; text: string }
  | { type: "tool"; name: string; detail: string }
  | { type: "result"; text: string; files: string[]; usage: Record<string, number> | null; session?: string }
  | { type: "error"; message: string; reason: string };

const REASONS = ["rate_limit", "auth", "timeout", "not_installed", "other"] as const;
type FailureReason = (typeof REASONS)[number];

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * One line of a wrapper's stdout. Returns null for a line with nothing in it.
 *
 * Anything that is not a JSON object carrying a known `type` is answer text:
 * that is how a wrapper that prints its answer plainly still works.
 */
export function parseLine(raw: string): VendorLine | null {
  const line = raw.replace(/\r$/, "");
  if (!line.trim()) return null;
  let parsed: any = null;
  if (line.trimStart().startsWith("{")) {
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { type: "delta", text: `${line}\n` };
  }
  const type = str(parsed.type);
  if (type === "delta" || type === "text") {
    const text = str(parsed.text);
    return text ? { type: "delta", text } : null;
  }
  if (type === "status") {
    const text = str(parsed.text) || str(parsed.message);
    return text ? { type: "status", text } : null;
  }
  if (type === "tool") {
    const name = str(parsed.name);
    return name ? { type: "tool", name, detail: str(parsed.detail) } : null;
  }
  if (type === "result") {
    const files = Array.isArray(parsed.files) ? parsed.files.filter((f: unknown) => typeof f === "string") : [];
    const usage: Record<string, number> = {};
    if (parsed.usage && typeof parsed.usage === "object") {
      for (const [k, v] of Object.entries(parsed.usage)) {
        const n = Number(v);
        if (Number.isFinite(n)) usage[k] = n;
      }
    }
    const session = str(parsed.session);
    return { type: "result", text: str(parsed.text) || str(parsed.response), files, usage: Object.keys(usage).length ? usage : null, ...(session ? { session } : {}) };
  }
  if (type === "error") {
    const reason = REASONS.includes(str(parsed.reason) as FailureReason) ? str(parsed.reason) : "other";
    return { type: "error", message: str(parsed.message) || str(parsed.text) || "the vendor stopped without saying why", reason };
  }
  /* A JSON object with a type nobody defined yet: treat its text as answer
     text rather than dropping what it said. */
  const fallback = str(parsed.text) || str(parsed.response);
  return fallback ? { type: "delta", text: fallback } : null;
}

/** A line splitter that survives a chunk boundary in the middle of a line. */
export function lineSplitter(onLine: (line: string) => void): (chunk: string) => void {
  let held = "";
  return (chunk: string) => {
    held += chunk;
    let cut = held.indexOf("\n");
    while (cut !== -1) {
      const line = held.slice(0, cut);
      held = held.slice(cut + 1);
      onLine(line);
      cut = held.indexOf("\n");
    }
    /* A single line longer than a megabyte is not JSONL any more; take it as
       text so a runaway wrapper cannot hold the whole answer in memory. */
    if (held.length > 1_000_000) {
      onLine(held);
      held = "";
    }
  };
}

/* --------------------------------------------------------------- redacting -- */

const SECRET_LINE =
  /((?:api[-_ ]?key|secret|token|password|passwd|authorization|cookie|bearer)\s*[:=]\s*)(\S+)/gi;
const KEY_PATH = /(\/(?:root|home|data)\/[^\s:]*(?:key|token|credential|secret|\.env)[^\s:]*)/gi;

/**
 * Anything on its way into a bubble, through redact(): the saved secrets the
 * console already knows, then key=value pairs and paths that look like keys.
 * Deliberately blunt -- a redacted word costs nothing, a leaked one cannot be
 * taken back.
 */
export function redact(text: string): string {
  if (!text) return "";
  let out = text;
  try {
    out = redactSecrets(out);
  } catch {
    /* No secret store: the patterns below still run. */
  }
  out = out.replace(SECRET_LINE, "$1[redacted]");
  out = out.replace(KEY_PATH, "[redacted path]");
  return out;
}

/* -------------------------------------------------------------- the run --- */

interface VendorRunOptions {
  id: VendorId;
  /** What to ask it. */
  prompt: string;
  /** Variables for this run only, on top of vendorEnv(): the bridge to Autora's own tools (server/clibridge.ts). */
  env?: Record<string, string>;
  /** Standing instructions, the same from turn to turn: handed over as a file (`--system-file`) so Claude Code puts them in
      its system prompt, where they are cached, rather than at the head of every new prompt. */
  system?: string;
  /** The folder it works in. */
  cwd: string;
  /** Let it edit files and run commands. Off means it only reads. */
  write?: boolean;
  /** Its own timeout, passed through when the wrapper takes one. */
  timeoutArg?: string;
  /** Model and effort, where the wrapper takes them. */
  model?: string;
  effort?: string;
  /** Start a conversation the CLI keeps under this id (`--session`), or carry on the one kept under it (`--resume`). */
  session?: string;
  resume?: string;
  /** Wall-clock ceiling; the wrapper's own timeout is usually shorter. */
  hardTimeoutMs?: number;
  signal?: AbortSignal;
  /** Called with answer text as it arrives, already coalesced and redacted. */
  onDelta?: (text: string) => void;
  /** Called with what it says it is doing, already redacted. */
  onStatus?: (text: string) => void;
  /** Called for each tool it calls, as it calls it (name, and what it acted on), already redacted. */
  onTool?: (name: string, detail: string) => void;
  /** Called with one finished line per tool call, ready to show: "Read src/app.ts". */
  onStep?: (text: string) => void;
}

interface VendorRunResult {
  ok: boolean;
  /** Everything it said, redacted. */
  text: string;
  files: string[];
  usage: Record<string, number> | null;
  durationMs: number;
  exitCode: number | null;
  /** Set when it failed, in words the person can act on. */
  reason: FailureReason | null;
  /** Why it failed, one line, redacted. */
  message: string;
  /** It streamed: answer text arrived before it exited. */
  streamed: boolean;
  /** The conversation the CLI kept this run in, where it said (server/llm-cli.ts resumes it next turn). */
  session?: string;
}

/** How long a flush may hold answer text back, and how much may pile up. */
const FLUSH_MS = 120;
const FLUSH_CHARS = 700;

/** How the prompt reaches the wrapper: on stdin (`-`), or as the last word
    after `--`. Wrappers differ, and one that has not been taught stdin says
    so and exits 2 before it does anything -- see runVendor. */
type PromptForm = "stdin" | "argv";

/** The command line a wrapper is called with: options, then the prompt.
 *
 * `--jsonl` asks for the streaming contract at the top of this file; a wrapper
 * that predates it answers in plain text, which is read as one delta. Both
 * bundled wrappers take `--effort` and `--system-file`; a wrapper of the
 * person's own that refuses one is asked again without it (runVendor). */
export function vendorArgs(opts: VendorRunOptions, form: PromptForm = "stdin", jsonl = true, systemFile = ""): string[] {
  const args: string[] = jsonl ? ["--jsonl"] : [];
  if (opts.model) args.push("--model", opts.model);
  if (opts.effort) args.push("--effort", opts.effort);
  if (systemFile) args.push("--system-file", systemFile);
  if (opts.cwd) args.push("--cwd", opts.cwd);
  if (opts.write) args.push("--write");
  if (opts.timeoutArg) args.push("--timeout", opts.timeoutArg);
  if (opts.resume) args.push("--resume", opts.resume);
  else if (opts.session) args.push("--session", opts.session);
  if (form === "stdin") args.push("-");
  else args.push("--", opts.prompt);
  return args;
}

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".cache"]);

/** Files under a folder whose mtime is at or after `since`, bounded. */
export function filesTouched(cwd: string, since: number, limit = 4000): string[] {
  const out: string[] = [];
  let seen = 0;
  const walk = (dir: string, depth: number) => {
    if (seen >= limit || depth > 8) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (seen >= limit) return;
      seen += 1;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name)) continue;
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          if (fs.statSync(full).mtimeMs >= since - 1000) out.push(full);
        } catch {
          /* Gone between the read and the stat: not an edit worth reporting. */
        }
      }
    }
  };
  walk(cwd, 0);
  return out;
}

const KEEP = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TERM", "TMPDIR", "LANG",
  "NODE_OPTIONS", "NO_COLOR", "TZ", "PWD",
  /* Where a sign-in is kept when it is not in HOME: the image sets these under
     /data so a sign-in survives an update. Without them the CLI starts signed
     out and answers "set an Auth method" instead of doing the job. */
  "AUTORA_DELEGATE_HOME",
]);
/** What a wrapper legitimately needs: its own vendor's variables, the XDG
    directories it keeps a sign-in in, and anything Autora set on purpose. */
const KEEP_PREFIX = ["AUTORA_", "XDG_", "LC_", "ANTHROPIC_", "CLAUDE_", "GEMINI_", "GOOGLE_", "ANTIGRAVITY_"];
/** API keys a CLI would prefer to the person's sign-in. A delegate runs on the subscription: with one of these in its
    environment Claude Code or Gemini answers on the key instead -- billed per token, or refused when the key is stale --
    which is the thing a subscription turn exists to avoid. Keys saved for the API providers stay with those providers. */
const API_KEYS = new Set(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GEMINI_API_KEY", "GOOGLE_API_KEY"]);

/**
 * The environment a delegate is started with.
 *
 * Not the server's own: Autora's environment holds the person's API keys for
 * other services, and a CLI has no business reading them. What goes through is
 * the shell's own basics, the vendor's own names, and the paths a sign-in is
 * kept in -- which is all a wrapper needs, and less than it could ask for.
 */
export function vendorEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if (API_KEYS.has(key)) continue;
    if (KEEP.has(key) || KEEP_PREFIX.some((prefix) => key.startsWith(prefix))) env[key] = value;
  }
  /* The year-long Claude sign-in saved from Settings (server/cli-signin.ts): Claude Code takes it from this variable
     before any sign-in in its home, so it answers on it. Only from the server's own environment, never a test's. */
  const token = base === process.env ? claudeToken() : "";
  if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token;
  env.NO_COLOR = "1";
  env.TERM = "dumb";
  /* This container runs as root, and Claude Code refuses its bypass mode as root
     unless it is told it is a sandbox: every write turn would otherwise fail
     with "--dangerously-skip-permissions cannot be used with root". */
  if (process.getuid?.() === 0) env.IS_SANDBOX = "1";
  return env;
}

/** One sentence per failure, because each sends the person to a different
    place: a sign-in, a wait, an install, a shorter ask. */
function sentenceFor(reason: FailureReason, said = ""): string {
  const also = said ? ` It said: ${clip(said)}` : "";
  switch (reason) {
    case "rate_limit": return `It hit its rate limit or quota.${also}`;
    case "auth": return `It is not signed in, or its sign-in expired: sign in under Settings, Providers and models (docs/DELEGATES.md).${also}`;
    case "timeout": return "It ran out of time and was stopped. A shorter or narrower ask is the way in.";
    case "not_installed": return `The CLI is not installed at that path.${also}`;
    default: return said ? clip(said) : "It stopped without saying why.";
  }
}

/** What a CLI says when its sign-in is gone or was refused, and nothing else (server/delegates/common.mjs reasonOf keeps
    the same words). */
export const SIGNED_OUT = /not (?:logged|signed) in|signed out|please (?:run |use )?\/?log ?in\b|\/login\b|\bunauthori[sz]ed\b|\b401\b|invalid[ _-](?:api[ _-]?key|x-api-key|grant)|authentication (?:failed|required|error)|auth(?:entication)? method|manual authorization|(?:token|credentials?|sign[- ]?in|login) (?:has |have |is |was )?(?:expired|revoked|invalid)|(?:api key|credentials?) (?:is |are )?(?:missing|required|not found)|please sign in/i;

/** A wrapper's exit code and last words, turned into one actionable sentence. */
export function failureOf(exitCode: number | null, stderr: string, text: string, timedOut: boolean): {
  reason: FailureReason;
  message: string;
} {
  const said = redact(`${stderr}\n${text}`).trim();
  const low = said.toLowerCase();
  if (timedOut) return { reason: "timeout", message: sentenceFor("timeout", said) };
  if (/rate.?limit|429|quota|overloaded|too many requests|limit reached/.test(low)) {
    return { reason: "rate_limit", message: sentenceFor("rate_limit", said) };
  }
  /* Only what a refused sign-in actually says. This reads the answer as well as stderr, and the looser words it used to
     match ("login", "expired", "credential", "api key", "403") are ordinary words in an answer: one reply about a login
     page signed the subscription out (and kept it out: clibin.ts noteSignInLapsed). */
  if (SIGNED_OUT.test(low)) {
    return { reason: "auth", message: sentenceFor("auth", said) };
  }
  if (/not installed|command not found|no such file/.test(low)) {
    return { reason: "not_installed", message: sentenceFor("not_installed", said) };
  }
  return {
    reason: "other",
    message: said ? clip(said) : `It stopped with exit code ${exitCode ?? "?"} and said nothing.`,
  };
}

function clip(text: string, n = 400): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

/**
 * Run one wrapper to the end.
 *
 * Resolves rather than throwing: a delegate that failed is a result the bubble
 * reports, never an exception the turn dies on. The caller gets the same shape
 * whether it worked, timed out, or was never installed.
 */
export async function runVendor(opts: VendorRunOptions): Promise<VendorRunResult> {
  /* A wrapper that does not know an option we passed exits 2 before it spends
     anything, so asking again without that option is free. Two things can be
     unknown: `--jsonl` (a wrapper written before the streaming contract) and
     the bare `-` (a parser that reads every dash as an option). Each is shed
     in turn, which is why a wrapper written last year still answers and one
     written to the contract is called once, as the contract asks. */
  let form: PromptForm = "stdin";
  let jsonl = true;
  let last: VendorRunResult | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await runAttempt(opts, form, jsonl);
    last = result;
    /* Anything said is the answer, and a failure that is not about our options
       is a failure: both are reported as they are. */
    if (result.ok || result.text) return result;
    const refused = refusedOption(result.message);
    if (!refused) return result;
    if (refused === "--jsonl" && jsonl) {
      jsonl = false;
      continue;
    }
    if (refused === "-" && form === "stdin") {
      form = "argv";
      continue;
    }
    /* Options a wrapper can do without: the effort is a preference, and standing instructions can go ahead of the prompt. */
    if (refused === "--effort" && opts.effort) {
      opts = { ...opts, effort: undefined };
      continue;
    }
    if (refused === "--system-file" && opts.system) {
      opts = { ...opts, prompt: `${opts.system}\n\n---\n\n${opts.prompt}`, system: undefined };
      continue;
    }
    return result;
  }
  return last ?? (await runAttempt(opts, form, jsonl));
}

/** The option a wrapper said it did not know, or null. */
export function refusedOption(message: string): string | null {
  const found = /unknown (?:option|argument):?\s*(\S+)/i.exec(message);
  return found ? found[1].replace(/[.,;:]$/, "") : null;
}

async function runAttempt(opts: VendorRunOptions, form: PromptForm, jsonl = true): Promise<VendorRunResult> {
  const started = Date.now();
  const ready = vendorReady(opts.id);
  const base: VendorRunResult = {
    ok: false, text: "", files: [], usage: null, durationMs: 0,
    exitCode: null, reason: null, message: "", streamed: false,
  };
  if (!ready.ok) {
    return { ...base, reason: "not_installed", message: ready.detail, durationMs: Date.now() - started };
  }
  try {
    fs.mkdirSync(opts.cwd, { recursive: true });
  } catch {
    return {
      ...base, reason: "other", durationMs: Date.now() - started,
      message: `There is no folder to work in at ${opts.cwd}.`,
    };
  }

  let text = "";
  let files: string[] = [];
  let usage: Record<string, number> | null = null;
  let session = "";
  let streamed = false;
  let failure: { reason: FailureReason; message: string } | null = null;
  let timedOut = false;
  let stderr = "";
  let buffered = "";
  let flushTimer: NodeJS.Timeout | null = null;

  const flush = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!buffered) return;
    const chunk = buffered;
    buffered = "";
    opts.onDelta?.(chunk);
  };

  const pushDelta = (piece: string) => {
    if (!piece) return;
    text += piece;
    buffered += piece;
    streamed = true;
    if (buffered.length >= FLUSH_CHARS) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
  };

  return await new Promise<VendorRunResult>((done) => {
    let settled = false;
    const finish = (result: VendorRunResult) => {
      if (settled) return;
      settled = true;
      dropSystem();
      if (flushTimer) clearTimeout(flushTimer);
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
      done(result);
    };

    /* Standing instructions go in a file of their own for this run, removed when it ends: a command line has a length limit,
       and it would put them in every process listing. */
    let systemFile = "";
    if (opts.system?.trim()) {
      try {
        const where = fs.mkdtempSync(path.join(os.tmpdir(), "autora-system-"));
        systemFile = path.join(where, "system.md");
        fs.writeFileSync(systemFile, opts.system, { mode: 0o600 });
      } catch {
        systemFile = "";
      }
    }
    const dropSystem = () => {
      if (systemFile) fs.rmSync(path.dirname(systemFile), { recursive: true, force: true });
    };
    const prompt = opts.system?.trim() && !systemFile ? `${opts.system}\n\n---\n\n${opts.prompt}` : opts.prompt;

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(ready.path, vendorArgs({ ...opts, prompt }, form, jsonl, systemFile), {
        cwd: opts.cwd,
        env: { ...vendorEnv(), ...opts.env },
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (err: any) {
      finish({ ...base, reason: "not_installed", message: redact(String(err?.message ?? err)), durationMs: Date.now() - started });
      return;
    }

    const hard = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, opts.hardTimeoutMs ?? 15 * 60_000);

    const onAbort = () => {
      timedOut = false;
      child.kill("SIGKILL");
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    const split = lineSplitter((line) => {
      const parsed = parseLine(line);
      if (!parsed) return;
      /* Text held back for coalescing goes out before anything else it said: a tool step sent ahead of the words written
         before it split a sentence in two, its first half after the step and its end in a reply of its own. */
      if (parsed.type !== "delta") flush();
      if (parsed.type === "delta") pushDelta(redact(parsed.text));
      else if (parsed.type === "status") opts.onStatus?.(redact(parsed.text));
      else if (parsed.type === "tool") {
        opts.onTool?.(redact(parsed.name), redact(parsed.detail));
        /* One finished line for the transcript: the verb and what it acted on, the same shape the agent's own
           tool cells take, so a delegate's work reads like any other. */
        const said = [redact(parsed.name), redact(parsed.detail)].filter(Boolean).join(" ").trim();
        if (said) opts.onStep?.(said);
      }
      else if (parsed.type === "result") {
        /* The result carries the whole answer. When text already streamed,
           it is the same answer again and only its files and usage are news;
           when nothing streamed, this is the answer. */
        if (!text) pushDelta(redact(parsed.text));
        if (parsed.files.length) files = parsed.files;
        if (parsed.usage) usage = parsed.usage;
        if (parsed.session) session = parsed.session;
      } else if (parsed.type === "error") {
        failure = { reason: parsed.reason as FailureReason, message: redact(parsed.message) };
      }
    });

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", split);
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      /* Enough to classify a failure, never enough to grow without bound. */
      if (stderr.length < 4000) stderr += chunk;
    });

    child.on("error", (err: any) => {
      clearTimeout(hard);
      finish({
        ...base, reason: "not_installed", durationMs: Date.now() - started,
        message: redact(`Could not start ${ready.path}: ${err?.message ?? err}`),
      });
    });

    child.on("close", (code) => {
      clearTimeout(hard);
      /* A last line with no newline after it is still a line: held by the splitter, it was lost. */
      split("\n");
      flush();
      const durationMs = Date.now() - started;
      const ok = code === 0 && !timedOut && !failure;
      if (ok) return finish({ ...base, ok: true, text, files, usage, durationMs, exitCode: code, streamed, ...(session ? { session } : {}) });

      /* An explicit error line gives the reason; what it said is folded into
         the sentence, because the person needs both: which failure it was, and
         the vendor's own words for it. A reason the wrapper calls "other" is
         re-read from what it printed, which is how a 401 it did not label
         still comes out as a sign-in problem. */
      const why = failure
        ? (() => {
          const classified = failureOf(code, stderr, failure.message, timedOut);
          const reason = failure.reason !== "other" ? failure.reason : classified.reason;
          /* What the error line said is what the person needs to read, so it is
             in the sentence even when the wrapper gave no exit-code clue. */
          return { reason, message: sentenceFor(reason, failure.message) };
        })()
        : failureOf(code, stderr, text, timedOut);
      /* What it managed to say before it failed is kept: a timeout halfway
         through an answer is worth more than nothing. */
      finish({
        ...base, ok: false, text, files, usage, durationMs, exitCode: code,
        reason: why.reason, message: why.message, streamed,
      });
    });

    /* The prompt goes in on stdin, so nothing the person asked can be read as
       an option by the wrapper's own argument parser. A wrapper that exits
       without reading it writes EPIPE back, which must not reach the server:
       an unhandled stdin error would take the whole process down mid-turn. */
    child.stdin?.on("error", () => undefined);
    try {
      child.stdin?.end(form === "stdin" ? prompt : "");
    } catch {
      /* The wrapper took no stdin: it will say so on its own. */
    }
  });
}
