/**
 * What the server has been doing, kept where the Logs page can read it.
 *
 * A ring buffer of structured lines -- time, level, component, message --
 * fed from three places: anything printed to the console (so nothing that
 * used to go only to `docker logs` is lost), API requests that failed, and
 * the agent's own activity (turns, tool calls, errors), which
 * server.ts reports as it emits the events the thread is built from.
 *
 * The newest lines are held here; all of them go to disk as well, one file for
 * each version of Autora (logstore.ts), from the moment the server says where
 * and what to blank (`keepLogs`).
 */
import { strToU8, Zip, ZipDeflate } from "fflate";
import type { Writable } from "node:stream";
import { byVersion, LogStore, type LogLine, type LogVersion } from "./logstore";
import { scrubSecrets } from "./scrub";

export type LogLevel = LogLine["level"];
/** A line with the version of Autora that wrote it. */
type Line = LogLine & { v: string };

const MAX_LINES = 5000;
const lines: Line[] = [];
let nextId = 1;
/** The first line of this run: what was loaded from disk comes before it. */
let firstId = 1;
let version = "";
let store: LogStore | null = null;

/* What blanks secrets out of a line, handed in by the server so this module
   depends on nothing: the Logs page shows what an MCP server printed to
   stderr and what a vendor's error said, and either can carry a key. */
let redactor: ((text: string) => string) | null = null;
let redacting = false;

export function setLogRedactor(fn: ((text: string) => string) | null) {
  redactor = fn;
}

function clean(text: string): string {
  // The redactor may itself warn (an unreadable credentials file); that
  // warning comes back through here and must not recurse.
  if (!redactor || redacting) return scrubSecrets(text);
  redacting = true;
  try {
    return scrubSecrets(redactor(text));
  } catch {
    return scrubSecrets(text);
  } finally {
    redacting = false;
  }
}

/**
 * Starts keeping the log in `dir`, in this version's file. Called once the redactor is set: what was printed before that is
 * blanked now and written first. The page opens on what the last run left, so a fault before a restart can still be read.
 */
export function keepLogs(dir: string, running: string): void {
  if (store) store.close();
  else process.once("exit", () => store?.close());
  version = running;
  store = new LogStore(dir, running);
  const before = store.newest(MAX_LINES);
  const last = before.length ? Math.max(...before.map((l) => l.id)) : 0;
  const now = lines.splice(0).map((l) => ({ ...l, id: l.id + last, v: running, message: clean(l.message) }));
  now.forEach(({ v: _v, ...l }) => store!.add(l));
  lines.push(...before, ...now);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  nextId += last;
  firstId = last + 1;
}

/** A deleted chat's lines go, here and on disk. */
export function forgetLogs(session: string): void {
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].session === session || lines[i].message.includes(session)) lines.splice(i, 1);
  store?.forget(session);
}

export function log(level: LogLevel, component: string, message: string, session?: string) {
  const text = clean(String(message ?? ""));
  const line: LogLine = {
    id: nextId++,
    ts: Date.now(),
    level,
    component: component || "server",
    message: text.length > 2000 ? `${text.slice(0, 2000)}…` : text,
    ...(session ? { session } : {}),
  };
  lines.push({ ...line, v: version });
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  store?.add(line);
}

interface LogQuery {
  level?: LogLevel;
  component?: string;
  q?: string;
  after?: number;
  /** Only lines older than this one: "show earlier". */
  before?: number;
  /** Only what this version of Autora wrote. */
  version?: string;
  /** Only since the server last started. */
  run?: boolean;
  limit?: number;
}

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
/** How much of the disk is looked through for one page: a word that is nowhere is not worth a minute. */
const MOST_READ = 400_000;

/** Newest last. `level` is a floor: "warn" returns warnings and errors. */
export async function readLogs(query: LogQuery = {}) {
  const floor = query.level ? RANK[query.level] : 0;
  const needle = query.q?.trim().toLowerCase();
  // A limit that is not a number (`?limit=abc` reads as NaN) is the default, not a page of nothing.
  const limit = Math.min(Math.max(Number.isFinite(query.limit) ? Math.floor(query.limit!) : 500, 1), 2000);
  const fits = (l: Line) => RANK[l.level] >= floor && (!query.component || l.component === query.component) && (!query.version || l.v === query.version)
    && (query.before === undefined || l.id < query.before) && (!needle || `${l.component} ${l.message}`.toLowerCase().includes(needle));
  const out: Line[] = [];
  const oldest = lines[0]?.id ?? nextId;
  const since = Math.max(query.after ?? 0, query.run ? firstId - 1 : 0);
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    if (lines[i].id <= since) break;
    if (fits(lines[i])) out.push(lines[i]);
  }
  // What is not held here any more is on disk.
  const older = out.length < limit && !since && store !== null;
  let more = out.length >= limit;
  if (older) {
    let seen = 0;
    const versions = query.version ? [query.version] : store!.versions().map((v) => v.version);
    read: for await (const batch of store!.batches(versions, true)) {
      for (const l of batch) if (l.id < oldest && fits(l)) { if (out.length >= limit) { more = true; break read; } out.push({ ...l, message: clean(l.message) }); }
      if ((seen += batch.length) > MOST_READ) { more = true; break; }
    }
  }
  const components = [...new Set([...lines, ...out].map((l) => l.component))].sort();
  // The live tail asks every two seconds, and which versions there are does not change under it.
  return { lines: out.sort((a, b) => a.id - b.id), components, latest: nextId - 1, more, ...(query.after === undefined ? { versions: store?.versions() ?? [] } : {}) };
}

/** One line of an export: when, how bad, where, what, and which chat. */
function asText(l: Line, clock: Intl.DateTimeFormat): string {
  const at = Object.fromEntries(clock.formatToParts(l.ts).map((p) => [p.type, p.value]));
  const when = `${at.year}-${at.month}-${at.day} ${at.hour}:${at.minute}:${at.second}.${String(l.ts % 1000).padStart(3, "0")}`;
  return `${when} ${l.level.toUpperCase().padEnd(5)} ${l.component}: ${clean(l.message).replace(/\n/g, "\n    ")}${l.session ? `  (${l.session})` : ""}\n`;
}

function clockIn(zone?: string): { clock: Intl.DateTimeFormat; zone: string } {
  const as = (timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  try {
    return { clock: as(zone || "UTC"), zone: zone || "UTC" };
  } catch {
    return { clock: as("UTC"), zone: "UTC" };
  }
}

/** The saved versions of those asked for (all of them when none is), and what the file they export to is called. */
export function exportOf(asked: string[]): { versions: LogVersion[]; name: string } | null {
  const versions = (store?.versions() ?? []).filter((v) => !asked.length || asked.includes(v.version)).sort((a, b) => byVersion(a.version, b.version));
  if (!versions.length) return null;
  const [first, last] = [versions[0].version, versions[versions.length - 1].version];
  return { versions, name: versions.length === 1 ? `autora-log-${first}.txt` : `autora-logs-${first}-to-${last}.zip` };
}

/** Writes an export out a little at a time: one version as plain text, several as one zip with a file for each. */
export async function writeExport(versions: LogVersion[], out: Writable, zone?: string): Promise<void> {
  const { clock, zone: named } = clockIn(zone);
  const send = async (data: Uint8Array | string) => {
    if (out.destroyed) throw new Error("the download was stopped");
    if (!out.write(data)) await new Promise<void>((go) => { out.once("drain", go); out.once("close", go); });
  };
  async function* text(v: LogVersion) {
    yield `Autora ${v.version}: its log, oldest line first. Times are ${named}. Passwords, keys and tokens are blanked; read it through before you pass it on.\n\n`;
    for await (const batch of store!.batches([v.version])) yield batch.map((l) => asText(l, clock)).join("");
  }
  if (versions.length === 1) {
    for await (const part of text(versions[0])) await send(part);
    return;
  }
  const ready: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, data) => { if (err) failed = err; else ready.push(data); });
  for (const v of versions) {
    const file = new ZipDeflate(`autora-log-${v.version}.txt`, { level: 6 });
    zip.add(file);
    for await (const part of text(v)) {
      file.push(strToU8(part));
      if (failed) throw failed;
      for (const data of ready.splice(0)) await send(data);
    }
    file.push(new Uint8Array(0), true);
  }
  zip.end();
  if (failed) throw failed;
  for (const data of ready.splice(0)) await send(data);
}

let patched = false;

/**
 * Mirror the console into the buffer. "[browser] ready" becomes component
 * "browser", message "ready"; anything else is component "server".
 */
export function captureConsole() {
  if (patched) return;
  patched = true;
  const wrap = (method: "log" | "info" | "warn" | "error", level: LogLevel) => {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      original(...args);
      try {
        const text = args
          .map((a) => (typeof a === "string" ? a : a instanceof Error ? a.stack ?? a.message : safeJson(a)))
          .join(" ");
        const tagged = /^\[([\w .:-]+)\]\s*([\s\S]*)$/.exec(text);
        log(level, tagged ? tagged[1] : "server", tagged ? tagged[2] : text);
      } catch {
        /* logging must never throw */
      }
    };
  };
  wrap("log", "info");
  wrap("info", "info");
  wrap("warn", "warn");
  wrap("error", "error");
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
