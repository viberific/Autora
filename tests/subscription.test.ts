/**
 * Chatting on a subscription (the gemini-cli and claude-cli providers): a chat turn answered by the vendor's CLI, signed in
 * from Settings. Stand-ins play the CLIs: they print what the real ones print, and the Gemini one asks for its sign-in code only
 * in a terminal, as `gemini` does.
 *
 *   npm test -- subscription
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-subscription-"));
const bin = path.join(dir, "bin");
const boxBin = path.join(dir, "boxbin");
const home = path.join(dir, "home");
for (const d of [bin, boxBin, home]) fs.mkdirSync(d);
process.env.AUTORA_STATE_DIR = path.join(dir, "state");
process.env.AUTORA_BIN_DIR = boxBin;
process.env.AUTORA_DELEGATE_HOME = home;
process.env.AUTORA_CLI_CWD = path.join(dir, "work");
delete process.env.AUTORA_CLAUDE_CLI;
delete process.env.AUTORA_GEMINI_CLI;
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
/* A folder with node and nothing else: the real node's folder can hold a real claude (npm installs it beside node). */
const nodeDir = path.join(dir, "node");
fs.mkdirSync(nodeDir);
fs.symlinkSync(process.execPath, path.join(nodeDir, "node"));
const realPath = process.env.PATH ?? "";
const realPython = realPath.split(path.delimiter).map((d) => path.join(d, "python3")).find((f) => fs.existsSync(f));
const python = realPython ? path.join(nodeDir, "python3") : null;
if (realPython && python) fs.symlinkSync(realPython, python);
/* Node for the wrappers, python3 for the terminal Gemini's sign-in asks in, the stand-ins -- and no real CLI. */
process.env.PATH = [bin, nodeDir].join(path.delimiter);

const stub = (where: string, name: string, body: string) =>
  fs.writeFileSync(path.join(where, name), `#!${process.execPath}\n${body}\n`, { mode: 0o755 });

const { streamCli, statusOf } = await import("../server/llm-cli");
const { ProviderError } = await import("../server/llm");
const { finishSignIn, linkIn, signInStatus, startSignIn, watchSignIns } = await import("../server/cli-signin");
const { resolveProvider, saveClaudeToken, state } = await import("../server/state");
const { cliHome, noteSignInLapsed, noteSignInWorked } = await import("../server/clibin");
/* Node alone: a box without python3, where Claude signs in the way that reads its code from standard input. */
const nodeOnly = path.join(dir, "nodeonly");
fs.mkdirSync(nodeOnly);
fs.symlinkSync(process.execPath, path.join(nodeOnly, "node"));

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const chat = (provider: string, model = "") =>
  streamCli({ provider, model, system: "You are Autora.", messages: [{ role: "user", text: "hello" }] } as never, () => undefined);

// Antigravity's agy, where a box keeps it: /data/bin, which is not on the server's PATH.
const agyBody = `const say = (o) => console.log(JSON.stringify(o));
say({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: "hi from agy" } });
say({ event: "result", result: { status: "SUCCESS", response: "hi from agy" } });`;

// Claude Code: a chat answer, and its sign-in. \`auth login\` prints the link and reads the code from standard input.
stub(bin, "claude", `
const fs = require("node:fs"), path = require("node:path");
const creds = path.join(process.env.HOME, ".claude", ".credentials.json");
const args = process.argv.slice(2);
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN || "";
if (args[0] === "auth" && args[1] === "status") { console.log(JSON.stringify({ loggedIn: fs.existsSync(creds) || Boolean(token), loginExpiresAt: null })); process.exit(0); }
/* The year-long sign-in: drawn only in a terminal, as the real one is; it prints the token once the code is taken and waits. */
if (args[0] === "setup-token") {
  if (!process.stdin.isTTY) process.exit(0);
  console.log("This will guide you through long-lived (1-year) auth token setup for your Claude account.");
  /* As the real one draws it: the full address, several hundred characters, wrapped at the terminal's own width (what the
     terminal says it is, not COLUMNS), inside a terminal hyperlink. A narrow terminal cut it into lines and the page opened
     only the first. */
  const link = "https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=user%3Ainference&code_challenge=" + "Ch4llenge".repeat(5) + "&code_challenge_method=S256&state=" + "St4te".repeat(8);
  fs.writeFileSync(path.join(process.env.HOME, "signin-link.txt"), link);
  const width = process.stdout.columns || 80;
  const rows = []; for (let i = 0; i < link.length; i += width) rows.push(link.slice(i, i + width));
  console.log("Browser didn't open? Use the url below to sign in");
  console.log("\\x1b]8;id=1;" + link + "\\x07" + rows.join("\\n") + "\\x1b]8;;\\x07");
  process.stdout.write("Paste code here if prompted > ");
  let got = ""; process.stdin.on("data", (c) => { got += c; if (/[\\r\\n]/.test(got)) {
    /* As the real one does: it says why, draws its retry line with cursor moves for spaces, and waits for a key. */
    if (got.trim() !== "good-code") { console.log("OAuth error: Invalid code"); console.log("Press\\x1b[1CEnter\\x1b[1Cto\\x1b[1Cretry"); return; }
    console.log("Your OAuth token (valid for 1 year):");
    console.log("sk-ant-oat01-" + "Tok3n".repeat(16));
    console.log("Store this token securely. Press Enter to exit.");
  } });
  return;
}
if (args[0] === "auth" && args[1] === "login") {
  console.log("Opening browser to sign in…");
  console.log("If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=abc");
  process.stdout.write("Paste code here if prompted > ");
  let got = ""; process.stdin.on("data", (c) => { got += c; if (got.includes("\\n")) {
    if (got.trim() !== "good-code") { console.log("OAuth error: Invalid code"); process.exit(1); }
    fs.mkdirSync(path.dirname(creds), { recursive: true }); fs.writeFileSync(creds, "{}"); console.log("Login successful."); process.exit(0);
  } });
  return;
}
if (token.endsWith("revoked")) { console.log(JSON.stringify({ type: "result", is_error: true, result: "API Error: 401 OAuth token has expired" })); process.exit(1); }
if (!fs.existsSync(creds) && !token) { console.log(JSON.stringify({ type: "result", is_error: true, result: "Not logged in · Please run /login" })); process.exit(1); }
/* Conversations it keeps: started with --session-id, carried on with --resume, refused for an id it does not have. */
const kept = path.join(process.env.HOME, "kept-sessions.txt");
const at = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : ""; };
const resumed = at("--resume"), started = at("--session-id");
if (resumed && !(fs.existsSync(kept) && fs.readFileSync(kept, "utf8").split("\\n").includes(resumed))) {
  console.log(JSON.stringify({ type: "result", is_error: true, result: "No conversation found with session ID: " + resumed })); process.exit(1);
}
if (started && fs.existsSync(path.join(process.env.HOME, "old-claude"))) { console.error("error: unknown option '--session-id'"); process.exit(1); }
if (started) fs.appendFileSync(kept, started + "\\n");
let asked = ""; process.stdin.on("data", (c) => { asked += c; });
process.stdin.resume(); process.stdin.on("end", () => {
  fs.writeFileSync(path.join(process.env.HOME, "last-run.json"), JSON.stringify({ args, asked, thinking: process.env.MAX_THINKING_TOKENS ?? null, token }));
  console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "hi from claude" }] } }));
  console.log(JSON.stringify({ type: "result", result: "hi from claude", usage: { input_tokens: 3, output_tokens: 4 }, ...(resumed || started ? { session_id: resumed || started } : {}) }));
});`);

// Google's gemini: without a terminal its sign-in refuses, as the real one does; in one it prints the link and asks.
stub(bin, "gemini", `
const fs = require("node:fs"), path = require("node:path");
const dir = path.join(process.env.HOME, ".gemini"), creds = path.join(dir, "oauth_creds.json");
let settings = {}; try { settings = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")); } catch {}
const chosen = settings?.security?.auth?.selectedType === "oauth-personal";
const args = process.argv.slice(2);
if (args[0] === "-p") {
  if (!chosen) { console.error("Please set an Auth method in your settings.json"); process.exit(41); }
  if (!fs.existsSync(creds)) { console.error("Manual authorization is required but the current session is non-interactive."); process.exit(41); }
  console.log(JSON.stringify({ type: "message", role: "assistant", content: "hi from gemini" }));
  console.log(JSON.stringify({ type: "result", status: "success" }));
  process.exit(0);
}
if (!process.stdin.isTTY) { console.error("Manual authorization is required but the current session is non-interactive."); process.exit(41); }
if (!chosen || process.env.NO_BROWSER !== "true") { console.error("no browserless sign-in chosen"); process.exit(3); }
process.stdout.write("\\x1b[?1049h\\x1b[2JPlease visit the following URL to authorize the application:\\r\\n\\r\\nhttps://accounts.google.com/o/oauth2/v2/auth?state=xyz&client_id=1\\r\\n\\r\\nEnter the authorization code: ");
process.stdin.setRawMode(false);
let got = ""; process.stdin.on("data", (c) => { got += c; if (/[\\r\\n]/.test(got)) {
  if (got.trim() === "g-code") { fs.writeFileSync(creds, "{}"); process.stdout.write("\\r\\nWelcome to Gemini\\r\\n"); setInterval(() => {}, 1000); }
  else { process.stdout.write("\\r\\nFailed to authenticate with user code.\\r\\n"); process.exit(1); }
} });`);

await test("Gemini on a box whose agy is in its own bin folder answers the chat (it was refused as not installed)", async () => {
  stub(boxBin, "agy", agyBody);
  try {
    const turn = await chat("gemini-cli", "gemini-4-hydrogen-high");
    assert.equal(turn.text, "hi from agy");
    assert.equal(turn.usage.estimated, true);
    assert.equal((await signInStatus("gemini")).via, "agy");
  } finally {
    fs.rmSync(path.join(boxBin, "agy"));
  }
});

await test("agy on a turn with no bridge is not sent the briefing on Autora's tools; with one, it is, and told how agy calls them", async () => {
  const seen = path.join(dir, "agy-seen.json");
  stub(boxBin, "agy", `require("node:fs").writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n${agyBody}`);
  try {
    const system = "You are Autora.\n\n<tools_briefing>\nWhat you can actually do: pdf_compose, browser_open, memory_search.\n</tools_briefing>\n\n" +
      "## Your memory index\n- mem-1 [fact] Shop: releasing: how the shop goes live";
    const turn = await streamCli({ provider: "gemini-cli", model: "", system, messages: [{ role: "user", text: "hello" }] } as never, () => undefined);
    assert.equal(turn.text, "hi from agy");
    const prompt = (JSON.parse(fs.readFileSync(seen, "utf8")) as string[]).join(" ");
    assert.doesNotMatch(prompt, /pdf_compose|tools_briefing/, "no briefing on tools it cannot call");
    assert.match(prompt, /mem-1 \[fact\] Shop: releasing/, "the memory index is kept");
    assert.match(prompt, /none of Autora's/, "and it is told what it has instead");
    const bridged = await streamCli({ provider: "gemini-cli", model: "", system, messages: [{ role: "user", text: "hello" }],
      bridge: { url: "http://127.0.0.1:1/api/cli-bridge", token: "t", tools: ["open_document"] } } as never, () => undefined);
    assert.equal(bridged.text, "hi from agy");
    const withTools = (JSON.parse(fs.readFileSync(seen, "utf8")) as string[]).join(" ");
    assert.match(withTools, /pdf_compose/, "the briefing goes with Autora's tools");
    assert.match(withTools, /call_mcp_tool with ServerName "autora"/, "in agy's own way of calling them");
  } finally {
    fs.rmSync(path.join(boxBin, "agy"));
  }
});

await test("Gemini on the subscription works at medium, with high kept for hard tasks", async () => {
  const { autoRoleModel, providerSpec } = await import("../server/providers");
  assert.equal(providerSpec("gemini-cli")?.defaultModel, "gemini-4-hydrogen-medium");
  assert.equal(autoRoleModel("gemini-cli", "gemini-4-hydrogen-medium", "hard"), "gemini-4-hydrogen-high");
  assert.equal(autoRoleModel("gemini-cli", "gemini-4-hydrogen-medium", "quick"), "gemini-4-hydrogen-low");
});

await test("a CLI that is not signed in fails with a status the turn does not retry", async () => {
  for (const provider of ["claude-cli", "gemini-cli"]) {
    const err = await chat(provider).then(() => null, (e) => e);
    assert.ok(err instanceof ProviderError, String(err));
    assert.equal(err.status, 401, `${provider}: ${err.message}`);
    assert.match(err.message, /Settings/);
  }
});

await test("a CLI that timed out or failed is said at once, not run again: only its rate limit is waited out", async () => {
  // The statuses the turn retries (server.ts TRANSIENT): each retry is a whole CLI run.
  const transient = new Set([429, 500, 502, 503, 504]);
  for (const reason of ["timeout", "other", "auth", "not_installed"]) assert.ok(!transient.has(statusOf(reason)), `${reason} is not retried`);
  assert.ok(transient.has(statusOf("rate_limit")));
});

await test("a missing CLI is refused once, with a status the turn does not retry", async () => {
  const saved = process.env.PATH;
  process.env.PATH = nodeDir;
  try {
    const err = await chat("claude-cli").then(() => null, (e) => e);
    assert.ok(err instanceof ProviderError);
    assert.equal(err.status, 501);
    assert.match(err.message, /not installed/);
  } finally {
    process.env.PATH = saved;
  }
});

await test("Automatic passes over a subscription nobody has signed in", async () => {
  state.provider = "auto";
  assert.ok(!["claude-cli", "gemini-cli"].includes(resolveProvider().provider), resolveProvider().provider);
  state.provider = "claude-cli";
  const named = resolveProvider();
  assert.equal(named.provider, "claude-cli", "named outright, it is used as asked");
  assert.match(named.problem ?? "", /not signed in/, "and says what is missing, so the chat offers the sign-in");
  assert.equal(named.model, "sonnet", "Claude's subscription has a model chosen from the start");
  state.provider = "auto";
});

await test("without python3, Claude signs in with auth login: the link comes back, a wrong code is said, the right one signs it in", async () => {
  const saved = process.env.PATH;
  process.env.PATH = [bin, nodeOnly].join(path.delimiter);
  try {
  assert.equal((await signInStatus("claude")).signed_in, false);
  const { url } = await startSignIn("claude");
  assert.equal(new URL(url).hostname, "claude.com");
  assert.equal((await signInStatus("claude")).pending?.url, url);
  const wrong = await finishSignIn("claude", "bad-code");
  assert.equal(wrong.ok, false);
  assert.match(wrong.detail, /Invalid code/);
  await startSignIn("claude");
  const right = await finishSignIn("claude", "good-code");
  assert.equal(right.ok, true, right.detail);
  assert.equal(right.signed_in, true);
  assert.equal((await chat("claude-cli")).text, "hi from claude");
  state.provider = "auto";
  assert.equal(resolveProvider().provider, "claude-cli", "signed in, Automatic may pick it");
  } finally {
    process.env.PATH = saved;
  }
});

const claudeCreds = path.join(home, ".claude", ".credentials.json");
const lastToken = () => (JSON.parse(fs.readFileSync(path.join(home, "last-run.json"), "utf8")) as { token: string }).token;

await test("with python3, Claude signs in for a year: the token is kept with the keys, given to Claude Code alone, and never said", async () => {
  if (!python) { console.log("  skip  (no python3 here)"); return; }
  fs.rmSync(claudeCreds, { force: true });
  const { url } = await startSignIn("claude");
  assert.equal(url, fs.readFileSync(path.join(cliHome(), "signin-link.txt"), "utf8"), "the whole link, not its first line");
  /* A refused code is said at once: the CLI waits at "Press Enter to retry", and the page sat on "Signing in…" for the
     whole 90 seconds (the person, 2026-12-16: "sits at logging in forever"). */
  const began = Date.now();
  const wrong = await finishSignIn("claude", "bad-code");
  assert.ok(Date.now() - began < 10_000, `said in ${Date.now() - began} ms`);
  assert.equal(wrong.ok, false);
  assert.match(wrong.detail, /Invalid code/);
  assert.equal(wrong.pending, null, "the refused sign-in is over: the page offers a new one");
  await startSignIn("claude");
  const right = await finishSignIn("claude", "good-code");
  assert.equal(right.ok, true, right.detail);
  const token = "sk-ant-oat01-" + "Tok3n".repeat(16);
  assert.equal(state.keys["claude-cli:token"], token, "kept with the keys");
  assert.equal(state.secrets["CLAUDE_CODE_OAUTH_TOKEN"], undefined, "not a workspace secret: those go into every terminal");
  assert.ok(!JSON.stringify(right).includes(token), "the answer to the page never carries it");
  const year = (right.expires_at ?? 0) - Date.now();
  assert.ok(year > 364 * 24 * 3600_000 && year <= 365 * 24 * 3600_000, `lasts a year: ${year}`);
  assert.match(right.detail, /Signed in to Claude until \d{4}-\d{2}-\d{2}\./);
  assert.equal((await chat("claude-cli")).text, "hi from claude");
  assert.equal(lastToken(), token, "Claude Code answers on it");
});

await test("a sign-in the vendor refused counts as signed out until it is renewed, and the watch says so once", async () => {
  state.provider = "auto";
  const told: string[] = [];
  const stopWatch = watchSignIns((provider, text) => told.push(`${provider}: ${text}`), 150);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(told.length, 0, "signed in: nothing to say");
  assert.equal(noteSignInLapsed("claude"), true, "news the first time");
  assert.equal(noteSignInLapsed("claude"), false, "and not again");
  const status = await signInStatus("claude");
  assert.equal(status.signed_in, false, "Claude Code's own status says logged in; the vendor's refusal wins");
  assert.match(status.detail, /expired or was refused/);
  assert.notEqual(resolveProvider().provider, "claude-cli", "Automatic passes over it");
  await new Promise((r) => setTimeout(r, 400));
  stopWatch();
  assert.equal(told.filter((t) => t.startsWith("claude-cli")).length, 1, told.join(" | "));
  noteSignInWorked("claude");
  assert.equal((await signInStatus("claude")).signed_in, true, "a call that worked clears it");
});

await test("a refused sign-in is kept across a restart, and nothing is sent to it until the person signs in again", async () => {
  const { reachFor } = await import("../server/state");
  assert.ok(reachFor("claude-cli"), "signed in: reachable");
  noteSignInLapsed("claude");
  assert.equal(reachFor("claude-cli"), null, "an agent's or a task's model on it is not tried");
  assert.ok(state.signInLapsed?.claude, "the mark is in the settings, so a restart keeps it");
  /* A restart: the marks are read back from the settings. */
  const { setLapseStore, signInLapsed } = await import("../server/clibin");
  noteSignInWorked("claude");
  assert.equal(state.signInLapsed?.claude, undefined, "signing in again clears it on disk too");
  setLapseStore({ read: () => ({ gemini: 1 }), write: () => undefined });
  assert.equal(signInLapsed("gemini"), true, "a mark saved before the restart holds after it");
  noteSignInWorked("gemini");
});

await test("only what a refused sign-in says signs a subscription out: an answer about logins does not", async () => {
  const { SIGNED_OUT } = await import("../server/vendor");
  for (const said of ["You are not signed in. Run the login command.", "401 Unauthorized", "Invalid API key · Please run /login",
    "Please set an Auth method", "OAuth token has expired", "invalid_grant", "Error: Please sign in. Authentication required (401)"]) {
    assert.ok(SIGNED_OUT.test(said), said);
  }
  for (const said of ["Here is the login page I built.", "Add your credentials to .env", "403 Forbidden on the image",
    "the api key goes in settings", "the oauth flow, explained", "the session expired banner now shows"]) {
    assert.ok(!SIGNED_OUT.test(said), said);
  }
});

await test("a chat that fell to a billed vendor goes back to the subscription once it can answer, and the agent is told why", async () => {
  state.provider = "auto";
  process.env.DEEPSEEK_API_KEY = "sk-test-deepseek";
  const { clearCooling, coolDown, modelBriefing } = await import("../server/router");
  try {
    const plans = ["claude-cli", "gemini-cli"];
    assert.ok(plans.includes(resolveProvider().provider), "a signed-in subscription first");
    assert.match(resolveProvider().why ?? "", /subscription first/);
    for (const p of plans) coolDown(p, "rate_limit");
    const away = resolveProvider();
    assert.equal(away.provider, "deepseek", "set aside: the billed vendor answers");
    assert.match(away.why ?? "", /hit its rate limit for now, so it chose DeepSeek/);
    assert.equal(resolveProvider({ prefer: "deepseek" }).provider, "deepseek");
    clearCooling();
    const back = resolveProvider({ prefer: "deepseek" });
    assert.ok(plans.includes(back.provider), `back on the plan, not kept on DeepSeek: ${back.provider}`);
    assert.match(back.why ?? "", /moved this chat back/);
    const note = modelBriefing("DeepSeek", "deepseek-flash", away.why ?? "");
    assert.match(note, /deepseek-flash on DeepSeek/);
    assert.match(note, /Why: .*rate limit/);
    assert.match(note, /do not guess/);
  } finally {
    clearCooling();
    delete process.env.DEEPSEEK_API_KEY;
  }
});

await test("a year-long sign-in about to run out asks to be renewed, and one that ran out is signed out", async () => {
  if (!state.keys["claude-cli:token"]) { console.log("  skip  (no token saved: no python3 here)"); return; }
  const token = state.keys["claude-cli:token"];
  saveClaudeToken(token, Date.now() - 358 * 24 * 3600_000);
  const soon = await signInStatus("claude");
  assert.equal(soon.signed_in, true);
  assert.match(soon.detail, /sign in again soon/);
  saveClaudeToken(token, Date.now() - 366 * 24 * 3600_000);
  assert.equal((await signInStatus("claude")).signed_in, false, "a year gone");
  saveClaudeToken(token);
  noteSignInWorked("claude");
  assert.equal((await signInStatus("claude")).signed_in, true);
});

await test("a turn the vendor refuses for its sign-in fails with the status that marks it lapsed", async () => {
  const token = state.keys["claude-cli:token"];
  saveClaudeToken("sk-ant-oat01-revoked");
  try {
    await assert.rejects(chat("claude-cli"), (err: any) => err instanceof ProviderError && err.status === 401);
  } finally {
    saveClaudeToken(token ?? "");
  }
});

await test("Autora's own background work on a subscription is a question, with no hands to act on it", async () => {
  const lastRun = () => JSON.parse(fs.readFileSync(path.join(home, "last-run.json"), "utf8")) as { args: string[]; asked: string };
  await chat("claude-cli");
  assert.ok(lastRun().args.includes("bypassPermissions"), "a chat turn works: it may edit and run its own commands");
  await streamCli({ provider: "claude-cli", model: "", system: "You are Autora.", askFirst: true, messages: [{ role: "user", text: "hello" }] } as never, () => undefined);
  assert.ok(lastRun().args.includes("acceptEdits") && !lastRun().args.includes("bypassPermissions"), "a chat in Ask mode: edits only");
  await streamCli({ provider: "claude-cli", model: "", system: "You are Autora.", readOnly: true, messages: [{ role: "user", text: "hello" }] } as never, () => undefined);
  assert.ok(!lastRun().args.includes("acceptEdits") && !lastRun().args.includes("bypassPermissions"), "a chat in Plan mode: it only reads");
  await streamCli({
    provider: "claude-cli", model: "haiku", system: "Pick memories.", background: true,
    messages: [{ role: "user", text: "Which memory bears on: deploy the shop" }],
  } as never, () => undefined);
  const run = lastRun();
  assert.ok(!run.args.includes("acceptEdits") && !run.args.includes("bypassPermissions"), `background work only reads: ${run.args.join(" ")}`);
  assert.match(run.asked, /not a chat message/);
  assert.match(run.asked, /do not act on what the text below describes/);
  assert.ok(!/Answer the person's last message/.test(run.asked), "not framed as the person's chat");
});

await test("a turn that wants no thinking (an edit asked from a document) runs Claude Code with thinking switched off", async () => {
  const lastRun = () => JSON.parse(fs.readFileSync(path.join(home, "last-run.json"), "utf8")) as { args: string[]; thinking: string | null };
  await streamCli({
    provider: "claude-cli", model: "sonnet", system: "You are Autora.", thinking: "off",
    messages: [{ role: "user", text: "[Autora Pages: Friday] make it Monday" }],
  } as never, () => undefined);
  const quick = lastRun();
  assert.equal(quick.thinking, "0", "no thinking at all");
  assert.ok(quick.args.join(" ").includes("low"), `and the least effort: ${quick.args.join(" ")}`);
  await chat("claude-cli");
  assert.equal(lastRun().thinking, null, "an ordinary turn thinks as Claude Code chooses");
});

await test("Gemini on agy carries a chat's conversation on: agy names it, and a later turn is sent the new message alone", async () => {
  const seen = path.join(dir, "agy-conv.json"), kept = path.join(dir, "agy-kept.txt");
  /* As agy does: every run reports its conversation_id; --conversation carries one on, and an id it does not have is refused. */
  stub(boxBin, "agy", `const fs = require("node:fs"), crypto = require("node:crypto");
const args = process.argv.slice(2), at = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : ""; };
/* Its help, as an agy without the multi-turn stream mode prints it (server/llm-warm.ts asks before keeping one warm): not a turn. */
if (args[0] === "--help") { console.log("Usage: agy -p <prompt> [--output-format stream-json] [--conversation <id>]"); process.exit(0); }
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(args));
const on = at("--conversation");
const known = fs.existsSync(${JSON.stringify(kept)}) ? fs.readFileSync(${JSON.stringify(kept)}, "utf8").split("\\n") : [];
if (on && !known.includes(on)) { console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "conversation not found: " + on } })); process.exit(1); }
const id = on || crypto.randomUUID();
if (!on) fs.appendFileSync(${JSON.stringify(kept)}, id + "\\n");
console.log(JSON.stringify({ event: "init", conversation_id: id, init: { cwd: process.cwd() } }));
console.log(JSON.stringify({ event: "step_update", step_update: { conversation_id: id, step_type: "agent_response", state: "DONE", text_delta: "hi from agy" } }));
console.log(JSON.stringify({ event: "result", result: { conversation_id: id, status: "SUCCESS", response: "hi from agy" } }));`);
  const args = () => JSON.parse(fs.readFileSync(seen, "utf8")) as string[];
  const flag = (a: string[], f: string) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : ""; };
  const asked = (a: string[]) => flag(a, "-p");
  const call = (messages: { role: string; text: string }[]) =>
    streamCli({ provider: "gemini-cli", model: "gemini-4-hydrogen-medium", system: "You are Autora. Memory index: mem-1.", messages, thread: "chat-g" } as never, () => undefined);
  try {
    assert.equal((await call([{ role: "user", text: "What is the capital of France?" }])).text, "hi from agy");
    const first = args();
    assert.equal(flag(first, "--conversation"), "", "agy names a new conversation itself");
    assert.ok(!first.includes("--session"), "and is not handed an id of Autora's");
    assert.match(asked(first), /You are Autora[\s\S]*capital of France/, "the first turn carries the instructions and the message");
    const id = fs.readFileSync(kept, "utf8").trim();

    const history = [
      { role: "user", text: "What is the capital of France?" },
      { role: "assistant", text: "hi from agy" },
      { role: "user", text: "And of Spain?" },
    ];
    await call(history);
    const second = args();
    assert.equal(flag(second, "--conversation"), id, "the next turn carries agy's conversation on");
    assert.match(asked(second), /And of Spain\?/, "with the new message");
    assert.doesNotMatch(asked(second), /You are Autora|capital of France/, "and not the instructions and chat it already has");

    /* agy no longer has it: asked again as a new conversation with the whole chat, and the turn still answers. */
    fs.rmSync(kept);
    assert.equal((await call([...history, { role: "assistant", text: "hi from agy" }, { role: "user", text: "And of Italy?" }])).text, "hi from agy");
    const third = args();
    assert.equal(flag(third, "--conversation"), "");
    assert.match(asked(third), /You are Autora[\s\S]*capital of France[\s\S]*And of Italy/);
  } finally {
    fs.rmSync(path.join(boxBin, "agy"));
    fs.rmSync(kept, { force: true });
  }
});

await test("Claude Code carries a chat's conversation on: a later turn resumes it and is sent only what is new", async () => {
  const run = () => JSON.parse(fs.readFileSync(path.join(home, "last-run.json"), "utf8")) as { args: string[]; asked: string };
  const flag = (r: { args: string[] }, f: string) => { const i = r.args.indexOf(f); return i >= 0 ? r.args[i + 1] : ""; };
  const note = (n: string) => `\n\n[Console note for this turn -- written by Autora, not by the person]\n\n${n}`;
  const call = (thread: string, messages: { role: string; text: string }[]) =>
    streamCli({ provider: "claude-cli", model: "", system: "You are Autora. Memory index: mem-1.", messages, thread } as never, () => undefined);

  await call("chat-a", [{ role: "user", text: `What is the capital of France?${note("recalled: mem-1")}` }]);
  const first = run();
  const id = flag(first, "--session-id");
  assert.match(id, /^[0-9a-f-]{36}$/, "the first turn starts a conversation under an id");
  assert.match(first.asked, /capital of France/);

  /* The next turn: the earlier message now carries its frozen note, the CLI's own reply follows it, then the new message. */
  await call("chat-a", [
    { role: "user", text: `What is the capital of France?${note("recalled: mem-1")}` },
    { role: "assistant", text: "hi from claude" },
    { role: "user", text: `And of Spain?${note("recalled: mem-2")}` },
  ]);
  const second = run();
  assert.equal(flag(second, "--resume"), id, "it carries the same conversation on");
  assert.match(second.asked, /And of Spain\?/, "with the new message");
  assert.match(second.asked, /recalled: mem-2/, "and this turn's note");
  assert.doesNotMatch(second.asked, /capital of France|hi from claude/, "and nothing it already has");
  assert.ok(second.args.includes("--append-system-prompt-file"), "the instructions (memory, tools) still go with every turn");

  /* A history that is not what was sent (folded, cleared, edited): a new conversation, with the whole chat. */
  await call("chat-a", [
    { role: "user", text: "Summary of the chat so far: capitals." },
    { role: "assistant", text: "ok" },
    { role: "user", text: "And of Italy?" },
  ]);
  const third = run();
  assert.equal(flag(third, "--resume"), "");
  assert.notEqual(flag(third, "--session-id"), id);
  assert.match(third.asked, /Summary of the chat so far[\s\S]*And of Italy/);

  /* Claude Code no longer has it: asked again from scratch, and the turn still answers. */
  fs.rmSync(path.join(home, "kept-sessions.txt"), { force: true });
  const turn = await call("chat-a", [
    { role: "user", text: "Summary of the chat so far: capitals." },
    { role: "assistant", text: "ok" },
    { role: "user", text: "And of Italy?" },
    { role: "assistant", text: "hi from claude" },
    { role: "user", text: "And of Greece?" },
  ]);
  assert.equal(turn.text, "hi from claude");
  const fourth = run();
  assert.match(flag(fourth, "--session-id"), /^[0-9a-f-]{36}$/, "the retry starts a new one");
  assert.match(fourth.asked, /And of Italy[\s\S]*And of Greece/, "with the whole chat");

  /* A Claude Code too old to keep a conversation: the turn is run the plain way, and still answers. */
  fs.writeFileSync(path.join(home, "old-claude"), "");
  const plain = await call("chat-b", [{ role: "user", text: "hello there" }]);
  fs.rmSync(path.join(home, "old-claude"));
  assert.equal(plain.text, "hi from claude");
  assert.equal(flag(run(), "--session-id") + flag(run(), "--resume"), "", "the answer came from a plain run");

  /* Autora's own background questions never join a chat's conversation. */
  await streamCli({ provider: "claude-cli", model: "", system: "x", messages: [{ role: "user", text: "pick memories" }], thread: "chat-a", background: true } as never, () => undefined);
  assert.equal(flag(run(), "--resume") + flag(run(), "--session-id"), "");
});

await test("a sign-in link a terminal cut into lines is read whole, with or without the hyperlink around it", async () => {
  const link = "https://claude.com/cai/oauth/authorize?code=true&client_id=abc&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Fcb&state=" + "x".repeat(120);
  const rows = link.match(/.{1,80}/g)!;
  const drawn = `Browser didn't open? Use the url below to sign in\r\n\x1b[38;5;248m${rows.join("\r\n")}\x1b[39m\r\n\r\nPaste code here if prompted > `;
  assert.equal(linkIn("claude", drawn), link, "the lines after it that are only address characters are the rest of it");
  assert.equal(linkIn("claude", `\x1b]8;id=7;${link}\x07${rows.join("\n")}\x1b]8;;\x07\nPaste code here`), link, "the hyperlink holds it whole");
  assert.equal(linkIn("claude", "see https://example.com/x and https://claude.ai/oauth/authorize?Ishort\n\nPaste code"), "https://claude.ai/oauth/authorize?Ishort", "only the vendor's own page, and a link that fits stays as it is");
  assert.equal(linkIn("gemini", `\x1b]8;;https://evil.example/accounts.google.com\x07x\x1b]8;;\x07`), null, "a hyperlink elsewhere is not the sign-in");
});

await test("a code with no sign-in waiting is refused", async () => {
  await assert.rejects(finishSignIn("claude", "good-code"), /No sign-in is waiting/);
});

await test("Gemini signs in from Settings, in a terminal of its own, and then answers the chat", async () => {
  if (!python) { console.log("  skip  (no python3 here)"); return; }
  fs.mkdirSync(path.join(home, ".gemini"), { recursive: true });
  fs.writeFileSync(path.join(home, ".gemini", "settings.json"), JSON.stringify({ ui: { theme: "dark" } }));
  const { url } = await startSignIn("gemini");
  assert.equal(new URL(url).hostname, "accounts.google.com");
  const settings = JSON.parse(fs.readFileSync(path.join(home, ".gemini", "settings.json"), "utf8"));
  assert.equal(settings.security.auth.selectedType, "oauth-personal");
  assert.equal(settings.ui.theme, "dark", "the rest of its settings stay");
  const done = await finishSignIn("gemini", "g-code");
  assert.equal(done.ok, true, done.detail);
  assert.equal((await chat("gemini-cli", "gemini-4-hydrogen-high")).text, "hi from gemini");
});

console.log(`subscription: ${passed} passed`);
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
