import { useEffect, useState } from "react";

/** A drop this short mends itself before anybody could read a line about it: a phone waking, a page coming back. */
const BLINK_MS = 4000;

/** The line to Autora has been down for longer than a blink. */
export function useAway(live: boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (live) { setAway(false); return; }
    const timer = window.setTimeout(() => setAway(true), BLINK_MS);
    return () => window.clearTimeout(timer);
  }, [live]);
  return away;
}
