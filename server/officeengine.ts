/**
 * The engines behind Autora PowerPoint and Excel: GenOffice's main-process code, one process per open deck or workbook
 * (./officehost.ts), which the editor page talks to through /ipc and which saves to a file of its own. That file is watched, and what
 * is written there becomes the window's document (`saved`, ./officedesk.ts).
 *
 * A chat can be open on several pages (a phone and a computer), and each has a view of its own in the engine. Views of a deck share one
 * live deck there: what is done on one is in the other at once. A workbook is a copy in each: a view knows which revision it holds, so
 * one that is behind is brought up to date (`follow`), and is never let write its old copy over what another page saved.
 *
 * An engine left alone is stopped (IDLE_MS) while its pages stay open. A page that comes back says which revision it holds; its new view
 * has the document opened again before what it asked for is done (`wake`), so nothing it was typing is lost.
 */
import fs from "node:fs";
import path from "node:path";
import { errorMessage } from "../src/lib/errors";
import { writeAtomic } from "./fsx";
import { stale, type Signed } from "./frompage";
import type { OfficeKind } from "./officedesk";
import { hostBuilt, OfficeHost, wire } from "./officehost";
import { sleep } from "./timing";

/** What of a window's document an engine needs. */
interface EngineDesk {
  kind: OfficeKind;
  data: Buffer;
  problem: string | null;
  /** The document's revision, and whose it is: goes up with every change to its bytes. */
  body: Signed;
}

interface Hooks<K extends string> {
  /** Where the windows' files are kept. */
  dir: string;
  desk(key: K): EngineDesk | null;
  /** The person's editor wrote the file: `page` is the page it was done on. Says what is wrong with it, if anything. */
  saved(key: K, data: Buffer, page: string | null): string | null;
  changed(key: K): void;
  /** Something the engine tells one page's editor. */
  pushed(key: K, rev: number, channel: string, args: unknown, page: string): void;
  /** What the app is called, for a message. */
  thing: Record<OfficeKind, string>;
}

interface View {
  /** The engine's id for the page. */
  wc: number;
  /** The revision of the document it holds. */
  body: number;
  at: number;
  /** Its page has the document on the screen from an engine that has been stopped since: opened again here before its next call. */
  asleep: boolean;
  /** After that, the workbook session the page still names (once it has), and the one that took its place. */
  session?: { was?: string; now: string };
}

interface Engine {
  host: OfficeHost;
  kind: Exclude<OfficeKind, "docx">;
  /** The file the engine has open and saves to; the person's changes arrive by it. */
  file: string;
  /** The load of the window its views belong to: the window loading its document again starts them all over. */
  rev: number;
  /** One for each page, by the page's id ("" for one that does not say). */
  views: Map<string, View>;
  mtime: number;
  size: number;
  timer: NodeJS.Timeout;
  lastIpc: number;
  /** The page that wrote its document last (or is writing it): whose a changed file is. */
  writer: string | null;
  /** Views are made and brought up to date one at a time. */
  lock: Promise<unknown>;
}

/** An engine nobody has asked anything of for this long is stopped; it starts again with the next thing asked. */
const IDLE_MS = Number(process.env.AUTORA_OFFICE_IDLE_MS) || 15 * 60_000;
/** Pages whose views are kept; one more and the page heard from longest ago gives way (a reload is a new page, and the old one never says it went). */
const MAX_VIEWS = 4;
/** What an editor calls to write its document. */
const SAVES = new Set(["slides:save", "workbook:save"]);
/** The workbook session a call is about: its one argument, or a field of it. */
const sessionIn = (args: unknown[]) => {
  const [a] = args, id = typeof a === "string" ? a : (a as { sessionId?: unknown } | null | undefined)?.sessionId;
  return typeof id === "string" ? id : undefined;
};
let views = 0;

/** A page's save was not taken: what it holds is older than what another page, or Autora, has made since. It has been given that instead. */
export class Overtaken extends Error {}

export function createOfficeEngines<K extends string>(hooks: Hooks<K>) {
  const engines = new Map<K, Engine>();
  /** The width a deck's page asked its slides to be laid out for: the engine that takes over from a stopped one draws them the same. */
  const fits = new Map<K, number>();
  /** When a document's engine last fell over, and the pages of a deck that have not been given it again since. */
  const falls = new Map<K, { at: number; pages: Set<string> }>();
  const fitOf = (key: K) => fits.get(key) ?? 1200;
  const workFile = (key: K, kind: OfficeKind) => path.join(hooks.dir, `${key}.work.${kind}`);
  /** The folder an engine keeps its own things in. */
  const home = (key: K) => path.join(hooks.dir, `${key}.engine`);

  /** The document changed other than in its editor (the agent, an earlier version come back): the engine's file becomes it. */
  function fileChanged(key: K, desk: EngineDesk, data: Buffer = desk.data) {
    if (desk.kind === "docx") return;
    try {
      const file = workFile(key, desk.kind);
      writeAtomic(file, data);
      const engine = engines.get(key);
      if (engine) {
        const st = fs.statSync(file);
        engine.mtime = st.mtimeMs;
        engine.size = st.size;
      }
    } catch (err) {
      console.warn(`[officedesk] ${key}: could not write the document for the editor: ${errorMessage(err)}`);
    }
  }

  /**
   * One page's editor takes the file as it is now where it is, so the slide or sheet it was on stays. A deck is read again by the engine
   * and handed to the page as the page expects a changed deck (the editor keeps the slide it was on); a workbook is queued again and the
   * page nudged to open it.
   */
  async function reload(key: K, engine: Engine, page: string, view: View): Promise<boolean> {
    try {
      const body = hooks.desk(key)?.body.rev ?? view.body;
      if (engine.kind === "pptx") {
        const opened = await engine.host.invoke(view.wc, "slides:open-path", [engine.file, fitOf(key)]);
        if (!opened || !Array.isArray(opened.slides)) return false;
        hooks.pushed(key, engine.rev, "slides:deck-changed", wire.enc([{ slides: opened.slides, size: opened.size }]), page);
      } else if (!(await engine.host.invoke(0, "autora:requeue", [view.wc, engine.file]))) return false;
      view.body = body;
      return true;
    } catch {
      return false;
    }
  }

  /** Runs `fn` when what was asked of this engine before is done. */
  function inTurn<T>(engine: Engine, fn: () => Promise<T>): Promise<T> {
    const run = engine.lock.then(fn);
    engine.lock = run.catch(() => undefined);
    return run;
  }

  /** The file changed under the pages that have the editor open: each takes it. False when there is none, or one could not: the window then loads the document again. */
  async function reloadLive(key: K): Promise<boolean> {
    const engine = engines.get(key);
    if (!engine?.views.size) return false;
    return inTurn(engine, async () => {
      if (engine.kind === "pptx") await engine.host.invoke(0, "autora:forget", [[...engine.views.values()].map((v) => v.wc)]).catch(() => undefined);
      let all = engine.views.size > 0;
      for (const [page, view] of engine.views) all = (await reload(key, engine, page, view)) && all;
      return all;
    });
  }

  /** The person saved in the editor: the file changed under the engine. */
  function checkFile(key: K) {
    const engine = engines.get(key), desk = hooks.desk(key);
    if (!engine || !desk || desk.kind !== engine.kind) return;
    try {
      const st = fs.statSync(engine.file);
      if (st.mtimeMs === engine.mtime && st.size === engine.size) return;
      engine.mtime = st.mtimeMs;
      engine.size = st.size;
      const data = fs.readFileSync(engine.file);
      if (!data.equals(desk.data)) {
        const problem = hooks.saved(key, data, engine.writer || null);
        if (problem) {
          desk.problem = `That change was not kept: ${problem}`;
          hooks.changed(key);
        }
      }
      // What was written is what its page has; a deck's pages have it all, they share it.
      for (const [page, view] of engine.views) if (page === engine.writer || engine.kind === "pptx") view.body = desk.body.rev;
    } catch {
      // Mid-write, or gone: the next look sees it.
    }
  }

  async function ensure(key: K): Promise<Engine> {
    const desk = hooks.desk(key);
    if (!desk || desk.kind === "docx") throw new Error("There is no presentation or spreadsheet in the window.");
    const have = engines.get(key);
    if (have && have.kind === desk.kind) return have;
    if (have) stop(key);
    if (!hostBuilt(desk.kind === "pptx" ? "slides" : "sheets")) throw new Error(`${hooks.thing[desk.kind]}'s engine is not built on this server.`);
    const file = workFile(key, desk.kind);
    if (!fs.existsSync(file)) fileChanged(key, desk);
    fs.mkdirSync(home(key), { recursive: true, mode: 0o700 });
    const host = await OfficeHost.start(desk.kind === "pptx" ? "slides" : "sheets", null, { AUTORA_OFFICE_HOME: home(key) });
    // Someone else may have started one while this waited.
    const raced = engines.get(key);
    if (raced) { host.stop(); return raced; }
    const st = fs.statSync(file);
    const engine: Engine = {
      host, kind: desk.kind, file, rev: 0, views: new Map(), mtime: st.mtimeMs, size: st.size, lastIpc: Date.now(), writer: null, lock: Promise.resolve(),
      timer: setInterval(() => {
        checkFile(key);
        if (Date.now() - engine.lastIpc > IDLE_MS) stop(key);
      }, 800),
    };
    engine.timer.unref?.();
    engines.set(key, engine);
    host.onPush((wc, channel, args) => {
      for (const [page, view] of engine.views) if (view.wc === wc) hooks.pushed(key, engine.rev, channel, wire.enc(args), page);
    });
    void host.exited.then(() => {
      if (engines.get(key) !== engine) return;
      clearInterval(engine.timer);
      engines.delete(key);
      const now = hooks.desk(key), again = Date.now() - (falls.get(key)?.at ?? 0) < 60_000;
      falls.set(key, { at: Date.now(), pages: new Set(engine.views.keys()) });
      console.warn(`[officedesk] ${key}: the ${engine.kind} engine fell over`);
      // The next thing done in the window starts it again (viewFor), as after a long pause. Twice in a minute the person hears of it.
      if (now && again) {
        now.problem = `${hooks.thing[now.kind]} stopped twice just now. It starts again with your next change; if that does not hold, download the file to be safe.`;
        hooks.changed(key);
      }
    });
    return engine;
  }

  function stop(key: K) {
    const engine = engines.get(key);
    if (!engine) return;
    engines.delete(key);
    clearInterval(engine.timer);
    engine.host.stop();
  }

  async function drop(engine: Engine, page: string) {
    const view = engine.views.get(page);
    if (!view) return;
    engine.views.delete(page);
    if (engine.kind === "pptx") await engine.host.invoke(0, "autora:forget", [[view.wc]]).catch(() => undefined);
    engine.host.closed(view.wc);
  }

  /** The view of the page that is asking, made when it has none. `rev` says which load of the window the page is, `holds` the revision of
      the document it has on the screen (0 while it has none). */
  async function viewFor(key: K, rev: number, page: string, holds = 0): Promise<{ engine: Engine; view: View }> {
    const engine = await ensure(key);
    const view = await inTurn(engine, async () => {
      if (rev < engine.rev) throw new Error("That page is out of date: the window has loaded the document again.");
      if (rev > engine.rev) {
        for (const old of [...engine.views.keys()]) await drop(engine, old);
        engine.rev = rev;
      }
      let mine = engine.views.get(page);
      if (!mine) {
        if (engine.views.size >= MAX_VIEWS) {
          await drop(engine, [...engine.views].reduce((a, b) => (b[1].at < a[1].at ? b : a))[0]);
        }
        // A deck's session is made when the page opens its file; a workbook's editor window is made by the engine.
        const wc = engine.kind === "pptx" ? ++views : Number(await engine.host.invoke(0, "autora:view", [engine.file]));
        mine = { wc, body: holds || (hooks.desk(key)?.body.rev ?? 0), at: Date.now(), asleep: holds > 0 };
        engine.views.set(page, mine);
      }
      return mine;
    });
    view.at = engine.lastIpc = Date.now();
    return { engine, view };
  }

  /** The document is opened again in the view of a page that has it on the screen. */
  async function wake(key: K, engine: Engine, page: string, view: View) {
    if (!view.asleep) return;
    view.asleep = false;
    if (engine.kind === "xlsx") {
      const opened = await engine.host.invoke(view.wc, "workbook:select", []) as { sessionId?: string } | null;
      if (opened?.sessionId) view.session = { now: opened.sessionId };
      // A deck lives in its engine: after a fall the page is given it as it was last saved, so the two hold the same one.
    } else if (falls.get(key)?.pages.delete(page) || view.body < (hooks.desk(key)?.body.rev ?? 0)) await reload(key, engine, page, view);
    else await engine.host.invoke(view.wc, "slides:open-path", [engine.file, fitOf(key)]);
  }

  /** One call of an editor page's, to its view: the answer, and the revision of the document the page has now. */
  async function invoke(key: K, rev: number, page: string, holds: number, channel: string, args: unknown[], files: string[]): Promise<{ value: unknown; body: number }> {
    const { engine, view } = await viewFor(key, rev, page, holds);
    if (view.asleep) await inTurn(engine, () => wake(key, engine, page, view));
    if (channel === "workbook:select") view.session = undefined;
    const named = view.session && sessionIn(args);
    if (view.session && named) {
      view.session.was ??= named;
      const now = view.session.now;
      if (named === view.session.was) args = [typeof args[0] === "string" ? now : { ...(args[0] as object), sessionId: now }, ...args.slice(1)];
    }
    if (channel === "slides:open-path" || channel === "slides:consume-pending-open") {
      const fit = Number(args[channel === "slides:open-path" ? 1 : 0]);
      if (Number.isFinite(fit) && fit > 100) fits.set(key, fit);
    }
    const run = async () => {
      const value = await engine.host.invoke(view.wc, channel, args, files);
      checkFile(key);
      view.at = engine.lastIpc = Date.now();
      return { value, body: view.body };
    };
    if (!SAVES.has(channel)) return run();
    // One page's save at a time, each looked at once the one before is in.
    return inTurn(engine, async () => {
      checkFile(key);
      const desk = hooks.desk(key);
      if (desk && stale(desk.body, view.body, page)) {
        await reload(key, engine, page, view);
        throw new Overtaken();
      }
      engine.writer = page;
      return run();
    });
  }

  /** A page that is behind is given the document as it is: a workbook another page saved, a deck whose changes it slept through. */
  async function follow(key: K, rev: number, page: string, holds: number): Promise<void> {
    const { engine, view } = await viewFor(key, rev, page, holds);
    await inTurn(engine, async () => {
      view.asleep = false;
      const behind = engine.kind === "pptx" || view.body < (hooks.desk(key)?.body.rev ?? 0);
      if (behind && !(await reload(key, engine, page, view))) throw new Error("the document could not be read again");
    });
  }

  /** Wait for what the person has just done in the editor to reach the file, then read it. */
  async function settle(key: K) {
    const engine = engines.get(key);
    if (!engine?.views.size) return;
    const until = Date.now() + 8000;
    if (engine.kind === "pptx") {
      // Its save is the editor's own, a moment after the change: ask whether anything is waiting.
      while (Date.now() < until) {
        const waiting = await Promise.all([...engine.views.values()].map((v) => engine.host.invoke(v.wc, "slides:is-dirty", []).catch(() => false)));
        if (!waiting.some(Boolean)) break;
        await sleep(300);
      }
    } else {
      while (Date.now() < until && Date.now() - engine.lastIpc < 1200) await sleep(200);
    }
    checkFile(key);
  }

  return {
    /** The document's chat is gone. */
    forget: (key: K) => { stop(key); fits.delete(key); falls.delete(key); },
    fileChanged, reloadLive, stop, settle, viewFor, invoke, follow, home,
    running: (key: K) => engines.has(key),
    /** Whether a page has this document's editor open: a change then goes in where it is. */
    viewed: (key: K) => (engines.get(key)?.views.size ?? 0) > 0,
    send: async (key: K, rev: number, page: string, holds: number, channel: string, args: unknown[]) => {
      const { engine, view } = await viewFor(key, rev, page, holds);
      engine.host.send(view.wc, channel, args);
    },
  };
}
