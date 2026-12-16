/**
 * Signing a subscription CLI in from Settings, so a subscription can answer the chat without anyone opening a terminal in the
 * container.
 *
 * Both CLIs sign in the same way when there is no browser beside them: they print a link, the person approves it in their own
 * browser, the page shows a code, and the code is typed back into the CLI. This runs the CLI's own sign-in, hands the link to the
 * page, and types the code the person pastes. Nothing here talks to Anthropic or Google itself. Gemini writes its own sign-in
 * under its HOME (AUTORA_DELEGATE_HOME, under /data in the image), where every later turn finds it and which it refreshes
 * itself; Claude's long-lived token is the one sign-in Autora keeps (below).
 *
 * A sign-in can still lapse (revoked, a year gone, a plan ended). Neither CLI says so until a call is refused, so a refused
 * turn marks it (clibin.ts noteSignInLapsed), the status here then says signed out, and `watchSignIns` checks every half hour
 * so the person is asked to sign in again rather than finding out from a failed chat.
 *
 * - Claude: `claude setup-token`, in a pseudo-terminal (it draws its prompt only in one), gives a sign-in that lasts a year
 *   rather than one that lapses when its refresh does. It prints the token once the code is taken: that token is saved with
 *   the keys (state.ts saveClaudeToken), blanked from every event, and handed to Claude Code alone as CLAUDE_CODE_OAUTH_TOKEN
 *   (vendor.ts vendorEnv). Without python3 for the terminal, `claude auth login --claudeai`, which reads the code from
 *   standard input and keeps its own sign-in in its HOME.
 * - Gemini: the `gemini` CLI asks for its code only in an interactive terminal, so it is given one (a pseudo-terminal from
 *   python3, which the image carries). Its auth type is set to "Sign in with Google" first: without that setting even a signed-in
 *   CLI answers "Please set an Auth method".
 *
 * One sign-in per CLI at a time; starting again replaces the one waiting. One that is never finished is stopped after ten
 * minutes. The code is written to the CLI and nowhere else -- not to an event, not to the log.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { claudeToken, cliHome, cliPath, cliSignedIn, geminiCredsFile, noteClaudeSignedIn, noteSignInLapsed, noteSignInWorked, signInLapsed } from "./clibin";
import { claudeTokenSavedAt, saveClaudeToken } from "./state";
import { redact, vendorEnv } from "./vendor";

type SignInCli = "claude" | "gemini";

/** The CLI behind a subscription provider, or null for any other provider. */
export function signInCliOf(providerId: string): SignInCli | null {
  return providerId === "claude-cli" ? "claude" : providerId === "gemini-cli" ? "gemini" : null;
}

interface SignInStatus {
  /** The CLI is on this host. */
  installed: boolean;
  signed_in: boolean;
  /** Which program answers: "claude", "gemini", or "agy" where the box has Antigravity's. */
  via: string;
  /** A sign-in waiting for its code, with the link to open. */
  pending: { url: string } | null;
  /** When the sign-in runs out, in ms, where that is known (a token saved here: a year from when it was saved). */
  expires_at?: number | null;
  /** One sentence for the person. */
  detail: string;
}

interface Pending {
  child: ChildProcess;
  /** "token": Claude's `setup-token`, whose token is saved here; "login": the CLI keeps its own sign-in. */
  mode: "token" | "login";
  startedAt: number;
  url: string;
  output: string;
  exited: boolean;
  code: number | null;
  timer: NodeJS.Timeout;
}

const pending = new Map<SignInCli, Pending>();

/** How long a sign-in may wait for its code before it is stopped. */
const WAIT_MS = 10 * 60_000;

/** How long Claude's `setup-token` sign-in lasts, and how long before its end the person is asked to renew it. */
const TOKEN_LIFE_MS = 365 * 24 * 3600_000;
const RENEW_BEFORE_MS = 14 * 24 * 3600_000;

/** Claude's long-lived token in what `setup-token` printed. */
const CLAUDE_TOKEN = /sk-ant-oat\d*-[A-Za-z0-9_-]{20,}/;

/** The token in what `setup-token` printed, or undefined. A terminal too narrow breaks it across lines: a line after it that
    is nothing but token characters is the rest of it (the sentence after it has spaces, and is not). */
function tokenIn(text: string): string | undefined {
  const lines = plain(text).split("\n").map((l) => l.trim());
  for (let i = 0; i < lines.length; i += 1) {
    const start = CLAUDE_TOKEN.exec(lines[i]!);
    if (!start) continue;
    let token = start[0];
    if (lines[i]!.endsWith(token)) {
      for (let j = i + 1; j < lines.length && /^[A-Za-z0-9_-]+$/.test(lines[j]!); j += 1) token += lines[j];
    }
    return token;
  }
  return undefined;
}

/** A terminal for a program that only asks questions in one: runs argv[1:] in a pseudo-terminal and relays both ways. The
    terminal is given a real size (COLUMNS by LINES): a new one is 0 by 0, a CLI then draws for 80 columns whatever COLUMNS
    says, and the several-hundred-character sign-in link came out cut into lines. */
const PTY_RELAY = `
import fcntl, os, pty, select, signal, struct, sys, termios
pid, fd = pty.fork()
if pid == 0:
    try: fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", int(os.environ.get("LINES") or 50), int(os.environ.get("COLUMNS") or 1000), 0, 0))
    except Exception: pass
    os.execvp(sys.argv[1], sys.argv[1:])
def stop(*_):
    try: os.kill(pid, signal.SIGKILL)
    except OSError: pass
    os._exit(1)
signal.signal(signal.SIGTERM, stop)
src = sys.stdin.fileno()
reading = True
while True:
    ready, _, _ = select.select([fd] + ([src] if reading else []), [], [])
    if fd in ready:
        try: data = os.read(fd, 65536)
        except OSError: break
        if not data: break
        os.write(1, data)
    if reading and src in ready:
        data = os.read(src, 4096)
        if data: os.write(fd, data)
        else: reading = False
_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status))
`;

/** Terminal colour and cursor codes out, so the link and the prompt can be read from what the CLI printed. */
function plain(text: string): string {
  return text
    /* A terminal program skips over blanks with a cursor move rather than writing spaces ("Press Enter to retry" arrives as
       Press, a move, Enter...): the move is the space it stands for, or what it said reads "PressEnter toretry". */
    .replace(/\x1b\[(\d*)C/g, (_, n: string) => " ".repeat(Math.min(Number(n) || 1, 200)))
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/\x1b[\]P^_][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\r/g, "");
}

/** The sign-in link in what the CLI printed: the vendor's own page, never any other address it happened to mention.

    The link is several hundred characters, and a terminal narrower than that shows it cut into lines: taken from the first
    line alone, the page it opened said the link was broken (the person, 2026-12-16). So it is read, first, from the terminal
    hyperlink the CLI draws around it (OSC 8), which holds the whole address however it is laid out; failing that, a line
    after it that is nothing but address characters is the rest of it, as tokenIn does for the token. */
export function linkIn(id: SignInCli, text: string): string | null {
  const hosts = id === "claude" ? /^(?:claude\.com|claude\.ai|console\.anthropic\.com|platform\.claude\.com)$/ : /^accounts\.google\.com$/;
  const ours = (found: string) => {
    try { return hosts.test(new URL(found).hostname); } catch { return false; }
  };
  for (const m of text.matchAll(/\x1b\]8;[^;\x07\x1b]*;(https:\/\/[^\x07\x1b\s]+)(?:\x07|\x1b\\)/g)) {
    if (ours(m[1]!)) return m[1]!;
  }
  const lines = plain(text).split("\n").map((l) => l.trim());
  for (let i = 0; i < lines.length; i += 1) {
    for (const found of lines[i]!.match(/https:\/\/[^\s"'<>]+/g) ?? []) {
      if (!ours(found)) continue;
      let link = found;
      if (lines[i]!.endsWith(found)) {
        for (let j = i + 1; j < lines.length && /^[A-Za-z0-9\-._~%!$&'()*+,;=:@/?#[\]]+$/.test(lines[j]!) && !/^https?:\/\//.test(lines[j]!); j += 1) link += lines[j];
      }
      return link;
    }
  }
  return null;
}

/** The environment a sign-in runs in: the delegates' own (no other service's keys), with HOME where the sign-in is kept. */
function signInEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const home = cliHome();
  try { fs.mkdirSync(home, { recursive: true }); } catch { /* the CLI says so */ }
  return { ...vendorEnv(), HOME: home, ...extra };
}

/** Gemini signs in with Google only once its settings say that is the way; anything else the file holds stays. */
function chooseGoogleSignIn(): void {
  const file = path.join(cliHome(), ".gemini", "settings.json");
  let settings: Record<string, any> = {};
  try { settings = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none yet, or unreadable: start one */ }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) settings = {};
  if (settings.security?.auth?.selectedType === "oauth-personal") return;
  settings.security = { ...(settings.security ?? {}), auth: { ...(settings.security?.auth ?? {}), selectedType: "oauth-personal" } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}

/** Whether a file was written since `since`. */
function fresh(file: string, since: number): boolean {
  try { return fs.statSync(file).mtimeMs >= since - 1000; } catch { return false; }
}

function stop(id: SignInCli): void {
  const was = pending.get(id);
  if (!was) return;
  pending.delete(id);
  clearTimeout(was.timer);
  if (!was.exited) was.child.kill("SIGKILL");
}

process.once("exit", () => { for (const id of [...pending.keys()]) stop(id); });

/** Ask Claude Code whether it is signed in: its own answer, since a sign-in may live where no file shows it. With it, when
    its own sign-in runs out (`loginExpiresAt`), where it says. */
function claudeSignedIn(bin: string): Promise<{ signedIn: boolean; expiresAt: number | null }> {
  const guess = () => ({ signedIn: cliSignedIn("claude"), expiresAt: null });
  return new Promise((resolve) => {
    let out = "";
    let child: ChildProcess;
    try {
      // In its own home: never the server's folder, where a CLI that misread the question could leave files.
      child = spawn(bin, ["auth", "status", "--json"], { env: signInEnv(), cwd: cliHome(), stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      resolve(guess());
      return;
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => { out += chunk; });
    child.on("error", () => { clearTimeout(timer); resolve(guess()); });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const said = JSON.parse(out);
        const at = said.loginExpiresAt == null ? NaN : typeof said.loginExpiresAt === "number" ? said.loginExpiresAt : Date.parse(String(said.loginExpiresAt));
        resolve({ signedIn: said.loggedIn === true, expiresAt: Number.isFinite(at) ? at : null });
      } catch { resolve(guess()); }
    });
  });
}

export async function signInStatus(id: SignInCli): Promise<SignInStatus> {
  const waiting = pending.get(id);
  const open = waiting && !waiting.exited ? { url: waiting.url } : null;
  if (id === "claude") {
    const bin = cliPath("claude");
    if (!bin) {
      return { installed: false, signed_in: false, via: "claude", pending: null, detail: "Claude Code is not installed on this host (npm install -g @anthropic-ai/claude-code)." };
    }
    const said = await claudeSignedIn(bin);
    const now = Date.now();
    /* A token saved here lasts a year from when it was saved; Claude Code's own sign-in says when it ends, where it does. */
    const savedAt = claudeTokenSavedAt();
    const expiresAt = savedAt && claudeToken() ? savedAt + TOKEN_LIFE_MS : said.expiresAt;
    if (expiresAt !== null && expiresAt <= now) noteSignInLapsed("claude", now);
    const lapsed = signInLapsed("claude");
    const signedIn = said.signedIn && !lapsed;
    noteClaudeSignedIn(signedIn);
    const until = expiresAt ? new Date(expiresAt).toISOString().slice(0, 10) : "";
    const detail = lapsed ? "Its sign-in has expired or was refused. Sign in again to keep chatting on the subscription."
      : !signedIn ? "Not signed in yet."
      : savedAt ? `Signed in to Claude until ${until}${expiresAt! - now < RENEW_BEFORE_MS ? ": sign in again soon to keep it going" : ""}.`
      : "Signed in to Claude. Sign in again here for a sign-in that lasts a year.";
    return { installed: true, signed_in: signedIn, via: "claude", pending: open, expires_at: expiresAt, detail };
  }
  if (cliPath("agy")) {
    const lapsed = signInLapsed("gemini");
    return {
      installed: true, signed_in: !lapsed, via: "agy", pending: null,
      detail: lapsed
        ? "Antigravity's agy was refused its sign-in, so Autora is not using it. Sign in again in agy on this host, then press Try it again."
        : "Antigravity's agy answers, with its own sign-in.",
    };
  }
  if (!cliPath("gemini")) {
    return { installed: false, signed_in: false, via: "gemini", pending: null, detail: "The Gemini CLI is not installed on this host (npm install -g @google/gemini-cli)." };
  }
  const signedIn = cliSignedIn("gemini");
  const detail = signedIn ? "Signed in with Google."
    : signInLapsed("gemini") ? "Its Google sign-in has expired or was refused. Sign in again to keep chatting on the subscription."
    : "Not signed in yet.";
  return { installed: true, signed_in: signedIn, via: "gemini", pending: open, detail };
}

/** Start the CLI's own sign-in and wait for the link it prints. */
export async function startSignIn(id: SignInCli): Promise<{ url: string }> {
  stop(id);
  let child: ChildProcess;
  let mode: Pending["mode"] = "login";
  if (id === "claude") {
    const bin = cliPath("claude");
    if (!bin) throw new Error("Claude Code is not installed on this host.");
    const python = cliPath("python3");
    if (python) {
      /* The year-long sign-in. Wide, so the link is printed on one line; in its home, as `auth status` is. */
      mode = "token";
      child = spawn(python, ["-I", "-c", PTY_RELAY, bin, "setup-token"], {
        env: signInEnv({ BROWSER: "none", TERM: "xterm-256color", COLUMNS: "1000", LINES: "50" }),
        cwd: cliHome(),
        stdio: ["pipe", "pipe", "pipe"],
      });
    } else {
      child = spawn(bin, ["auth", "login", "--claudeai"], { env: signInEnv({ BROWSER: "none" }), stdio: ["pipe", "pipe", "pipe"] });
    }
  } else {
    const bin = cliPath("gemini");
    if (!bin) throw new Error("The Gemini CLI is not installed on this host.");
    const python = cliPath("python3");
    if (!python) throw new Error("Signing Gemini in needs python3 on this host, for the terminal the Gemini CLI asks in.");
    chooseGoogleSignIn();
    child = spawn(python, ["-I", "-c", PTY_RELAY, bin], {
      env: signInEnv({ NO_BROWSER: "true", TERM: "xterm-256color", COLUMNS: "400", LINES: "50" }),
      cwd: cliHome(),
      stdio: ["pipe", "pipe", "pipe"],
    });
  }
  const run: Pending = {
    child, mode, startedAt: Date.now(), url: "", output: "", exited: false, code: null,
    timer: setTimeout(() => stop(id), WAIT_MS),
  };
  pending.set(id, run);
  child.stdin?.on("error", () => undefined);

  return await new Promise<{ url: string }>((resolve, reject) => {
    const give = setTimeout(() => {
      stop(id);
      reject(new Error(`It printed no sign-in link. It said: ${clip(run.output)}`));
    }, 45_000);
    const heard = (chunk: Buffer | string) => {
      run.output = (run.output + String(chunk)).slice(-20_000);
      if (run.url) return;
      const url = linkIn(id, run.output);
      if (url) {
        run.url = url;
        clearTimeout(give);
        resolve({ url });
      }
    };
    child.stdout?.on("data", heard);
    child.stderr?.on("data", heard);
    child.on("error", (err) => {
      run.exited = true;
      clearTimeout(give);
      if (!run.url) { stop(id); reject(new Error(`Could not start the sign-in: ${err.message}`)); }
    });
    child.on("close", (code) => {
      run.exited = true;
      run.code = code;
      if (!run.url) {
        clearTimeout(give);
        stop(id);
        reject(new Error(`The sign-in stopped before it gave a link. It said: ${clip(run.output)}`));
      }
    });
  });
}

/** Type the person's code into the waiting sign-in, and say how it went. */
export async function finishSignIn(id: SignInCli, code: string): Promise<SignInStatus & { ok: boolean }> {
  const run = pending.get(id);
  if (!run || run.exited) {
    stop(id);
    throw new Error("No sign-in is waiting for a code. Start it again.");
  }
  const said = run.output.length;
  run.child.stdin?.write(`${code.trim()}${id === "gemini" || run.mode === "token" ? "\r" : "\n"}`);

  /* Claude's sign-in exits once the code is taken. Gemini's goes on into its chat screen once it has written its sign-in, so the
     file appearing is the sign that it worked. */
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (id === "gemini" && fs.existsSync(geminiCredsFile())) {
      // Written in one go, but given a moment before the CLI is stopped, so it is never stopped half-way through the file.
      await new Promise((r) => setTimeout(r, 750));
      break;
    }
    /* `setup-token` prints the token once the code is taken, and waits for a key before it exits: the token is the sign. */
    if (run.mode === "token" && tokenIn(run.output.slice(said))) {
      // Given a moment, so a token still arriving is read whole.
      await new Promise((r) => setTimeout(r, 300));
      break;
    }
    if (run.exited) break;
    /* Claude refuses a code at once (wrong, expired, from an earlier sign-in) and then waits at "Press Enter to retry"
       rather than exiting: waiting on for a token kept the page on "Signing in…" for the full 90 seconds. */
    if (id === "claude" && /OAuth error|Press\s*Enter\s*to\s*retry|wasn't accepted/i.test(plain(run.output.slice(said)))) {
      await new Promise((r) => setTimeout(r, 300));
      break;
    }
    if (id === "gemini" && /failed to authenticate|authorization code is required/i.test(plain(run.output.slice(said)))) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const after = plain(run.output.slice(said));
  /* Saved before anything else reads the output: from here the token is a key, and blanked wherever it is said. */
  const token = run.mode === "token" ? tokenIn(after) : undefined;
  if (token) saveClaudeToken(token);
  run.output = "";
  stop(id);
  /* A new sign-in, made here: whatever a refused turn said before no longer holds. */
  const renewed = token ? true
    : id === "gemini" ? fresh(geminiCredsFile(), run.startedAt)
    : run.mode === "login" && run.exited && run.code === 0;
  if (renewed) noteSignInWorked(id);
  const status = await signInStatus(id);
  const ok = status.signed_in;
  /* The CLI's own reason, without the spinner frames drawn before it. */
  const refusal = /OAuth error:?\s*(.+)/i.exec(after)?.[1]?.trim();
  return {
    ...status,
    ok,
    detail: ok ? status.detail
      : refusal ? `The code was not taken. Claude said: ${clip(refusal)} Press Sign in for a new link, and paste the code that one gives.`
      : `The sign-in did not finish. ${after.trim() ? `It said: ${clip(after.slice(-1200))}` : "Start it again and paste the whole code."}`,
  };
}

function clip(text: string, n = 300): string {
  const one = redact(plain(text)).replace(new RegExp(CLAUDE_TOKEN.source, "g"), "[token]").replace(/\s+/g, " ").trim();
  return one.length > n ? `…${one.slice(-(n - 1))}` : one || "nothing";
}

/** How often the subscriptions' sign-ins are looked at without anyone asking. */
const WATCH_MS = 30 * 60_000;

/**
 * Look at each installed subscription's sign-in every half hour, and say when one has gone from signed in to signed out
 * (lapsed, run out, refused) or is about to run out: `tell` gets the provider id and a sentence for the person, once per
 * change. Nothing is spent: it reads what the CLIs and the saved sign-in say, never a model call. Stopped on exit.
 */
export function watchSignIns(tell: (provider: "claude-cli" | "gemini-cli", text: string) => void, everyMs = WATCH_MS): () => void {
  const was = new Map<SignInCli, boolean>();
  let warnedRenew = false;
  const look = async () => {
    for (const id of ["claude", "gemini"] as const) {
      if (!cliPath(id === "claude" ? "claude" : "gemini") && !(id === "gemini" && cliPath("agy"))) continue;
      const status = await signInStatus(id).catch(() => null);
      if (!status) continue;
      const provider = id === "claude" ? "claude-cli" : "gemini-cli";
      if (was.get(id) === true && !status.signed_in) tell(provider, status.detail);
      was.set(id, status.signed_in);
      const left = status.expires_at ? status.expires_at - Date.now() : Infinity;
      if (id === "claude" && status.signed_in && left < RENEW_BEFORE_MS && !warnedRenew) {
        warnedRenew = true;
        tell(provider, status.detail);
      }
      if (left >= RENEW_BEFORE_MS) warnedRenew = false;
    }
  };
  void look();
  const timer = setInterval(() => { void look(); }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
