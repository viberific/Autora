// Autora: what a tap means on a page.
//
// A redaction is "tap what you want gone", not "drag a box over it". The page's text layer (pdf.js's own
// spans, laid over the raster) says where the words are, so the tap is answered from that: the word nearest the finger,
// or the run (line) it belongs to. The box that results goes through Spectra's own redaction mark, so what is removed
// from the file is exactly what is drawn.

/** The client-space box of the word or line under (cx, cy) inside one page, or null when there is no text there. */
export function textRectAt(page: HTMLElement, cx: number, cy: number, mode: 'word' | 'line'): DOMRect | null {
  const SLACK = 8;
  const spans = page.querySelectorAll<HTMLElement>('.textLayer span:not(.markedContent)');
  let hit: HTMLElement | null = null;
  let hitBox: DOMRect | null = null;
  for (const span of spans) {
    if (!span.textContent?.trim()) continue;
    const b = span.getBoundingClientRect();
    if (cx < b.left - SLACK || cx > b.right + SLACK || cy < b.top - SLACK || cy > b.bottom + SLACK) continue;
    // Several can be near a tap on a tight line: the one the finger is inside wins.
    const inside = cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
    if (!hit || inside) { hit = span; hitBox = b; }
    if (inside) break;
  }
  if (!hit || !hitBox) return null;
  if (mode === 'line') return hitBox;
  const node = hit.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return hitBox;
  const text = node.textContent ?? '';
  let best: DOMRect | null = null;
  let bestDistance = Infinity;
  for (const m of text.matchAll(/\S+/g)) {
    const start = m.index ?? 0;
    // A word does not take the comma or full stop that ends the sentence.
    const word = m[0].replace(/[,;:.!?)]+$/, '') || m[0];
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + word.length);
    const r = range.getBoundingClientRect();
    const dx = cx < r.left ? r.left - cx : cx > r.right ? cx - r.right : 0;
    const dy = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
    const d = Math.hypot(dx, dy);
    if (d < bestDistance) { bestDistance = d; best = r; }
  }
  return best ?? hitBox;
}

/** How long a finger may rest and still be a tap, and how far it may stray. Held longer it opens the menu (src/autora/piece.ts). */
const TAP_MS = 450, SLOP = 10;

/** Runs `then` when this press ends as a tap: not as a hold, a scroll, or a press that was taken away. Returns what ends the waiting. */
export function whenTapped(e: React.PointerEvent, then: () => void): () => void {
  const { clientX, clientY, pointerId } = e, began = Date.now(), over = new AbortController();
  const hear = (type: 'pointermove' | 'pointerup' | 'pointercancel', fn: (ev: PointerEvent) => void) =>
    document.addEventListener(type, (ev) => { if (ev.pointerId === pointerId) fn(ev); }, { capture: true, signal: over.signal });
  hear('pointermove', (ev) => { if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > SLOP) over.abort(); });
  hear('pointercancel', () => over.abort());
  hear('pointerup', () => { over.abort(); if (Date.now() - began < TAP_MS) then(); });
  return () => over.abort();
}
