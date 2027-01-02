/**
 * Autora 3D's work on threads of its own (worker_threads): drawing, cutting, trying and compiling a model can take seconds, and a
 * long scene minutes. On the server's own thread nothing else would answer meanwhile: no chat, no page, no Stop.
 *
 * A job is the whole call (the model, the tool, its arguments) and its answer, so a thread keeps nothing between jobs: one that
 * runs out of memory, hangs or is stopped is thrown away, and the model, which lives in caddesk.ts, is as it was.
 */
import { Worker } from "node:worker_threads";

/** Two: a long job in one chat does not hold up another's, and each keeps the engine and a physics world in memory. */
const MOST = 2;
/** A thread nobody used for this long gives its memory back. */
const IDLE_MS = 2 * 60_000;
/** The longest one call may take. */
const LIMIT_MS = 15 * 60_000;

/* The engine is an ES module found at run time, so the thread's own code is these few lines and needs no build of its own. */
const CODE = `
const { parentPort, workerData } = require("node:worker_threads");
const core = import(workerData).then(async (m) => { await m.initManifold().catch(() => undefined); return m; });
parentPort.on("message", async (job) => {
  try { parentPort.postMessage({ done: await (await core).doJob(job) }); }
  catch (err) { parentPort.postMessage({ error: err instanceof Error ? err.message : String(err) }); }
});
`;

interface Waiting { job: unknown; signal?: AbortSignal; done: (out: unknown) => void; failed: (err: Error) => void }
interface Thread { worker: Worker; busy: Waiting | null; idle?: NodeJS.Timeout; limit?: NodeJS.Timeout; end?: () => void }

const threads = new Set<Thread>();
const queue: Waiting[] = [];

function letGo(t: Thread): Waiting | null {
  const was = t.busy;
  t.busy = null;
  clearTimeout(t.limit);
  if (t.end) was?.signal?.removeEventListener("abort", t.end);
  return was;
}

/** The thread is of no more use: whoever waits for it is told why, and the next in line gets another. */
function scrap(t: Thread, why: string): void {
  if (!threads.delete(t)) return;
  clearTimeout(t.idle);
  const was = letGo(t);
  void t.worker.terminate();
  was?.failed(new Error(why));
  next();
}

function start(engine: string): Thread {
  const worker = new Worker(CODE, { eval: true, workerData: engine, resourceLimits: { maxOldGenerationSizeMb: 2048 } });
  const t: Thread = { worker, busy: null };
  worker.unref();
  worker.on("message", (out: { done?: unknown; error?: string }) => {
    const was = letGo(t);
    worker.unref();
    t.idle = setTimeout(() => scrap(t, "idle"), IDLE_MS);
    t.idle.unref();
    if (out.error !== undefined) was?.failed(new Error(out.error));
    else was?.done(out.done);
    next();
  });
  worker.on("error", (err: Error & { code?: string }) => {
    console.warn(`[cad] the 3D thread stopped: ${err.message}`);
    scrap(t, err.code === "ERR_WORKER_OUT_OF_MEMORY" ? "That took more memory than there is. Nothing was changed: try it with less detail or fewer shapes." : `The 3D engine stopped (${err.message}). Nothing was changed.`);
  });
  worker.on("exit", () => scrap(t, "The 3D engine stopped. Nothing was changed."));
  threads.add(t);
  return t;
}

let file = "";

function next(): void {
  while (queue.length) {
    const t = [...threads].find((x) => !x.busy) ?? (threads.size < MOST ? start(file) : null);
    if (!t) return;
    const w = queue.shift()!;
    clearTimeout(t.idle);
    t.busy = w;
    t.end = () => scrap(t, "Stopped. Nothing was changed.");
    w.signal?.addEventListener("abort", t.end, { once: true });
    t.limit = setTimeout(() => scrap(t, `That took longer than ${LIMIT_MS / 60_000} minutes and was stopped. Nothing was changed: ask for less at once (one test or scene by name, fewer seconds).`), LIMIT_MS);
    t.limit.unref();
    t.worker.ref();
    try {
      t.worker.postMessage(w.job);
    } catch (err) {
      letGo(t);
      t.worker.unref();
      w.failed(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

/** Runs one of the engine's jobs (autora-3d/src/core/engine.ts, `Job`) on another thread. `engine` is the URL of its bundle. */
export function runCadJob<T>(engine: string, job: unknown, signal?: AbortSignal): Promise<T> {
  file = engine;
  return new Promise<T>((done, failed) => {
    if (signal?.aborted) return failed(new Error("Stopped. Nothing was changed."));
    const w: Waiting = { job, signal, done: done as (out: unknown) => void, failed };
    // One that is still in line when it is stopped leaves the line.
    signal?.addEventListener("abort", () => {
      const i = queue.indexOf(w);
      if (i < 0) return;
      queue.splice(i, 1);
      failed(new Error("Stopped. Nothing was changed."));
    }, { once: true });
    queue.push(w);
    next();
  });
}
