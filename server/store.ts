/**
 * Sessions, memories and scheduled jobs, on disk.
 *
 * These used to be module-level arrays in server.ts, which meant every
 * restart -- and on Umbrel every update is a restart -- quietly emptied the
 * thread list, forgot everything the agent had written down, and put the demo
 * memories back. They now live beside the settings file, in the directory the
 * container keeps across an update.
 *
 * A session is a folder: `meta.json` for what can change (title, pin) and
 * `events.jsonl` for the log, which only ever grows, so an event costs one
 * appended line rather than a rewrite of the whole thread. Lines are queued
 * and written in batches, because a streamed reply is dozens of events a
 * second. Memories and jobs are small and are rewritten whole, a moment after
 * the last change.
 *
 * Pictures are not kept: they live in ./blobs, in memory, and a thread read
 * back after a restart shows where they were rather than what they showed.
 */

import fs from "node:fs";
import path from "node:path";
import { stateDir } from "./state";
import { errorField, errorMessage } from "../src/lib/errors";

const SESSIONS = () => path.join(stateDir(), "sessions");

/** Anything that becomes a path must not be able to leave the directory. */
function safeId(id: string): string | null {
  return /^[A-Za-z0-9_-]{1,120}$/.test(id) ? id : null;
}

/* A chat that is never written down: see server/ephemeral.ts for the rule.
   Re-exported, because this is where the rest of the app has always asked. */
import { ephemeralId, isEphemeral } from "./ephemeral";
import { fileTrouble, keepDamaged, readJsonFile, writeAtomic } from "./fsx";
export { ephemeralId, isEphemeral };

function warn(what: string, err: any) {
  console.warn(`[store] ${what}: ${errorMessage(err)}`);
}

// --------------------------------------------------------------- documents --

const pendingDocs = new Map<string, () => unknown>();
let docTimer: NodeJS.Timeout | null = null;

/** Read `<name>.json` from the state directory; null when absent or unreadable. An unreadable one is set aside (./fsx). */
export function readDoc<T>(name: string): T | null {
  return (readJsonFile(path.join(stateDir(), `${name}.json`)) as T | undefined) ?? null;
}

/* A write that failed is kept and tried again: until 0.9.559 the queue was emptied either way, so a full disk dropped
   what was said in a chat with a line in the log and nothing else. The person is told once, until a write works again. */
const RETRY_MS = 5_000;
let unsaved = false;
const unsavedMetas = new Map<string, StoredMeta>();

function writeFailed(what: string, err: unknown) {
  if (unsaved) return;
  unsaved = true;
  fileTrouble({ file: stateDir(), kind: "not saved",
    said: `${errorField(err, "code") === "ENOSPC" ? "The disk is full: new messages and changes" : "New messages and changes"} could not be saved (${what}: ${errorMessage(err)}). They are kept in memory and tried again every few seconds; do not restart Autora before there is room.` });
}

/** Write `<name>.json` shortly, from whatever `get` returns then. */
export function saveDoc(name: string, get: () => unknown) {
  pendingDocs.set(name, get);
  if (docTimer) return;
  docTimer = setTimeout(flushDocs, 500);
  docTimer.unref?.();
}

/** Take `<name>.json` away, with any change to it still waiting to be written: that would bring it back. */
export function dropDoc(name: string) {
  pendingDocs.delete(name);
  fs.rmSync(path.join(stateDir(), `${name}.json`), { force: true });
}

function flushDocs() {
  if (docTimer) clearTimeout(docTimer);
  docTimer = null;
  let failed = false;
  for (const meta of [...unsavedMetas.values()]) saveMeta(meta);
  for (const [name, get] of [...pendingDocs]) {
    let text: string;
    try {
      text = JSON.stringify(get(), null, 2);
    } catch (err) {
      // Not the disk's doing, and the next try would end the same.
      warn(`could not save ${name}.json`, err);
      pendingDocs.delete(name);
      continue;
    }
    try {
      writeAtomic(path.join(stateDir(), `${name}.json`), text);
      pendingDocs.delete(name);
    } catch (err) {
      failed = true;
      writeFailed(`${name}.json`, err);
    }
  }
  if (!failed) { if (pendingLines.size === 0) unsaved = false; return; }
  docTimer ??= setTimeout(flushDocs, RETRY_MS).unref();
}

// ---------------------------------------------------------------- sessions --

interface StoredMeta {
  id: string;
  title: string;
  createdAt: number;
  pinned?: boolean;
  /** Where the log had got to, and what is in it. Written whenever the log is
      flushed, so a session can be listed, sorted and counted without reading
      a single line of it -- which is the difference between a restart that
      parses every thread ever recorded and one that reads a few hundred
      bytes per session. Missing on sessions written before this existed; the
      counters are then filled in once, from the log, and stored. */
  counts?: SessionCounts;
  /** How much this chat may do on its own (see server/modes.ts). Absent on
      sessions written before there was a mode, which read as auto. */
  mode?: "build" | "plan" | "agent" | "ask" | "auto";
  /** What may run without a yes (see server/modes.ts), and -- when it is
      ask -- the person's own words for when to ask. */
  permissions?: "yolo" | "ask";
  askWhen?: string;
  learn?: boolean;
  /** "off" is the thinking pill's Fast (server/router.ts EffortSetting). */
  effort?: "low" | "medium" | "high" | "off";
  /** The chat's own model, from /model. */
  model?: { provider: string; model: string };
}

/** What a session's log holds, without holding the log. */
export interface SessionCounts {
  /** The highest seq in it. */
  seq: number;
  /** Milliseconds since the epoch, of the last event. */
  lastTs: number;
  events: number;
  turns: number;
  tools: number;
  errors: number;
  /** The size of events.jsonl these describe. A log of another size (the process stopped after writing the log and
      before writing these) is counted again rather than trusted: `seq` numbers the next event. Absent in a meta.json
      written before 0.9.509, which wrote the tallies with every batch, so they were always in step. */
  bytes?: number;
}

interface StoredSession<E> extends StoredMeta {
  events: E[];
}

const pendingLines = new Map<string, string[]>();
let lineTimer: NodeJS.Timeout | null = null;

/* Sessions whose tallies have moved since meta.json last had them. They are written every COUNTS_MS and on the way out
   (flushStore), not with every 250 ms batch of the log: each write reads, parses and rewrites the file on the event loop,
   and a busy turn is four batches a second. The size kept with them catches a summary that fell behind (countsFor). */
const COUNTS_MS = 5_000;
const dirtyCounts = new Set<string>();
let countsTimer: NodeJS.Timeout | null = null;

/** Session folders made, or found, since this process started: one mkdir per session, not one per batch. */
const madeDirs = new Set<string>();

/* One counts object per session, handed out by countsFor and shared with
   whoever asked: the loader keeps the tallies on the session it builds, and
   every appended event moves the same object, so what is written here is
   always what the app is showing. */
const countsCache = new Map<string, SessionCounts>();

/** Logs whose end has been checked since this process started. */
const tailChecked = new Set<string>();

/** "\n" when the log's last line was cut short (the process died mid-write),
    so the next event starts a line of its own instead of being glued onto the
    torn one and lost with it. Looked at once per log per run. */
function tornTail(file: string, id: string): string {
  if (tailChecked.has(id)) return "";
  tailChecked.add(id);
  try {
    const fd = fs.openSync(file, "r");
    try {
      const size = fs.fstatSync(fd).size;
      if (size === 0) return "";
      const last = Buffer.alloc(1);
      fs.readSync(fd, last, 0, 1, size - 1);
      return last[0] === 0x0a ? "" : "\n";
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
}

function flushLines() {
  if (lineTimer) clearTimeout(lineTimer);
  lineTimer = null;
  let failed = false;
  for (const [id, lines] of [...pendingLines]) {
    try {
      const dir = path.join(SESSIONS(), id);
      if (!madeDirs.has(id)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        madeDirs.add(id);
      }
      const file = path.join(dir, "events.jsonl");
      const data = tornTail(file, id) + lines.join("");
      appendWhole(file, data);
      pendingLines.delete(id);
      const counts = countsCache.get(id);
      if (counts) counts.bytes = (counts.bytes ?? 0) + Buffer.byteLength(data);
      markCounts(id);
    } catch (err) {
      failed = true;
      // The folder may be what is missing, and the log's end is looked at again.
      madeDirs.delete(id);
      tailChecked.delete(id);
      writeFailed("a chat's log", err);
    }
  }
  if (!failed) { if (pendingDocs.size === 0) unsaved = false; return; }
  lineTimer = setTimeout(flushLines, RETRY_MS);
  lineTimer.unref?.();
}

/** Append all of it or none: a full disk takes the part that fits, and the next try would write that part twice. */
function appendWhole(file: string, data: string) {
  const fd = fs.openSync(file, "a", 0o600);
  try {
    const size = fs.fstatSync(fd).size;
    try {
      fs.writeFileSync(fd, data);
    } catch (err) {
      fs.ftruncateSync(fd, size);
      throw err;
    }
  } finally {
    fs.closeSync(fd);
  }
}

function markCounts(id: string) {
  dirtyCounts.add(id);
  if (countsTimer) return;
  countsTimer = setTimeout(flushCounts, COUNTS_MS);
  countsTimer.unref?.();
}

function flushCounts() {
  if (countsTimer) clearTimeout(countsTimer);
  countsTimer = null;
  for (const id of dirtyCounts) persistCounts(id);
  dirtyCounts.clear();
}

/** Write the tallies into meta.json, beside the fields that were already
    there: every few seconds while the log grows, and on the way out. The log's
    size goes with them, so a summary that fell behind is noticed (countsFor). */
function persistCounts(id: string) {
  // Nothing of an incognito chat is filed, its tallies included.
  if (isEphemeral(id)) return;
  const counts = countsCache.get(id);
  if (!counts) return;
  try {
    const file = path.join(SESSIONS(), id, "meta.json");
    const meta = JSON.parse(fs.readFileSync(file, "utf8")) as StoredMeta;
    writeAtomic(file, JSON.stringify({ ...meta, id, counts }, null, 2));
  } catch (err) {
    // A session being made asks for its tallies a moment before its
    // meta.json is first written; saveMeta carries them in when it is. That
    // is not worth a warning in the log for every new conversation.
    if (errorField(err, "code") === "ENOENT") return;
    warn(`could not write the counts for ${id}`, err);
  }
}

/**
 * What a session's log holds: from memory, else from meta.json, else by
 * reading the log once and storing the answer. Every caller gets the same
 * object, so a session whose tallies have been handed out keeps them current
 * as events are appended rather than asking again.
 */
export function countsFor(id: string): SessionCounts {
  const held = countsCache.get(id);
  if (held) return held;
  /* A session that is never written down is not counted from a log it has
     not got; it starts empty and stays in memory with the session. */
  if (isEphemeral(id)) {
    const fresh: SessionCounts = { seq: 0, lastTs: 0, events: 0, turns: 0, tools: 0, errors: 0 };
    countsCache.set(id, fresh);
    return fresh;
  }
  let counts: SessionCounts | undefined;
  try {
    counts = (JSON.parse(
      fs.readFileSync(path.join(SESSIONS(), id, "meta.json"), "utf8"),
    ) as StoredMeta).counts;
  } catch {
    counts = undefined;
  }
  const size = logSize(id);
  /* Tallies for a log of another size fell behind it (the process stopped between writing the two): counted again, since
     `seq` numbers the next event and a stale one would give two events the same number. */
  if (!counts || (counts.bytes !== undefined && counts.bytes !== size)) {
    counts = countsOf(loadSessionEvents<{ seq?: number; ts?: number; kind?: string }>(id));
    const written = { ...counts, bytes: size };
    countsCache.set(id, written);
    markCounts(id);
    return written;
  }
  /* Field by field, so a meta.json written by an older build -- which has
     some of these and not others -- comes up whole. */
  const merged: SessionCounts = {
    seq: Number(counts.seq) || 0,
    lastTs: Number(counts.lastTs) || 0,
    events: Number(counts.events) || 0,
    turns: Number(counts.turns) || 0,
    tools: Number(counts.tools) || 0,
    errors: Number(counts.errors) || 0,
    bytes: size,
  };
  countsCache.set(id, merged);
  return merged;
}

/** The size of a session's log on disk; 0 when it has none yet. */
function logSize(id: string): number {
  try {
    return fs.statSync(path.join(SESSIONS(), id, "events.jsonl")).size;
  } catch {
    return 0;
  }
}

/** One event, folded into its session's tallies. */
function countEvent(id: string, event: { seq?: number; ts?: number; kind?: string }) {
  const counts = countsFor(id);
  const seq = Number(event?.seq) || 0;
  if (seq > counts.seq) counts.seq = seq;
  const ts = Number(event?.ts) || 0;
  if (ts > counts.lastTs) counts.lastTs = ts;
  counts.events += 1;
  if (event?.kind === "turn.user") counts.turns += 1;
  else if (event?.kind === "tool.call") counts.tools += 1;
  else if (event?.kind === "tool.error" || event?.kind === "system.error") counts.errors += 1;
}

/** Forget a session's tallies, when the session goes. */
export function forgetCounts(id: string) {
  countsCache.delete(id);
  dirtyCounts.delete(id);
}

/**
 * Add one event to a session's log on disk, and move the tallies that go with
 * it. The event is counted here rather than by the caller so that the summary
 * in meta.json cannot drift from the log it summarises, whoever appends.
 */
export function appendEvent(id: string, event: unknown) {
  if (!safeId(id) || isEphemeral(id)) return;
  const lines = pendingLines.get(id) ?? [];
  lines.push(`${JSON.stringify(event)}\n`);
  pendingLines.set(id, lines);
  countEvent(id, event as { seq?: number; ts?: number; kind?: string });
  if (lineTimer) return;
  lineTimer = setTimeout(flushLines, 250);
  lineTimer.unref?.();
}

/** Save what can change about a session. The tallies are merged in rather
    than expected from the caller: a rename must not lose the summary of a
    log, which would put the next start back to reading the whole thing. */
export function saveMeta(meta: StoredMeta) {
  if (!safeId(meta.id) || isEphemeral(meta.id)) return;
  const counts = meta.counts ?? countsCache.get(meta.id);
  if (counts) countsCache.set(meta.id, counts);
  // The tallies go with it, so they are not waiting to be written any more.
  dirtyCounts.delete(meta.id);
  try {
    writeAtomic(
      path.join(SESSIONS(), meta.id, "meta.json"),
      JSON.stringify(counts ? { ...meta, counts } : meta, null, 2),
    );
    unsavedMetas.delete(meta.id);
  } catch (err) {
    unsavedMetas.set(meta.id, meta);
    writeFailed("a chat's title and settings", err);
    docTimer ??= setTimeout(flushDocs, RETRY_MS).unref();
  }
}

/** Save a whole session at once: for one built in memory before it was stored. */
export function saveSession<E>(session: StoredSession<E>) {
  if (!safeId(session.id) || isEphemeral(session.id)) return;
  pendingLines.delete(session.id);
  const log = session.events.map((e) => `${JSON.stringify(e)}\n`).join("");
  // The log is written whole below: the tallies describe that, whatever size an earlier one had.
  const counts = session.counts ?? countsCache.get(session.id);
  if (counts) {
    counts.bytes = Buffer.byteLength(log);
    countsCache.set(session.id, counts);
  }
  saveMeta({
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    pinned: session.pinned,
    ...(counts ? { counts } : {}),
  });
  try {
    writeAtomic(path.join(SESSIONS(), session.id, "events.jsonl"), log);
  } catch (err) {
    warn(`could not save session ${session.id}`, err);
  }
}

export function deleteSession(id: string) {
  if (!safeId(id)) return;
  pendingLines.delete(id);
  unsavedMetas.delete(id);
  countsCache.delete(id);
  dirtyCounts.delete(id);
  madeDirs.delete(id);
  try {
    fs.rmSync(path.join(SESSIONS(), id), { recursive: true, force: true });
  } catch (err) {
    warn(`could not delete session ${id}`, err);
  }
}

/**
 * Every stored session, without its events.
 *
 * Reading `events.jsonl` is where the old boot went: parsing tens of
 * thousands of lines to build threads nobody had asked to see yet, on every
 * start -- and on Umbrel every update is a start. The listing only needs what
 * meta.json holds; the log itself is read when a session is opened.
 */
export function loadSessionIndex(): StoredMeta[] {
  let ids: string[];
  try {
    ids = fs.readdirSync(SESSIONS());
  } catch {
    return [];
  }
  const out: StoredMeta[] = [];
  for (const id of ids) {
    if (!safeId(id)) continue;
    try {
      const meta = JSON.parse(
        fs.readFileSync(path.join(SESSIONS(), id, "meta.json"), "utf8"),
      ) as StoredMeta;
      if (!meta || typeof meta !== "object") continue;
      out.push({ ...meta, id });
    } catch (err) {
      const found = recovered(id, err);
      if (found) out.push(found);
    }
  }
  return out;
}

/** A chat whose meta.json is damaged or gone still has what was said in it: listed from its log, under its first words. */
function recovered(id: string, err: unknown): StoredMeta | null {
  const file = path.join(SESSIONS(), id, "meta.json");
  if (errorField(err, "code") !== "ENOENT") keepDamaged(file, err);
  const events = loadSessionEvents<{ kind?: string; ts?: number; payload?: { title?: string; text?: string } }>(id);
  if (events.length === 0) return null;
  const of = (kind: string) => events.find((e) => e?.kind === kind);
  const title = of("session.started")?.payload?.title || of("turn.user")?.payload?.text?.slice(0, 60) || "Recovered chat";
  return { id, title: String(title), createdAt: Number(events[0]?.ts) || Date.now() };
}

/**
 * One session's events, in order. A torn last line -- the process died
 * mid-write -- is dropped rather than losing the thread over it.
 */
export function loadSessionEvents<E>(id: string): E[] {
  if (!safeId(id)) return [];
  let raw = "";
  try {
    raw = fs.readFileSync(path.join(SESSIONS(), id, "events.jsonl"), "utf8");
  } catch {
    return [];
  }
  const events: E[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as E);
    } catch {
      // Skip it; the rest of the thread is still worth having.
    }
  }
  return events;
}

/**
 * What a session's log holds, for a session whose meta.json does not say.
 *
 * Read once per session, ever: the answer is stored in meta.json so the next
 * start does not have to look.
 */
export function countSession<E extends { seq?: number; ts?: number; kind?: string }>(
  id: string,
): SessionCounts {
  return countsOf(loadSessionEvents<E>(id));
}

/** The same count, for events already in hand. */
export function countsOf<E extends { seq?: number; ts?: number; kind?: string }>(
  events: E[],
): SessionCounts {
  const counts: SessionCounts = { seq: 0, lastTs: 0, events: events.length, turns: 0, tools: 0, errors: 0 };
  for (const e of events) {
    const seq = Number(e?.seq) || 0;
    if (seq > counts.seq) counts.seq = seq;
    const ts = Number(e?.ts) || 0;
    if (ts > counts.lastTs) counts.lastTs = ts;
    if (e?.kind === "turn.user") counts.turns += 1;
    else if (e?.kind === "tool.call") counts.tools += 1;
    else if (e?.kind === "tool.error" || e?.kind === "system.error") counts.errors += 1;
  }
  return counts;
}

/** Every session folder, what it weighs and when it was last touched, for the
    retention sweep. Sizes are of the whole folder, log included. */
export function sessionFolders(): { id: string; bytes: number; modified: number; pinned: boolean }[] {
  let ids: string[];
  try {
    ids = fs.readdirSync(SESSIONS());
  } catch {
    return [];
  }
  const out: { id: string; bytes: number; modified: number; pinned: boolean }[] = [];
  for (const id of ids) {
    if (!safeId(id)) continue;
    const dir = path.join(SESSIONS(), id);
    let bytes = 0;
    let modified = 0;
    try {
      const walk = (where: string) => {
        for (const entry of fs.readdirSync(where, { withFileTypes: true })) {
          const full = path.join(where, entry.name);
          if (entry.isDirectory()) walk(full);
          else {
            const stat = fs.statSync(full);
            bytes += stat.size;
            if (stat.mtimeMs > modified) modified = stat.mtimeMs;
          }
        }
      };
      walk(dir);
    } catch {
      continue;
    }
    let pinned = false;
    try {
      pinned = Boolean(JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")).pinned);
    } catch {
      // A folder with no readable meta.json is still a folder to account for.
    }
    out.push({ id, bytes, modified, pinned });
  }
  return out;
}

/* ---- the vault, on disk --------------------------------------------------

   A too-long tool output is kept whole in a vault and referred to by id, so
   the model can read it back with vault_read. That vault lived in memory and
   went down with the process, while the turn note that mentions the id is in
   the log and comes back after a restart -- so the reference outlived the
   thing it referred to and vault_read answered "no such artifact". The text
   is written beside the session now, and read back from there.
*/

const VAULT_DIR = "vault";

/** Ids are only ever ours: hex, fixed length, nothing a request can turn into
    a path. */
function safeArtifactId(id: string): string | null {
  return /^art_[0-9a-f]{1,32}$/.test(id) ? id : null;
}

export function saveVaultText(sessionId: string, id: string, text: string) {
  const safe = safeId(sessionId) && !isEphemeral(sessionId) && safeArtifactId(id);
  if (!safe) return;
  try {
    const dir = path.join(SESSIONS(), sessionId, VAULT_DIR);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeAtomic(path.join(dir, id), text);
  } catch (err) {
    warn(`could not store vault artifact ${id}`, err);
  }
}

export function readVaultText(sessionId: string, id: string): string | null {
  if (!safeId(sessionId) || !safeArtifactId(id)) return null;
  try {
    return fs.readFileSync(path.join(SESSIONS(), sessionId, VAULT_DIR, id), "utf8");
  } catch {
    return null;
  }
}

/** Write everything still queued. Called on the way out. */
export function flushStore() {
  flushLines();
  flushCounts();
  flushDocs();
}
