/** How many lines the Logs page keeps while it follows the log. */
export const TAIL_KEEP = 3000;

/**
 * Lines from the live tail, added after what the page already shows. Only lines newer than the last one shown are added:
 * two answers that overlap (a slow one, and the next poll sent with the same "after") add each line once. Returns the same
 * list when nothing is new, so the page does not redraw. `keep` is more than usual when the person asked for earlier lines.
 */
export function appendTail<L extends { id: number }>(shown: L[], incoming: L[], keep = TAIL_KEEP): L[] {
  const last = shown.length ? shown[shown.length - 1].id : -Infinity;
  const fresh = incoming.filter((l) => l.id > last);
  if (!fresh.length) return shown;
  return [...shown, ...fresh].slice(-keep);
}

/** One version of Autora there is a saved log of (server/logstore.ts). */
export interface LogVersion { version: string; from: number; to: number; bytes: number; current: boolean }

/** Where the log goes from one day, or one version of Autora, to the next: what to say there, or null. */
export function logBreak(prev: { ts: number; v: string } | undefined, line: { ts: number; v: string }, day: (ts: number) => string): string | null {
  const today = day(line.ts);
  if (prev && prev.v === line.v && day(prev.ts) === today) return null;
  return [!prev || prev.v !== line.v ? (line.v ? `Autora ${line.v}` : "") : "", !prev || day(prev.ts) !== today || prev.v !== line.v ? today : ""].filter(Boolean).join(" · ");
}

/** What the server sends for the versions ticked, in the person's own time. */
export function exportUrl(versions: string[], zone: string): string {
  const p = new URLSearchParams();
  for (const v of versions) p.append("version", v);
  p.set("tz", zone);
  return `/api/logs/export?${p}`;
}

export const logSize = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
