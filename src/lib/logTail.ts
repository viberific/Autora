/** How many lines the Logs page keeps while it follows the log. */
export const TAIL_KEEP = 3000;

/**
 * Lines from the live tail, added after what the page already shows. Only lines newer than the last one shown are added:
 * two answers that overlap (a slow one, and the next poll sent with the same "after") add each line once. Returns the same
 * list when nothing is new, so the page does not redraw.
 */
export function appendTail<L extends { id: number }>(shown: L[], incoming: L[]): L[] {
  const last = shown.length ? shown[shown.length - 1].id : -Infinity;
  const fresh = incoming.filter((l) => l.id > last);
  if (!fresh.length) return shown;
  return [...shown, ...fresh].slice(-TAIL_KEEP);
}
