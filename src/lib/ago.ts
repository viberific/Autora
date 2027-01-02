// How long until, and how long since, in the words the schedule pages use.
// Apart from the page so the rail can use them without loading it.

/** "in 4h", "in 3d" -- a countdown answers "is this on?" faster than a date.
    Same units as ago() below, so a row reading "ran 3d ago, next in 3d" speaks
    one vocabulary rather than two. */
export function until(ts: number): string {
  const seconds = Math.round(ts - Date.now() / 1000);
  if (seconds <= 0) return "due now";
  if (seconds < 90) return `in ${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `in ${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `in ${hours}h`;
  return `in ${Math.round(hours / 24)}d`;
}

/** "Dec 23", with the year only when it is another one ("Dec 23, 2025"). */
export function day(ts: number): string {
  const then = new Date(ts * 1000);
  return then.toLocaleDateString([], { month: "short", day: "numeric", year: then.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

/** "Jan 2, 3:30 AM", as this browser writes times. Every exact time in the app is written by this. */
export const moment = (ts: number): string =>
  new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "5m ago", "2d ago", and the day itself once it is two weeks back. A time slightly in the future (a clock a little ahead)
    reads "just now". */
export function ago(ts: number): string {
  const seconds = Math.round(Date.now() / 1000 - ts);
  if (seconds < 90) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 14 ? `${days}d ago` : day(ts);
}
