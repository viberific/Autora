/**
 * Dev mode: Autora editing itself, live, in a tab of its own.
 *
 * The person tells the agent they want to change Autora. The agent starts a second copy of Autora from its own
 * source (a git checkout under AUTORA_HOME, so it and its installed packages outlive an update), run with live
 * reload: Vite swaps a changed part of the page in place and `tsx watch` restarts the server when a server file
 * changes. The person opens that copy in another tab, at its own address, beside the Autora they are using, and
 * watches each edit land. Their own Autora is never touched: it is the released build, and it keeps running.
 *
 * - The copy listens only on this machine (127.0.0.1, AUTORA_DEV_PORT). The person reaches it at a name of its own
 *   (Settings, System, Addresses, or AUTORA_DEV_HOSTS: a public hostname on the same tunnel or proxy as Autora's): a request for that name comes in
 *   through this server's own gates (the peer gate, the rebinding check, the cross-site check) and is handed on to
 *   the copy. A name of its own, not a path under this one, because the page asks for /api and /ws at the root.
 * - The last good version is a snapshot: a git commit on the edit branch, with a ref (refs/autora-dev/good) at it.
 *   It starts as the commit the edits began from; `checkpoint` moves it to what is there now. `revert` throws away
 *   everything since and the copy reloads into it.
 * - `ship` is the person's word to keep it: only after they say so on a card (the tool asks every time, whatever
 *   the chat's approval setting) are the edits committed to the branch, the release raised as CLAUDE.md requires,
 *   the branch pushed and a pull request opened. Later edits in the same run go onto the same branch and the same
 *   pull request while it is open, rather than a new one each time.
 * - The copy runs only while someone is editing: `stop`, a ship, an hour and a half with no dev-mode call, or this
 *   server shutting down end it. The edits stay on disk until reverted or shipped.
 *
 * GitHub is reached with the GITHUB_TOKEN (or GH_TOKEN) from Settings > Secrets, sent as a header in git's
 * environment, never on a command line or in a remote's URL, where `ps` or .git/config would show it.
 */

import { spawn, execFile, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";
import { allSecrets, getSecret, keyFor } from "./state";
import { PROVIDERS } from "./providers";
import { killTree } from "./processes";
import { errorMessage } from "../src/lib/errors";
import { writeAtomic } from "./fsx";
import { allowedHostsSetting, devHostsSetting } from "./addresses";

const run = promisify(execFile);

// ----------------------------------------------------------------- settings --

/** The repository the copy is checked out from and pull requests go to, owner/name. */
function devRepo(): string {
  const named = (process.env.AUTORA_DEV_REPO || "").trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
  return /^[\w.-]+\/[\w.-]+$/.test(named) ? named : "viberific/autora";
}

/** Where the checkout and the copy's own settings live: beside Autora's data, so they survive an update. */
function devRoot(): string {
  const named = (process.env.AUTORA_DEV_DIR || "").trim();
  if (named) return named;
  const home = (process.env.AUTORA_HOME || "").trim();
  return path.join(home || path.join(process.cwd(), ".autora"), "dev");
}

function devPort(): number {
  const port = Number(process.env.AUTORA_DEV_PORT || 8819);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 8819;
}

/** The names the copy answers to, lower-case. Empty: the copy can run, but nobody can open it from outside. */
export function devHosts(raw: string | undefined = devHostsSetting()): string[] {
  return String(raw ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, ""))
    .filter((h) => /^[a-z0-9.-]+$/.test(h) && h.includes("."));
}

/** True when a request's Host header names the dev copy rather than Autora. */
export function isDevHost(host: string | undefined, hosts = devHosts()): boolean {
  if (!host || hosts.length === 0) return false;
  const name = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return hosts.includes(name);
}

/** The address the person opens the copy at. */
export function devUrl(hosts = devHosts()): string | null {
  return hosts[0] ? `https://${hosts[0]}/` : null;
}

/** A copy started by dev mode does not offer dev mode itself: one copy editing another is a loop, not a feature. */
export function insideDevCopy(): boolean {
  return process.env.AUTORA_DEV_CHILD === "1";
}

const IDLE_STOP_MS = 90 * 60_000;
const GOOD_REF = "refs/autora-dev/good";

// -------------------------------------------------------------------- state --

interface DevState {
  branch: string;
  /** The commit on main the edits started from. */
  base: string;
  pr?: { number: number; url: string };
  startedAt: number;
}

function repoDir(): string {
  return path.join(devRoot(), "autora");
}

function stateFile(): string {
  return path.join(devRoot(), "state.json");
}

function readState(): DevState | null {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    return typeof raw?.branch === "string" && typeof raw?.base === "string" ? raw : null;
  } catch {
    return null;
  }
}

function writeState(next: DevState | null) {
  if (next) writeAtomic(stateFile(), JSON.stringify(next, null, 2));
  else fs.rmSync(stateFile(), { force: true });
}

let child: ChildProcess | null = null;
let starting: Promise<DevResult> | null = null;
let idleTimer: NodeJS.Timeout | null = null;
const logTail: string[] = [];

function keepLog(chunk: string) {
  for (const line of chunk.split("\n")) {
    if (!line.trim()) continue;
    logTail.push(line.slice(0, 400));
  }
  if (logTail.length > 80) logTail.splice(0, logTail.length - 80);
}

function touch() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => void stopDev("idle"), IDLE_STOP_MS);
  idleTimer.unref?.();
}

function devRunning(): boolean {
  return !!child && child.exitCode === null && !child.killed;
}

// ---------------------------------------------------------------------- git --

/** git's environment with the GitHub token as a header for github.com only, or without one. */
function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || "Autora",
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || "autora@localhost",
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || "Autora",
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || "autora@localhost",
  };
  const token = githubToken();
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.https://github.com/.extraheader";
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${basic}`;
  }
  return env;
}

function githubToken(): string {
  return (getSecret("GITHUB_TOKEN") || getSecret("GH_TOKEN") || "").trim();
}

async function git(args: string[], cwd = repoDir(), timeout = 120_000): Promise<string> {
  const { stdout } = await run("git", args, { cwd, env: gitEnv(), timeout, maxBuffer: 32 * 1024 * 1024 });
  return stdout.trim();
}

/** Run a command, passing each line of output on; rejects with the last lines when it fails. */
function stream(cmd: string, args: string[], cwd: string, onOutput: (line: string) => void, env = process.env,
  cancelled: () => boolean = () => false): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const tail: string[] = [];
    const take = (buf: Buffer) => {
      const text = buf.toString();
      onOutput(text);
      tail.push(...text.split("\n").filter((l) => l.trim()));
      if (tail.length > 20) tail.splice(0, tail.length - 20);
    };
    proc.stdout.on("data", take);
    proc.stderr.on("data", take);
    const watch = setInterval(() => {
      if (cancelled() && proc.pid) killTree(proc.pid);
    }, 1000);
    proc.on("error", (err) => { clearInterval(watch); reject(err); });
    proc.on("close", (code) => {
      clearInterval(watch);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} failed (${code ?? "stopped"}):\n${tail.join("\n")}`));
    });
  });
}

// ------------------------------------------------------------ the release --

/** One higher than both: the branch's version must go above main's, and above whatever the branch already had. */
export function nextVersion(main: string, current: string): string {
  const parse = (v: string) => (v.match(/^(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
  const [a, b, c] = parse(main);
  if (a === undefined) throw new Error(`main's version "${main}" is not x.y.z`);
  const cur = parse(current);
  const higher = cur.length === 3 && (cur[0] - a || cur[1] - b || cur[2] - c) > 0;
  return higher ? current : `${a}.${b}.${c + 1}`;
}

/** package.json with its version set. */
export function setPackageVersion(text: string, version: string): string {
  return text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
}

/** package-lock.json with its top two versions set (the lock's own and the root package's), nothing else. */
export function setLockVersion(text: string, version: string): string {
  let left = 2;
  return text.replace(/("version"\s*:\s*")[^"]*(")/g, (whole, a, b) => (left-- > 0 ? `${a}${version}${b}` : whole));
}

/**
 * umbrel-app.yml with this release's notes on top of `releaseNotes: >-`. A release already on top (a later ship
 * onto the same pull request) gets the new sentence added to its paragraph, rather than a second entry.
 */
export function setReleaseNotes(text: string, version: string, notes: string): string {
  const clean = notes.replace(/\s+/g, " ").trim();
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^releaseNotes:\s*>-?\s*$/.test(l));
  if (at < 0) throw new Error("umbrel-app.yml has no `releaseNotes: >-` block");
  const first = lines[at + 1] ?? "";
  if (first.startsWith(`  ${version}: `)) {
    lines[at + 1] = `${first.trimEnd()} ${clean}`;
  } else {
    lines.splice(at + 1, 0, `  ${version}: ${clean}`, "");
  }
  return lines.join("\n");
}

/** Paths whose change has to raise the release (the list in .github/scripts/check_release.py). */
const RELEASED = [
  "src/", "server/", "server.ts", "package.json", "public/", "index.html", "vite.config.ts", "Dockerfile",
  "blofstedt-autora/docker-compose.yml", "spectra-editor/", "opencut-editor/", "opencut/", "gdevelop-editor/",
  "gdevelop/", "office/", "scripts/build-office.mjs",
];

/** Built into the image and borrowed by the copy (see linkBuiltEditors): an edit here ships, but does not show live. */
const BORROWED = ["office/", "spectra-editor/", "spectra/", "opencut-editor/", "opencut/", "gdevelop-editor/", "gdevelop/", "autora-3d/", "photo/"];

export function notLive(files: string[]): string[] {
  return files.filter((f) => BORROWED.some((p) => f.startsWith(p)));
}

export function needsRelease(files: string[]): boolean {
  return files.some((f) => RELEASED.some((p) => f.startsWith(p)) && !f.split("/").includes("node_modules"));
}

// ---------------------------------------------------------------- results --

interface DevResult {
  ok: boolean;
  summary: string;
}

function fail(summary: string): DevResult {
  return { ok: false, summary };
}

// -------------------------------------------------------------- the checkout --

async function ensureCheckout(onOutput: (line: string) => void): Promise<void> {
  const dir = repoDir();
  if (fs.existsSync(path.join(dir, ".git"))) {
    // The remote is the plain URL: the token travels in git's environment, never in .git/config.
    await git(["remote", "set-url", "origin", `https://github.com/${devRepo()}.git`]);
  } else {
    fs.mkdirSync(devRoot(), { recursive: true });
    onOutput(`Getting Autora's source from github.com/${devRepo()} (once; kept for next time)...\n`);
    await stream("git", ["clone", "--filter=blob:none", "--no-tags", `https://github.com/${devRepo()}.git`, dir],
      devRoot(), onOutput, gitEnv());
  }
  /* The borrowed dist/ is a link, which .gitignore's `dist/` (a directory) does not match: without this, a revert's
     `git clean` would delete it and a ship's `git add -A` would commit a path on this machine. */
  const exclude = path.join(dir, ".git", "info", "exclude");
  const had = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
  if (!had.includes("# autora-dev")) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    fs.writeFileSync(exclude, `${had.trimEnd()}\n# autora-dev\n/dist\nnode_modules\n`);
  }
}

/** Packages for the copy, installed again only when the lockfile changed since the last install. */
async function ensurePackages(onOutput: (line: string) => void, cancelled: () => boolean): Promise<void> {
  const dir = repoDir();
  const lock = fs.readFileSync(path.join(dir, "package-lock.json"));
  // The version line changes every release and moves no package; leave it out of the fingerprint.
  const hash = crypto.createHash("sha1").update(setLockVersion(lock.toString(), "0")).digest("hex");
  const mark = path.join(devRoot(), "packages.sha1");
  const have = fs.existsSync(mark) ? fs.readFileSync(mark, "utf8").trim() : "";
  if (have === hash && fs.existsSync(path.join(dir, "node_modules", ".bin", "tsx"))) return;
  onOutput("Installing the copy's packages (a few minutes the first time)...\n");
  const env = { ...process.env, NODE_ENV: "development", npm_config_audit: "false", npm_config_fund: "false" };
  await stream("npm", ["ci", "--no-audit", "--no-fund"], dir, onOutput, env, cancelled);
  fs.writeFileSync(mark, hash);
}

/**
 * The embedded editors (PDF, video, games, 3D, photo, Office) are built in the image and take most of an hour to
 * build from source. The copy borrows the running build's: its dist/ is a link to this server's. A change to one of
 * those editors does not show in the copy; the page, the server and the agent all do.
 */
function linkBuiltEditors() {
  const dist = path.join(repoDir(), "dist");
  const ours = path.join(process.cwd(), "dist");
  if (!fs.existsSync(ours)) return;
  try {
    fs.lstatSync(dist);
    return; // the link already, or a dist/ someone built by hand: leave it
  } catch {
    fs.symlinkSync(ours, dist, "dir");
  }
}

/** Begin on a fresh branch from main, or carry on with the one already there. */
async function ensureBranch(onOutput: (line: string) => void): Promise<{ state: DevState; resumed: boolean }> {
  const was = readState();
  if (was) {
    let open = true;
    if (was.pr) {
      const pr = await githubApi("GET", `/repos/${devRepo()}/pulls/${was.pr.number}`).catch(() => null);
      open = !pr || pr.state === "open";
    }
    const current = await git(["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "");
    if (open && current === was.branch) return { state: was, resumed: true };
  }
  await git(["fetch", "--no-tags", "origin", "main"], repoDir(), 300_000);
  const dirty = await git(["status", "--porcelain"]);
  if (dirty) {
    // Left over from a run that never shipped or reverted: kept, not thrown away.
    await git(["stash", "push", "--include-untracked", "-m", `autora-dev leftovers ${new Date().toISOString()}`]);
    onOutput("Edits left from an earlier run were set aside with git stash in the checkout.\n");
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  const branch = `autora-dev/${stamp}`;
  await git(["checkout", "-B", branch, "origin/main"]);
  const base = await git(["rev-parse", "HEAD"]);
  await git(["update-ref", GOOD_REF, base]);
  const state: DevState = { branch, base, startedAt: Date.now() };
  writeState(state);
  return { state, resumed: false };
}

// ------------------------------------------------------------------ the copy --

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Keys saved in this Autora's Settings, so the copy's agent can answer too. Its own settings start empty.
  for (const spec of PROVIDERS) {
    const name = spec.envKeys[0];
    const key = keyFor(spec.id);
    if (name && key && !env[name]) env[name] = key;
  }
  for (const [name, value] of Object.entries(allSecrets())) if (!env[name]) env[name] = value;
  const allowed = [allowedHostsSetting(), ...devHosts()].filter(Boolean).join(",");
  return {
    ...env,
    NODE_ENV: "development",
    AUTORA_DEV_CHILD: "1",
    AUTORA_HOST: "127.0.0.1",
    AUTORA_PORT: String(devPort()),
    AUTORA_TLS: "0",
    AUTORA_HOME: path.join(devRoot(), "home"),
    AUTORA_STATE_DIR: "",
    AUTORA_ALLOWED_HOSTS: allowed,
    NODE_OPTIONS: "--max-old-space-size=900",
  };
}

async function answers(timeoutMs: number, cancelled: () => boolean): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until && !cancelled()) {
    if (!devRunning()) return false;
    const ok = await new Promise<boolean>((resolve) => {
      const req = http.get({ host: "127.0.0.1", port: devPort(), path: "/api/origin", timeout: 3000 }, (res) => {
        res.resume();
        resolve((res.statusCode ?? 500) < 500);
      });
      req.on("error", () => resolve(false));
      req.on("timeout", () => { req.destroy(); resolve(false); });
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

async function launch(cancelled: () => boolean): Promise<boolean> {
  const dir = repoDir();
  fs.mkdirSync(path.join(devRoot(), "home"), { recursive: true });
  logTail.length = 0;
  const tsx = path.join(dir, "node_modules", ".bin", "tsx");
  const proc = spawn(tsx, ["watch", "--clear-screen=false", "server.ts"], {
    cwd: dir, env: childEnv(), stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  child = proc;
  proc.stdout?.on("data", (b: Buffer) => keepLog(b.toString()));
  proc.stderr?.on("data", (b: Buffer) => keepLog(b.toString()));
  proc.on("exit", () => {
    if (child === proc) child = null;
  });
  return answers(240_000, cancelled);
}

// ----------------------------------------------------------------- actions --

export async function startDev(onOutput: (line: string) => void, cancelled: () => boolean): Promise<DevResult> {
  if (insideDevCopy()) return fail("This is the dev copy itself. Edit Autora from the person's own Autora, not from here.");
  if (starting) return starting;
  starting = (async (): Promise<DevResult> => {
    try {
      touch();
      await ensureCheckout(onOutput);
      const { state, resumed } = await ensureBranch(onOutput);
      await ensurePackages(onOutput, cancelled);
      linkBuiltEditors();
      if (!devRunning()) {
        onOutput("Starting the dev copy...\n");
        const up = await launch(cancelled);
        if (!up) {
          const tail = logTail.slice(-15).join("\n");
          await stopDev("failed");
          return fail(`The dev copy did not start. Its last lines:\n${tail || "(nothing)"}`);
        }
      }
      const url = devUrl();
      return {
        ok: true,
        summary: [
          resumed ? `Dev mode is on again, carrying on with branch ${state.branch}.` : `Dev mode is on: branch ${state.branch}, from main at ${state.base.slice(0, 7)}.`,
          `Source to edit: ${repoDir()} (use absolute paths). Page changes show at once; a server change restarts the copy in a few seconds.`,
          url
            ? `The person opens the copy in a new tab at ${url} -- give them that link.`
            : "No address is set for the copy, so the person cannot open it yet: tell them it needs a public hostname for it on their tunnel, routed to this container, and that name entered as Dev mode's address in Settings, System, Addresses (or AUTORA_DEV_HOSTS).",
          state.pr ? `Shipping adds to the open pull request #${state.pr.number} (${state.pr.url}).` : "",
          "Their own Autora is not changed. `revert` goes back to the last good version, `checkpoint` makes the present the last good version, `ship` (only after the person says so) commits and opens a pull request.",
        ].filter(Boolean).join("\n"),
      };
    } catch (err) {
      return fail(`Dev mode could not start: ${String(errorMessage(err)).slice(0, 1500)}` +
        (githubToken() ? "" : "\nThere is no GITHUB_TOKEN in Settings > Secrets; the source may be private, and shipping needs one."));
    } finally {
      starting = null;
    }
  })();
  return starting;
}

/** What has changed: since the last good version, and since main. */
async function changes(): Promise<{ sinceGood: string[]; sinceBase: string[] }> {
  const state = readState();
  if (!state) return { sinceGood: [], sinceBase: [] };
  const list = async (from: string) => {
    const tracked = await git(["diff", "--name-only", from]).catch(() => "");
    const fresh = await git(["ls-files", "--others", "--exclude-standard"]).catch(() => "");
    return [...new Set([...tracked.split("\n"), ...fresh.split("\n")].filter(Boolean))].sort();
  };
  return { sinceGood: await list(GOOD_REF), sinceBase: await list(state.base) };
}

export async function devStatus(): Promise<DevResult> {
  const state = readState();
  if (!state) return { ok: true, summary: "Dev mode is off: nothing is being edited." };
  touch();
  const { sinceGood, sinceBase } = await changes();
  return {
    ok: true,
    summary: [
      `Dev mode: branch ${state.branch}, the copy is ${devRunning() ? "running" : "stopped"}${devUrl() ? ` at ${devUrl()}` : ""}.`,
      `Changed since the last good version (${sinceGood.length}): ${sinceGood.slice(0, 30).join(", ") || "nothing"}.`,
      `Changed since main (${sinceBase.length}): ${sinceBase.slice(0, 30).join(", ") || "nothing"}.`,
      state.pr ? `Open pull request: #${state.pr.number} ${state.pr.url}` : "",
      notLive(sinceBase).length
        ? `Not shown live (the copy uses the installed build of the embedded editors; these ship but only show after the release): ${notLive(sinceBase).join(", ")}.`
        : "",
      devRunning() && logTail.length ? `The copy's last lines:\n${logTail.slice(-8).join("\n")}` : "",
    ].filter(Boolean).join("\n"),
  };
}

export async function devCheckpoint(label: string): Promise<DevResult> {
  const state = readState();
  if (!state) return fail("Dev mode is off; start it first.");
  touch();
  await git(["add", "-A"]);
  const staged = await git(["diff", "--cached", "--name-only"]);
  if (staged) await git(["commit", "-q", "-m", `Checkpoint: ${label.trim() || "a good version"}`]);
  await git(["update-ref", GOOD_REF, "HEAD"]);
  return { ok: true, summary: staged ? `Saved as the last good version (${staged.split("\n").length} files).` : "Nothing new since the last good version; it stays where it was." };
}

export async function devRevert(to: "good" | "start"): Promise<DevResult> {
  const state = readState();
  if (!state) return fail("Dev mode is off; there is nothing to revert.");
  touch();
  const target = to === "start" ? state.base : GOOD_REF;
  const { sinceGood, sinceBase } = await changes();
  const lost = to === "start" ? sinceBase : sinceGood;
  await git(["reset", "-q", "--hard", target]);
  await git(["clean", "-fdq"]);
  if (to === "start") await git(["update-ref", GOOD_REF, state.base]);
  return {
    ok: true,
    summary: lost.length
      ? `Reverted to ${to === "start" ? "where the edits began (main)" : "the last good version"}: ${lost.length} file(s) put back (${lost.slice(0, 20).join(", ")}). The copy reloads by itself.`
      : "Nothing had changed; the copy is already at that version.",
  };
}

const GITHUB_TIMEOUT_MS = 30_000;

async function githubApi(method: string, route: string, body?: unknown): Promise<any> {
  const token = githubToken();
  const res = await fetch(`https://api.github.com${route}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    // Shipping must not hang on a GitHub that never answers.
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${method} ${route}: ${res.status} ${data?.message ?? ""}`.trim());
  return data;
}

interface ShipArgs {
  title: string;
  notes: string;
  /** Asks the person; true only on their yes. */
  confirm: (detail: string) => Promise<boolean>;
}

export async function devShip(args: ShipArgs, onOutput: (line: string) => void): Promise<DevResult> {
  const state = readState();
  if (!state) return fail("Dev mode is off; there is nothing to ship.");
  if (!githubToken()) return fail("Shipping needs a GitHub token: the person adds GITHUB_TOKEN in Settings > Secrets (a token that can push to the repository and open pull requests).");
  const title = args.title.trim();
  const notes = args.notes.trim();
  if (!title || !notes) return fail("ship needs a title (the pull request's) and notes (a sentence or two for the release notes, in the person's words where possible).");
  touch();
  const { sinceBase } = await changes();
  if (sinceBase.length === 0) return fail("Nothing has changed since main; there is nothing to ship.");

  const detail = [
    state.pr ? `Adds to pull request #${state.pr.number}.` : `Opens a new pull request on ${devRepo()}: "${title}".`,
    `${sinceBase.length} file(s): ${sinceBase.slice(0, 12).join(", ")}${sinceBase.length > 12 ? ", ..." : ""}`,
    "Nothing is merged; merging stays with you.",
  ].join("\n");
  if (!(await args.confirm(detail))) {
    return { ok: true, summary: "The person did not confirm. Nothing was committed or pushed; the edits are still in the copy." };
  }

  const dir = repoDir();
  await git(["fetch", "--no-tags", "origin", "main"], dir, 300_000);
  if (needsRelease(sinceBase)) {
    const mainVersion = JSON.parse(await git(["show", "origin/main:package.json"])).version as string;
    const pkgPath = path.join(dir, "package.json");
    const current = JSON.parse(fs.readFileSync(pkgPath, "utf8")).version as string;
    const version = nextVersion(mainVersion, current);
    fs.writeFileSync(pkgPath, setPackageVersion(fs.readFileSync(pkgPath, "utf8"), version));
    const lockPath = path.join(dir, "package-lock.json");
    fs.writeFileSync(lockPath, setLockVersion(fs.readFileSync(lockPath, "utf8"), version));
    const manifest = path.join(dir, "blofstedt-autora", "umbrel-app.yml");
    fs.writeFileSync(manifest, setReleaseNotes(fs.readFileSync(manifest, "utf8"), version, notes));
    onOutput(`Release raised to ${version}.\n`);
  }
  await git(["add", "-A"]);
  const staged = await git(["diff", "--cached", "--name-only"]);
  if (staged) {
    await git(["commit", "-q", "-m", `${title}\n\n${notes}\n\nMade in Autora's dev mode.`]);
  }
  await git(["update-ref", GOOD_REF, "HEAD"]);
  onOutput(`Pushing ${state.branch}...\n`);
  await stream("git", ["push", "-u", "origin", `HEAD:refs/heads/${state.branch}`], dir, onOutput, gitEnv());

  let pr = state.pr;
  if (pr) {
    const now = await githubApi("GET", `/repos/${devRepo()}/pulls/${pr.number}`).catch(() => null);
    if (!now || now.state !== "open") pr = undefined;
  }
  if (!pr) {
    const made = await githubApi("POST", `/repos/${devRepo()}/pulls`, {
      title,
      head: state.branch,
      base: "main",
      body: `${notes}\n\nMade with Autora's dev mode: edited live in the dev copy and committed on the person's OK.`,
    });
    pr = { number: made.number, url: made.html_url };
  }
  writeState({ ...state, pr });
  return {
    ok: true,
    summary: `Committed and pushed to ${state.branch}; pull request #${pr.number}: ${pr.url}. Nothing is merged. ` +
      "Further edits in this run go onto the same pull request. The copy keeps running; stop it when the person is done.",
  };
}

export async function stopDev(why: "asked" | "idle" | "failed" | "shutdown" = "asked"): Promise<DevResult> {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  const proc = child;
  child = null;
  if (proc?.pid) killTree(proc.pid, "SIGTERM", 1500);
  if (why === "idle") console.log("[dev] the dev copy was stopped after a long time unused; its edits are kept");
  return { ok: true, summary: proc ? "The dev copy is stopped. Its edits stay in the checkout; start dev mode again to carry on." : "The dev copy was not running." };
}

// ------------------------------------------------------------- the routing --

function devDownPage(res: http.ServerResponse) {
  res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Autora dev copy</title>` +
    `<body style="font:16px system-ui;padding:2rem;max-width:32rem">The dev copy of Autora is not running. ` +
    `Ask Autora to start dev mode, then reload this tab.</body>`);
}

/** Hand a request for the dev copy's name on to the copy. Its body has not been read yet. */
export function proxyDev(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!devRunning()) return devDownPage(res);
  const up = http.request({
    host: "127.0.0.1", port: devPort(), method: req.method, path: req.url, headers: req.headers,
  }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) devDownPage(res);
    else res.destroy();
  });
  req.pipe(up);
}

/** The same for a websocket (the copy's sockets and Vite's live reload). */
export function proxyDevUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
  if (!devRunning()) {
    socket.destroy();
    return;
  }
  const up = net.connect(devPort(), "127.0.0.1", () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  const close = () => { up.destroy(); socket.destroy(); };
  up.on("error", close);
  socket.on("error", close);
}
