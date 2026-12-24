/**
 * Files a person chose for a command of the deck's or the workbook's editor (Picture…, Merge workbooks…). On the desktop the
 * engine opens a file dialog and reads what was picked from the disk; here the browser has the file, so it comes up first, is kept
 * beside the engine under a name nobody can guess, and the call that needs it says that name (office/shim/hands.js). Gone after the call.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Keep one file; the answer is what to call it by. */
export function keepChosen(home: string, name: string, data: Buffer): string {
  const id = crypto.randomBytes(12).toString("hex");
  // The engine reads the kind from the ending and shows the name (a sound, a font), so the name is kept; nothing in it is a path.
  const safe = path.basename(name.replace(/[\\/\u0000-\u001f]+/g, "-")).replace(/^\.+/, "").slice(-120) || "file";
  const dir = path.join(home, "chosen", id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, safe), data, { mode: 0o600 });
  return id;
}

/** Where the files called by these names are, and what takes them away again. */
export function takeChosen(home: string, ids: unknown): { files: string[]; done: () => void } {
  const dirs = (Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === "string" && /^[0-9a-f]{24}$/.test(id))
    .slice(0, 20).map((id) => path.join(home, "chosen", id)).filter((dir) => fs.existsSync(dir));
  return {
    files: dirs.flatMap((dir) => fs.readdirSync(dir).slice(0, 1).map((name) => path.join(dir, name))),
    done: () => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
