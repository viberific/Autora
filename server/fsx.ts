import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { errorField, errorMessage } from "../src/lib/errors";

/* What went wrong with a file of Autora's own, for whoever tells the person (server.ts writes it to the System page's
   list). Held until somebody listens: the first files are read while the modules load. */
type Trouble = { file: string; kind: "damaged" | "not saved"; said: string };
let listener: ((t: Trouble) => void) | null = null;
const untold: Trouble[] = [];

export function fileTrouble(t: Trouble): void {
  console.warn(`[files] ${t.said}`);
  if (listener) listener(t);
  else untold.push(t);
}

export function onFileTrouble(fn: (t: Trouble) => void): void {
  listener = fn;
  for (const t of untold.splice(0)) fn(t);
}

/**
 * Write a file so that a reader sees the old contents or the new, never half of either: into a temporary file beside it,
 * flushed to the disk, then renamed over it. Without the flush a power cut can leave the new name on an empty file.
 * Private to this user (0600, its folder 0700), as everything under the state directory is. The temporary name is random,
 * so two writes of one file at once in this process cannot share it.
 */
export function writeAtomic(file: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try {
    const fd = fs.openSync(tmp, "w", 0o600);
    try {
      fs.writeFileSync(fd, data);
      try { fs.fsyncSync(fd); } catch (err) { if (errorField(err, "code") !== "EINVAL" && errorField(err, "code") !== "ENOTSUP") throw err; }
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (err) {
    // A full disk leaves the half that fitted: taken away, since it is room the next try needs.
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** Damaged files already set aside, by the time they were last written: one that is read twice is kept once. */
const setAside = new Map<string, number>();

/**
 * A file that is there and cannot be read is copied beside itself before anything else, because the next save replaces it:
 * until 0.9.559 a damaged notebooks.json read as "no notebooks", and the first new one wrote over all of them.
 */
export function keepDamaged(file: string, err: unknown): void {
  let at = 0;
  let size = 0;
  try { const s = fs.statSync(file); at = s.mtimeMs; size = s.size; } catch { /* gone again: nothing to keep */ return; }
  if (setAside.get(file) === at) return;
  setAside.set(file, at);
  const aside = `${file}.damaged-${Date.now()}`;
  let kept = "it was empty";
  if (size > 0) {
    try {
      fs.copyFileSync(file, aside);
      fs.chmodSync(aside, 0o600);
      kept = `a copy is kept at ${aside}`;
    } catch {
      // It cannot even be copied. Moved out of the way, its bytes outlive the next save.
      try { fs.renameSync(file, aside); kept = `it was moved to ${aside}`; } catch { kept = "and it could not be copied"; }
    }
  }
  fileTrouble({ file, kind: "damaged", said: `${path.basename(file)} could not be read (${errorMessage(err)}); ${kept}` });
}

/**
 * A small JSON file's value, or undefined when it is missing, unreadable or not JSON: the read half of a state file.
 * One that is there but cannot be read is set aside first (`keepDamaged`).
 * What the value must look like stays with the caller, which checks each field it takes; a check that could throw on
 * an odd value (`Object.entries(null)`) must rule that value out first, since no catch is around it any more.
 */
export function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (errorField(err, "code") !== "ENOENT") keepDamaged(file, err);
    return undefined;
  }
}
