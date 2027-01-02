/**
 * What Spectra's renderer means by each command it sends.
 *
 * In Spectra these names were Rust `#[command]`s. Here they are answered by
 * Autora's server, and they fall into four groups, in this order of
 * importance:
 *
 *   1. The engine pipe. `send_to_engine` and its health twin carry a JSON-RPC
 *      request straight to Spectra's own Python engine; the reply goes back as
 *      an `engine:response` event, exactly as Rust posted it. This is where
 *      everything that touches a PDF actually happens, and none of it is
 *      rewritten.
 *   2. The filesystem and the paths. A page cannot read a file, so these are
 *      done here, inside the session's own folder.
 *   3. Platform facts. What this machine has (Ghostscript, Tesseract,
 *      LibreOffice) and what it does not (scanners, printers, a system tray,
 *      the Windows shell). The ones that are absent are reported absent, so
 *      Spectra's own capability flags drop those menus instead of offering a
 *      control that errors -- its renderer already has that path.
 *   4. Journaling and window chatter, which mean nothing in Autora's window
 *      and are accepted and dropped rather than refused, because refusing them
 *      would show the person an error for something they never asked for.
 *
 * Argument names are read leniently (`filePath` or `path`, `contents` or
 * `text`): they come from about a hundred call sites in a renderer this port
 * does not modify, and a missing alias is a blank screen rather than a bug
 * anyone can see.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EngineProblem, engineRoot, type SpectraEngine } from "./engine";
import { isPromised, promiseFile, promiseFolder, step } from "./handover";

/** Whether a path is the document the window is showing. */
function isShown(ctx: SpectraContext, file: string): boolean {
  const shown = ctx.documentPath();
  return !!shown && path.resolve(shown) === path.resolve(file);
}

/** A window still on the older document must not put it back over the newer one: it is about to open that. */
function mayWrite(ctx: SpectraContext, file: string): void {
  if (isShown(ctx, file) && ctx.superseded()) throw new Error("The PDF was changed since it was opened here; it is being opened again.");
}

/** Where a page's editor keeps its working copies: its own, so two pages never work on one file. */
const workFolder = (ctx: SpectraContext) => path.join(ctx.root, ".spectra", ...(ctx.page ? [`page-${ctx.page}`] : []));

/** The folders of pages that went away (a page loaded again is a new one) are not kept: any not used for a day goes. */
function dropOldPages(ctx: SpectraContext): void {
  const dir = path.join(ctx.root, ".spectra");
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith("page-") || name === `page-${ctx.page}`) continue;
    try {
      if (Date.now() - fs.statSync(path.join(dir, name)).mtimeMs > 86_400_000) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch { /* gone already */ }
  }
}

/** The editor's working copy of the document the window is showing (create_working_copy names it so). */
function workingCopyOf(ctx: SpectraContext): string | null {
  const shown = ctx.documentPath();
  if (!shown) return null;
  const ext = path.extname(shown) || ".pdf";
  return path.resolve(path.join(workFolder(ctx), `${path.basename(shown, path.extname(shown))}-working${ext}`));
}

/* ------------------------------------------------------------ page commits -- */

/* Spectra applies a page edit (Apply changes, Fill N fields...) as a transaction over its working copies
   (src-tauri/src/page_commit.rs): each staged file replaces its working copy, the original kept as a snapshot for
   undo, all or none; abort puts the originals back; acknowledge lets the snapshots go. The renderer reads the reply's
   status and refuses to go on without "committed", so this is that transaction, here. It changes working copies only:
   the document itself changes when the person (or the agent's hand) saves. */
type CommitEntry = { workingPath: string; stagedPath: string; expectedWorkingSha256?: string; expectedStagedSha256?: string };
type CommitReply = { status: "committed" | "rolledBack" | "recoveryRequired"; snapshots: string[]; detail: string };
type Commit = { entries: CommitEntry[]; backups: string[]; attempted: number; reply: CommitReply };
const commits = new Map<string, Commit>();
const sealedCommits = new Set<string>();

const sha256 = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const rolledBack = (detail: string): CommitReply => ({ status: "rolledBack", snapshots: [], detail });

function rollback(tx: Commit): void {
  const failures: string[] = [];
  for (let i = 0; i < tx.attempted; i++) {
    try {
      fs.copyFileSync(tx.backups[i], tx.entries[i].workingPath);
    } catch (err) {
      failures.push(`${tx.entries[i].workingPath}: ${(err as Error).message}`);
    }
  }
  if (failures.length === 0) {
    tx.attempted = 0;
    tx.reply.status = "rolledBack";
  } else {
    tx.reply.status = "recoveryRequired";
    tx.reply.detail = `Originals retained; restoration required: ${failures.join("; ")}`;
  }
}

function publishPageCommit(ctx: SpectraContext, id: string, raw: unknown[]): CommitReply {
  const key = `${ctx.session}:${id}`;
  const entries: CommitEntry[] = raw.map((e: any) => ({
    workingPath: String(e?.workingPath ?? ""), stagedPath: String(e?.stagedPath ?? ""),
    ...(typeof e?.expectedWorkingSha256 === "string" ? { expectedWorkingSha256: e.expectedWorkingSha256 } : {}),
    ...(typeof e?.expectedStagedSha256 === "string" ? { expectedStagedSha256: e.expectedStagedSha256 } : {}),
  }));
  const live = commits.get(key);
  // A repeated delivery never publishes twice.
  if (live) return JSON.stringify(live.entries) === JSON.stringify(entries) ? live.reply : { status: "recoveryRequired", snapshots: [], detail: "transaction id reused with different entries" };
  if (!id || sealedCommits.has(key)) return rolledBack("transaction id was sealed");
  /* An earlier transaction of this window that was never acknowledged: the editor that published it is gone (the
     window reloads its frame when the document changes under it). Committed or rolled back, it is settled, and is let go;
     only one that still needs its originals put back stands in the way. */
  for (const [k, old] of commits) {
    if (!k.startsWith(`${ctx.session}:`)) continue;
    if (old.reply.status === "recoveryRequired") {
      sealedCommits.add(key);
      return rolledBack("another page commit still needs acknowledgment or recovery");
    }
    sealedCommits.add(k);
    commits.delete(k);
    if (old.reply.status === "rolledBack") for (const b of old.backups) fs.rmSync(b, { force: true });
  }
  const tx: Commit = { entries, backups: [], attempted: 0, reply: rolledBack("") };
  try {
    if (entries.length === 0) throw new Error("nothing to commit");
    for (const e of entries) {
      e.workingPath = inside(ctx.root, e.workingPath);
      e.stagedPath = inside(ctx.root, e.stagedPath);
      if (!fs.statSync(e.workingPath).isFile() || !fs.statSync(e.stagedPath).isFile()) throw new Error("page commit path is not a file");
    }
    entries.forEach((e, i) => {
      const snapshot = `${e.workingPath}.${Date.now()}-${i}.snapshot`;
      fs.copyFileSync(e.workingPath, snapshot);
      tx.backups.push(snapshot);
    });
    entries.forEach((e, i) => {
      if (e.expectedWorkingSha256 && sha256(tx.backups[i]) !== e.expectedWorkingSha256) throw new Error("file bytes no longer match the selected revision");
      if (e.expectedStagedSha256 && sha256(e.stagedPath) !== e.expectedStagedSha256) throw new Error("file bytes no longer match the selected revision");
    });
    entries.forEach((e, i) => {
      tx.attempted = i + 1;
      fs.renameSync(e.stagedPath, e.workingPath);
    });
    tx.reply.status = "committed";
  } catch (err) {
    tx.reply.detail = (err as Error).message;
    rollback(tx);
  }
  tx.reply.snapshots = tx.backups.slice();
  commits.set(key, tx);
  return { ...tx.reply, snapshots: tx.reply.snapshots.slice() };
}

function abortPageCommit(ctx: SpectraContext, id: string): CommitReply {
  const key = `${ctx.session}:${id}`;
  sealedCommits.add(key);
  const tx = commits.get(key);
  if (!tx) return rolledBack("transaction did not publish");
  rollback(tx);
  return { ...tx.reply, snapshots: tx.reply.snapshots.slice() };
}

function acknowledgePageCommit(ctx: SpectraContext, id: string): void {
  const key = `${ctx.session}:${id}`;
  const tx = commits.get(key);
  if (tx?.reply.status === "recoveryRequired") throw new Error("cannot discard originals while recovery is required");
  sealedCommits.add(key);
  commits.delete(key);
  // Committed snapshots are undo history now; a rolled-back one has served its turn.
  if (tx?.reply.status === "rolledBack") for (const b of tx.backups) fs.rmSync(b, { force: true });
}

/* ------------------------------------------------------------------ paths -- */

/** Command names seen so far that are answered as "accepted, does nothing".
 *  Kept so a report can say how many there were and which. */
const DROPPED = new Set<string>();
/** Commands with no implementation here, answered with a refusal. */
const REFUSED = new Set<string>();

/**
 * A command the desktop editor has and this window does not (its updater, its licence prompts, a write that names no
 * file). The editor asks a few of these every time it opens and carries on when told no, so the answer is an ordinary
 * reply that says no (server/spectra.ts answers 200 with the refusal): a 400 for each put four red errors in the
 * browser's console on every PDF opened, for nothing that had gone wrong.
 */
export class NotHere extends Error {}

function str(args: Record<string, any>, ...names: string[]): string {
  for (const name of names) {
    const v = args?.[name];
    if (typeof v === "string" && v) return v;
  }
  return "";
}

function list(args: Record<string, any>, ...names: string[]): string[] {
  for (const name of names) {
    const v = args?.[name];
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string") as string[];
    if (typeof v === "string" && v) return [v];
  }
  return [];
}

/** The folders a command may touch: the session's own working folder and the
 *  scratch space. Everything else is refused -- this server holds Autora's
 *  secrets and the person's other documents, and the engine only ever needs
 *  the file in front of them. */
function allowedRoots(root: string): string[] {
  return [root, path.join(root, ".."), os.tmpdir()].map((p) => path.resolve(p));
}

function inside(root: string, target: string): string {
  const full = path.resolve(target);
  const ok = allowedRoots(root).some((base) => full === base || full.startsWith(base + path.sep));
  if (!ok) throw new Error("That file is outside the folder this window may work in.");
  return full;
}

let toolPaths: Record<string, string | null> | null = null;

/** Where this machine keeps the tools the engine can call out to. The engine
 *  is told the same paths (server/spectra/engine.ts). */
function toolPath(name: "gs" | "soffice" | "tesseract"): string | null {
  if (!toolPaths) {
    const env: Record<string, string | undefined> = {
      gs: process.env.AUTORA_SPECTRA_GS,
      soffice: process.env.AUTORA_SPECTRA_SOFFICE,
      tesseract: process.env.AUTORA_SPECTRA_TESSERACT,
    };
    const found: Record<string, string | null> = {};
    for (const tool of ["gs", "soffice", "tesseract"] as const) {
      const fromEnv = env[tool];
      if (fromEnv && fs.existsSync(fromEnv)) {
        found[tool] = fromEnv;
        continue;
      }
      const fromPath = process.env.PATH?.split(":")
        .map((dir) => path.join(dir, tool))
        .find((p) => {
          try {
            return fs.existsSync(p);
          } catch {
            return false;
          }
        });
      found[tool] = fromPath ?? null;
    }
    toolPaths = found;
  }
  return toolPaths[name] ?? null;
}

/* --------------------------------------------------------------- context -- */

export interface SpectraContext {
  /** The document session this window belongs to. */
  session: string;
  /** The page of Autora the command comes from ("" when it does not say): one chat can be open on several, each with an editor of its own. */
  page: string;
  /** The folder commands may work in. */
  root: string;
  interactive: SpectraEngine;
  health: SpectraEngine;
  /** Send one event to that page's window (the engine's replies). */
  emit(event: string, payload: unknown): void;
  /** The PDF this window is showing, as a file on disk, or null. */
  documentPath(): string | null;
  /** Autora's own version, so the window reports the app it is part of. */
  appVersion(): string;
  /** The desk's copy moved on (the agent edited it): write the file out again
   *  and tell the editor to open it, so the person sees the change. */
  refreshDocument(): Promise<void>;
  /** The document's bytes changed on disk: put them back in the desk, so the
   *  agent's own tools see what the person did. */
  documentSaved(file: string): void;
  /** The document has moved on since the window opened it (the agent changed it, or another page did), and the window has not opened it again yet: it is told so. */
  superseded(): boolean;
  /** The window has just opened the document as it is now. */
  opened(): void;
  /** Something the editor made for the person (an export, a report): kept in Artifacts, and the window told. */
  keep(name: string, data: Buffer): void;
}

/** The files the editor makes for its own work, beside its working copies: scratch, a portfolio's members, a copy to send. */
function ownFiles(ctx: SpectraContext, command: string, args: Record<string, any>): string | null {
  switch (command) {
    /* A file the editor works in and puts away again: Spelling reads the document from one, and a repair or a batch step
       writes to one. Only such a file is deleted here. Its sweep of the document's health after every change is not wanted:
       nothing in Autora shows it, and it would start a second engine for each PDF opened. */
    case "create_batch_scratch": {
      if (str(args, "tag").startsWith("health-")) throw new NotHere("Autora does not sweep a document's health in the background.");
      const dir = path.join(workFolder(ctx), "scratch");
      fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, `${str(args, "tag").replace(/[^\w-]+/g, "") || "scratch"}-${crypto.randomUUID()}.pdf`);
    }
    case "delete_batch_scratch": {
      const file = path.resolve(str(args, "path"));
      if (path.dirname(file) !== path.resolve(workFolder(ctx), "scratch")) throw new Error("That is not one of the editor's own working files.");
      fs.rmSync(file, { force: true });
      return null;
    }
    case "restore_snapshot": {
      const to = inside(ctx.root, str(args, "workingPath")), from = inside(ctx.root, str(args, "snapshotPath"));
      fs.copyFileSync(from, to);
      return null;
    }
    // Where the files inside a PDF portfolio are opened from: one folder for each portfolio.
    case "portfolio_member_dir": {
      const of = crypto.createHash("sha256").update(str(args, "portfolioPath")).digest("hex").slice(0, 16);
      const dir = path.join(workFolder(ctx), "portfolio", of);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    }
    case "stage_send_copy": {
      const from = inside(ctx.root, str(args, "path")), dir = path.join(workFolder(ctx), "send");
      fs.mkdirSync(dir, { recursive: true });
      const to = path.join(dir, path.basename(str(args, "displayName") || from));
      fs.copyFileSync(from, to);
      return to;
    }
    default:
      return null;
  }
}

/* ------------------------------------------------------------ the engine -- */

/**
 * One engine request, answered as Rust answered it: the command returns at
 * once (Rust returned void) and the result arrives later as an event
 * addressed by the id the renderer issued, which is how `useEngine.ts` is
 * written -- it correlates by id alone against one listener.
 */
function forward(ctx: SpectraContext, engine: SpectraEngine, which: "i" | "h", args: Record<string, any>): void {
  const request = (args?.request ?? {}) as { id?: unknown; method?: unknown; params?: unknown };
  const id = request.id as number | string | undefined;
  const method = String(request.method ?? "");
  const params = (request.params ?? {}) as Record<string, any>;
  if (!method) {
    ctx.emit("engine:response", { jsonrpc: "2.0", id, error: { code: -32600, message: "That request has no method." } });
    return;
  }

  const { id: engineId, promise } = engine.requestWithId(method, params);
  pending.set(`${ctx.session}:${ctx.page}:${which}:${String(id)}`, { engine, engineId });

  const done = step(ctx, params);
  promise.then(
    (result) => {
      done(true);
      pending.delete(`${ctx.session}:${ctx.page}:${which}:${String(id)}`);
      ctx.emit("engine:response", { jsonrpc: "2.0", id, result });
    },
    (err: EngineProblem) => {
      done(false);
      pending.delete(`${ctx.session}:${ctx.page}:${which}:${String(id)}`);
      ctx.emit("engine:response", {
        jsonrpc: "2.0",
        id,
        // The engine's own words, under its own code: a refusal the person
        // should read, not a generic failure.
        error: { code: err.code ?? -32000, message: err.message },
      });
    },
  );
}

/** Requests in flight, by the id the renderer issued, so it can stop one. */
const pending = new Map<string, { engine: SpectraEngine; engineId: number }>();

/* ------------------------------------------------------------- commands -- */


const fontFolder = () => ["/usr/share/fonts/liberation", "/usr/share/fonts/ttf-liberation", "/usr/share/fonts/truetype/liberation"].find((d) => fs.existsSync(path.join(d, "LiberationSans-Regular.ttf"))) ?? "";
/** A font of the editor's own, the handwriting of a typed signature: it asks for it beside the Liberation faces, and it came with the engine. */
function ownFont(asked: string): string | null {
  const home = engineRoot(), name = /^([\w-]+)-Regular\.ttf$/.exec(path.basename(asked))?.[0];
  if (!home || !name || path.dirname(asked) !== fontFolder()) return null;
  const file = path.join(home, "resources", "fonts", name);
  return fs.existsSync(file) ? file : null;
}

/** The editor's files: those it keeps beside the document, where it saves what it makes, and what becomes of that. */
function fileCommand(ctx: SpectraContext, command: string, args: Record<string, any>): unknown {
  switch (command) {
    case "write_file_text": {
      const file = inside(ctx.root, str(args, "path"));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, String(args?.text ?? ""));
      return undefined;
    }
    case "path_exists": {
      try { return fs.existsSync(inside(ctx.root, str(args, "path"))); } catch { return false; }
    }
    case "rename_path": {
      const from = inside(ctx.root, str(args, "from")), to = inside(ctx.root, str(args, "to"));
      fs.renameSync(from, to);
      if (isShown(ctx, to)) ctx.documentSaved(to);
      return undefined;
    }
    case "remove_path":
      fs.rmSync(inside(ctx.root, str(args, "path")), { recursive: args?.recursive === true });
      return undefined;
    case "make_dir":
      fs.mkdirSync(inside(ctx.root, str(args, "path")), { recursive: true });
      return undefined;
    case "read_dir":
      return fs.readdirSync(inside(ctx.root, str(args, "path")), { withFileTypes: true }).map((e) => ({ name: e.name, isDirectory: e.isDirectory() }));
    /* What the editor would open beside its document (src/autora/results.ts): kept in Artifacts, unless a save dialog's folder has it, which
       is kept when its step ends. With no document in the window there is nothing to stand beside. */
    case "keep_results": {
      const paths = list(args, "paths"), open = paths.filter((p) => !ctx.documentPath() || isShown(ctx, p)), kept = paths.filter((p) => !open.includes(p));
      for (const p of kept) if (!isPromised(p)) ctx.keep(path.basename(p), fs.readFileSync(inside(ctx.root, p)));
      return { open, kept };
    }
    /* Where to save: a place of its own each time, whose files are kept in Artifacts once they are written (handover.ts). */
    case "save_file_dialog":
      return promiseFile(ctx.root, str(args, "defaultPath", "defaultName"), "document.pdf");
    case "save_image_file_dialog":
      return promiseFile(ctx.root, str(args, "defaultName"), "picture");
    case "save_form_data_file":
      return promiseFile(ctx.root, str(args, "defaultName"), "form.fdf");
    case "save_report_file":
      return promiseFile(ctx.root, str(args, "defaultName"), "report.html");
    case "pick_folder_dialog":
      return promiseFolder(ctx.root, path.basename(ctx.documentPath() ?? "", ".pdf") || "PDF files");
    // Which file to read is asked of the person by the window (src/components/SpectraWindow.tsx), which answers it without coming here.
    default:
      /* Nothing known by that name. Answered, not thrown: the renderer asks
         for things during a boot that no longer has a desktop behind it, and
         an error there would be a dialog about nothing. */
      DROPPED.add(command);
      return undefined;
  }
}

export async function runCommand(ctx: SpectraContext, command: string, args: Record<string, any>): Promise<unknown> {
  // The engine's own requests end later, and say so themselves (`forward`).
  if (command.startsWith("send_to_")) return answer(ctx, command, args);
  const done = step(ctx, args);
  try {
    const said = await answer(ctx, command, args);
    done(true);
    return said;
  } catch (err) {
    done(false);
    throw err;
  }
}

async function answer(ctx: SpectraContext, command: string, args: Record<string, any>): Promise<unknown> {
  switch (command) {
    /* --- 1. the engine ------------------------------------------------ */
    case "send_to_engine":
      // Reading the words of a page that is a picture is the editor's own idea (they can be selected then): seconds a page, and not what anybody waits for.
      forward(ctx, args?.request?.method === "recognize" ? ctx.health : ctx.interactive, "i", args);
      return undefined;
    case "send_to_health_engine":
      forward(ctx, ctx.health, "h", args);
      return undefined;
    case "cancel_engine_request": {
      const id = String(args?.id ?? "");
      let stopped = false;
      for (const which of ["i", "h"]) {
        const key = `${ctx.session}:${ctx.page}:${which}:${id}`;
        const entry = pending.get(key);
        if (!entry) continue;
        pending.delete(key);
        stopped = entry.engine.cancel(entry.engineId) || stopped;
      }
      return stopped;
    }

    /* --- 2. files and paths ------------------------------------------- */
    case "read_file_binary":
    case "read_file_binary_capped": {
      const file = ownFont(str(args, "filePath", "file", "path")) ?? inside(ctx.root, str(args, "filePath", "file", "path"));
      const max = command === "read_file_binary_capped" ? Number(args?.maxBytes ?? Infinity) : Infinity;
      const data = fs.readFileSync(file);
      const slice = Number.isFinite(max) && max > 0 ? data.subarray(0, max) : data;
      return { base64: slice.toString("base64"), bytes: slice.length };
    }
    case "write_file_binary": {
      // Asked with no file named (the editor's own scratch save before anything is open): there is nowhere to write it.
      if (!str(args, "filePath", "path")) throw new NotHere("No file was named to write to.");
      const file = inside(ctx.root, str(args, "filePath", "path"));
      const base64 = str(args, "base64");
      mayWrite(ctx, file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(base64, "base64"));
      // Only the document itself: the editor writes scratch files here too (a form's policy check, a stage).
      if (isShown(ctx, file)) ctx.documentSaved(file);
      return undefined;
    }
    case "write_action_file":
    case "write_report_file":
    case "write_profile_file":
    case "write_batch_log": {
      const file = inside(ctx.root, str(args, "path", "filePath", "file"));
      const body = args?.contents ?? args?.text ?? args?.content ?? "";
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.isBuffer(body) ? body : String(body));
      return command === "write_report_file" ? file : undefined;
    }
    case "canonicalize_paths":
      return list(args, "paths").map((p) => path.resolve(p));
    case "paths_same_file": {
      const a = str(args, "a", "pathA", "first");
      const b = str(args, "b", "pathB", "second");
      if (!a || !b) return false;
      try {
        return fs.realpathSync(path.resolve(a)) === fs.realpathSync(path.resolve(b));
      } catch {
        return path.resolve(a) === path.resolve(b);
      }
    }
    case "ensure_parent_dirs": {
      fs.mkdirSync(path.dirname(inside(ctx.root, str(args, "path", "filePath"))), { recursive: true });
      return undefined;
    }
    case "move_file_creating_dirs":
    case "copy_file_creating_dirs": {
      const from = inside(ctx.root, str(args, "from", "source", "src"));
      const to = inside(ctx.root, str(args, "to", "destination", "dest"));
      mayWrite(ctx, to);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (command === "move_file_creating_dirs") fs.renameSync(from, to);
      else fs.copyFileSync(from, to);
      /* Save ends here: the working copy goes over the document. Edits that are not pages (a form's values) reach the
         file only this way, so it is a save of the document like the others. */
      if (isShown(ctx, to)) ctx.documentSaved(to);
      return command === "move_file_creating_dirs" ? undefined : to;
    }
    case "free_output_path": {
      const wanted = inside(ctx.root, str(args, "path", "filePath"));
      if (!fs.existsSync(wanted)) return wanted;
      const dir = path.dirname(wanted);
      const ext = path.extname(wanted);
      const stem = path.basename(wanted, ext);
      for (let n = 2; n < 500; n++) {
        const next = path.join(dir, `${stem} (${n})${ext}`);
        if (!fs.existsSync(next)) return next;
      }
      return path.join(dir, `${stem}-${Date.now()}${ext}`);
    }
    case "create_working_copy": {
      const from = inside(ctx.root, str(args, "filePath", "path", "file"));
      const dir = workFolder(ctx);
      fs.mkdirSync(dir, { recursive: true });
      dropOldPages(ctx);
      const to = path.join(dir, `${path.basename(from, path.extname(from))}-working${path.extname(from) || ".pdf"}`);
      fs.copyFileSync(from, to);
      if (isShown(ctx, from)) ctx.opened();
      return to;
    }
    case "list_pdfs_recursive": {
      const root = inside(ctx.root, str(args, "root", "dir", "folder", "path") || ctx.root);
      const files: Array<{ abs: string; rel: string }> = [], skippedDirs: string[] = [];
      const walk = (dir: string, depth: number) => {
        if (depth > 6) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          skippedDirs.push(dir);
          return;
        }
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full, depth + 1);
          else if (/\.pdf$/i.test(entry.name)) files.push({ abs: full, rel: path.relative(root, full) });
        }
      };
      walk(root, 0);
      return { files, skippedDirs };
    }
    case "create_batch_scratch": case "delete_batch_scratch": case "restore_snapshot": case "portfolio_member_dir": case "stage_send_copy":
      return ownFiles(ctx, command, args);
    // Pages are not captured from the web here, logs are not kept by age, and the window is the person's to close.
    case "web_origins_for":
      return {};
    case "prune_batch_logs":
      return 0;
    case "discard_web_capture":
      return null;
    case "request_quit":
      return { proceed: false, sessionId: null };
    case "stat_path": {
      const file = inside(ctx.root, str(args, "path", "filePath"));
      const st = fs.statSync(file);
      return { size: st.size, isDirectory: st.isDirectory(), mtime: Math.round(st.mtimeMs) };
    }
    // Who else has a file open: nobody, as there is one window and it holds one document.
    case "output_holder":
      return null;
    case "open_portfolio_member_file":
      return { owner: "", sameWindow: false };

    /* --- 3. platform facts -------------------------------------------- */
    case "platform_capabilities":
      /* One flag per platform-bound feature, and a false flag means the menu
         entry does not exist -- Spectra's own design, and the honest report
         for Autora's window. The accent is real: Autora has one, and the
         editor is themed on it. */
      return {
        os: "linux",
        systemPrinting: false,
        virtualPrinter: false,
        scanning: false,
        scheduledActions: false,
        storeCertificates: false,
        sendByEmail: false,
        webCapture: false,
        clipboardRead: false,
        snapshot: false,
        accentColor: true,
        enterprisePolicy: false,
        trayResidency: false,
        backdrop: false,
        consoleAttach: false,
        startWithSystem: false,
        hiddenAnimationFrames: false,
        explorerMenu: false,
      };
    case "get_system_accent_color":
      /* Autora's accent, so Spectra's controls and Autora's chrome are the
         same slate (src/styles.css --accent). */
      return "#52728e";
    case "get_app_version":
      return ctx.appVersion();
    case "get_window_backdrop":
      return "solid";
    case "get_gs_path":
      return toolPath("gs");
    case "get_soffice_path":
      return toolPath("soffice");
    case "get_tesseract_path":
      return toolPath("tesseract");
    case "gs_capability":
    case "refresh_gs_capability": {
      const gs = toolPath("gs");
      let version: string | null = null;
      if (gs) {
        try {
          version = execFileSync(gs, ["--version"], { encoding: "utf8", timeout: 5000 }).trim().split("\n")[0];
        } catch {
          version = null;
        }
      }
      return { available: Boolean(gs), path: gs, version };
    }
    // Words, not null: the engine looks beside itself, where scripts/build-spectra.mjs puts the profiles, when it is given none, and took null for a folder called "None".
    case "get_icc_path":
      return "";
    /* The press profiles come under a licence a person has to accept. Nobody has been asked, so what needs one (CMYK, PDF/X, a press's
       preview) stays off and says why; sRGB, which PDF/A embeds, is under the ICC's own terms. */
    case "icc_assent_state":
      return { portable: false, assent: "unrecorded", licensePath: "" };
    case "get_dictionary_path":
    case "user_dictionary_dir": {
      const dir = path.join(ctx.root, ".spectra", "dictionaries");
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    }
    // The Liberation faces stand in for a font the PDF names and does not carry (font_fallback.py); the image has them (font-liberation).
    case "get_edit_font_path":
      return fontFolder();
    case "get_batch_log_dir": {
      const dir = path.join(ctx.root, ".spectra", "batch-log");
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    }
    case "printer_capabilities":
    case "list_printers":
    case "list_scanners":
    case "scan_acquire":
    case "scan_cancel":
    case "scan_discard":
    case "scanner_capabilities":
    case "scanner_close":
    case "scanner_select_dialog":
    case "install_virtual_printer":
    case "uninstall_virtual_printer":
    case "virtual_printer_status":
    case "list_pkcs11_modules":
    case "list_store_certificates":
    case "csc_authorize":
    case "send_by_email":
    case "capture_web_page":
    case "copy_image_to_clipboard":
    case "clipboard_source":
    case "read_clipboard_source":
    case "discard_clipboard_source":
    case "save_snapshot_png":
    case "snapshot":
    case "hide_to_tray":
    case "get_startup_enabled":
    case "set_startup_enabled":
    case "set_start_minimized":
    case "set_restore_windows_on_launch":
    case "get_shell_menu_status":
    case "set_shell_menu_enabled":
    case "set_shell_menu_language":
    case "shell_menu_repair_notice":
    case "startup_entry_notice":
    case "list_scheduled_runs":
    case "create_scheduled_run":
    case "set_scheduled_run_enabled":
    case "delete_scheduled_run":
    case "run_scheduled_now":
    case "list_watched_folders":
    case "upsert_watched_folder":
    case "delete_watched_folder":
    case "open_batch_log_folder":
    case "open_releases_page":
    case "open_third_party_licenses":
    case "check_auto_update_disabled":
    case "check_explorer_menu_disabled":
    case "check_field_scripts_disabled":
    case "record_icc_assent":
    case "icc_license_text":
    case "list_recent_documents":
      REFUSED.add(command);
      throw new NotHere("That is not available in Autora's PDF window.");

    /* --- 4. journaling and window chatter ------------------------------ */
    case "renderer_ready":
    case "settle_window_compose":
    case "append_operation_log":
    case "register_strip_rect":
    case "register_web_origin":
    case "prompt_turn_begin":
    case "prompt_turn_end":
    case "set_shutdown_block_reason":
    case "quit_ack":
    case "quit_cancelled":
    case "confirm_close":
    case "set_tab_order":
    case "tabdrag_track":
    case "tabdrag_cancel":
    case "tabdrag_commit":
    case "tabdrag_complete_open":
    case "tabdrag_hover_index":
    case "tabdrag_release":
    case "tabdrag_reserve":
    case "tabdrag_reserve_new_window":
    case "downgrade_document_to_read":
    case "open_new_window":
    case "focus_app_window":
    case "reveal_in_file_manager":
    case "net_payload_path":
    case "net_payload_size":
    case "net_request":
    case "classify_recent_paths":
      DROPPED.add(command);
      return command === "prompt_turn_begin" ? null : undefined;

    case "publish_page_commit": {
      const reply = publishPageCommit(ctx, str(args, "id"), Array.isArray(args?.entries) ? args.entries : []);
      /* Applied changes (Apply changes, Fill N fields) are the document as the window now has it: the desk follows the
         working copy, so the agent's tools see them without waiting for Save ("Saved as you go"), and so does the file the
         window opens: opened again, it showed the document as it was before, and its next save put that over the newer one. */
      if (reply.status === "committed") {
        const working = workingCopyOf(ctx);
        const hit = (Array.isArray(args?.entries) ? args.entries : []).map((e: any) => String(e?.workingPath ?? "")).find((w: string) => working && path.resolve(w) === working);
        const shown = ctx.documentPath();
        if (hit && shown && !ctx.superseded()) {
          fs.copyFileSync(hit, shown);
          ctx.documentSaved(shown);
        }
      }
      return reply;
    }
    case "save_as": {
      // Save: the working copy over the document (or wherever Save As was pointed).
      const from = inside(ctx.root, str(args, "workingPath", "from", "path"));
      const to = inside(ctx.root, str(args, "destPath", "to", "dest"));
      mayWrite(ctx, to);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (path.resolve(from) !== path.resolve(to)) fs.copyFileSync(from, to);
      if (isShown(ctx, to)) ctx.documentSaved(to);
      return undefined;
    }
    case "abort_page_commit":
      return abortPageCommit(ctx, str(args, "id"));
    case "acknowledge_page_commit":
      acknowledgePageCommit(ctx, str(args, "id"));
      return undefined;

    case "engine_writes_in_flight":
      return pending.size;
    case "claim_document":
      // One window, one document: the claim is always this window's.
      return { granted: true, owner: "autora", folder: "" };
    case "downgrade_to_read":
    case "release_document":
      return undefined;
    case "claim_output_roots":
      return { granted: true, owner: "autora", folder: "", token: 1 };
    case "release_output_roots":
      return undefined;
    case "document_changed":
      /* The desk is ahead of the editor: the agent has edited the document
         this window is showing. Re-write it and tell the editor to open it. */
      await ctx.refreshDocument();
      return undefined;
    case "take_unreadable_records":
      return [];
    case "take_pending_opens": {
      /* The launch handover: what the app wants this window to open, as a list
         of opens (`Result<Vec<PendingOpen>>` in Rust). The renderer walks the
         list, so an object here is a boot that stops dead.

         Handed over whenever it is asked for, not once: the renderer's own
         funnel re-activates a document it already has open rather than opening
         a second tab, so a reload (or a window re-mounted after the agent
         edited the document) opens the file again and reads it as it is now. */
      const file = ctx.documentPath();
      return file ? [{ files: [file], merge: false, index: null }] : [];
    }
    case "close_window":
      ctx.emit("window:close", {});
      return undefined;

    default:
      return fileCommand(ctx, command, args);
  }
}
