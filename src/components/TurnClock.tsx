import { memo, useEffect, useState } from "react";

/** How long something has been going, as a clock: 4s, 1:23, 12:07. */
function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * How far in the turn is: the time since it started and the steps taken. It ticks on its own, once a second, so that only
 * this line re-renders while the agent waits on something quiet (a long command, a slow model); the thread and the page
 * keep still. A step count alone is noise on a short turn, so it waits for two, and the clock waits for a few seconds
 * rather than counting 0s under every reply. Out of the live region: a clock ticking every second would be read out every
 * second.
 */
export const TurnClock = memo(function TurnClock({ since, steps }: { since: number | null; steps: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  const elapsedMs = since === null ? 0 : Math.max(0, now - since);
  if (elapsedMs < 3000 && steps <= 1) return null;
  return (
    <span className="working-when" aria-live="off">
      {elapsedMs >= 3000 ? clock(elapsedMs) : ""}
      {steps > 1 ? `${elapsedMs >= 3000 ? " \u00b7 " : ""}${steps} steps` : ""}
    </span>
  );
});
