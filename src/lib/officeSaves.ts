/**
 * What an Office window does for its editor's own saves, and says of them (docs/PANACEA-SPEC.md, S-W5: "Saving…" and "Not saved", nothing
 * else). A save that fails is made again by the editor within seconds (office/shim/common.js, `saveAgain`), so it is said from the second
 * in a row. A call for the engine is held while the connection is away and goes through when it is back: every change of a deck is one, and
 * the editor shows it as made whether it was or not.
 */
import { useEffect, useMemo } from "react";
import { errorMessage } from "./errors";
import { pageId } from "./page";

/** Whether the frame is asking to write the document: Documents hands over its bytes, Sheets and Slides tell their engine to. */
export const isSave = (op: string, channel: unknown): boolean => op === "save" || (op === "ipc" && /:save$/.test(String(channel)));

const AWAY = "Autora cannot be reached", AWAY_MS = 2500;
const words = (why: string) => `Not saved yet: ${why}. It is tried again by itself.`;
let windows = 0;

function officeSaves(say: (words: string | null) => void) {
  const me = `${pageId.slice(0, 12)}-${++windows}`;
  let inARow = 0, calls = 0, held = 0, open = true;
  let late: number | undefined, told = false;
  const waiting = new Set<number>();
  const hold = (by: 1 | -1) => {
    held += by;
    if (held === 1 && by === 1) late = window.setTimeout(() => { told = true; say(words(AWAY)); }, AWAY_MS);
    if (held > 0) return;
    window.clearTimeout(late);
    if (told) say(null);
    told = false;
  };
  return {
    kept(): void { inARow = 0; say(null); },
    failed(err: unknown): void {
      inARow += 1;
      // A fetch that got no answer throws a TypeError, whose own words are a browser's.
      if (inARow > 1) say(words(err instanceof TypeError ? AWAY : errorMessage(err).replace(/\.$/, "")));
    },
    /** Send a call for the engine until it has an answer, under the same name each time, so that it is done once (server/once.ts). */
    async through(send: (named: Record<string, string>) => Promise<Response>): Promise<Response> {
      const n = ++calls;
      let away = false;
      waiting.add(n);
      try {
        for (let wait = 400; ; wait = Math.min(wait * 2, 4000)) {
          try {
            const res = await send({ "X-Autora-Call": `${me}.${n}.${Math.min(...waiting)}` });
            // What a proxy in front of Autora says while it is being updated.
            if (![502, 503, 504].includes(res.status) || !open) return res;
          } catch (err) {
            if (!(err instanceof TypeError) || !open) throw err;
          }
          if (!away) { away = true; hold(1); }
          await new Promise((r) => setTimeout(r, wait));
        }
      } finally {
        waiting.delete(n);
        if (away) hold(-1);
      }
    },
    /** The window is there, or has gone: nothing is sent again after that. */
    here(is: boolean): void { open = is; },
  };
}

/** `say` shows the words, or takes them away; it must be stable (a state's setter). */
export function useOfficeSaves(say: (words: string | null) => void) {
  const saves = useMemo(() => officeSaves(say), [say]);
  useEffect(() => { saves.here(true); return () => saves.here(false); }, [saves]);
  return saves;
}
