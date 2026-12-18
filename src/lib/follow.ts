import { useSyncExternalStore } from "react";

/**
 * Follow: the screen goes where the agent works, between tools, until the person turns it off. A standing order,
 * so it is on to begin with and is kept (per browser) once they say otherwise; the pill beside the tabs on a
 * desktop and the one on a phone are the same switch, and that switch is the only thing that turns it off.
 * Picking a tab or a piece holds Follow back for a while (yieldFollowing), it never switches it off.
 *
 * The key is new (2026-12-18): under the old one ("autora.follow") a picked tab saved "off" as though the person
 * had chosen it, so Follow stayed off for good. Starting from a fresh key puts it back on once.
 */
const KEY = "autora.follow.choice";
const listeners = new Set<() => void>();

const read = (): boolean => {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
};
let on = read();

export function setFollowing(next: boolean) {
  if (next === on) return;
  on = next;
  yieldingUntil = 0;
  if (yieldTimer) clearTimeout(yieldTimer);
  try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* the choice is just not remembered */ }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useFollowing(): boolean {
  return useSyncExternalStore(subscribe, () => on, () => true);
}

/**
 * Follow yields while the person works (S-C4, CV-11): a press, a drag or a wheel on what Follow is showing holds it back for
 * a short while, and each new one holds it longer; then it carries on by itself. Follow stays on the whole time (the dock's
 * Follow shows a pulse while it waits); only the person's own Follow switch, or their picking another window, turns it off.
 */
const FOLLOW_YIELD_MS = 8000;
let yieldingUntil = 0;
let yieldTimer: ReturnType<typeof setTimeout> | undefined;
const notify = () => { for (const l of listeners) l(); };

export function yieldFollowing(ms = FOLLOW_YIELD_MS, now = Date.now()) {
  if (!on) return;
  const was = yieldingUntil > 0;
  yieldingUntil = now + ms;
  if (yieldTimer) clearTimeout(yieldTimer);
  yieldTimer = setTimeout(() => { yieldingUntil = 0; notify(); }, ms);
  if (!was) notify();
}

/** Whether Follow is waiting for the person to finish (it is still on). */
export const followYielding = (): boolean => yieldingUntil > 0;

export function useFollowYielding(): boolean {
  return useSyncExternalStore(subscribe, followYielding, () => false);
}
