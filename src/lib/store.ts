import { useRef, useSyncExternalStore } from "react";

type Subscribe = (listener: () => void) => () => void;

/** Plain data compared by value: numbers, strings and the like, and arrays and objects made of them. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k)
    && sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * One of the small window stores (the PDF desk, the Office windows, the canvas...) read from a component. Without
 * `pick` it is the whole state, and the component redraws on every change to it. With `pick` it is only the part the
 * component reads, and the component redraws only when that part changes: the conversation need not redraw each time
 * the person moves something on the canvas. `pick` should return plain data; it is compared by value.
 */
export function useStore<S, T = S>(subscribe: Subscribe, now: () => S, closed: S, pick?: (state: S) => T): T {
  const kept = useRef<{ from: S; value: T } | null>(null);
  const read = (from: S): T => {
    const last = kept.current;
    if (last && Object.is(last.from, from)) return last.value;
    const value = pick!(from);
    // The same part as before is the same object as before, so React sees nothing changed.
    kept.current = { from, value: last && sameData(last.value, value) ? last.value : value };
    return kept.current.value;
  };
  // Without pick, T is S: the state itself.
  return useSyncExternalStore<T>(
    subscribe,
    pick ? () => read(now()) : (now as unknown as () => T),
    pick ? () => read(closed) : () => closed as unknown as T,
  );
}
