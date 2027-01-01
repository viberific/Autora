/**
 * The log on disk: one file for each Autora version, so a fault can be placed with the version it was seen in, and a log is
 * still there after a restart or an update.
 *
 * Each file is lines of JSON, added to about once a second. A version's file is held to 20 MB (its own oldest lines go
 * first) and all of them together to 100 MB (the oldest version goes first). Nothing here may ever throw at its caller: a
 * full disk costs the saved log, not the app.
 *
 * What is written has had its secrets blanked (logs.ts). An incognito chat is never written, and a deleted chat's lines are
 * taken out again.
 */
import fs from "node:fs";
import path from "node:path";
import { isEphemeral } from "./ephemeral";
import { writeAtomic } from "./fsx";

export interface LogLine {
  id: number;
  ts: number;
  level: "debug" | "info" | "warn" | "error";
  component: string;
  message: string;
  session?: string;
}

export interface LogVersion {
  version: string;
  /** When its first and last kept lines were written, ms. */
  from: number;
  to: number;
  bytes: number;
  /** The version running now. */
  current: boolean;
}

const EACH = 20 * 1024 * 1024;
const TOTAL = 100 * 1024 * 1024;
const WAIT_MS = 1000;
/** How many lines are read before the server gets a turn at something else. */
const CHUNK = 2000;

const parts = (v: string) => v.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
/** Older versions first. */
export function byVersion(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return a < b ? -1 : a > b ? 1 : 0;
}

const turn = () => new Promise<void>((go) => setImmediate(go));
const read = (text: string): LogLine | null => {
  try {
    const l = JSON.parse(text) as LogLine;
    return typeof l?.id === "number" && typeof l.message === "string" ? l : null;
  } catch {
    return null; // The line that was being written when the power went.
  }
};

export class LogStore {
  private waiting: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private size = 0;
  /** Deleted chats: nothing more is written of them, and `clearing` ones still have lines on disk. */
  private gone = new Set<string>();
  private pending = new Set<string>();
  private clearing: NodeJS.Timeout | undefined;
  private told = false;

  constructor(private dir: string, readonly version: string, private limits: { each?: number; total?: number } = {}) {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      this.size = fs.statSync(this.file(version), { throwIfNoEntry: false })?.size ?? 0;
      // A half-written last line would swallow the first new one.
      if (this.size && !this.tail(version, 1).endsWith("\n")) this.waiting.push("\n");
      this.makeRoom();
    } catch (err) {
      this.failed(err);
    }
  }

  private file(version: string) { return path.join(this.dir, `${version.replace(/[^\w.-]/g, "_")}.jsonl`); }

  /** Said once, and never through the log: a log that cannot be written would only write about itself. */
  private failed(err: unknown) {
    if (!this.told) process.stderr.write(`The log is not being saved: ${err instanceof Error ? err.message : String(err)}\n`);
    this.told = true;
  }

  add(line: LogLine) {
    if ((line.session && isEphemeral(line.session)) || line.message.includes("session-incognito-") || (line.session && this.gone.has(line.session))) return;
    this.waiting.push(`${JSON.stringify(line)}\n`);
    // An error is written at once: it may be the last thing said before the process ends.
    if (line.level === "error") this.flush();
    else if (!this.timer) { this.timer = setTimeout(() => this.flush(), WAIT_MS); this.timer.unref?.(); }
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.waiting.length) return;
    const text = this.waiting.join("");
    this.waiting = [];
    try {
      fs.appendFileSync(this.file(this.version), text, { mode: 0o600 });
      this.size += Buffer.byteLength(text);
      if (this.size > (this.limits.each ?? EACH)) { this.shorten(); this.makeRoom(); }
    } catch (err) {
      this.failed(err);
    }
  }

  /** This version's file is over its size: its oldest quarter goes. */
  private shorten() {
    const file = this.file(this.version);
    const all = fs.readFileSync(file);
    const from = all.indexOf(10, Math.max(0, all.length - Math.floor((this.limits.each ?? EACH) * 0.75)));
    writeAtomic(file, all.subarray(from + 1));
    this.size = all.length - from - 1;
  }

  private names(): string[] {
    try {
      return fs.readdirSync(this.dir).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)).sort(byVersion);
    } catch {
      return [];
    }
  }

  /** All of them over their size together: the oldest version goes, and the one running never does. */
  private makeRoom() {
    const files = this.names().map((v) => ({ v, bytes: fs.statSync(this.file(v), { throwIfNoEntry: false })?.size ?? 0 }));
    let sum = files.reduce((s, f) => s + f.bytes, 0);
    for (const f of files) {
      if (sum <= (this.limits.total ?? TOTAL)) return;
      if (f.v === this.version) continue;
      fs.rmSync(this.file(f.v), { force: true });
      sum -= f.bytes;
    }
  }

  private tail(version: string, bytes: number): string {
    const fd = fs.openSync(this.file(version), "r");
    try {
      const size = fs.fstatSync(fd).size;
      const buf = Buffer.alloc(Math.min(bytes, size));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      return buf.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  }

  private end(version: string, which: "first" | "last"): LogLine | null {
    try {
      if (which === "last") return this.tail(version, 16_384).trimEnd().split("\n").reverse().map(read).find(Boolean) ?? null;
      const fd = fs.openSync(this.file(version), "r");
      try {
        const buf = Buffer.alloc(16_384);
        return read(buf.toString("utf8", 0, fs.readSync(fd, buf, 0, buf.length, 0)).split("\n")[0]);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return null;
    }
  }

  /** The versions there is a log of, the newest first. */
  versions(): LogVersion[] {
    this.flush();
    return this.names().reverse().flatMap((version) => {
      const [first, last] = [this.end(version, "first"), this.end(version, "last")];
      const bytes = fs.statSync(this.file(version), { throwIfNoEntry: false })?.size ?? 0;
      return last ? [{ version, from: (first ?? last).ts, to: last.ts, bytes, current: version === this.version }] : [];
    });
  }

  has(version: string) { return this.names().includes(version); }

  /** The newest lines there are, oldest first, with the version each is from: what the page opens on after a restart. */
  newest(most: number): (LogLine & { v: string })[] {
    const out: (LogLine & { v: string })[] = [];
    for (const v of this.names().reverse()) {
      if (out.length >= most) break;
      try {
        const text = this.tail(v, 4 * 1024 * 1024).split("\n");
        const lines = text.flatMap((t) => { const l = t && read(t); return l ? [{ ...l, v }] : []; });
        out.unshift(...lines.slice(-(most - out.length)));
      } catch { /* One file that cannot be read does not hide the rest. */ }
    }
    return out.sort((a, b) => a.id - b.id);
  }

  /** Every line of some versions, in order or the newest first, a batch at a time. */
  async *batches(versions: string[], back = false): AsyncGenerator<(LogLine & { v: string })[]> {
    this.flush();
    for (const v of this.names().filter((n) => versions.includes(n)).sort((a, b) => (back ? byVersion(b, a) : byVersion(a, b)))) {
      let text: string[];
      try { text = (await fs.promises.readFile(this.file(v), "utf8")).split("\n"); } catch { continue; }
      if (back) text.reverse();
      for (let i = 0; i < text.length; i += CHUNK) {
        yield text.slice(i, i + CHUNK).flatMap((t) => { const l = t && read(t); return l ? [{ ...l, v }] : []; });
        await turn();
      }
    }
  }

  /** A chat that was deleted takes its lines with it, in every version's file. */
  forget(session: string) {
    this.gone.add(session);
    this.pending.add(session);
    clearTimeout(this.clearing);
    this.clearing = setTimeout(() => this.clear(), 200);
    this.clearing.unref?.();
  }

  private clear() {
    const ids = [...this.pending];
    this.pending.clear();
    this.flush();
    for (const v of this.names()) {
      try {
        const text = fs.readFileSync(this.file(v), "utf8");
        if (!ids.some((id) => text.includes(id))) continue;
        const kept = text.split("\n").filter((t) => !ids.some((id) => t.includes(id))).join("\n");
        writeAtomic(this.file(v), kept);
        if (v === this.version) this.size = Buffer.byteLength(kept);
      } catch (err) {
        this.failed(err);
      }
    }
  }

  /** What is waiting is written, and a deletion that was waiting is done: for a stop. */
  close() {
    clearTimeout(this.clearing);
    if (this.pending.size) this.clear();
    this.flush();
  }
}
