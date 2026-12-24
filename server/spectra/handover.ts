/**
 * Files into and out of the PDF editor.
 *
 * The editor is a desktop program's: to export, split or compress it asks where to save, and to sign, stamp or combine it asks which file to
 * read. Autora has no desktop, so both ends are here.
 *
 * Out: a save dialog is answered at once, with a place in a folder of its own under the window's folder and the name the editor suggests.
 * When the command or the engine's step that names that folder has worked, what is in it is kept in Artifacts, where everything a chat makes
 * is: one file as it is, several as one zip. What a failed step leaves behind is not kept.
 *
 * In: the person picks in Autora's own picker (src/components/SpectraWindow.tsx), a saved file or one from their device, and it is put here
 * for the editor to read. A file from the device goes nowhere else (it may be a signing key), and goes when the window is put away.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";
import { cleanName } from "../artifacts";

interface Handover {
  /** The window's own folder. */
  root: string;
  /** Keep a file for the person. */
  keep(name: string, data: Buffer): void;
}

/** A folder a save dialog was answered with. */
interface Promised { dir: string; /** What a zip of it is called. */ stem: string; /** What was in it when it was last kept. */ kept: string; timer?: NodeJS.Timeout; steps: number }
const promised = new Map<string, Promised>();

/** Steps come in twos and threes (write, then write again; write beside, then move over): it is looked at once they have stopped. */
const SETTLED_MS = 500;
const UNFINISHED = /(^\.)|\.(tmp|part|partial|snapshot|lock)$/i;

/** A place for a folder of files, all of which are for the person. */
export function promiseFolder(root: string, stem: string): string {
  const dir = path.join(root, "output", crypto.randomBytes(4).toString("hex"));
  fs.mkdirSync(dir, { recursive: true });
  promised.set(dir, { dir, stem: cleanName(stem, "PDF files"), kept: "", steps: 0 });
  return dir;
}

/** A place for one file: `suggested` is a name or a whole path, of which the name counts. */
export function promiseFile(root: string, suggested: string, fallback: string): string {
  const name = cleanName(suggested, fallback);
  return path.join(promiseFolder(root, name.replace(/\.[a-z0-9]{1,5}$/i, "")), name);
}

function filesIn(dir: string, under = ""): { name: string; data: Buffer }[] {
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => !UNFINISHED.test(e.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .flatMap((e) => (e.isDirectory() ? filesIn(path.join(dir, e.name), `${under}${e.name}/`) : e.isFile() ? [{ name: `${under}${e.name}`, data: fs.readFileSync(path.join(dir, e.name)) }] : []))
    .filter((f) => f.data.length > 0);
}

/** The promised folders a command or an engine request names, anywhere in what it was given. */
function named(root: string, args: unknown): Promised[] {
  let text: string | null = null;
  const out: Promised[] = [];
  for (const p of promised.values()) {
    if (!p.dir.startsWith(root + path.sep)) continue;
    text ??= JSON.stringify(args) ?? "";
    if (text.includes(path.basename(p.dir))) out.push(p);
  }
  return out;
}

/** Whether a file is in a folder a save dialog gave, which keeps itself. */
export const isPromised = (file: string): boolean => [...promised.keys()].some((dir) => path.resolve(file).startsWith(dir + path.sep));

/** A step that names promised folders begins; call what comes back when it ends, saying whether it worked. */
export function step(h: Handover, args: unknown): (worked: boolean) => void {
  const at = named(h.root, args);
  for (const p of at) { p.steps += 1; clearTimeout(p.timer); }
  return (worked) => {
    for (const p of at) {
      p.steps -= 1;
      if (worked) { clearTimeout(p.timer); p.timer = setTimeout(() => settle(h, p), SETTLED_MS); }
    }
  };
}

function settle(h: Handover, p: Promised): void {
  if (p.steps > 0 || promised.get(p.dir) !== p) return;
  const files = filesIn(p.dir);
  const now = files.map((f) => `${f.name}:${crypto.createHash("sha1").update(f.data).digest("hex")}`).join("\n");
  if (!files.length || now === p.kept) return;
  p.kept = now;
  if (files.length === 1) h.keep(path.basename(files[0]!.name), files[0]!.data);
  else h.keep(`${p.stem}.zip`, Buffer.from(zipSync(Object.fromEntries(files.map((f) => [f.name, new Uint8Array(f.data)])), { level: 6 })));
}

/** A file the person picked, put where the editor can read it: its path there. */
export function takeIn(root: string, name: string, data: Buffer): string {
  const dir = path.join(root, "picked", crypto.randomBytes(4).toString("hex"));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = path.join(dir, cleanName(name));
  fs.writeFileSync(at, data, { mode: 0o600 });
  return at;
}

/** The window is put away: what was picked for it goes, and what was made in it is in Artifacts by now. */
export function letGo(root: string): void {
  for (const p of [...promised.values()]) if (p.dir.startsWith(root + path.sep)) { clearTimeout(p.timer); promised.delete(p.dir); }
  for (const dir of ["picked", "output"]) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
}
