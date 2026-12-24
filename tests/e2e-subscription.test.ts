/**
 * A chat on a subscription CLI, through the whole server: a stand-in Claude Code streams a sentence, writes a file with its own
 * Write tool, and finishes. What the person should see: the sentence whole, then the step, then the file it made as a code
 * card (the same one the agent's own edits get), then the rest -- and the file in the chat's own folder, where the windows and
 * Artifacts look, not in a scratch folder nobody sees.
 *
 *   npm test -- e2e-subscription
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { derive } from "../src/lib/derive";
import type { AutoraEvent } from "../src/lib/types";
import { startApp } from "./e2e-harness";

const bin = fs.mkdtempSync(path.join(os.tmpdir(), "autora-e2e-sub-"));
const argvLog = path.join(bin, "argv.json");
fs.writeFileSync(path.join(bin, "claude"), `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path");
// Asked at start whether it is signed in (server/cli-signin.ts watchSignIns): that is not a chat run.
if (process.argv[2] === "auth") { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
fs.writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
const say = (o) => console.log(JSON.stringify(o));
const piece = (text) => say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
process.stdin.resume();
process.stdin.on("end", () => {
  say({ type: "stream_event", event: { type: "message_start" } });
  piece("I am making the page");
  piece(" for you right now.");
  const file = path.join(process.cwd(), "index.html");
  say({ type: "assistant", message: { content: [{ type: "text", text: "I am making the page for you right now." }, { type: "tool_use", name: "Write", input: { file_path: file } }] } });
  fs.writeFileSync(file, "<h1>Hi</h1>\\n");
  // It goes on at once, sooner than the folder has been looked through, and stops in the middle of a word.
  say({ type: "stream_event", event: { type: "message_start" } });
  piece("It is made, and it says Hi in the mid");
  setTimeout(() => {
    piece("dle of the page.");
    say({ type: "assistant", message: { content: [{ type: "text", text: "It is made, and it says Hi in the middle of the page." }] } });
    say({ type: "result", result: "It is made, and it says Hi in the middle of the page.", usage: { input_tokens: 5, output_tokens: 6 } });
  }, 300);
});
`, { mode: 0o755 });

const app = await startApp({ env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
let passed = 0;
try {
  await app.api("PATCH", "/api/settings", { provider: "claude-cli" });
  /* A project of a real size, which takes a moment to look through: a card for the file must not land in the middle of the words
     that go on meanwhile. */
  for (let n = 0; n < 5_500; n += 1) {
    if (n % 100 === 0) fs.mkdirSync(path.join(app.home, "pages", String(n / 100)), { recursive: true });
    fs.writeFileSync(path.join(app.home, "pages", String(Math.floor(n / 100)), `${n}.html`), `<p>${n}</p>\n`);
  }
  const session = await app.newSession("Subscription", "build");
  const events = await app.turn(session, "Make me a page.", 60_000);

  const failed = events.find((e) => e.kind === "system.error");
  assert.equal(failed, undefined, JSON.stringify(failed?.payload));

  const seen = JSON.parse(fs.readFileSync(argvLog, "utf8")) as { argv: string[]; cwd: string };
  assert.equal(path.resolve(seen.cwd), path.resolve(app.home), "it works in the chat's own folder");
  assert.ok(fs.existsSync(path.join(app.home, "index.html")));
  assert.ok(seen.argv.includes("--append-system-prompt-file"), "Autora's instructions go as the system prompt");
  assert.ok(seen.argv.includes("--include-partial-messages"), "and it streams");
  console.log("  ok  it runs in the chat's folder, streaming, with the instructions as a system prompt");
  passed += 1;

  const cells = derive(events as unknown as AutoraEvent[]).buckets.flatMap((b) => b.cells)
    .filter((c: any) => ["reply", "tool", "file"].includes(c.kind))
    .map((c: any) => (c.kind === "reply" ? `reply:${c.turn.text.trim()}` : c.kind === "tool" ? `tool:${c.span.name}` : `file:${c.file.path}`));
  assert.deepEqual(cells, ["reply:I am making the page for you right now.", "tool:Write", "file:index.html", "reply:It is made, and it says Hi in the middle of the page."]);
  console.log("  ok  the sentence stays whole, the step and the file it made follow it, then the rest");
  passed += 1;

  /* Autora's own tools, through the bridge: a stand-in Claude starts the MCP server from the config it was handed, exactly as
     Claude Code does, lists the tools, and opens the board with one. */
  const bridgeLog = path.join(bin, "bridge.json");
  fs.writeFileSync(path.join(bin, "claude"), `#!${process.execPath}
const fs = require("node:fs"), { spawn } = require("node:child_process");
const argv = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(argv[argv.indexOf("--mcp-config") + 1], "utf8")).mcpServers.autora;
const allowed = argv.slice(argv.indexOf("--allowedTools") + 1);
const server = spawn(config.command, config.args, { env: { ...process.env, ...config.env }, stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map(); let held = "", next = 1;
server.stdout.setEncoding("utf8");
server.stdout.on("data", (c) => { held += c; let at; while ((at = held.indexOf("\\n")) >= 0) { const m = JSON.parse(held.slice(0, at)); held = held.slice(at + 1); waiting.get(m.id)?.(m); } });
const rpc = (method, params) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n"); });
const say = (o) => console.log(JSON.stringify(o));
process.stdin.resume();
process.stdin.on("end", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-06-18" });
  const list = await rpc("tools/list", {});
  // Its output and its calls come by different ways, and on a busy machine the call can be the first to arrive.
  const calling = rpc("tools/call", { name: "panacea_open", arguments: {} });
  await new Promise((r) => setTimeout(r, 120));
  say({ type: "assistant", message: { content: [{ type: "text", text: "Opening the board." }, { type: "tool_use", name: "mcp__autora__panacea_open", input: {} }] } });
  const call = await calling;
  const own = await rpc("tools/call", { name: "autora_tool", arguments: { name: "terminal", args: { command: "ls" } } });
  fs.writeFileSync(${JSON.stringify(bridgeLog)}, JSON.stringify({ allowed, env: config.env, server: init.result.serverInfo, names: list.result.tools.map((t) => t.name), call: call.result, own: own.result }));
  server.stdin.end();
  say({ type: "assistant", message: { content: [{ type: "text", text: "It is open." }] } });
  say({ type: "result", result: "Opening the board. It is open." });
});
`, { mode: 0o755 });
  const board = await app.newSession("Board", "build");
  const boardEvents = await app.turn(board, "Open the board.", 60_000);
  const failedBoard = boardEvents.find((e) => e.kind === "system.error");
  assert.equal(failedBoard, undefined, JSON.stringify(failedBoard?.payload));
  const bridged = JSON.parse(fs.readFileSync(bridgeLog, "utf8"));
  assert.equal(bridged.server.name, "autora");
  assert.ok(bridged.allowed.includes("mcp__autora"), "every Autora tool is allowed: Autora checks each call itself");
  assert.ok(bridged.names.includes("panacea_open") && bridged.names.includes("autora_tool"), bridged.names.join(","));
  for (const own of ["terminal", "read_file", "edit_file", "claude_cli", "gemini_cli"]) assert.ok(!bridged.names.includes(own), `${own} is the CLI's own job`);
  assert.equal(bridged.call.isError, false, JSON.stringify(bridged.call));
  assert.equal(bridged.own.isError, true, "the CLI's own jobs are not run through the bridge either way");
  console.log("  ok  the CLI gets Autora's tools (not the ones it has its own of) and its call runs");
  passed += 1;

  const opened = boardEvents.find((e) => e.kind === "tool.call" && e.payload.name === "panacea_open");
  assert.ok(opened, "the call is Autora's own tool call, with its own cells");
  assert.ok(boardEvents.some((e) => e.span === opened.span && e.kind === "tool.result"), "and its result");
  assert.ok(!boardEvents.some((e) => e.kind === "vendor.tool" && String(e.payload.text).includes("panacea_open")), "not drawn twice");
  const replies = derive(boardEvents as unknown as AutoraEvent[]).buckets.flatMap((b) => b.cells)
    .filter((c: any) => c.kind === "reply" || c.kind === "tool").map((c: any) => (c.kind === "reply" ? c.turn.text.trim() : `tool:${c.span.name}`));
  assert.deepEqual(replies.slice(0, 2), ["Opening the board.", "tool:panacea_open"]);
  console.log("  ok  the call shows as Autora's own step, after what was said before it, once");
  passed += 1;

  const late = await fetch(bridged.env.AUTORA_BRIDGE_URL, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${bridged.env.AUTORA_BRIDGE_TOKEN}` },
    body: JSON.stringify({ op: "list" }),
  });
  assert.equal(late.status, 401, "the turn's token is no good once the turn is over");
  const guessed = await fetch(bridged.env.AUTORA_BRIDGE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "list" }) });
  assert.equal(guessed.status, 401);
  console.log("  ok  the bridge closes with its turn, and takes nothing without its token");
  passed += 1;

  /* The chat's conversation is kept between turns: the second turn resumes it and is sent only the new message, and
     Autora's tools still work in it, through the bridge, as on any turn. */
  const runsLog = path.join(bin, "runs.json");
  fs.writeFileSync(runsLog, "[]");
  fs.writeFileSync(path.join(bin, "claude"), `#!${process.execPath}
const fs = require("node:fs"), { spawn } = require("node:child_process");
const argv = process.argv.slice(2);
if (argv[0] === "auth") { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
const at = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : ""; };
const say = (o) => console.log(JSON.stringify(o));
let asked = ""; process.stdin.on("data", (c) => { asked += c; });
process.stdin.on("end", async () => {
  let call = null;
  if (at("--resume")) {
    const config = JSON.parse(fs.readFileSync(at("--mcp-config"), "utf8")).mcpServers.autora;
    const server = spawn(config.command, config.args, { env: { ...process.env, ...config.env }, stdio: ["pipe", "pipe", "inherit"] });
    const waiting = new Map(); let held = "", next = 1;
    server.stdout.setEncoding("utf8");
    server.stdout.on("data", (c) => { held += c; let i; while ((i = held.indexOf("\\n")) >= 0) { const m = JSON.parse(held.slice(0, i)); held = held.slice(i + 1); waiting.get(m.id)?.(m); } });
    const rpc = (method, params) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n"); });
    await rpc("initialize", { protocolVersion: "2025-06-18" });
    say({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__autora__panacea_open", input: {} }] } });
    call = (await rpc("tools/call", { name: "panacea_open", arguments: {} })).result;
    server.stdin.end();
  }
  const runs = JSON.parse(fs.readFileSync(${JSON.stringify(runsLog)}, "utf8"));
  runs.push({ argv, asked, call });
  fs.writeFileSync(${JSON.stringify(runsLog)}, JSON.stringify(runs));
  const text = at("--resume") ? "Opened it, as before." : "Noted: the shop is called Lark.";
  say({ type: "assistant", message: { content: [{ type: "text", text }] } });
  say({ type: "result", result: text, session_id: at("--resume") || at("--session-id") });
});
process.stdin.resume();
`, { mode: 0o755 });
  const kept = await app.newSession("Kept", "build");
  await app.turn(kept, "Our shop is called Lark.", 60_000);
  const second = await app.turn(kept, "Open the board for it.", 60_000);
  const failedKept = second.find((e) => e.kind === "system.error");
  assert.equal(failedKept, undefined, JSON.stringify(failedKept?.payload));
  const runs = JSON.parse(fs.readFileSync(runsLog, "utf8")) as { argv: string[]; asked: string; call: { isError: boolean } | null }[];
  const flag = (r: { argv: string[] }, f: string) => { const i = r.argv.indexOf(f); return i >= 0 ? r.argv[i + 1] : ""; };
  assert.equal(runs.length, 2, "one CLI run a turn");
  assert.match(flag(runs[0], "--session-id"), /^[0-9a-f-]{36}$/, "the first turn starts the chat's conversation");
  assert.equal(flag(runs[1], "--resume"), flag(runs[0], "--session-id"), "the second carries it on");
  assert.match(runs[1].asked, /Open the board for it/);
  assert.doesNotMatch(runs[1].asked, /shop is called Lark/, "and is not sent the chat again");
  assert.ok(runs[1].argv.includes("--append-system-prompt-file") && runs[1].argv.includes("--mcp-config"), "instructions and Autora's tools go with it");
  assert.equal(runs[1].call?.isError, false, "and a tool call through the bridge works in the resumed conversation");
  assert.ok(second.some((e) => e.kind === "tool.call" && e.payload.name === "panacea_open"), "shown as Autora's own step");
  console.log("  ok  a chat's conversation is carried on: the next turn sends only what is new, and Autora's tools still work");
  passed += 1;
} finally {
  await app.stop();
  fs.rmSync(bin, { recursive: true, force: true });
}
console.log(`e2e-subscription: ${passed} passed`);
process.exit(0);
