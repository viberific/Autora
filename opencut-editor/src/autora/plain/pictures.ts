/**
 * Which picture a canvas holds. The clips' pictures are drawn on a few canvases in turn, and the compositor took a canvas it had
 * uploaded last for the same picture, whatever had been drawn on it since. Whoever draws on one says so here.
 */
const held = new WeakMap<object, object>();

/** `picture`: any object made anew for each picture. */
export function holds(canvas: object, picture: object): void { held.set(canvas, picture); }
/** What `source` holds now; a source nobody draws on again (an image) is its own picture. */
export const pictureIn = (source: object): object => held.get(source) ?? source;
