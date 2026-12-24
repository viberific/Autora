import { useCallback, useEffect, useState } from "react";
import { readJson } from "./poll";

/* Whether the harness log (System, Status: what in Autora itself went wrong) has an open entry the person has not looked
   at since. The header's status dot turns amber on it; opening the log marks it seen. Seen is a time, kept on this
   device: an entry that happens again after it is new again. */

const SEEN_KEY = "autora.harnessSeen";
/** Fired when a harness fault arrives in a chat, so the dot asks again without polling. */
export const HARNESS_CHANGED = "autora:harness-changed";

type Issue = { lastSeen: number; fixedAt?: number };

/** The newest open entry's time, in seconds; 0 when nothing is open. */
export function newestOpen(issues: ReadonlyArray<Issue>): number {
  return issues.reduce((n, i) => (i.fixedAt ? n : Math.max(n, i.lastSeen || 0)), 0);
}

function seenAt(): number {
  try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; }
}

export function useHarnessFresh(): { fresh: boolean; markSeen: () => void } {
  const [newest, setNewest] = useState(0);
  const [seen, setSeen] = useState(seenAt);
  useEffect(() => {
    let live = true;
    const ask = () => {
      void readJson<any>("/api/harness-issues")
        .then((body: { issues?: Issue[] }) => { if (live) setNewest(newestOpen(body.issues ?? [])); })
        .catch(() => undefined);
    };
    ask();
    window.addEventListener(HARNESS_CHANGED, ask);
    return () => { live = false; window.removeEventListener(HARNESS_CHANGED, ask); };
  }, []);
  const markSeen = useCallback(() => {
    const now = Math.floor(Date.now() / 1000);
    try { localStorage.setItem(SEEN_KEY, String(now)); } catch { /* private mode: it stays amber until reload */ }
    setSeen(now);
  }, []);
  return { fresh: newest > seen, markSeen };
}
