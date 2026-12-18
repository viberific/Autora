/**
 * The bundled delegate wrappers (server/delegates/): Autora hands a job to the Claude Code or Gemini CLI through them, with
 * stand-ins for the CLIs here (a script that prints what the real one prints). What is checked is the translation into the
 * stream contract of server/vendor.ts, through the server's own runVendor: text streamed as it comes, the tools it called
 * shown as status, the result and its usage, the CLI's own refusals sorted into a sign-in or a wait, and a missing CLI said
 * to be missing rather than offered.
 *
 *   npx tsx tests/delegates.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-delegates-"));
const bin = path.join(dir, "bin");
const work = path.join(dir, "work");
fs.mkdirSync(bin);
fs.mkdirSync(work);
process.env.AUTORA_STATE_DIR = dir;
// The box's own bin folder (/data/bin in the image): empty unless a test puts agy there.
const boxBin = path.join(dir, "boxbin");
fs.mkdirSync(boxBin);
process.env.AUTORA_BIN_DIR = boxBin;
// The CLIs' own home, where a run's private files go.
process.env.AUTORA_DELEGATE_HOME = path.join(dir, "home");
// The wrappers this server carries, not any the machine has set up.
delete process.env.AUTORA_CLAUDE_CLI;
delete process.env.AUTORA_GEMINI_CLI;
const realPath = process.env.PATH ?? "";

const stub = (name: string, body: string) => {
  const file = path.join(bin, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
};
const argvLog = path.join(dir, "argv.json");
const stdinLog = path.join(dir, "stdin.txt");

// A stand-in for `claude -p --output-format stream-json --verbose`: remembers how it was called, says two things, calls a tool, and
// finishes with a result carrying usage. CLAUDE_STUB picks another ending.
stub("claude", `
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify(process.argv.slice(2)));
{ const a = process.argv.slice(2), at = a.indexOf("--mcp-config");
  if (at >= 0) fs.writeFileSync(${JSON.stringify(argvLog + ".mcp")}, JSON.stringify({ file: a[at + 1], config: JSON.parse(fs.readFileSync(a[at + 1], "utf8")), timeout: process.env.MCP_TOOL_TIMEOUT, token: process.env.AUTORA_BRIDGE_TOKEN ?? null })); }
let input = ""; process.stdin.on("data", (c) => input += c); process.stdin.on("end", () => {
  fs.writeFileSync(${JSON.stringify(stdinLog)}, input);
  const say = (o) => console.log(JSON.stringify(o));
  const mode = process.env.CLAUDE_STUB || "ok";
  if (mode === "auth") { say({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login" }); return; }
  if (mode === "limit") { console.error("Claude usage limit reached. Your limit will reset at 9pm."); process.exit(1); }
  if (mode === "partial") {
    // --include-partial-messages: the words in pieces, then the finished message repeating them.
    const ev = (event) => say({ type: "stream_event", event });
    ev({ type: "message_start" });
    ev({ type: "content_block_delta", delta: { type: "text_delta", text: "Hel" } });
    ev({ type: "content_block_delta", delta: { type: "text_delta", text: "lo." } });
    say({ type: "assistant", message: { content: [{ type: "text", text: "Hello." }, { type: "tool_use", name: "Read", input: { file_path: "a.ts" } }] } });
    say({ type: "result", subtype: "success", is_error: false, result: "Hello." });
    return;
  }
  say({ type: "system", subtype: "init" });
  say({ type: "assistant", message: { content: [{ type: "text", text: "Looking at it. " }, { type: "tool_use", name: "Read", input: { file_path: "src/a.ts" } }] } });
  say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "src/a.ts" } }, { type: "text", text: "Done." }] } });
  say({ type: "result", subtype: "success", is_error: false, result: "Looking at it. Done.", usage: { input_tokens: 11, output_tokens: 7 }, total_cost_usd: 0.01 });
});`);
// A stand-in for `gemini -p ... -o stream-json`.
stub("gemini", `
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(argvLog + ".g")}, JSON.stringify(process.argv.slice(2)));
{ const file = process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH;
  if (file) fs.writeFileSync(${JSON.stringify(argvLog + ".gs")}, JSON.stringify({ file, settings: JSON.parse(fs.readFileSync(file, "utf8")) })); }
const say = (o) => console.log(JSON.stringify(o));
const mode = process.env.GEMINI_STUB || "ok";
if (mode === "plain") { console.log("an old CLI"); console.log("prints plain text"); process.exit(0); }
if (mode === "auth") { console.error("Error: Please sign in. Authentication required (401)"); process.exit(1); }
if (mode === "no-method") { console.error("Please set an Auth method in your ~/.gemini/settings.json or specify one of the following environment variables before running: GEMINI_API_KEY"); process.exit(41); }
say({ type: "init" });
say({ type: "message", role: "assistant", content: "Gemini says ", delta: true });
say({ type: "tool_use", tool_name: "read_file", parameters: { file_path: "README.md" } });
say({ type: "message", role: "assistant", content: "hello.", delta: true });
say({ type: "result", status: "success", stats: { input_tokens: 5, output_tokens: 3 } });`);

const { runVendor, vendorReady } = await import("../server/vendor");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const withCli = () => { process.env.PATH = `${bin}${path.delimiter}${realPath}`; };
const withoutCli = () => { process.env.PATH = path.join(dir, "empty"); };
const run = (id: "claude" | "gemini", extra: Record<string, unknown> = {}) => {
  const statuses: string[] = [];
  const deltas: string[] = [];
  return runVendor({ id, prompt: "check the code", cwd: work, onStatus: (s: string) => statuses.push(s), onDelta: (d: string) => deltas.push(d), ...extra } as never)
    .then((result) => ({ result, statuses, deltas }));
};

await test("the bundled wrapper is ready only when its CLI is installed", async () => {
  withoutCli();
  const missing = vendorReady("claude");
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /claude CLI is not installed/);
  assert.match(missing.detail, /npm install -g @anthropic-ai\/claude-code/);
  assert.equal(vendorReady("gemini").ok, false);
  withCli();
  assert.equal(vendorReady("claude").ok, true);
  assert.equal(vendorReady("gemini").ok, true);
});

await test("a missing CLI is said to be missing, not run", async () => {
  withoutCli();
  const { result } = await run("claude");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "not_installed");
});

await test("Claude: the prompt goes on standard input; the text streams, its tools show as status, the result has usage and what it edited", async () => {
  withCli();
  const { result, statuses, deltas } = await run("claude", { write: true, model: "sonnet" });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.text, "Looking at it. Done.");
  assert.ok(deltas.join("").includes("Looking at it."));
  assert.deepEqual(statuses, ["Read src/a.ts", "Edit src/a.ts"]);
  assert.deepEqual(result.usage && { in: result.usage.input_tokens, out: result.usage.output_tokens }, { in: 11, out: 7 });
  assert.ok(result.files.some((f: string) => f.endsWith("src/a.ts")), JSON.stringify(result.files));
  assert.equal(fs.readFileSync(stdinLog, "utf8"), "check the code");
  const argv = JSON.parse(fs.readFileSync(argvLog, "utf8")) as string[];
  assert.deepEqual(argv.slice(0, 4), ["-p", "--output-format", "stream-json", "--verbose"]);
  assert.ok(argv.includes("--model") && argv.includes("sonnet"));
  /* Its own commands too, unasked: under acceptEdits every command off Claude Code's read-only list was refused, with nobody
     there to approve it, and a chat turn said it could not run anything. */
  assert.deepEqual(argv.slice(argv.indexOf("--permission-mode"), argv.indexOf("--permission-mode") + 2), ["--permission-mode", "bypassPermissions"], "write lets it work");
});

await test("Claude in a chat that asks first may edit but not run its own commands", async () => {
  withCli();
  await run("claude", { write: true, env: { AUTORA_ASK_FIRST: "1" } });
  const argv = JSON.parse(fs.readFileSync(argvLog, "utf8")) as string[];
  assert.deepEqual(argv.slice(argv.indexOf("--permission-mode"), argv.indexOf("--permission-mode") + 2), ["--permission-mode", "acceptEdits"]);
  assert.ok(!argv.includes("bypassPermissions"));
});

await test("Claude streams its words as they are written, once each, with its effort and its instructions as a system prompt", async () => {
  withCli();
  process.env.CLAUDE_STUB = "partial";
  const { result, deltas, statuses } = await run("claude", { effort: "low", system: "Be brief." });
  delete process.env.CLAUDE_STUB;
  assert.equal(result.ok, true, result.message);
  assert.equal(deltas.join(""), "Hello.", "the finished message does not say it twice");
  assert.deepEqual(statuses, ["Read a.ts"]);
  const argv = JSON.parse(fs.readFileSync(argvLog, "utf8")) as string[];
  assert.ok(argv.includes("--include-partial-messages"));
  assert.deepEqual(argv.slice(argv.indexOf("--effort"), argv.indexOf("--effort") + 2), ["--effort", "low"]);
  assert.ok(argv.includes("--append-system-prompt-file"));
  assert.equal(fs.readFileSync(stdinLog, "utf8"), "check the code", "the instructions are not in the prompt");
});

await test("with a bridge open, Claude is handed Autora's tools as an MCP server, all allowed, in a file only it can read", async () => {
  withCli();
  const env = { AUTORA_BRIDGE_URL: "http://127.0.0.1:1/api/cli-bridge", AUTORA_BRIDGE_TOKEN: "tok" };
  const { result } = await run("claude", { write: true, env });
  assert.equal(result.ok, true, result.message);
  const seen = JSON.parse(fs.readFileSync(argvLog + ".mcp", "utf8"));
  const autora = seen.config.mcpServers.autora;
  assert.equal(autora.type, "stdio");
  assert.match(autora.args[0], /autora-mcp\.mjs$/);
  assert.deepEqual(autora.env, env);
  assert.ok(seen.file.startsWith(path.join(process.env.AUTORA_DELEGATE_HOME!, ".autora-run")), seen.file);
  assert.ok(!fs.existsSync(seen.file), "gone once the run ends");
  assert.equal(seen.timeout, "600000");
  assert.equal(seen.token, null, "the CLI itself, and its shell, are not given the token");
  const argv = JSON.parse(fs.readFileSync(argvLog, "utf8")) as string[];
  assert.ok(argv.includes("mcp__autora"));
  assert.ok(!argv.join(" ").includes("tok"), "the token is not on the command line");
  fs.rmSync(argvLog + ".mcp");
  await run("claude", { write: true });
  assert.ok(!fs.existsSync(argvLog + ".mcp"), "no bridge, no server");
});

await test("with a bridge open, Gemini is handed Autora's tools in a trusted settings file outside the temporary folder", async () => {
  withCli();
  const env = { AUTORA_BRIDGE_URL: "http://127.0.0.1:1/api/cli-bridge", AUTORA_BRIDGE_TOKEN: "tok" };
  const { result } = await run("gemini", { write: true, env });
  assert.equal(result.ok, true, result.message);
  const seen = JSON.parse(fs.readFileSync(argvLog + ".gs", "utf8"));
  const autora = seen.settings.mcpServers.autora;
  assert.equal(autora.trust, true);
  assert.deepEqual(autora.env, env);
  // Gemini skips a settings file with a world-writable folder above it, which /tmp is.
  assert.ok(seen.file.startsWith(path.join(process.env.AUTORA_DELEGATE_HOME!, ".autora-run")), seen.file);
  assert.ok(!fs.existsSync(seen.file));
});

await test("Claude without write may only read", async () => {
  withCli();
  await run("claude");
  const argv = JSON.parse(fs.readFileSync(argvLog, "utf8")) as string[];
  assert.ok(!argv.includes("acceptEdits") && !argv.includes("bypassPermissions") && !argv.includes("--permission-mode"));
  assert.deepEqual(argv.slice(argv.indexOf("--allowedTools"), argv.indexOf("--allowedTools") + 4), ["--allowedTools", "Read", "Glob", "Grep"]);
});

await test("Claude: a sign-in that has lapsed, and a limit that has been reached, are told apart", async () => {
  withCli();
  process.env.CLAUDE_STUB = "auth";
  const signedOut = (await run("claude")).result;
  assert.equal(signedOut.ok, false);
  assert.equal(signedOut.reason, "auth");
  assert.match(signedOut.message, /sign in under Settings/);
  process.env.CLAUDE_STUB = "limit";
  const limited = (await run("claude")).result;
  assert.equal(limited.reason, "rate_limit");
  delete process.env.CLAUDE_STUB;
});

await test("Gemini: its text streams, its tool shows as status, usage comes through, and a write may use its own tools unasked", async () => {
  withCli();
  const { result, statuses } = await run("gemini", { write: true });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.text, "Gemini says hello.");
  assert.deepEqual(statuses, ["read_file README.md"]);
  assert.deepEqual(result.usage && { in: result.usage.input_tokens, out: result.usage.output_tokens }, { in: 5, out: 3 });
  const argv = JSON.parse(fs.readFileSync(argvLog + ".g", "utf8")) as string[];
  assert.deepEqual(argv.slice(0, 4), ["-p", "check the code", "-o", "stream-json"]);
  assert.deepEqual(argv.slice(-3), ["--approval-mode", "yolo", "--skip-trust"]);
  // A chat that asks first: edits only, as before.
  await run("gemini", { write: true, env: { AUTORA_ASK_FIRST: "1" } });
  const asking = JSON.parse(fs.readFileSync(argvLog + ".g", "utf8")) as string[];
  assert.deepEqual(asking.slice(-3), ["--approval-mode", "auto_edit", "--skip-trust"]);
});

await test("Gemini: an Antigravity model name is not handed to the gemini CLI, which does not know it", async () => {
  withCli();
  await run("gemini", { model: "gemini-4-hydrogen-high" });
  const argv = JSON.parse(fs.readFileSync(argvLog + ".g", "utf8")) as string[];
  assert.ok(!argv.includes("-m"), argv.join(" "));
});

await test("Gemini: agy in the box's own bin folder (off PATH) is found, preferred, and its stream read", async () => {
  // Node on PATH for the wrapper itself, and neither CLI.
  process.env.PATH = path.dirname(process.execPath);
  const agy = path.join(boxBin, "agy");
  fs.writeFileSync(agy, `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(argvLog + ".a")}, JSON.stringify(process.argv.slice(2)));
const say = (o) => console.log(JSON.stringify(o));
say({ event: "init" });
say({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: "From " } });
say({ event: "step_update", step_update: { step_type: "tool", state: "ACTIVE", tool_name: "view_file", tool_info: { parameters: { Path: "a.md" } } } });
say({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: "agy." } });
say({ event: "result", result: { status: "SUCCESS", response: "From agy." } });
`, { mode: 0o755 });
  try {
    assert.equal(vendorReady("gemini").ok, true, "agy off PATH still counts");
    const { result, statuses } = await run("gemini", { write: true, model: "gemini-4-hydrogen-high" });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.text, "From agy.");
    assert.deepEqual(statuses, ["view_file a.md"]);
    const argv = JSON.parse(fs.readFileSync(argvLog + ".a", "utf8")) as string[];
    assert.ok(argv.includes("--model") && argv.includes("gemini-4-hydrogen-high"));
    /* agy refuses --effort beside a tiered model, so an effort asked for becomes the model's tier suffix. */
    await run("gemini", { model: "gemini-4-hydrogen-high", effort: "low" });
    const low = JSON.parse(fs.readFileSync(argvLog + ".a", "utf8")) as string[];
    assert.ok(low.includes("gemini-4-hydrogen-low"), low.join(" "));
    assert.ok(!low.includes("--effort"), low.join(" "));
    await run("gemini", { model: "gemini-3.8-flash-medium", effort: "xhigh" });
    const x = JSON.parse(fs.readFileSync(argvLog + ".a", "utf8")) as string[];
    assert.ok(x.includes("gemini-4-hydrogen-xhigh"), x.join(" "));
    assert.ok(!x.includes("--effort"), x.join(" "));
    assert.ok(argv.includes("--dangerously-skip-permissions"));
    withCli();
    await run("gemini");
    assert.ok(fs.existsSync(argvLog + ".a"), "with both, agy answers");
  } finally {
    fs.rmSync(agy);
  }
});

await test("Gemini: agy's answer streams as its docs send it -- the last piece on DONE, a tool seen only DONE, a short reply all in DONE", async () => {
  process.env.PATH = path.dirname(process.execPath);
  const agy = path.join(boxBin, "agy");
  /* The shapes in Antigravity's headless docs: a streamed response's ACTIVE pieces end with a DONE that carries the last one;
     a short response is a single DONE with all of it; a tool step may be seen only once it is DONE. The result repeats it. */
  fs.writeFileSync(agy, `#!${process.execPath}
const say = (o) => console.log(JSON.stringify(o));
say({ event: "init" });
say({ event: "step_update", step_update: { step_index: 1, step_type: "agent_response", state: "ACTIVE", text_delta: "Let me " } });
say({ event: "step_update", step_update: { step_index: 1, step_type: "agent_response", state: "DONE", text_delta: "look.\\n" } });
say({ event: "step_update", step_update: { step_index: 2, step_type: "tool", state: "DONE", tool_name: "view_file", tool_info: { name: "view_file", parameters: { Path: "a.md" }, output: "x" } } });
say({ event: "step_update", step_update: { step_index: 3, step_type: "agent_response", state: "DONE", text_delta: "It is fine.\\n" } });
say({ event: "result", result: { status: "SUCCESS", response: "Let me look.\\nIt is fine.\\n" } });
`, { mode: 0o755 });
  try {
    const { result, statuses, deltas } = await run("gemini");
    assert.equal(result.ok, true, result.message);
    assert.equal(result.text.trim(), "Let me look.\nIt is fine.");
    assert.equal(deltas.join(""), "Let me look.\nIt is fine.\n", "every piece streamed once, none waited for the result");
    assert.deepEqual(statuses, ["view_file a.md"], "a tool step seen only DONE is still shown, once");
  } finally {
    fs.rmSync(agy);
  }
});

await test("with a bridge open, agy is handed Autora's tools: its global MCP file names the bridge, the run's token reaches it, its calls show as Autora's", async () => {
  process.env.PATH = path.dirname(process.execPath);
  /* A stand-in for Autora's /api/cli-bridge: lists one tool, for the turn's token only. */
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      asked.push(`${req.headers.authorization} ${body}`);
      if (req.headers.authorization !== "Bearer tok-agy") { res.writeHead(401).end(JSON.stringify({ detail: "closed" })); return; }
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ tools: [{ name: "open_document", inputSchema: { type: "object" } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const home = process.env.AUTORA_DELEGATE_HOME!;
  const global = path.join(home, ".gemini", "config", "mcp_config.json");
  /* The person's own server in the same file: kept. */
  fs.mkdirSync(path.dirname(global), { recursive: true });
  fs.writeFileSync(global, JSON.stringify({ mcpServers: { github: { command: "npx", args: ["gh-mcp"] } } }));
  /* agy as far as the bridge goes: reads its global file, starts the autora server named there with its own environment,
     lists its tools, then calls one the way agy does (call_mcp_tool) and answers. */
  const agy = path.join(boxBin, "agy");
  fs.writeFileSync(agy, `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), { spawn } = require("node:child_process");
const say = (o) => console.log(JSON.stringify(o));
const config = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".gemini", "config", "mcp_config.json"), "utf8"));
const entry = config.mcpServers.autora;
const child = spawn(entry.command, entry.args, { env: { ...process.env, ...(entry.env || {}) }, stdio: ["pipe", "pipe", "inherit"] });
let out = "";
child.stdout.on("data", (c) => {
  out += c;
  const lines = out.split("\\n").filter(Boolean).map((l) => JSON.parse(l));
  const listed = lines.find((m) => m.id === 2);
  if (!listed) return;
  child.kill();
  fs.writeFileSync(${JSON.stringify(argvLog + ".agymcp")}, JSON.stringify({ config, listed, env: Object.keys(process.env).filter((k) => k.startsWith("AUTORA_BRIDGE")) }));
  say({ event: "step_update", step_update: { step_index: 1, step_type: "tool", state: "ACTIVE", tool_name: "call_mcp_tool", tool_info: { parameters: { ServerName: "autora", ToolName: "open_document", Arguments: { path: "memo.docx" } } } } });
  say({ event: "step_update", step_update: { step_index: 2, step_type: "agent_response", state: "DONE", text_delta: "Opened it." } });
  say({ event: "result", result: { status: "SUCCESS", response: "Opened it." } });
});
child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\\n");
child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\\n");
`, { mode: 0o755 });
  try {
    const env = { AUTORA_BRIDGE_URL: `http://127.0.0.1:${port}/api/cli-bridge`, AUTORA_BRIDGE_TOKEN: "tok-agy" };
    const { result, statuses } = await run("gemini", { write: true, env });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.text.trim(), "Opened it.");
    const seen = JSON.parse(fs.readFileSync(argvLog + ".agymcp", "utf8"));
    assert.deepEqual(seen.listed.result.tools.map((t: { name: string }) => t.name), ["open_document"], "the tools came through the bridge");
    assert.deepEqual(seen.config.mcpServers.github, { command: "npx", args: ["gh-mcp"] }, "the person's own server is kept");
    const text = fs.readFileSync(global, "utf8");
    assert.ok(!text.includes("tok-agy") && !text.includes(String(port)), "the global file holds no turn's address or token");
    assert.deepEqual(seen.env, ["AUTORA_BRIDGE_FILE"], "agy is given a file, not the token itself");
    assert.deepEqual(statuses, ["mcp__autora__open_document memo.docx"], "agy's call is named as Autora's, so the chat shows it once");
    assert.ok(asked.every((a) => a.startsWith("Bearer tok-agy")) && asked.length >= 1);
    /* With no turn behind it (agy started by hand), the bridge lists nothing rather than failing. */
    const bare = await new Promise<string>((resolve) => {
      const c = spawn(process.execPath, seen.config.mcpServers.autora.args, { env: { PATH: process.env.PATH }, stdio: ["pipe", "pipe", "ignore"] });
      let o = ""; c.stdout.on("data", (d: Buffer) => { o += d; if (o.includes('"id":2')) { c.kill(); resolve(o); } });
      c.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
    });
    assert.match(bare, /"tools":\[\]/);
  } finally {
    fs.rmSync(agy);
    server.close();
  }
});

await test("Gemini: the CLI asking for an auth method is a sign-in to make, not an unknown failure", async () => {
  withCli();
  process.env.GEMINI_STUB = "no-method";
  const out = (await run("gemini")).result;
  assert.equal(out.reason, "auth", out.message);
  assert.match(out.message, /Settings/);
  delete process.env.GEMINI_STUB;
});

await test("Gemini: an older CLI that only prints plain text still answers, and a sign-in that is needed is said", async () => {
  withCli();
  process.env.GEMINI_STUB = "plain";
  assert.equal((await run("gemini")).result.text.trim(), "an old CLI\nprints plain text");
  process.env.GEMINI_STUB = "auth";
  const out = (await run("gemini")).result;
  assert.equal(out.ok, false);
  assert.equal(out.reason, "auth");
  delete process.env.GEMINI_STUB;
});

await test("a wrapper named outright (AUTORA_CLAUDE_CLI) keeps its place over the bundled one", async () => {
  const mine = path.join(dir, "mine.sh");
  fs.writeFileSync(mine, '#!/bin/sh\necho \'{"type":"result","text":"from mine"}\'\n', { mode: 0o755 });
  process.env.AUTORA_CLAUDE_CLI = mine;
  withoutCli();
  assert.equal(vendorReady("claude").ok, true, "no CLI needed: it is theirs");
  assert.equal((await run("claude")).result.text, "from mine");
  delete process.env.AUTORA_CLAUDE_CLI;
});

await test("a wrapper the box keeps in /data/bin is run only where the bundled one cannot be: the bundled one streams, bridges Autora's tools and keeps the chat", async () => {
  /* Written before Autora carried a wrapper: it answers at the end, in plain text, with none of that. It used to win, and a
     subscription chat on such a box was slow and said it had no tools (the person, 2026-12-18). */
  const box = path.join(boxBin, "claude-call.sh");
  fs.writeFileSync(box, '#!/bin/sh\necho "from the box"\n', { mode: 0o755 });
  try {
    withCli();
    assert.match(vendorReady("claude").path, /delegates[\\/]claude-call\.mjs$/, "the CLI is here: the bundled wrapper runs");
    assert.equal((await run("claude", { write: true })).result.text, "Looking at it. Done.");
    withoutCli();
    assert.equal(vendorReady("claude").path, box, "no CLI the bundled wrapper knows: the box's own is the way in");
    assert.equal((await run("claude")).result.text.trim(), "from the box");
  } finally {
    fs.rmSync(box);
  }
});

console.log(`delegates: ${passed} passed`);
process.exit(0);
