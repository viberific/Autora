/**
 * Does the latest thing asked of it once nothing more has been asked for `ms`, and this page is on the screen: a page put away has no
 * use for it until it is looked at again. `next(null)` lets go of what was waiting.
 */
export function pauseThen<T>(ms: number, act: (latest: T) => unknown): { next: (it: T | null) => void } {
  let waiting: T | null = null, timer = 0;
  const go = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", go);
    const next = waiting;
    waiting = null;
    if (next !== null) void act(next);
  };
  return {
    next(it) {
      waiting = it;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", go);
      if (it === null) return;
      timer = window.setTimeout(() => { document.addEventListener("visibilitychange", go); go(); }, ms);
    },
  };
}
