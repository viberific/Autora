/** The size an app's piece is laid out for when nothing is known of the screen. */
export const USUAL = { w: 1056, h: 740 };
const MOST = { w: 1152, h: 840 }, PAD = 16;
/** Games' panes, a video's timeline and a song's tracks need this much to be worked in. */
const LEAST: Record<string, { w: number; h: number }> = { game: { w: 1056, h: 700 }, video: { w: 960, h: 640 }, studio: { w: 880, h: 560 } };
/** A document is its paper (S-W1), and its page grows to 125% of an A4 page's width and no further (office/patches/0007), as a PDF's does
    (spectra-editor/src/autora/column.ts): a wider piece would show the room beside it. */
const WIDEST: Record<string, number> = { pages: 992, pdf: 992 };
/** How tall an app's piece is for its width, where its work has a shape of its own (S-W1: a slide its slide): the slide list and
    the room round the slide, and the slide itself 16 by 9, with no empty bands over and under it. */
const SHAPED: Record<string, (w: number) => number> = { slides: (w) => ((w - 110 - 56) * 9) / 16 + 56 };

/**
 * The size an app's piece opens at: the room there is for it at its real size, so its words, and its menu, are read as they are
 * meant to be on a laptop as on a large screen. No smaller than the app can be worked in (the camera steps back instead), and no
 * larger than the grid new pieces are laid on (windows.ts, freePlace). A phone draws it to its own screen (Board.tsx, `drawn`).
 */
export function openingSize(mode: string, room: { width: number; height: number } | null): { w: number; h: number } {
  const least = LEAST[mode] ?? { w: 720, h: 500 }, own = SHAPED[mode];
  const size = !room || room.width <= 0 || room.height <= 0 ? USUAL
    : { w: Math.min(MOST.w, Math.max(least.w, room.width - PAD * 2)), h: Math.min(MOST.h, Math.max(least.h, room.height - PAD * 2)) };
  const w = Math.min(size.w, WIDEST[mode] ?? size.w);
  return { w: Math.round(w), h: Math.round(own ? Math.min(size.h, own(w)) : size.h) };
}
