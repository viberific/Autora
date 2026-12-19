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
