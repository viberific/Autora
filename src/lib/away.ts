/**
 * What the person made, sent to the server, and sent again for as long as Autora cannot be reached (a phone in a tunnel, Autora being
 * updated). It used to wait for their next change, or was lost if they made none (tests/ui-offline.test.ts). The pieces say "Not saved"
 * once it lasts (docs/PANACEA-SPEC.md, S-W5), and take it back by themselves.
 */
import { useMemo, useRef } from "react";
import { pageId } from "./page";

export const AWAY = "Not saved yet: Autora cannot be reached. It is tried again by itself.";
/** Shorter than this, nobody needs to hear of it. */
const SAID_MS = 2500;

/** An answer of a proxy in front of Autora that found nobody there. Autora's own are JSON. */
const nobody = (res: Response) => [502, 503, 504].includes(res.status) && !/json/.test(res.headers.get("content-type") ?? "");

/** A while, or until the browser is connected again. */
const pause = (ms: number) => new Promise<void>((done) => {
  const go = () => { window.clearTimeout(t); window.removeEventListener("online", go); done(); };
  const t = window.setTimeout(go, ms);
  window.addEventListener("online", go);
});

let lines = 0;

/** One window's calls. `send` is called until it has an answer, so it takes what is newest each time; `named` is a header that names the
    call, the same each time, for a route that must not do it twice (server/once.ts). */
type Line = (send: (named: Record<string, string>) => Promise<Response>) => Promise<Response>;

function line(said: (away: boolean) => void): Line {
  const me = `${pageId.slice(0, 12)}-${++lines}`, waiting = new Set<number>();
  let calls = 0, held = 0, told = false;
  let late: number | undefined;
  const hold = (by: 1 | -1) => {
    held += by;
    if (by === 1 && held === 1) late = window.setTimeout(() => { told = true; said(true); }, SAID_MS);
    if (held) return;
    window.clearTimeout(late);
    if (told) said(false);
    told = false;
  };
  return async (send) => {
    const n = ++calls;
    let away = false;
    waiting.add(n);
    try {
      for (let wait = 400; ; wait = Math.min(wait * 2, 4000)) {
        try {
          const res = await send({ "X-Autora-Call": `${me}.${n}.${Math.min(...waiting)}` });
          if (!nobody(res)) return res;
        } catch (err) {
          // What fetch throws when there is no answer.
          if (!(err instanceof TypeError)) throw err;
        }
        if (!away) { away = true; hold(1); }
        await pause(wait);
      }
    } finally {
      waiting.delete(n);
      if (away) hold(-1);
    }
  };
}

/** `said(true)` when Autora has not been reached for a moment, `said(false)` when it has again and everything held is through. */
export function useAway(said: (away: boolean) => void): Line {
  const now = useRef(said);
  now.current = said;
  return useMemo(() => line((away) => now.current(away)), []);
}
