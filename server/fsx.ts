import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Write a file so that a reader sees the old contents or the new, never half of either: into a temporary file beside it,
 * then renamed over it. Private to this user (0600, its folder 0700), as everything under the state directory is. The
 * temporary name is random, so two writes of one file at once in this process cannot share it.
 */
export function writeAtomic(file: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/**
 * A small JSON file's value, or undefined when it is missing, unreadable or not JSON: the read half of a state file.
 * What the value must look like stays with the caller, which checks each field it takes; a check that could throw on
 * an odd value (`Object.entries(null)`) must rule that value out first, since no catch is around it any more.
 */
export function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}
