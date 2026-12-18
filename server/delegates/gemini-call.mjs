#!/usr/bin/env node
/**
 * Hands a job to Gemini, signed in as the person, and speaks server/vendor.ts's stream contract back.
 *
 * Two CLIs can carry it, and the first one found is used:
 *
 * - Antigravity's `agy`, where a box has installed it (often in /data/bin). `agy -p ... --output-format stream-json` prints
 *   `{"event":"step_update",...}` lines and a closing `{"event":"result",...}`.
 * - Google's `gemini`, which the image ships and Settings can sign in (server/cli-signin.ts). `gemini -p ... -o stream-json`
 *   prints `message`s from the model (with `delta` pieces), the `tool_use` it makes, and a `result`.
 *
 * Both shapes are read by one parser, and a line that is not JSON is answer text, so an older CLI that only prints plain text
 * still works. Without --write nothing is approved for it to run; with it, edits are approved. For `gemini` the folder is trusted
 * for the run (`--skip-trust`): otherwise the CLI quietly drops back to approving every edit by hand, and with nobody there to
 * approve, a write turn stalls.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { autoraBridge, brief, emit, fail, onPath, privateFile, readOptions, reasonOf, runCli } from "./common.mjs";

const opts = await readOptions(process.argv.slice(2));
const agy = onPath("agy");
/* The chat's conversation, kept by agy between turns (server/llm-cli.ts): carried on with --conversation, it is sent only what
   is new. Every Gemini turn used to start agy afresh with Autora's whole instructions and the whole chat in front of the
   message, re-read before each answer (the person, 2026-12-16: "Gemini takes forever"). A UUID only. Google's gemini keeps no
   conversation this way, so it starts afresh every turn as before. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const resume = agy && UUID.test(opts.resume) ? opts.resume : "";
/* Neither Gemini CLI takes standing instructions beside the prompt, so a system file goes ahead of it -- on a new conversation
   only: a carried-on one already has them at its start. */
if (opts.systemFile && !resume) {
  const system = fs.readFileSync(opts.systemFile, "utf8").trim();
  if (system) opts.prompt = `${system}\n\n---\n\n${opts.prompt}`;
}
const bin = agy ?? onPath("gemini");
if (!bin) fail("not_installed", "Neither the Gemini CLI (npm install -g @google/gemini-cli) nor Antigravity's agy is installed here.");

// A long prompt goes on standard input (the command line has a limit); `-p` then only says what to do with it.
const long = opts.prompt.length > 60_000;
const ask = long ? "Do what is asked above." : opts.prompt;
const args = [];
if (agy) {
  args.push("-p", ask, "--output-format", "stream-json");
  /* agy names its models with the effort tier on the end (gemini-4-hydrogen-high) and refuses --effort beside one
     ("--effort is not supported for model ..."), so the effort asked for goes into the name instead. Retired
     gemini-3.8-flash-* ids are folded forward to the current line. */
  const fold = (m) => m.replace(/^gemini-3\.8-flash-/, "gemini-4-hydrogen-");
  const want = opts.effort === "max" ? "xhigh" : opts.effort;
  let model = fold(opts.model ?? "");
  if (model && want && /-(?:xhigh|high|medium|low)$/.test(model)) model = model.replace(/-(?:xhigh|high|medium|low)$/, `-${want}`);
  if (model) args.push("--model", model);
  if (resume) args.push("--conversation", resume);
  // Nobody is there to approve an edit, so it approves its own; without this a write turn stalls on a prompt.
  if (opts.write) args.push("--dangerously-skip-permissions");
  if (opts.cwd) args.push("--add-dir", opts.cwd);
  /* Autora's own tools, when the turn offers them. agy takes MCP servers only from its global file (or a file in the project
     folder, which would leave one in the person's work), so the global file names Autora's bridge once -- the program, never a
     turn's address or token, so runs side by side never overwrite each other there -- and each run's address and token go in
     a private file of its own, named in agy's environment, which the server agy starts inherits. Edits are approved for a
     chat turn (above), which approves the bridge's tools with them; Autora runs its own checks on each call. */
  const bridge = autoraBridge();
  if (bridge && registerAgyBridge(bridge)) {
    process.env.AUTORA_BRIDGE_FILE = privateFile("bridge.json", JSON.stringify({ url: bridge.env.AUTORA_BRIDGE_URL, token: bridge.env.AUTORA_BRIDGE_TOKEN }));
  }
} else {
  args.push("-p", ask, "-o", "stream-json");
  /* Antigravity names its models with the effort on the end (gemini-4-hydrogen-high); `gemini` does not know those names and
     would refuse the turn, so it is left to pick its own model then. */
  if (opts.model && !/-(?:xhigh|high|medium|low)$/.test(opts.model)) args.push("-m", opts.model);
  /* Its own tools without asking, commands included, as Claude Code (claude-call.mjs): auto_edit refused every shell command,
     with nobody there to approve one. A chat in Ask mode keeps to edits. */
  if (opts.write) args.push("--approval-mode", process.env.AUTORA_ASK_FIRST === "1" ? "auto_edit" : "yolo", "--skip-trust");
  /* Autora's own tools, when the turn offers them: an MCP server in a settings file of its own for this run (the CLI takes no
     server on its command line), trusted, since Autora runs its own checks on each call. */
  const bridge = autoraBridge();
  if (bridge) {
    process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH = privateFile("settings.json", JSON.stringify({
      mcpServers: { autora: { ...bridge, timeout: 600_000, trust: true } },
    }));
  }
}

/** Name Autora's bridge in agy's global MCP file (under the CLI's HOME, where its sign-in is), keeping every other server the
    file holds. Written only when it says something else, and whole (a new file renamed over the old), so an agy starting at
    that moment never reads half of it. A file that is not JSON is the person's to fix, not overwritten: no bridge then. */
function registerAgyBridge(bridge) {
  const home = process.env.AUTORA_DELEGATE_HOME || os.homedir();
  const file = path.join(home, ".gemini", "config", "mcp_config.json");
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err?.code !== "ENOENT") return false;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return false;
  const entry = { command: bridge.command, args: bridge.args, timeoutSeconds: 600 };
  const servers = config.mcpServers && typeof config.mcpServers === "object" ? config.mcpServers : {};
  if (JSON.stringify(servers.autora) === JSON.stringify(entry)) return true;
  const next = { ...config, mcpServers: { ...servers, autora: entry } };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** agy's call to one of the bridge's tools, under the name Claude Code gives it (mcp__autora__<tool>), so the chat knows it for
    Autora's own and shows it once. agy calls an MCP tool through call_mcp_tool {ServerName, ToolName, Arguments}, or, for one
    it loaded up front, as mcp_<server>_<tool>. Anything else is as agy named it. */
function agyTool(name, input) {
  if (name === "call_mcp_tool" && input?.ServerName === "autora" && typeof input.ToolName === "string") {
    return { name: `mcp__autora__${input.ToolName}`, input: input.Arguments ?? {} };
  }
  const eager = /^mcp_autora_(.+)$/.exec(name);
  return eager ? { name: `mcp__autora__${eager[1]}`, input } : { name, input };
}

let answer = "";
let usage = null;
let problem = "";
/** agy's id for this conversation (on every step and on the result), handed back so the next turn carries it on. */
let conversation = "";
const edited = new Set();
/** agy's tool steps already shown: one step is reported ACTIVE and again DONE. */
const toolSteps = new Set();

const toolCall = (name, input) => {
  /* Both: the status is the line the bubble keeps saying while it works, the tool line is the step in the chat. */
  emit({ type: "status", text: brief(name, input) });
  emit({ type: "tool", name, detail: brief("", input) });
  const file = input?.file_path ?? input?.path ?? input?.Path ?? input?.absolute_path;
  if (typeof file === "string" && /write|edit|replace/i.test(name)) edited.add(file);
};
const say = (text) => { answer += text; emit({ type: "delta", text }); };

const line = (raw) => {
  const text = raw.replace(/\r$/, "");
  if (!text.trim()) return;
  let event = null;
  try { event = JSON.parse(text); } catch { /* plain text */ }
  if (!event || typeof event !== "object") { say(`${text}\n`); return; }

  /* agy (its headless docs): a response streams as ACTIVE text_delta pieces and closes with a DONE that carries the last
     piece, and a short one is a single DONE holding all of it. Every piece is said as it comes, whatever the state: read
     from ACTIVE alone, the last piece of every answer was lost, and a one-piece answer waited for the result to arrive whole.
     The result repeats the answer, so it only fills in when no piece came. A tool step can be seen first, or only, once
     DONE: it is shown the first time its step appears. */
  if (typeof event.conversation_id === "string") conversation = event.conversation_id;
  if (event.event === "step_update") {
    const step = event.step_update ?? {};
    if (typeof step.conversation_id === "string") conversation = step.conversation_id;
    if (step.step_type === "agent_response" && typeof step.text_delta === "string" && step.text_delta) say(step.text_delta);
    if (step.step_type === "tool") {
      const key = step.step_index ?? `${step.tool_name}:${JSON.stringify(step.tool_info?.parameters ?? {})}`;
      if (!toolSteps.has(key)) {
        toolSteps.add(key);
        const called = agyTool(step.tool_name ?? step.tool_info?.name ?? "tool", step.tool_info?.parameters ?? {});
        toolCall(called.name, called.input);
      }
    }
    return;
  }
  if (event.event === "result") {
    const r = event.result ?? {};
    if (typeof r.conversation_id === "string") conversation = r.conversation_id;
    if (typeof r.response === "string" && r.response.trim() && !answer.trim()) say(r.response);
    const u = r.usage;
    if (u && typeof u === "object") usage = { input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0 };
    if (r.status && r.status !== "SUCCESS") problem = r.error ?? String(r.status);
    return;
  }
  if (event.event === "error") { problem = event.message ?? event.error ?? "the CLI reported an error"; return; }
  if (event.event) return;

  // gemini
  if (event.type === "message" && event.role === "assistant" && typeof event.content === "string") say(event.content);
  else if (event.type === "tool_use") toolCall(event.tool_name ?? event.name ?? "tool", event.parameters ?? event.input ?? {});
  else if (event.type === "result") {
    const s = event.stats;
    if (s && typeof s === "object") usage = { input_tokens: s.input_tokens ?? s.input ?? 0, output_tokens: s.output_tokens ?? s.output ?? 0 };
    if (event.status && event.status !== "success") problem = event.error?.message ?? String(event.status);
  } else if (event.type === "error") problem = event.message ?? event.error?.message ?? "gemini reported an error";
};

const done = await runCli({ bin, args, input: long ? opts.prompt : null, cwd: opts.cwd, timeoutMs: opts.timeoutMs, onLine: line });
if (done.timedOut) fail("timeout", "It ran out of time and was stopped.");
if (done.spawnFailed) fail("not_installed", done.stderr);
if (problem) fail(reasonOf(problem), problem);
if (done.code !== 0 && !answer.trim()) {
  const said = done.stderr.trim() || "the CLI stopped without an answer.";
  fail(reasonOf(said), said);
}
emit({ type: "result", text: answer.trim(), ...(edited.size ? { files: [...edited] } : {}), ...(usage ? { usage } : {}), ...(UUID.test(conversation) ? { session: conversation } : {}) });
