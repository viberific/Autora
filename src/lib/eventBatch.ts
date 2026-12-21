/**
 * How a chat's events reach the thread: in batches, at most every EVENT_BATCH_MS and on a frame, not one at a time.
 *
 * A streamed reply is dozens of events a second and each one used to re-render the thread on its own, which on a long
 * conversation was more work than a frame has room for. The first event after a quiet spell still shows on the very
 * next frame. A hidden page paints no frames, so there they go straight in: a reply read aloud with the screen off must
 * not wait for one.
 *
 * The backlog arrives in pieces (BACKLOG_CHUNK on the server) and is held until the server says "live", so a
 * conversation opened again lands whole, in one render, at its end. Let in piece by piece, each piece grew the thread
 * under a smooth scroll still chasing the last one: a long chat loaded in a judder of jumps.
 */

/** The least time between two updates of the thread while events stream in: about fifteen a second, which reads as
    smooth text and leaves the page room to breathe on a long conversation. */
const EVENT_BATCH_MS = 66;

/** The page's clock and frames; a test passes its own. */
export interface BatchClock {
  now(): number;
  frame(run: () => void): number;
  cancelFrame(id: number): void;
  after(ms: number, run: () => void): number;
  cancelAfter(id: number): void;
}

const pageClock: BatchClock = {
  now: () => performance.now(),
  frame: (run) => requestAnimationFrame(run),
  cancelFrame: (id) => cancelAnimationFrame(id),
  after: (ms, run) => window.setTimeout(run, ms),
  cancelAfter: (id) => window.clearTimeout(id),
};

interface EventBatcher<T> {
  /** Events that just came: straight in while the page is hidden, otherwise on the next batch. */
  add(fresh: readonly T[], hidden: boolean): void;
  /** Everything waiting, now. */
  flush(): void;
  /** The connection is (re)opening: hold what comes until it is live. */
  catchUp(): void;
  /** The backlog is in: let it in as one batch, and batch from here on. */
  live(): void;
  /** Whether a backlog is still arriving. */
  readonly catchingUp: boolean;
  /** Stops any batch that is waiting, without applying it. */
  dispose(): void;
}

export function eventBatcher<T>(apply: (batch: T[]) => void, clock: BatchClock = pageClock, ms = EVENT_BATCH_MS): EventBatcher<T> {
  let queued: T[] = [];
  let frame: number | null = null;
  let timer: number | null = null;
  let lastFlush = 0;
  let catchingUp = true;
  const cancel = () => {
    if (frame !== null) clock.cancelFrame(frame);
    if (timer !== null) clock.cancelAfter(timer);
    frame = null;
    timer = null;
  };
  const flush = () => {
    cancel();
    if (queued.length === 0) return;
    lastFlush = clock.now();
    const batch = queued;
    queued = [];
    apply(batch);
  };
  const schedule = () => {
    if (catchingUp || frame !== null || timer !== null) return;
    const wait = ms - (clock.now() - lastFlush);
    if (wait <= 0) frame = clock.frame(flush);
    else timer = clock.after(wait, () => {
      timer = null;
      frame = clock.frame(flush);
    });
  };
  return {
    add(fresh, hidden) {
      queued.push(...fresh);
      if (hidden) flush();
      else schedule();
    },
    flush,
    catchUp() { catchingUp = true; },
    live() {
      if (!catchingUp) return;
      catchingUp = false;
      flush();
    },
    get catchingUp() { return catchingUp; },
    dispose: cancel,
  };
}
