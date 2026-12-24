import { useEffect, useState } from "react";

/** How long a save goes on before it is said, in milliseconds. */
export const SAID_AFTER = 1000;

/** True once `on` has been true for `ms` without a break. What is over in a moment is not worth a word: "Saving…" coming and going with
    every change is a flicker, and one that stays is news (S-W5). */
export function useLasting(on: boolean, ms: number): boolean {
  const [lasts, setLasts] = useState(false);
  useEffect(() => {
    if (!on) { setLasts(false); return; }
    const timer = window.setTimeout(() => setLasts(true), ms);
    return () => window.clearTimeout(timer);
  }, [on, ms]);
  return on && lasts;
}
