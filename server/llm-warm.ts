/**
 * One long-lived Antigravity `agy` process per chat, so a Gemini turn does not start a CLI from cold every message.
 *
 * `agy --output-format stream-json --input-format stream-json` stays running and reads one NDJSON message per turn on its
 * stdin: {"type":"user","event":"user","message":{"role":"user","content":"..."}}. It keeps the conversation, and the
 * vendor's own prompt cache warms on the next turn, so a follow-up answer comes back in about two seconds where a fresh
 * process took six to thirteen. Measured on this box, 2026-12-16: turn 1 6.0s, turn 2 8.5s, turn 3 1.6s.
 *
 * Only used where the wrapper is Autora's own and agy is installed (vendor.ts vendorKeepsConversation); anything else, and
 * any failure to start, falls back to the wrapper the delegate path uses (server/vendor.ts runVendor).
 *
 * The stream it prints is agy's own (`init` / `step_update` / `result`), mapped to the vendor JSON Lines contract by the
 * same rules the wrapper's mapper uses (/data/bin/vendor-lines.js, server/delegates/gemini-call.mjs): text_delta pieces are
 * deltas, a tool step is a tool line, the result carries the answer when nothing streamed and the usage always.
 */

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cliHome, cliPath } from "./clibin";
import { lineSplitter, parseLine, redact, vendorEnv } from "./vendor";

/** What one turn of the warm process came back with: the vendor contract's shape. */
export interface WarmTurn {
  ok: boolean;
  text: string;
  usage: Record<string, number> | null;
  /** The CLI's own conversation id, if it named one. */
  session: string;
  reason: string | null;
  message: string;
  streamed: boolean;
}

interface WarmOptions {
  /** The chat's key: one process per chat. */
  key: string;
  /** What to ask it this turn. */
  prompt: string;
  cwd: string;
  model?: string;
  write?: boolean;
  system?: string;
  env?: Record<string, string>;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onStep?: (text: string) => void;
  timeoutMs: number;
}

interface Warm {
  child: ChildProcess;
  /** What the process was started with: a turn that asks for something else restarts it. */
  signature: string;
  cwd: string;
  /** The conversation is carried by the process itself, so the system prompt goes once, at its start. */
  started: boolean;
  busy: boolean;
  lastUsed: number;
}

const warm = new Map<string, Warm>();
/** A chat left alone this long gives its process back: an idle CLI holds memory for nothing. */
const IDLE_MS = 10 * 60_000;
let reaper: NodeJS.Timeout | null = null;

function reap(): void {
  const now = Date.now();
  for (const [key, w] of warm) {
    if (w.busy) continue;
    if (now - w.lastUsed < IDLE_MS) continue;
    try {
      w.child.kill("SIGKILL");
    } catch {
      /* Already gone. */
    }
    warm.delete(key);
  }
  if (!warm.size && reaper) {
    clearInterval(reaper);
    reaper = null;
  }
}

function keepReaper(): void {
  if (reaper) return;
  reaper = setInterval(reap, 60_000);
  reaper.unref?.();
}

/** Stop a chat's process (the chat was deleted, or the person pressed Stop). */
export function stopWarm(key: string): void {
  const w = warm.get(key);
  if (!w) return;
  try {
    w.child.kill("SIGKILL");
  } catch {
    /* Already gone. */
  }
  warm.delete(key);
}

/** Stop every warm process (the server is shutting down). */
export function stopAllWarm(): void {
  for (const key of [...warm.keys()]) stopWarm(key);
}

/** Can a warm process carry this turn at all? Only where agy is installed and the wrapper is Autora's own. */
export function warmReady(): boolean {
  return Boolean(cliPath("agy"));
}

/** The environment the CLI runs in: the wrapper's own (vendorEnv), with the chat's bridge variables on top. */
function envOf(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...vendorEnv(), ...(extra ?? {}) };
  /* agy keeps its sign-in under the CLI's HOME; the wrapper sets the same one. */
  if (!env.HOME) env.HOME = cliHome();
  return env;
}

/** The standing instructions, as agy takes them: ahead of the first message of the process (agy has no system prompt). */
function withSystem(system: string | undefined, prompt: string): string {
  const head = (system ?? "").trim();
  return head ? `${head}\n\n---\n\n${prompt}` : prompt;
}

/** One turn through the warm process, starting it if this chat has none yet. */
export async function warmTurn(opts: WarmOptions): Promise<WarmTurn> {
  const agy = cliPath("agy");
  const base: WarmTurn = { ok: false, text: "", usage: null, session: "", reason: null, message: "", streamed: false };
  if (!agy) return { ...base, reason: "not_installed", message: "Antigravity's agy is not installed here." };

  /* A turn that asks for a different model, folder or permissions is a different process: the CLI takes them at its start
     and cannot change them mid-conversation. The standing instructions and the bridge token are NOT part of this: the
     instructions are sent once at the process's first turn and change every turn (the memory index and what was recalled
     are in them), and the bridge token is new every turn, so including either restarted the process on every message and
     lost the conversation with it. The bridge file is rewritten each turn instead (registerBridge below), which is how a
     later turn's token reaches the server agy starts for it. */
  const signature = JSON.stringify([opts.model ?? "", opts.write ? 1 : 0, opts.cwd]);
  let w = warm.get(opts.key);
  if (w && w.signature !== signature) {
    stopWarm(opts.key);
    w = undefined;
  }
  /* Autora's own tools, when the turn offers them: agy takes an MCP server only from its global config file. Rewritten on
     every turn, because the bridge token is new each turn. */
  if (opts.env?.AUTORA_BRIDGE_URL && opts.env?.AUTORA_BRIDGE_TOKEN) registerBridge(opts.env.AUTORA_BRIDGE_URL, opts.env.AUTORA_BRIDGE_TOKEN);
  if (!w) {
    const created = start(agy, opts, signature);
    if (!created.ok) return { ...base, reason: created.reason, message: created.message };
    w = created.warm;
    warm.set(opts.key, w);
    keepReaper();
  }
  w.lastUsed = Date.now();
  w.busy = true;
  try {
    return await turn(w, opts);
  } finally {
    w.busy = false;
    w.lastUsed = Date.now();
  }
}

/** Start one agy in its multi-turn stream mode. */
function start(agy: string, opts: WarmOptions, signature: string): { ok: true; warm: Warm } | { ok: false; reason: string; message: string } {
  const args = ["--output-format", "stream-json", "--input-format", "stream-json", "--mode", opts.write ? "accept-edits" : "plan"];
  if (opts.model) args.push("--model", opts.model);
  if (opts.write) args.push("--dangerously-skip-permissions");
  let child: ChildProcess;
  try {
    child = spawn(agy, args, { cwd: opts.cwd, env: envOf(opts.env), stdio: ["pipe", "pipe", "pipe"] });
  } catch (err: any) {
    return { ok: false, reason: "not_installed", message: redact(`Could not start agy: ${err?.message ?? err}`) };
  }
  const w: Warm = { child, signature, cwd: opts.cwd, started: false, busy: false, lastUsed: Date.now() };
  child.on("error", () => {
    if (warm.get(opts.key) === w) warm.delete(opts.key);
  });
  child.on("close", () => {
    if (warm.get(opts.key) === w) warm.delete(opts.key);
  });
  /* A process that dies while nothing is reading it must not take the server down with it. */
  child.stdin?.on("error", () => undefined);
  return { ok: true, warm: w };
}

/** Send one message and collect the answer, the way the wrapper's stream contract reports it. */
function turn(w: Warm, opts: WarmOptions): Promise<WarmTurn> {
  const base: WarmTurn = { ok: false, text: "", usage: null, session: "", reason: null, message: "", streamed: false };
  const child = w.child;
  if (!child.stdin || child.killed || child.exitCode !== null) {
    return Promise.resolve({ ...base, reason: "other", message: "the agy process had already stopped" });
  }
  const prompt = w.started ? opts.prompt : withSystem(opts.system, opts.prompt);
  w.started = true;
  return new Promise<WarmTurn>((done) => {
    let settled = false;
    let text = "";
    let usage: Record<string, number> | null = null;
    let session = "";
    let failure: { reason: string; message: string } | null = null;
    let streamed = false;
    let stderr = "";
    const finish = (result: WarmTurn) => {
      if (settled) return;
      settled = true;
      clearTimeout(hard);
      opts.signal?.removeEventListener("abort", onAbort);
      child.stdout?.off("data", split);
      child.stderr?.off("data", onErr);
      done(result);
    };
    const onAbort = () => {
      /* Stop is the person ending this turn: the process itself is no use afterwards (it is mid-answer). */
      stopWarm(opts.key);
      finish({ ...base, reason: "other", message: "stopped" });
    };
    const onErr = (chunk: string) => {
      if (stderr.length < 4000) stderr += chunk;
    };
    const hard = setTimeout(() => {
      stopWarm(opts.key);
      finish({ ...base, reason: "timeout", message: "It ran out of time and was stopped." });
    }, opts.timeoutMs);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    if (opts.signal?.aborted) return onAbort();

    const split = lineSplitter((line) => {
      let raw: any;
      try {
        raw = JSON.parse(line);
      } catch {
        return;
      }
      if (!raw || typeof raw !== "object") return;
      if (raw.event === "init" && raw.init) {
        if (raw.conversation_id) session = String(raw.conversation_id);
        return;
      }
      if (raw.event === "step_update" && raw.step_update) {
        const s = raw.step_update;
        if (s.conversation_id) session = String(s.conversation_id);
        if (typeof s.text_delta === "string" && s.text_delta) {
          streamed = true;
          text += s.text_delta;
          opts.onDelta?.(redact(s.text_delta));
        } else if (s.step_type === "tool" && s.state === "ACTIVE") {
          const name = String(s.tool_name || (s.tool_info && s.tool_info.name) || "tool");
          const inp = (s.tool_info && s.tool_info.parameters) || {};
          const what = inp.file_path || inp.path || inp.Path || inp.absolute_path || inp.pattern || inp.command || inp.CommandLine || inp.query || inp.url || "";
          const said = [redact(name), what ? ` ${redact(String(what)).slice(0, 120)}` : ""].join("").trim();
          if (said) opts.onStep?.(said);
        }
        return;
      }
      if (raw.event === "result" && raw.result) {
        const r = raw.result;
        if (r.conversation_id) session = String(r.conversation_id);
        if (typeof r.response === "string" && r.response.trim() && !text.trim()) {
          text = r.response;
          opts.onDelta?.(redact(r.response));
        }
        if (r.usage && typeof r.usage === "object") {
          const u: Record<string, number> = {};
          for (const [k, v] of Object.entries(r.usage)) {
            const n = Number(v);
            if (Number.isFinite(n)) u[k] = n;
          }
          if (Object.keys(u).length) usage = u;
        }
        if (r.status && r.status !== "SUCCESS") {
          const why = `${r.status}${r.error ? `: ${r.error}` : ""}`;
          failure = { reason: /rate.?limit|quota|429/i.test(why) ? "rate_limit" : /auth|sign|login|credential|expired/i.test(why) ? "auth" : "other", message: redact(why) };
        }
        /* The turn is over: the process stays up for the next one. */
        const ok = !failure;
        finish({
          ok, text, usage, session, streamed,
          reason: failure?.reason ?? null,
          message: failure ? failure.message : ok ? "" : redact(stderr.trim() || "the CLI stopped without an answer"),
        });
      }
    });
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", split);
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", onErr);
    try {
      child.stdin!.write(`${JSON.stringify({ type: "user", event: "user", message: { role: "user", content: prompt } })}\n`);
    } catch (err: any) {
      finish({ ...base, reason: "other", message: redact(String(err?.message ?? err)) });
    }
  });
}

/** Name Autora's bridge in agy's global MCP file, keeping every other server it holds (the wrapper does the same). */
function registerBridge(url: string, token: string): void {
  const file = path.join(cliHome(), ".gemini", "config", "mcp_config.json");
  let config: any = {};
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err: any) {
    if (err?.code !== "ENOENT") return;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return;
  const script = path.join(path.dirname(new URL(import.meta.url).pathname), "delegates", "autora-mcp.mjs");
  const entry = { command: process.execPath, args: [script], env: { AUTORA_BRIDGE_URL: url, AUTORA_BRIDGE_TOKEN: token }, timeoutSeconds: 600 };
  const servers = config.mcpServers && typeof config.mcpServers === "object" ? config.mcpServers : {};
  if (JSON.stringify(servers.autora) === JSON.stringify(entry)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ ...config, mcpServers: { ...servers, autora: entry } }, null, 2)}\n`);
    fs.renameSync(tmp, file);
  } catch {
    /* No bridge then: the turn still runs with the CLI's own tools. */
  }
}

/** A temp file only this user can read (agy's private bridge file is named in its environment). */
export function privateFile(name: string, text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-warm-"));
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* Not fatal. */
  }
  const file = path.join(dir, name);
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
}

/* parseLine is re-exported so a caller that already has a vendor line can read it the same way; it is not used here. */
export { parseLine };
