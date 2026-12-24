/**
 * Files dropped on the canvas (docs/PANACEA-SPEC.md S-C7): each one makes its piece where it was let go, and every file is
 * opened or refused with a reason, never dropped without a word.
 */

import { nearestFree, type Canvas } from "./canvas";

/** How many files one drop opens: each is a window or a piece on the board, so a big drop would bury the work. */
export const DROP_MAX = 4;

/** The files a drop opens, and what to tell the person about the ones it leaves (null when it leaves none). */
export function dropSplit<T extends { name: string }>(files: readonly T[], max = DROP_MAX): { take: T[]; note: string | null } {
  const take = files.slice(0, max);
  const left = files.slice(max);
  if (!left.length) return { take, note: null };
  const names = left.map((f) => f.name).join(", ");
  return { take, note: `Opened the first ${max} of the ${files.length} files. To open the others, drop them again: ${names}.` };
}

/** Where the i-th file of a drop lands: at the point it was let go, each next one a step down and right so none hides another. */
export function dropSpot(at: { x: number; y: number }, i: number): { x: number; y: number } {
  return { x: at.x + i * 48, y: at.y + i * 48 };
}

/** Where a dropped file's window goes, as a photo or a table does: around the point it was let go when that is free, else the free
    spot nearest it (S-C5). `id` is the window's own, which is not in its own way. */
export function dropBox(canvas: Canvas, id: string, size: { w: number; h: number }, at: { x: number; y: number }): { x: number; y: number; w: number; h: number } {
  const others = { ...canvas, windows: (canvas.windows ?? []).filter((w) => w.id !== id) };
  return { ...nearestFree(others, size.w, size.h, at), w: size.w, h: size.h };
}
