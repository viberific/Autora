/**
 * Where the subscription CLIs are, and whether one looks signed in, without running anything.
 *
 * No imports from the rest of the server: state.ts asks it which subscription is usable (resolveProvider), and vendor.ts and
 * cli-signin.ts build on it, so it has to sit below all three.
 */
import fs from "node:fs";
import path from "node:path";

/** Where an executable of that name is: on PATH, or in the box's own bin folder (/data/bin, AUTORA_BIN_DIR), which outlives an
    update but is not on the image's PATH. The wrappers look in the same places (server/delegates/common.mjs), so a CLI one of
    them would run is never called missing here. */
export function cliPath(bin: string): string | null {
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), process.env.AUTORA_BIN_DIR || "/data/bin"];
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      const file = path.join(dir, bin);
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* not in this one */ }
  }
  return null;
}

/** The HOME a CLI runs with: AUTORA_DELEGATE_HOME (under /data in the image, so a sign-in outlives an update), else this one. */
export function cliHome(): string {
  return (process.env.AUTORA_DELEGATE_HOME || "").trim() || process.env.HOME || "/root";
}

/** Gemini's own sign-in file, written by the CLI once the person has signed in with Google. */
export function geminiCredsFile(): string {
  return path.join(cliHome(), ".gemini", "oauth_creds.json");
}

/** Claude Code's own last word on whether it is signed in (cli-signin.ts asks it), and when: it can hold a sign-in where no file
    here shows one, and a file can outlive a sign-in that lapsed. */
let claudeSaid: { signedIn: boolean; at: number } | null = null;
const CLAUDE_SAID_MS = 15 * 60_000;

export function noteClaudeSignedIn(signedIn: boolean): void {
  claudeSaid = { signedIn, at: Date.now() };
}

/** Claude Code's year-long sign-in (`claude setup-token`), as Settings saved it: state.ts says where it is kept, since this
    file imports nothing of the server's. Empty when none was saved. */
let savedClaudeToken: () => string = () => "";
export function setClaudeTokenSource(read: () => string): void {
  savedClaudeToken = read;
}

/** The long-lived Claude token the CLI is to be given: the one saved from Settings, else the environment's. */
export function claudeToken(): string {
  return (savedClaudeToken() || "").trim() || (process.env.CLAUDE_CODE_OAUTH_TOKEN || "").trim();
}

/* A sign-in the vendor refused. Neither CLI can tell a lapsed sign-in from a good one without spending a call (Claude's
   `auth status` says "logged in" for any token it holds), so the turn that was refused says so here, and until the person
   signs in again (or a call on it works) the subscription counts as signed out: Automatic passes over it and the page
   asks for a sign-in instead of every turn failing on it. Kept in the settings file (setLapseStore), so a restart does not try it again unasked. */
const lapsed = new Map<"claude" | "gemini", number>();

/* Where the marks are kept between runs: state.ts hands in its settings file, since this file imports nothing of the
   server's. A sign-in the vendor refused stays signed out across a restart until the person signs in again (the person,
   2026-12-16: "until you tell it further, that model is not connected unless you connect in settings"). */
let lapseStore: { read: () => Record<string, number>; write: (marks: Record<string, number>) => void } | null = null;
export function setLapseStore(store: NonNullable<typeof lapseStore>): void {
  lapseStore = store;
  for (const [id, at] of Object.entries(store.read())) {
    if ((id === "claude" || id === "gemini") && typeof at === "number") lapsed.set(id, at);
  }
}
const keepLapses = () => lapseStore?.write(Object.fromEntries(lapsed));

/** The vendor refused this CLI's sign-in. True when that is news (it was not already known), so it is said once. */
export function noteSignInLapsed(id: "claude" | "gemini", now = Date.now()): boolean {
  const known = lapsed.has(id);
  lapsed.set(id, now);
  if (id === "claude") claudeSaid = null;
  if (!known) keepLapses();
  return !known;
}

/** A sign-in finished, or a call on the CLI worked, or the person said it is signed in again: it is signed in after all. */
export function noteSignInWorked(id: "claude" | "gemini"): void {
  if (lapsed.delete(id)) keepLapses();
}

export function signInLapsed(id: "claude" | "gemini"): boolean {
  return lapsed.has(id);
}

/**
 * Whether a subscription CLI is there and looks signed in: the files its sign-in leaves, nothing run. Good enough for
 * Automatic to pass over one nobody has set up (cli-signin.ts asks the CLI itself when the answer is shown to the person).
 * agy keeps its own token on a box that has it, so a box with agy is taken at its word. A sign-in a vendor refused is
 * signed out until it is renewed (noteSignInLapsed).
 */
export function cliSignedIn(id: "claude" | "gemini"): boolean {
  if (lapsed.has(id)) return false;
  if (id === "claude") {
    if (!cliPath("claude")) return false;
    if (claudeSaid && Date.now() - claudeSaid.at < CLAUDE_SAID_MS) return claudeSaid.signedIn;
    if (claudeToken()) return true;
    return fs.existsSync(path.join(cliHome(), ".claude", ".credentials.json"));
  }
  if (cliPath("agy")) return true;
  return Boolean(cliPath("gemini")) && fs.existsSync(geminiCredsFile());
}
