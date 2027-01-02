/**
 * The video window: OpenCut's editor (opencut-editor/, served from here)
 * beside the conversation, for the person to cut a video in and the agent to
 * cut one with.
 *
 * Three jobs, all small:
 *
 *  - the store. OpenCut keeps its projects in the browser's IndexedDB and its
 *    media in OPFS; the editor runs in a frame with no origin, which has
 *    neither, so what it keeps goes to the window and from there to files here
 *    (`stateDir()/opencut/`). The projects are the person's, not a chat's: any
 *    chat opens any of them.
 *  - the window's state, per chat: whether it is open and which project is in it.
 *  - commands. The agent does not edit the stored project behind the editor's
 *    back; it asks the open editor to (`command`), and the editor does it with
 *    its own timeline commands, so every change is validated the way a click
 *    is, shows as it happens and can be undone. The window relays the command
 *    to the frame and the answer back (components/OpenCutWindow.tsx).
 *
 * The editor is served with a CSP and no way to reach this API (see
 * serveOpencut); the window is its only door.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { artifactPath, getArtifact, MAX_ARTIFACT_BYTES, saveArtifact } from "./artifacts";
import type { ChatImage } from "./llm";
import { VIDEO_CLIP, isVideoBind, videoCommands, type VideoState } from "../src/lib/panacea/apps/video";
import type { Value } from "../src/lib/panacea/atoms";
import { addCommand, logText, type OfficeCommand } from "./commandlog";
import { historyRows, keepsHistory } from "./piecehistory";
import { pickText, rememberPick, type Pick as PickedWords } from "./picked";
import { describeVideoChange, fingerprint, type LogSnap } from "./videolog";
import { captionsFrom, dictationStatus } from "./dictation";
import { stateDir } from "./state";
import { editorMissing, staticDir } from "./staticfiles";
import { pageOf, refused, sign, signedBy, stale, type Signed } from "./frompage";
import { createHandshake } from "./handshake";
import { PROJECTS, workOf } from "../src/lib/opencutWork";
import { readJsonFile, writeAtomic } from "./fsx";
import { sleep } from "./timing";
import { stepDone } from "./text";
import { waitStarted } from "./windowseen";
import { errorMessage } from "../src/lib/errors";

// ------------------------------------------------------------- the store --

const STORE = () => path.join(stateDir(), "opencut");
/** Projects and media are large; a video is larger. */
const MAX_FILE = 2 * 1024 * 1024 * 1024;
const MAX_JSON = 16 * 1024 * 1024;

const safeKey = (key: unknown): string | null =>
  typeof key === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(key) ? key : null;
const safeNs = (ns: unknown): string | null =>
  typeof ns === "string" && /^[A-Za-z0-9][A-Za-z0-9._/*-]{0,199}$/.test(ns) && !ns.includes("..") && !ns.includes("//") ? ns : null;
/** A namespace is a folder: `video-editor-projects/projects` is `video-editor-projects__projects`. */
const nsDir = (ns: string) => path.join(STORE(), ns.replace(/\//g, "__"));

type FileMeta = { name: string; type: string; lastModified: number };

/** null for a file that is missing or not JSON (readJsonFile's undefined), as the callers below expect. */
function readJson(file: string): unknown {
  return readJsonFile(file) ?? null;
}

function keysIn(dir: string, ext: string): string[] {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(ext) && !f.endsWith(".meta.json")).map((f) => f.slice(0, -ext.length));
  } catch {
    return [];
  }
}

/** What the editor's storage adapters ask for (`get`, `set`, `remove`, `list`, `all`, `clear`), answered from disk. */
function kv(req: { op?: unknown; ns?: unknown; key?: unknown; value?: unknown }): unknown {
  const ns = safeNs(req.ns);
  if (!ns) throw new Error("bad namespace");
  const op = String(req.op);
  // Dropping a whole database: every store whose name starts with `<db>/`.
  if (op === "clear" && ns.endsWith("/*")) {
    const prefix = `${ns.slice(0, -1).replace(/\//g, "__")}`;
    try {
      for (const d of fs.readdirSync(STORE())) if (d.startsWith(prefix)) fs.rmSync(path.join(STORE(), d), { recursive: true, force: true });
    } catch {
      // Nothing was ever kept.
    }
    return null;
  }
  if (ns.includes("*")) throw new Error("bad namespace");
  const dir = nsDir(ns);
  const files = ns.startsWith("files/");
  const ext = files ? ".bin" : ".json";
  const key = req.key === undefined ? null : safeKey(req.key);
  if (["get", "set", "remove"].includes(op) && !key) throw new Error("bad key");
  switch (op) {
    case "get":
      return files ? null : readJson(path.join(dir, `${key}.json`));
    case "set":
      if (files) throw new Error("files are put to /api/opencut/file");
      writeAtomic(path.join(dir, `${key}.json`), JSON.stringify(req.value ?? null));
      return null;
    case "remove":
      fs.rmSync(path.join(dir, `${key}${ext}`), { force: true });
      fs.rmSync(path.join(dir, `${key}.meta.json`), { force: true });
      return null;
    case "list":
      return keysIn(dir, ext);
    case "all":
      return files ? [] : keysIn(dir, ".json").map((k) => readJson(path.join(dir, `${k}.json`))).filter((v) => v !== null);
    case "clear":
      fs.rmSync(dir, { recursive: true, force: true });
      return null;
    default:
      throw new Error("bad operation");
  }
}

/** The projects there are, most recently touched first. */
export function listProjects(): Array<{ id: string; name: string; duration: number; updatedAt: string }> {
  const dir = nsDir(PROJECTS);
  return keysIn(dir, ".json")
    .map((k) => readJson(path.join(dir, `${k}.json`)) as { id?: string; metadata?: { name?: string; duration?: number; updatedAt?: string } } | null)
    .filter((p): p is NonNullable<typeof p> => !!p && typeof p.id === "string")
    .map((p) => ({
      id: String(p.id),
      name: String(p.metadata?.name ?? "Untitled video"),
      duration: Number(p.metadata?.duration ?? 0),
      updatedAt: String(p.metadata?.updatedAt ?? ""),
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// ------------------------------------------------------- the window state --

type Win = {
  open: boolean;
  /** When a window last said its editor is up and can take commands (0: none has). It says so every few seconds while it
      is, so a server that restarted, or a window that came back, is up to date again at once; one that stops saying so
      has gone. */
  readyAt: number;
  /** Why the editor in the window could not start, when it said. */
  problem: string | null;
  projectId: string | null;
  name: string | null;
  since: number;
  /** The page that opened this project here (frompage.ts); not kept on disk. */
  on?: string;
  /** The page whose editor is making this chat's first project now, and since when: another page of the chat waits for it. */
  making?: { page: string | null; at: number };
  /** The clips the person has picked on the timeline, and when it was said; not kept on disk. */
  pick?: PickedWords;
};

const wins = new Map<string, Win>();

/* Which chats have the window open, and which project each chat is on, kept on disk: a server that restarts (an update) must not tell
   the page its window is shut, which took the editor down and opened it again on a new, empty project; and a window put away
   comes back on the work that was in it. */
const WINS_FILE = () => path.join(STORE(), "windows.json");
let winsLoaded = false;
function loadWins() {
  if (winsLoaded) return;
  winsLoaded = true;
  const raw = readJsonFile(WINS_FILE());
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return; // none kept yet
  for (const [session, w] of Object.entries(raw as Record<string, Partial<Win> | null>)) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(session) || !(w?.open || w?.projectId)) continue;
    wins.set(session, {
      open: !!w.open, readyAt: 0, problem: null, since: Number(w.since) || Date.now(),
      projectId: typeof w.projectId === "string" ? w.projectId : null, name: typeof w.name === "string" ? w.name : null,
    });
  }
}
function saveWins() {
  const out: Record<string, Pick<Win, "open" | "projectId" | "name" | "since">> = {};
  for (const [session, w] of wins) if (w.open || w.projectId) out[session] = { open: w.open, projectId: w.projectId, name: w.name, since: w.since };
  try {
    writeAtomic(WINS_FILE(), JSON.stringify(out));
  } catch { /* the window still works; it is only not remembered */ }
}

/* Each project's revision, and the page that made it (frompage.ts): a project belongs to the person, so it can be open on several pages at
   once, of one chat or of two. Not kept on disk: after a restart a page's older number is only older. */
const projects = new Map<string, Signed>();
function projectOf(id: string): Signed {
  let p = projects.get(id);
  if (!p) projects.set(id, (p = { rev: Date.now(), by: "person" }));
  return p;
}

/** `rev` and `from` are the project's; `on` is the page that opened it in this chat, which any other page of the chat follows. */
type OpencutState = { open: boolean; projectId?: string | null; name?: string | null; since?: number; rev?: number; from?: string; on?: string };

export function opencutState(session: string): OpencutState {
  loadWins();
  const w = wins.get(session);
  if (!w?.open) return { open: false };
  const p = w.projectId ? projectOf(w.projectId) : null;
  return { open: true, projectId: w.projectId, name: w.name, since: w.since, ...(p ? { rev: p.rev, ...signedBy(p) } : {}), ...(w.on ? { on: w.on } : {}) };
}

let changed: (session: string) => void = () => undefined;
/** Who to tell when a window changes: server.ts sends it to the chat's tabs. */
export function onOpencutChange(fn: (session: string) => void) {
  changed = fn;
}


function win(session: string): Win {
  loadWins();
  let w = wins.get(session);
  if (!w) wins.set(session, (w = { open: false, readyAt: 0, problem: null, projectId: null, name: null, since: Date.now() }));
  return w;
}

/** How long another page waits for the one that is making this chat's first project. */
const MAKING_MS = 20_000;

/** The project a chat's editor is to open: its own, or none yet. The first page to hear "none" makes one, and any other waits for it, so
    a chat open on a phone and a computer does not get two. */
function chatProject(session: string, page: string | null): { id: string | null; wait: boolean } {
  const w = win(session);
  if (w.projectId) return { id: w.projectId, wait: false };
  if (w.making && w.making.page !== page && Date.now() - w.making.at < MAKING_MS) return { id: null, wait: true };
  w.making = { page, at: Date.now() };
  return { id: null, wait: false };
}

function setOpen(session: string, on: boolean) {
  const w = win(session);
  if (w.open === on) return;
  w.open = on;
  w.readyAt = 0;
  w.problem = null;
  if (on) w.since = Date.now();
  else hs.cancelAll(session, "The video window was closed.");
  saveWins();
  changed(session);
}

// --------------------------------------------------------------- commands --

/** The offers to the window (server/handshake.ts). */
const hs = createHandshake();


/** How long a window's word that its editor is up holds: it repeats it every 5 s. */
const READY_FOR_MS = 15_000;
const isReady = (w: Win) => w.readyAt > 0 && Date.now() - w.readyAt < READY_FOR_MS;
/** How long a command waits for an editor to come up: a first start on a small machine fetches and compiles a lot. */
const START_MS = 90_000;

/** The project as the editor last said it, for what the agent reads off a canvas without waking the editor. */
const lastSnapshot = new Map<string, VideoState>();
const isSnapshot = (v: unknown): v is VideoState => !!v && typeof v === "object" && Array.isArray((v as VideoState).tracks) && !!(v as VideoState).canvas;
export const videoSnapshot = (session: string): VideoState | null => lastSnapshot.get(session) ?? null;

/** Ask the open editor to do something, and wait for what it says. */
export async function command(session: string, name: string, args: Record<string, unknown> = {}, timeoutMs = 60_000, opts: { open?: boolean } = {}): Promise<unknown> {
  if (opts.open === false && !(win(session).open && isReady(win(session)))) throw new Error("The video window is not open.");
  setOpen(session, true);
  const w = win(session);
  // The frame loads after the window opens: give it time to say it is up, unless it has said why it cannot.
  await waitStarted(session, "The video editor", () => isReady(w) || !!w.problem, START_MS);
  if (w.problem && !isReady(w)) {
    throw new Error(`The video editor could not start: ${w.problem}. The window tries again by itself; if it keeps failing, ask the person to reload the page.`);
  }
  /* A window that has only just mounted hears the command before its editor is up and lets it go by; it is sent
     again until one takes it. (Taking is atomic, so a command is only ever done once.) */
  const out = await hs.offer<unknown>(session, { type: "opencut.command", session, name, args }, {
    resendMs: 1500,
    totalMs: timeoutMs,
    // Slow is not failed: the editor may still be loading (a cold start takes a while), or may have done it and been
    // slow to say so. Repeating a step that did land would do it twice, so the agent is told to look first.
    timeoutError: `The video editor did not answer ${name} in ${Math.round(timeoutMs / 1000)} seconds. That means it was slow, not that it failed: the step may still be done. Read the timeline with video_look before you repeat it.`,
  });
  if (!out.taken) throw new Error("unclaimed");
  if (isSnapshot(out.value)) lastSnapshot.set(session, out.value);
  return out.value;
}


// ------------------------------------------------------- the command log --

/*
 * The editor owns the project (its own undo stack included); the server sees the timeline the editor reports after each step.
 * So the log is built on those timelines: an agent step that changed the timeline is a command by the agent, and a timeline
 * that differs from the last one seen, with no agent step in between, is the person's. Going back to before a command is
 * done by the editor's own undo, until the timeline is the one saved from before it (docs/ENGINE-SURVEY.md, adapter).
 */

type VideoLog = { log: OfficeCommand[]; lseq: number; before: Map<number, LogSnap>; last: LogSnap | null };
const vlogs = new Map<string, VideoLog>();
const vlog = (session: string): VideoLog => {
  let v = vlogs.get(session);
  if (!v) vlogs.set(session, (v = { log: [], lseq: 0, before: new Map(), last: null }));
  return v;
};
const isLogSnap = (v: unknown): v is LogSnap => isSnapshot(v) && typeof (v as LogSnap).project?.id === "string";

const videoListeners = new Set<(session: string, entry: OfficeCommand) => void>();
/** Told of every command made on a chat's video project (the agent's, the person's, a revert), for the event log. */
export function onVideoCommand(fn: (session: string, entry: OfficeCommand) => void) {
  videoListeners.add(fn);
}

const KEPT_BEFORE = 30;
/** The person's changes seen within this long of their last are one command: dragging a clip is many steps. */
const RUN_MS = 30_000;

function addVideoCommand(session: string, v: VideoLog, who: "agent" | "person", name: OfficeCommand["name"], summary: string, prior: LogSnap) {
  const entry = addCommand(v.log, ++v.lseq, { who, name, at: Date.now(), rev: v.lseq, before: v.lseq, summary });
  v.before.set(entry.n, prior);
  while (v.before.size > KEPT_BEFORE) v.before.delete(v.before.keys().next().value as number);
  for (const fn of videoListeners) fn(session, entry);
}

/** A timeline the editor reported: if it is not the one last seen, the person changed it in between. */
function notice(session: string, snap: LogSnap) {
  const v = vlog(session);
  if (v.last && v.last.project.id !== snap.project.id) {
    // Another project: its changes are its own log.
    v.log.length = 0;
    v.before.clear();
    v.last = snap;
    return;
  }
  if (v.last && fingerprint(v.last) !== fingerprint(snap)) {
    const last = v.log[v.log.length - 1];
    const start = last && last.who === "person" && last.name === "person_edit" && Date.now() - last.at < RUN_MS ? v.before.get(last.n) : undefined;
    if (last && start) {
      // The same run of the person's editing: one command, said again from where it began.
      const lines = describeVideoChange(start, snap);
      last.summary = (lines.join("; ") || "changed the timeline").slice(0, 400);
      last.at = Date.now();
      for (const fn of videoListeners) fn(session, last);
    } else {
      addVideoCommand(session, v, "person", "person_edit", describeVideoChange(v.last, snap).join("; ") || "changed the timeline", v.last);
    }
  }
  v.last = snap;
}

/** The timeline as the editor has it now, or null when there is no editor to ask. */
async function rawState(session: string): Promise<LogSnap | null> {
  try {
    const out = await command(session, "state");
    return isLogSnap(out) ? out : null;
  } catch {
    return null;
  }
}

/** Run an editor step for the agent; if it changed the timeline, it is a command by the agent. */
async function loggedCommand(session: string, name: string, payload: Record<string, unknown>, timeoutMs: number, said: string): Promise<unknown> {
  const before = await rawState(session);
  if (before) notice(session, before);
  const result = await command(session, name, payload, timeoutMs);
  const viaControls = name.startsWith("ui_") && name !== "ui_read";
  const after = isLogSnap(result) ? result : viaControls ? await rawState(session) : null;
  if (before && after && before.project.id === after.project.id) {
    const v = vlog(session);
    if (fingerprint(before) !== fingerprint(after)) addVideoCommand(session, v, "agent", "agent_edit", describeVideoChange(before, after).join("; ") || said, before);
    v.last = after;
  }
  return result;
}

/** The commands made on a chat's video project, oldest first. */
export function videoLogOf(session: string): OfficeCommand[] {
  return [...vlog(session).log];
}

/** The timeline as it is now, with what the person did to it since it was last looked at in the log. */
async function lookedAt(session: string): Promise<void> {
  const now = await rawState(session);
  if (now) notice(session, now);
}

/** The log as the agent reads it: the person's changes since the agent last looked are in it first. */
async function videoLogText(session: string, sinceRev: number): Promise<string> {
  await lookedAt(session);
  return logText(vlog(session).log, sinceRev, "video project");
}

const MAX_UNDO_STEPS = 60;

/**
 * Go back to just before command n, by the editor's own undo, until the timeline is the one kept from before it. The
 * person may go back to before any command; the agent only to before one of its own with none of the person's after it
 * (the cut is the person's). A revert is a new change and can itself be taken back (by redo). Null when done, else why not.
 */
async function revertVideoCommand(session: string, n: number, who: "agent" | "person"): Promise<string | null> {
  const v = vlog(session);
  const cmd = v.log.find((c) => c.n === n);
  if (!cmd) return "That command is not in the log.";
  if (who === "agent" && v.log.some((c) => c.n >= n && c.who === "person")) {
    return "That command, or one after it, is the person's own cutting: you do not take it back. Say what you would change and let them undo it in the editor, or ask them.";
  }
  const target = v.before.get(n);
  if (!target) return "The timeline from before that command is no longer kept (only the last 30 are, and none survive a restart).";
  const now = await rawState(session);
  if (!now) return "The video editor is not open, so there is nothing to go back in. Open it with video_open.";
  notice(session, now);
  if (now.project.id !== target.project.id) return "That command was made on another project; open it to go back there.";
  const goal = fingerprint(target);
  if (fingerprint(now) === goal) return "The timeline is already as it was before that command.";
  // Taking back a revert goes the other way, by redo.
  const way = cmd.name === "revert" ? "redo" : "undo";
  let seen = fingerprint(now);
  let steps = 0;
  let reached = false;
  while (steps < MAX_UNDO_STEPS) {
    const out = await command(session, way);
    if (!isLogSnap(out)) break;
    const fp = fingerprint(out);
    if (fp === seen) break;
    steps++;
    seen = fp;
    if (fp === goal) { reached = true; break; }
  }
  if (!reached) {
    // The editor's history does not pass through that timeline: put back what was moved.
    const back = way === "undo" ? "redo" : "undo";
    for (let i = 0; i < steps; i++) await command(session, back);
    const restored = await rawState(session);
    if (restored) vlog(session).last = restored;
    return `The editor's ${way} history does not reach the timeline from before that command (it was reloaded, or changed some other way), so nothing was changed.`;
  }
  const done = await rawState(session);
  if (done) {
    addVideoCommand(session, v, who, "revert", `went back to before command ${n} (${cmd.summary.slice(0, 80)})`, now);
    v.last = done;
  }
  return null;
}

/** One-use links the window fetches a file to import from, so the bytes come through the app's own routes. */
const sources = new Map<string, { file: string; name: string; mime: string; session: string; until: number }>();

const MIME: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".flac": "audio/flac",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
};

// ----------------------------------------------------------------- routes --

type OpencutOptions = {
  exists: (session: string) => boolean;
  /** Autora Video is switched off on the Tools page. */
  off?: () => boolean;
  push: (session: string, message: Record<string, unknown>) => void;
};

export function opencutRoutes(app: Express, opts: OpencutOptions): void {
  hs.setPush(opts.push);
  keepsHistory("video", {
    async rows(session) {
      await lookedAt(session);
      return historyRows(videoLogOf(session), (c) => vlog(session).before.has(c.n));
    },
    back: (session, n) => revertVideoCommand(session, n, "person"),
  });

  /* What a Video panel shows: the project as the open editor has it. Reads only, and never wakes or opens the window:
     with it shut there is nothing to show (null). */
  app.get("/api/opencut/:session/project", async (req, res) => {
    const id = String(req.params.session);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !opts.exists(id)) return res.status(404).json({ error: "No such session." });
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json({ state: (await command(id, "state", {}, 15_000, { open: false })) as VideoState });
    } catch {
      res.json({ state: null });
    }
  });

  /* A panel's video control moved (Panacea): the editor makes it so, in one place for the person and the agent. */
  app.post("/api/opencut/:session/panel", express.json({ limit: "64kb" }), async (req, res) => {
    const id = String(req.params.session);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !opts.exists(id)) return res.status(404).json({ error: "No such session." });
    if (opts.off?.()) return res.status(403).json({ error: "Autora Video is switched off on the Tools page." });
    const bind = typeof req.body?.bind === "string" ? req.body.bind : "";
    const done = await videoPanel(id, bind, req.body?.value, req.body?.clip);
    if (!done.ok) return res.status(400).json({ error: done.error });
    res.json({ did: done.did });
  });

  const text = express.text({ type: () => true, limit: MAX_JSON });
  const raw = express.raw({ type: () => true, limit: MAX_ARTIFACT_BYTES });
  const known = (req: Request, res: Response): string | null => {
    const session = String(req.query.session ?? "");
    if (!session || !opts.exists(session)) {
      res.status(404).json({ error: "No such session." });
      return null;
    }
    return session;
  };

  // What the editor keeps, by the window that holds it. Not under a session:
  // projects belong to the person, and any chat can open any of them.
  app.post("/api/opencut/kv", text, (req: Request, res: Response) => {
    try {
      const body = JSON.parse(typeof req.body === "string" ? req.body : "{}") as Record<string, unknown>;
      if (body.op === "mine") {
        const session = known(req, res);
        if (session) res.json({ value: chatProject(session, pageOf(req)) });
        return;
      }
      const id = body.ns === PROJECTS && (body.op === "get" || body.op === "set") ? safeKey(body.key) : null;
      if (!id) return res.json({ value: kv(body) });
      // A project: read with the revision it is at, and written only over the one it was made from.
      const p = projectOf(id), page = pageOf(req);
      const moved = body.op === "set" && workOf(readJson(path.join(nsDir(PROJECTS), `${id}.json`))) !== workOf(body.value);
      const why = moved ? stale(p, typeof body.rev === "number" ? body.rev : null, page) : null;
      if (why) return res.status(409).json(refused(why, "the video", p.rev));
      const value = kv(body);
      if (moved) {
        sign(p, page);
        p.rev += 1;
        hs.prefer(String(req.query.session ?? ""), page);
        for (const [session, w] of wins) if (w.open && w.projectId === id) changed(session);
      }
      res.json({ value, rev: p.rev });
    } catch (err) {
      res.status(400).json({ error: { message: String(errorMessage(err)) } });
    }
  });

  /* Streamed to disk, never held whole: a clip is hundreds of MB, and on a small box buffering it (what express.raw does)
     is what ran the server out of memory. */
  app.put("/api/opencut/file", (req: Request, res: Response) => {
    const ns = safeNs(req.query.ns);
    const key = safeKey(req.query.key);
    if (!ns || !key || !ns.startsWith("files/") || ns.includes("*")) {
      return res.status(400).json({ error: { message: "bad file" } });
    }
    const meta: FileMeta = {
      name: String(req.query.name ?? key).slice(0, 255),
      type: String(req.query.type ?? "").slice(0, 100),
      lastModified: Number(req.query.modified) || Date.now(),
    };
    const dir = nsDir(ns);
    const dest = path.join(dir, `${key}.bin`);
    const tmp = `${dest}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    let size = 0;
    let failed = false;
    const fail = (status: number, message: string) => {
      if (failed) return;
      failed = true;
      out.destroy();
      fs.rmSync(tmp, { force: true });
      if (!res.headersSent) res.status(status).json({ error: { message } });
    };
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const out = fs.createWriteStream(tmp, { mode: 0o600 });
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_FILE) {
        req.unpipe(out);
        fail(413, "That file is too large to keep.");
      }
    });
    req.on("error", (err) => fail(500, String(err.message)));
    out.on("error", (err: NodeJS.ErrnoException) => fail(500, err.code === "ENOSPC" ? "The disk is full." : err.message));
    out.on("finish", () => {
      if (failed) return;
      try {
        fs.renameSync(tmp, dest);
        writeAtomic(path.join(dir, `${key}.meta.json`), JSON.stringify(meta));
        res.json({ ok: true });
      } catch (err) {
        fail(500, String(errorMessage(err)));
      }
    });
    req.pipe(out);
  });

  app.get("/api/opencut/file", (req: Request, res: Response) => {
    const ns = safeNs(req.query.ns);
    const key = safeKey(req.query.key);
    if (!ns || !key || !ns.startsWith("files/") || ns.includes("*")) return res.status(400).json({ error: "bad file" });
    const dir = nsDir(ns);
    const file = path.join(dir, `${key}.bin`);
    if (!fs.existsSync(file)) return res.status(404).json({ error: "none" });
    const meta = (readJson(path.join(dir, `${key}.meta.json`)) ?? {}) as Partial<FileMeta>;
    // The bytes are the person's own media; they are only ever read by the editor, never rendered as a page.
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Opencut-Meta", encodeURIComponent(JSON.stringify({ name: meta.name ?? key, type: meta.type ?? "", lastModified: meta.lastModified ?? 0 })));
    res.setHeader("Access-Control-Expose-Headers", "X-Opencut-Meta");
    // A file deleted since the check above must not take the server down (an unhandled stream error exits the process).
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });

  // The window's own state.
  app.post("/api/opencut/ready", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const w = win(session);
    // A window that has just mounted says false: its frame is not up, whatever an earlier one said. One that is up says
    // so again every few seconds.
    if (req.body?.ready === false) {
      w.readyAt = 0;
      w.problem = typeof req.body?.problem === "string" ? req.body.problem.slice(0, 300) : null;
    } else {
      w.readyAt = Date.now();
      w.problem = null;
    }
    res.json({ ok: true });
  });

  // The clips the person has picked on the timeline. Not a change to the project: told to the agent in its next briefing.
  app.post("/api/opencut/pick", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const w = wins.get(session);
    if (w?.open) w.pick = rememberPick(req.body?.text);
    res.json({ ok: true });
  });

  app.post("/api/opencut/state", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const w = win(session);
    const id = typeof req.body?.projectId === "string" ? req.body.projectId : null;
    const name = typeof req.body?.name === "string" ? req.body.name.slice(0, 200) : null;
    // Between two projects the editor has none for a moment: the chat is still on the one it was.
    if (id && (w.projectId !== id || w.name !== name)) {
      w.projectId = id;
      w.name = name;
      w.on = pageOf(req) ?? undefined;
      saveWins();
      changed(session);
    }
    res.json({ ok: true });
  });

  /* The person changed the timeline (the editor says so once their hand rests): what they did goes in the log now, by itself. */
  app.post("/api/opencut/changed", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    void lookedAt(session);
    res.json({ ok: true });
  });

  // The person opens it themselves: the editor starts on the project this chat is on, or a new one. New > Video (`new`) always starts one.
  app.post("/api/opencut/open", async (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const w = win(session);
    if (req.query.new !== undefined && w.open) {
      try { await command(session, "new_project"); } catch (err) { return void res.status(502).json({ error: String(errorMessage(err)) }); }
    } else if (req.query.new !== undefined) {
      w.projectId = null;
      w.name = null;
    }
    setOpen(session, true);
    res.json({ ok: true });
  });

  app.post("/api/opencut/close", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    setOpen(session, false);
    res.json({ ok: true });
  });

  /* The same chat can be open in two tabs and both get the command: the first to ask does it. */
  app.post("/api/opencut/claim", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    res.json({ won: hs.claim(session, String(req.query.id ?? ""), pageOf(req)).won });
  });

  app.post("/api/opencut/reply", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const callId = String(req.body?.id ?? "");
    if (req.body?.ok) hs.reply(session, callId, req.body.value, { unclaimed: true });
    else hs.fail(session, callId, new Error(String(req.body?.value?.message ?? "The editor could not do that.")));
    res.json({ ok: true });
  });

  // A finished export, from the editor, kept as an artifact the person can open and download.
  app.post("/api/opencut/deliver", raw, (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) return res.status(400).json({ error: { message: "empty" } });
    if (req.body.byteLength > MAX_ARTIFACT_BYTES) {
      return res.status(413).json({
        error: { message: `The export is ${Math.round(req.body.byteLength / 1024 / 1024)} MB; saved files are capped at ${MAX_ARTIFACT_BYTES / 1024 / 1024} MB. Export again at a lower quality, or use the editor's Export button to download it.` },
      });
    }
    const art = saveArtifact({
      origin: "agent", name: String(req.query.name ?? "video.mp4"), data: req.body,
      mime: String(req.query.mime ?? "video/mp4"), session, note: "Exported from Video", app: "video",
    });
    res.json({ artifact: art.id, name: art.name, size: art.size, mime: art.mime });
  });

  // Captions from the video's sound: whether they can be had, and the captions of a sound (server/dictation.ts).
  app.get("/api/opencut/captions", (_req: Request, res: Response) => { res.json({ available: dictationStatus().available }); });
  app.post("/api/opencut/captions", raw, async (req: Request, res: Response) => {
    if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) return res.status(400).json({ error: { message: "empty" } });
    try { res.json({ captions: await captionsFrom(req.body, typeof req.query.lang === "string" ? req.query.lang : undefined) }); }
    catch (err) { res.status(502).json({ error: { message: errorMessage(err) } }); }
  });

  // A file for the editor to import, fetched by the window with the link `video_import` made.
  app.get("/api/opencut/source/:token", (req: Request, res: Response) => {
    const session = known(req, res);
    if (!session) return;
    const found = sources.get(String(req.params.token));
    if (!found || found.session !== session || found.until < Date.now()) return res.status(404).json({ error: "expired" });
    res.setHeader("Content-Type", found.mime || "application/octet-stream");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    fs.createReadStream(found.file).on("error", () => res.destroy()).pipe(res);
  });

  app.get("/api/opencut/projects", (_req: Request, res: Response) => {
    res.json({ projects: listProjects() });
  });
}

/** The editor's own files, served to the frame that holds it.
 *
 * Like Spectra's (server/spectra.ts): the frame is sandboxed by its `sandbox`
 * attribute -- no origin of its own, so no way to Autora's API -- and what is
 * set here is the policy's other half. The editor needs its scripts, its
 * stylesheet, its WebAssembly, workers made from blobs, and images and video
 * from blobs and data; and `connect-src` stays on this host, so it can fetch
 * its own files and nothing else. */
export function serveOpencut(app: Express, dist: string): void {
  app.use("/opencut-editor", (_req: Request, res: Response, next: NextFunction) => {
    // Module scripts in a frame with no origin are fetched CORS-style.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob: data:",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "connect-src 'self' blob: data:",
        // Only Autora frames it: another site would frame it without the sandbox and be the parent it takes commands from.
        // No sandbox here, since the page opened on its own keeps its projects in the browser's storage, which needs an origin.
        "frame-ancestors 'self'",
      ].join("; "),
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  }, editorMissing(path.join(dist, "opencut-editor"), "The video editor"), ...staticDir(path.join(dist, "opencut-editor"), { fallthrough: false }));
}

/** The chat was deleted: nothing of the window is kept for it. */
export function dropOpencut(session: string): void {
  lastSnapshot.delete(session);
  vlogs.delete(session);
  hs.cancelAll(session, "The chat was closed.");
  loadWins();
  if (wins.delete(session)) saveWins();
  for (const [token, s] of sources) if (s.session === session) sources.delete(token);
}

/** What the agent is told at the start of a turn when a video is open. */
/**
 * A Panacea panel's `video.*` control moved (docs/archive/PANACEA-GAPS.md, G1): the editor's own commands make the clip or the
 * project so, and its window shows it. Used by the page and by the agent (`panacea_set`). Refuses, with the reason,
 * rather than half-doing it.
 */
export async function videoPanel(session: string, bind: string, value: unknown, clip: unknown): Promise<{ ok: true; did: string } | { ok: false; error: string }> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(session)) return { ok: false, error: "Autora Video needs a chat to work in." };
  if (!isVideoBind(bind) || bind === VIDEO_CLIP) return { ok: false, error: `nothing in the project answers to ${bind}` };
  try {
    const snap = (await command(session, "state")) as VideoState;
    const plan = videoCommands(snap, bind, value as Value, clip);
    if ("error" in plan) return { ok: false, error: plan.error };
    for (const c of plan.commands) await command(session, c.name, c.args);
    return { ok: true, did: plan.did };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function videoBriefing(session: string): string | null {
  const w = wins.get(session);
  if (!w?.open) return null;
  const picked = pickText(w.pick);
  return `The video window is open${w.name ? ` on the project "${w.name}"` : ""}. video_look shows the timeline; video_edit changes it.` +
    (picked ? ` The person has picked on the timeline: ${picked}. When they say "this" or "these", they mean that.` : "");
}

// ------------------------------------------------------------------ tools --

type VideoContext = {
  session: string;
  cwd: string;
  /** Why the person's hold on the window stops this (server/presence.ts), or null. */
  held?: (subject: string) => string | null;
  showFile?: (file: { id: string; name: string; mime: string; size: number }) => void;
  putBlob?: (data: Buffer, mime: string) => string;
  showImage?: (blob: string, alt: string, caption: string | null, size?: { w: number; h: number }) => void;
  cancelled: () => boolean;
};

type VideoOutcome = { ok: boolean; summary: string; preview?: string; held?: boolean; images?: ChatImage[] };

/** How a clip comes in or goes out (opencut-editor/src/autora/transitions.ts). */
type Ends = { kind: string; from: string; seconds: number };
const ends = (t: Clip["transition"]) => (["in", "out"] as const).map((end) => { const e = t?.[end]; return e ? ` [${end}: ${e.kind} ${e.seconds}s]` : ""; }).join("");

type Clip = {
  id: string; type: string; name: string; start: number; duration: number; trimStart: number; trimEnd: number; mediaId?: string; text?: string;
  effects?: Array<{ id: string; type: string; enabled: boolean; params?: Record<string, number> }>; mask?: { id: string; type: string };
  keyframes?: Array<{ property: string; keys: Array<{ id: string; at: number }> }>; speed?: number; hidden?: boolean; muted?: boolean; transition?: { in?: Ends; out?: Ends };
};
type Snapshot = {
  project: { id: string; name: string };
  canvas: { width: number; height: number };
  fps: unknown;
  duration: number;
  playhead: number;
  playing: boolean;
  tracks: Array<{ id: string; type: string; name: string; clips: Clip[] }>;
  media: Array<{ id: string; name: string; type: string; duration: number | null; width: number | null; height: number | null }>;
};

const fmt = (s: number) => `${(Math.round(s * 100) / 100).toFixed(2)}s`;

function fpsText(fps: unknown): string {
  if (typeof fps === "number") return `${fps}`;
  if (fps && typeof fps === "object") {
    const f = fps as { numerator?: number; denominator?: number };
    if (f.numerator && f.denominator) return `${Math.round((f.numerator / f.denominator) * 100) / 100}`;
  }
  return "?";
}

/** The timeline, in words the agent can act on: every id it needs to name a clip. */
function describe(s: Snapshot): string {
  const lines = [
    `Project "${s.project.name}" (${s.project.id}): ${s.canvas.width}x${s.canvas.height} at ${fpsText(s.fps)} fps, ${fmt(s.duration)} long; playhead at ${fmt(s.playhead)}.`,
  ];
  if (s.media.length) {
    lines.push("Media in the project:");
    for (const m of s.media) {
      lines.push(`  ${m.id}  ${m.type} "${m.name}"${m.duration ? ` ${fmt(m.duration)}` : ""}${m.width ? ` ${m.width}x${m.height}` : ""}`);
    }
  } else {
    lines.push("No media imported yet (video_import).");
  }
  const used = s.tracks.filter((t) => t.clips.length);
  if (!used.length) lines.push("The timeline is empty.");
  for (const t of used) {
    lines.push(`Track ${t.id} (${t.type}${t.name ? `, "${t.name}"` : ""}):`);
    for (const c of t.clips) {
      const extra = c.type === "text" ? ` text "${String(c.text ?? "").slice(0, 80)}"` : c.mediaId ? ` of ${c.mediaId}` : "";
      lines.push(`  ${c.id}  ${c.type} "${c.name}"${extra}  ${fmt(c.start)} to ${fmt(c.start + c.duration)}${c.trimStart || c.trimEnd ? ` (source in ${fmt(c.trimStart)}, out-trim ${fmt(c.trimEnd)})` : ""}${c.hidden ? " [hidden]" : ""}${c.muted ? " [muted]" : ""}${c.speed ? ` [speed ${c.speed}x]` : ""}${ends(c.transition)}`);
      for (const e of c.effects ?? []) lines.push(`      effect ${e.id} ${e.type}${e.params ? ` ${JSON.stringify(e.params)}` : ""}${e.enabled ? "" : " (off)"}`);
      if (c.mask) lines.push(`      mask ${c.mask.id} ${c.mask.type}`);
      for (const k of c.keyframes ?? []) lines.push(`      keyframes ${k.property}: ${k.keys.map((x) => `${x.id} at ${fmt(x.at)}`).join(", ")}`);
    }
  }
  return lines.join("\n");
}

const need = (args: Record<string, any>, key: string): string => {
  const v = args[key];
  if (typeof v !== "string" || !v.trim()) throw new Error(`${key} is required`);
  return v.trim();
};
/** Which project the person means by what the agent said: an id, or part of a name. */
function findProject(ref: string): { id: string; name: string } | null {
  const all = listProjects();
  return all.find((p) => p.id === ref) ?? all.find((p) => p.name.toLowerCase() === ref.toLowerCase()) ?? all.find((p) => p.name.toLowerCase().includes(ref.toLowerCase())) ?? null;
}

/** What each tool's `action` may be. A name here is also a command the editor understands (opencut-editor/src/autora/). */
const EDIT_ACTIONS = [
  "add_clip", "add_text", "add_sticker", "add_graphic", "add_effect_layer", "add_subtitles", "split", "trim", "move", "delete",
  "duplicate", "set", "select", "copy", "paste", "toggle_visibility", "toggle_mute", "seek", "play", "pause", "undo", "redo", "rename",
] as const;
const STYLE_ACTIONS = [
  "effect_add", "effect_set", "effect_toggle", "effect_remove", "effect_reorder", "mask_add", "mask_set", "mask_invert", "mask_remove",
  "keyframe_set", "keyframe_remove", "keyframe_move", "keyframes", "retime", "separate_audio", "transition",
] as const;
const PROJECT_ACTIONS = [
  "track_add", "track_remove", "track_mute", "track_hide", "scene_list", "scene_create", "scene_rename", "scene_switch", "scene_delete",
  "bookmark_toggle", "bookmark_set", "bookmark_move", "bookmark_remove", "settings", "media_remove", "project_list", "project_delete",
  "project_duplicate", "action", "panel",
] as const;
const UI_ACTIONS = ["read", "click", "type", "commit", "press", "drag", "scroll"] as const;

/** An answer from the editor, in words: the timeline when it sent one, otherwise what it sent. */
function said(result: unknown): string {
  if (result && typeof result === "object" && "tracks" in result && "project" in result) {
    // What else the editor said with the timeline (the id of the effect it just made, say) goes with it.
    const { tracks: _t, project: _p, canvas: _c, fps: _f, duration: _d, playhead: _h, playing: _g, media: _m, ...rest } = result as Record<string, unknown>;
    return describe(result as Snapshot) + (Object.keys(rest).length ? `\n${JSON.stringify(rest)}` : "");
  }
  const text = JSON.stringify(result, null, 1) ?? "";
  return text.length > 6000 ? `${text.slice(0, 6000)}\n[cut: ${text.length - 6000} more characters]` : text;
}

function controls(result: unknown): string {
  const r = result as { scope?: string; controls?: Array<{ ref: number; role: string; label: string; value?: string; state?: string }>; messages?: string[]; clicked?: boolean; menu?: string | string[] };
  if (!r || !Array.isArray(r.controls)) return said(result);
  const lines: string[] = [];
  // A click on an entry of the piece's menu (opencut-editor/src/autora/commands.ts) says which it pressed.
  if (typeof r.menu === "string") lines.push(`Pressed ${r.menu} in the menu.`);
  lines.push(`On screen (${r.scope ?? "the editor"}), ${r.controls.length} controls. Name one by its ref or its label:`);
  for (const c of r.controls) lines.push(`  [${c.ref}] ${c.role} "${c.label}"${c.value !== undefined ? ` = ${JSON.stringify(c.value)}` : ""}${c.state ? ` (${c.state})` : ""}`);
  if (r.messages?.length) lines.push(`Messages on screen: ${r.messages.join(" | ")}`);
  // The tools are in the piece's menu, not on the page: each can be clicked by its label.
  if (Array.isArray(r.menu) && r.menu.length) lines.push(`In the menu (click one by its label, or "Group › Entry"): ${r.menu.slice(0, 80).join("; ")}`);
  return lines.join("\n");
}

type NamedFile = { name?: unknown; mime?: string };

/** A file of this host brought into the open project's media (the editor fetches it by a token). Throws what is wrong with it. */
async function importMedia(session: string, file: string, as: NamedFile): Promise<{ id: string; name: string; type: string; duration: number | null }> {
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error(`${file} is not a file.`);
  if (stat.size > MAX_FILE) throw new Error(`${file} is too large to import.`);
  const name = String(as.name ?? path.basename(file)).slice(0, 200);
  const mime = MIME[path.extname(name).toLowerCase()] ?? as.mime ?? "";
  if (!/^(video|audio|image)\//.test(mime)) {
    throw new Error(`${name} is not a video, audio or image file the editor can use (mp4, mov, webm, mp3, wav, m4a, png, jpg, gif, webp...).`);
  }
  const token = crypto.randomBytes(16).toString("hex");
  sources.set(token, { file, name, mime, session, until: Date.now() + 10 * 60_000 });
  try {
    return (await command(session, "import_media", { sourceToken: token, name, mime }, 10 * 60_000)) as { id: string; name: string; type: string; duration: number | null };
  } finally {
    sources.delete(token);
  }
}

/** Why the video window cannot open on this server, or null when it can. A server that never built the editor says so at once. */
const notBuilt = (session: string) => (!isReady(win(session)) && !fs.existsSync(path.join(process.cwd(), "dist", "opencut-editor", "index.html"))
  ? "Autora Video is not installed on this server (its editor was not built)" : null);

/**
 * A clip the person brought in (dropped on the canvas, or opened from Artifacts): into the project's media, and onto the timeline
 * when that is empty, so what they dropped is what they see. Beside other clips, where it goes is theirs to say. These are plain
 * commands, not the agent's, so the log has them as the person's change.
 */
export async function loadClip(session: string, file: string, as: NamedFile = {}): Promise<{ ok: true; name: string; placed: boolean } | { ok: false; error: string }> {
  try {
    const none = notBuilt(session);
    if (none) return { ok: false, error: `${none}.` };
    const added = await importMedia(session, file, as);
    const now = (await command(session, "state")) as Snapshot;
    const placed = !now.tracks.some((t) => t.clips.length);
    if (placed) await command(session, "add_clip", { mediaId: added.id });
    return { ok: true, name: added.name, placed };
  } catch (err) {
    return { ok: false, error: String(errorMessage(err)) };
  }
}

export async function runVideoTool(name: string, args: Record<string, any>, ctx: VideoContext): Promise<VideoOutcome> {
  try {
    const blocked = name === "video_look" || name === "video_catalog" || name === "video_frame" || (name === "video_ui" && args.action === "read") ? null : ctx.held?.("*") ?? null;
    if (blocked) return { ok: false, held: true, summary: blocked };

    switch (name) {
      case "video_open": {
        const unbuilt = (): VideoOutcome | null => {
          const why = notBuilt(ctx.session);
          return why ? { ok: false, summary: `${why}, so there is nothing to open. Say so to the person.` } : null;
        };
        if (typeof args.new === "string" && args.new.trim()) {
          const none = unbuilt(); if (none) return none;
          await command(ctx.session, "new_project", { name: args.new.trim() });
        } else if (typeof args.project === "string" && args.project.trim()) {
          const found = findProject(args.project.trim());
          if (!found) {
            const have = listProjects();
            return { ok: false, summary: `There is no video project "${args.project}".${have.length ? ` There are: ${have.slice(0, 12).map((p) => `${p.name} (${p.id})`).join("; ")}.` : " There are none yet; pass new to make one."}` };
          }
          const none = unbuilt(); if (none) return none;
          await command(ctx.session, "open_project", { projectId: found.id });
        } else {
          const none = unbuilt(); if (none) return none;
          await command(ctx.session, "state"); // Just open the window on whatever it last had.
        }
        await sleep(400); // The editor swaps projects after the command answers.
        const snap = (await command(ctx.session, "state")) as Snapshot;
        return { ok: true, summary: describe(snap), preview: `opened "${snap.project.name}"` };
      }

      case "video_look": {
        const snap = (await command(ctx.session, "state")) as Snapshot;
        if (isLogSnap(snap)) notice(ctx.session, snap);
        const others = listProjects().filter((p) => p.id !== snap.project.id).slice(0, 8);
        return {
          ok: true,
          summary: describe(snap) + (others.length ? `\nOther projects: ${others.map((p) => `${p.name} (${p.id})`).join("; ")}.` : ""),
          preview: `"${snap.project.name}", ${fmt(snap.duration)}`,
        };
      }

      case "video_import": {
        const given = need(args, "file");
        const art = /^file_[0-9a-f]{16}$/.test(given) ? getArtifact(given) : null;
        let file = art ? artifactPath(art.id) : path.resolve(ctx.cwd, given);
        if (!art && !fs.existsSync(file)) {
          const named = fs.existsSync(path.resolve(ctx.cwd, path.basename(given))) ? path.resolve(ctx.cwd, path.basename(given)) : null;
          if (!named) return { ok: false, summary: `There is no file "${given}": give an artifact id (file_...) or a path on this host.` };
          file = named;
        }
        const added = await importMedia(ctx.session, file, { name: args.name ?? art?.name, mime: art?.mime });
        return { ok: true, summary: `Imported ${added.type} "${added.name}" as ${added.id}${added.duration ? ` (${fmt(added.duration)})` : ""}. Put it on the timeline with video_edit add_clip (mediaId ${added.id}).`, preview: `imported ${added.name}` };
      }

      case "video_edit":
      case "video_style":
      case "video_project": {
        const list: readonly string[] = name === "video_edit" ? EDIT_ACTIONS : name === "video_style" ? STYLE_ACTIONS : PROJECT_ACTIONS;
        const action = need(args, "action");
        if (!list.includes(action)) return { ok: false, summary: `action is one of: ${list.join(", ")}.` };
        const payload: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(args)) if (k !== "action" && v !== undefined && v !== null) payload[k] = v;
        if (action === "delete" && typeof args.elementId === "string") payload.elementIds = [args.elementId];
        // `set` is a change to a clip's own properties; the editor calls it set_params.
        const result = await loggedCommand(ctx.session, action === "set" ? "set_params" : action, payload, action === "paste" ? 30_000 : 60_000, action.replace(/_/g, " "));
        return { ok: true, summary: `Done (${action}).\n${said(result)}`, preview: stepDone(action) };
      }

      case "video_history": {
        const action = String(args.action ?? "log");
        if (action === "log") {
          const since = Number(args.since_revision);
          return { ok: true, summary: await videoLogText(ctx.session, Number.isFinite(since) && since > 0 ? since : 0), preview: "history log" };
        }
        if (action === "revert") {
          const n = Number(args.n);
          if (!Number.isInteger(n)) return { ok: false, summary: "revert needs n, a command number from the log." };
          const problem = await revertVideoCommand(ctx.session, n, "agent");
          return problem
            ? { ok: false, summary: problem }
            : { ok: true, summary: `The timeline is back to just before command ${n}. That is a new change on top, so it can be taken back (video_history revert of that revert, or redo); video_history log shows it as a revert.`, preview: `revert ${n}` };
        }
        return { ok: false, summary: "action is log or revert." };
      }

      case "video_ui": {
        const action = need(args, "action");
        if (!(UI_ACTIONS as readonly string[]).includes(action)) return { ok: false, summary: `action is one of: ${UI_ACTIONS.join(", ")}.` };
        const payload: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(args)) if (k !== "action" && v !== undefined && v !== null) payload[k] = v;
        const result = await loggedCommand(ctx.session, `ui_${action}`, payload, 60_000, `used the editor's controls (${action})`);
        return { ok: true, summary: action === "read" || action === "click" ? controls(result) : `Done (${action}).${result && typeof result === "object" && Object.keys(result).length ? `\n${said(result)}` : ""}`, preview: `${action}${args.label ? ` ${String(args.label).slice(0, 30)}` : args.ref !== undefined ? ` [${args.ref}]` : ""}` };
      }

      case "video_catalog": {
        const topic = need(args, "topic");
        const result = await command(ctx.session, "catalog", { topic, query: typeof args.query === "string" ? args.query : typeof args.elementId === "string" ? args.elementId : "" });
        return { ok: true, summary: said(result), preview: `catalog ${topic}` };
      }

      case "video_frame": {
        const got = (await command(ctx.session, "frame", { ...(args.time !== undefined ? { time: Number(args.time) } : {}), width: Number(args.width) || 640 }, 90_000)) as { png: string; width: number; height: number; time: number };
        const data = Buffer.from(got.png, "base64");
        if (data.byteLength === 0) return { ok: false, summary: "The editor could not draw that frame." };
        if (ctx.putBlob && ctx.showImage) ctx.showImage(ctx.putBlob(data, "image/png"), `Frame at ${fmt(got.time)}`, `Frame at ${fmt(got.time)}`, { w: got.width, h: got.height });
        return { ok: true, summary: `The frame at ${fmt(got.time)} (${got.width}x${got.height}) is in this result and shown in the conversation.`, preview: `frame at ${fmt(got.time)}`, images: [{ mime: "image/png", data: got.png }] };
      }

      case "video_export": {
        const format = args.format === "webm" ? "webm" : "mp4";
        const quality = ["low", "medium", "high", "very_high"].includes(String(args.quality)) ? String(args.quality) : "medium";
        const out = (await command(ctx.session, "export", { format, quality, audio: args.audio !== false, ...(typeof args.maxHeight === "number" ? { maxHeight: args.maxHeight } : {}) }, 30 * 60_000)) as { file: string; artifact: string; bytes: number };
        const art = getArtifact(out.artifact);
        if (art) ctx.showFile?.({ id: art.id, name: art.name, mime: art.mime, size: art.size });
        return { ok: true, summary: `Exported ${art?.name ?? out.file} (${Math.round(out.bytes / 1024 / 1024 * 10) / 10} MB). The file is in Artifacts in this chat's project folder, and shown in the thread to open or download.`, preview: `exported ${out.file}` };
      }

      default:
        return { ok: false, summary: `Unknown video tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, summary: String(errorMessage(err)) };
  }
}
