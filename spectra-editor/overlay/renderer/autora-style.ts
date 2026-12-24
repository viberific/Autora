// Autora: the colour and thickness the menu sets for the next mark.
//
// Spectra keeps its colour for new annotations in React state inside the canvas view and has no setting for how thick a
// new pen stroke or shape outline is. The menu (src/autora/piece.ts, tool-values.ts) is outside that tree, so what it sets
// is held here, in a module the canvas view and the page cells read. Until it sets something every read answers "no
// preference" and Spectra uses its own.

export type WidthMode = 'ink' | 'shape' | 'inkhighlight';

const widths: Partial<Record<WidthMode, number>> = {};
let color: string | null | undefined;
const listeners = new Set<() => void>();

const emit = (): void => listeners.forEach((fn) => fn());

/** The colour chosen in the menu for new marks: a hex string, null for "each tool's own", undefined when never set. */
export function getAutoraColor(): string | null | undefined {
  return color;
}

export function setAutoraColor(next: string | null): void {
  if (color === next) return;
  color = next;
  emit();
}

/** Thickness in PDF points chosen for a mark kind, or undefined for Spectra's own. */
export function getAutoraWidth(mode: WidthMode): number | undefined {
  return widths[mode];
}

export function setAutoraWidth(mode: WidthMode, points: number): void {
  widths[mode] = points;
  emit();
}

export function subscribeAutoraStyle(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export type Detect = 'word' | 'line';
let detect: Detect = 'word';

/** What a tap with the Redact tool takes: the word under the finger, or the whole line it is on. */
export function getAutoraDetect(): Detect {
  return detect;
}

export function setAutoraDetect(next: Detect): void {
  detect = next;
  emit();
}
