/**
 * The change an editor's frame is still holding. An editor sends what the person did after a short pause, so that a drag is one save; a
 * window that saves, or that is about to go, asks for it now. The frame answers once it has handed over what it held, or had nothing to.
 */
import { useCallback, useRef } from "react";

/** A frame that does not answer (it is not drawing, or it stopped) is not waited for longer than this. */
const LONGEST = 1200;

/** `ask` posts the question, and says whether there was a frame to ask. `flushed` is for the frame's answer. */
export function useFrameFlush(ask: () => boolean): { flush: () => Promise<void>; flushed: () => void } {
  const waiting = useRef(new Set<() => void>());
  const flushed = useCallback(() => { for (const done of waiting.current) done(); }, []);
  const flush = useCallback(() => new Promise<void>((resolve) => {
    if (!ask()) { resolve(); return; }
    const done = () => { window.clearTimeout(timer); waiting.current.delete(done); resolve(); };
    const timer = window.setTimeout(done, LONGEST);
    waiting.current.add(done);
  }), [ask]);
  return { flush, flushed };
}
