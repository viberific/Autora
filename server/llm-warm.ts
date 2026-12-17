/**
 * One long-lived Antigravity `agy` process per chat, so a Gemini turn does not start a CLI from cold every message.
 *
 * `agy --output-format stream-json --input-format stream-json` stays running and reads one NDJSON message per turn on its
 * stdin: {"type":"user","event":"user","message":{"role":"user","content":"..."}}. It keeps the conversation, and the
 * vendor's own prompt cache warms on the next turn, so a follow-up answer comes back in about two seconds where a fresh
 * process took six to thirteen. Measured on this box, 2026-12-16: turn 1 6.0s, turn 2 8.5s, turn 3 1.6s.
 *
 * Only used where agy is installed and its own `--help` lists `--input-format` (an older agy, or a stand-in, falls back to
 * the wrapper the delegate path uses, server/vendor.ts runVendor).
 *
 * The stream it prints is agy's own (`init` / `step_update` / `result`), mapped to the vendor JSON Lines contract by the
 * same rules the wrapper's mapper uses (server/delegates/gemini-call.mjs): text_delta pieces are deltas, a tool step is a
 * tool line, the result carries the answer when nothing streamed and the usage always.
 */

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cliHome, cliPath } from "./clibin";
import { lineSplitter, redact, vendorEnv } from "./vendor";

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

export interface WarmOptions {
  /** The chat's key: one process per chat. */
  key: string;
  /** The new message alone (the process already holds the chat before it). */
  prompt: string;
  /** The whole conversation with the instructions, for a process that has just started. */
  fullPrompt: string;
  cwd: string;
  model?: string;
  write?: boolean;
  system?: string;
  /** Autora's own tools for this turn (server/clibridge.ts): the bridge's address and one-turn token. */
  bridge?: { url: string; token: string };
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onStep?: (text: string) => void;
  timeoutMs: number;
}

interface Warm {
  child: ChildProcess;
  /** What the process was started with: a turn that asks for something else restarts it. */
  signature: string;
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

/** Whether agy can carry a warm process at all: installed, and its own help lists `--input-format`. Asked once. */
let capable: boolean | null = null;
export function warmReady(): boolean {
  if (capable !== null) return capable;
  const agy = cliPath("agy");
  if (!agy) {
    capable = false;
    return false;
  }
  const said = spawnSync(agy, ["--help"], { encoding: "utf8", timeout: 10_000, env: vendorEnv() });
  capable = /--input-format/.test(`${said.stdout ?? ""}${said.stderr ?? ""}`);
  return capable;
}

/** The environment the CLI runs in: the wrapper's own (vendorEnv), with the chat's bridge file on top. */
function envOf(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...vendorEnv(), ...(extra ?? {}) };
  if (!env.HOME) env.HOME = cliHome();
  return env;
}

/** The standing instructions, as agy takes them: ahead of the first message of the process (agy has no system prompt). */
function withSystem(system: string | undefined, prompt: string): string {
  const head = (system ?? "").trim();
  return head ? `${head}\n\n---\n\n${prompt}` : prompt;
}

/** Where the autora-mcp.mjs script is: beside the server (a checkout) or in dist/delegates (the image). */
function mcpScript(): string {
  for (const dir of [path.join(process.cwd(), "dist", "delegates"), path.join(process.cwd(), "server", "delegates")]) {
    const file = path.join(dir, "autora-mcp.mjs");
    if (fs.existsSync(file)) return file;
  }
  return path.join(process.cwd(), "dist", "delegates", "autora-mcp.mjs");
}

/** Name Autora's bridge in agy's global MCP file, keeping every other server it holds (the wrapper does the same). */
function registerBridge(): boolean {
  const file = path.join(cliHome(), ".gemini", "config", "mcp_config.json");
  let config: Record<string, unknown> = {};
  try {
    const raw = fs.readFileSync(file, "utf8");
    config = raw.trim() ? JSON.parse(raw) : {};
  } catch (err: any) {
    if (err?.code !== "ENOENT") return false;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return false;
  const entry = { command: process.execPath, args: [mcpScript()], timeoutSeconds: 600 };
  const servers = config.mcpServers && typeof config.mcpServers === "object" ? (config.mcpServers as Record<string, unknown>) : {};
  if (JSON.stringify(servers.autora) === JSON.stringify(entry)) return true;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ ...config, mcpServers: { ...servers, autora: entry } }, null, 2)}\n`);
    fs.renameSync(tmp, file);
    return true;
  } catch {
    /* No bridge then: the turn still runs with the CLI's own tools. */
  }
  return false;
}

/** A per-chat file the MCP server re-reads on every call, so the turn's own token reaches it (autora-mcp.mjs). */
function bridgeFile(key: string, bridge: { url: string; token: string }): string {
  const dir = path.join(cliHome(), ".autora-run");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
  const file = path.join(dir, `warm-bridge-${id}.json`);
  fs.writeFileSync(file, JSON.stringify({ url: bridge.url, token: bridge.token }), { mode: 0o600 });
  return file;
}

/** One turn through the warm process, starting it if this chat has none yet. */
export async function warmTurn(opts: WarmOptions): Promise<WarmTurn> {
  const agy = cliPath("agy");
  const base: WarmTurn = { ok: false, text: "", usage: null, session: "", reason: null, message: "", streamed: false };
  if (!agy) return { ...base, reason: "not_installed", message: "Antigravity's agy is not installed here." };

  /* A turn that asks for a different model, folder, permissions or bridge state is a different process: the CLI takes them
     at its start and cannot change them mid-conversation. The bridge token is not part of it: the MCP server re-reads it. */
  const signature = JSON.stringify([opts.model ?? "", opts.write ? 1 : 0, opts.cwd, opts.bridge ? 1 : 0]);
  let w = warm.get(opts.key);
  if (w && w.signature !== signature) {
    stopWarm(opts.key);
    w = undefined;
  }
  let fresh = false;
  if (!w) {
    const env: Record<string, string> = {};
    if (opts.bridge) {
      if (registerBridge()) env.AUTORA_BRIDGE_FILE = bridgeFile(opts.key, opts.bridge);
    }
    const created = start(agy, opts, signature, env);
    if (!created.ok) return { ...base, reason: created.reason, message: created.message };
    w = created.warm;
    warm.set(opts.key, w);
    keepReaper();
    fresh = true;
  } else if (opts.bridge) {
    /* The same chat, a new turn: its token is new, and the MCP server reads the file again on each call. */
    try {
      bridgeFile(opts.key, opts.bridge);
    } catch {
      /* The old token stays: the bridge refuses that call and the CLI carries on with its own tools. */
    }
  }
  w.lastUsed = Date.now();
  w.busy = true;
  try {
    return await turn(w, opts, fresh);
  } finally {
    w.busy = false;
    w.lastUsed = Date.now();
  }
}

/** Start one agy in its multi-turn stream mode. */
function start(agy: string, opts: WarmOptions, signature: string, env: Record<string, string>): { ok: true; warm: Warm } | { ok: false; reason: string; message: string } {
  const args = ["--output-format", "stream-json", "--input-format", "stream-json", "--mode", opts.write ? "accept-edits" : "plan"];
  if (opts.model) args.push("--model", opts.model);
  if (opts.write) args.push("--dangerously-skip-permissions");
  if (opts.cwd) args.push("--add-dir", opts.cwd);
  let child: ChildProcess;
  try {
    child = spawn(agy, args, { cwd: opts.cwd, env: envOf(env), stdio: ["pipe", "pipe", "pipe"] });
  } catch (err: any) {
    return { ok: false, reason: "not_installed", message: redact(`Could not start agy: ${err?.message ?? err}`) };
  }
  const w: Warm = { child, signature, started: false, busy: false, lastUsed: Date.now() };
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
function turn(w: Warm, opts: WarmOptions, fresh: boolean): Promise<WarmTurn> {
  const base: WarmTurn = { ok: false, text: "", usage: null, session: "", reason: null, message: "", streamed: false };
  const child = w.child;
  if (!child.stdin || child.killed || child.exitCode !== null) {
    return Promise.resolve({ ...base, reason: "other", message: "the agy process had already stopped" });
  }
  /* A process that has just started has none of the chat in it: it gets the instructions and the whole conversation. One
     that is already warm holds both, and is sent only the new message. */
  const prompt = fresh || !w.started ? withSystem(opts.system, opts.fullPrompt) : opts.prompt;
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
      child.off("close", onClose);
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
    const onClose = () => {
      if (settled) return;
      const why = stderr.trim();
      finish({
        ...base, text, usage, session, streamed,
        reason: why && /rate.?limit|quota|429/i.test(why) ? "rate_limit" : why && /sign|login|auth|credential|expired/i.test(why) ? "auth" : "other",
        message: redact(why || "the agy process stopped without an answer"),
      });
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
    child.on("close", onClose);
    try {
      child.stdin!.write(`${JSON.stringify({ type: "user", event: "user", message: { role: "user", content: prompt } })}\n`);
    } catch (err: any) {
      finish({ ...base, reason: "other", message: redact(String(err?.message ?? err)) });
    }
  });
}
