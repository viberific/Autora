/**
 * Where a menu stands so that it does not lie on the words it is about (docs/PANACEA-SPEC.md, S-M1): at the pointer where that is
 * clear of them, else under them, over them, or beside them, whichever moves it least and fits. Where nothing fits (words that fill
 * the window), the place that hides least of them. Pure: everything is in the window's pixels.
 */
export interface Box { left: number; top: number; right: number; bottom: number }
interface Size { w: number; h: number }
const GAP = 6;

const over = (left: number, top: number, { w, h }: Size, words: Box): number =>
  Math.max(0, Math.min(left + w, words.right) - Math.max(left, words.left)) * Math.max(0, Math.min(top + h, words.bottom) - Math.max(top, words.top));

/** `room`: what the menu may stand in, its margins already taken off. */
export function clearOf(size: Size, at: { x: number; y: number }, room: Box, words: Box | null): { left: number; top: number } {
  const { w, h } = size;
  const across = (x: number) => Math.max(room.left, Math.min(x, room.right - w)), down = (y: number) => Math.max(room.top, Math.min(y, room.bottom - h));
  const left = across(at.x + 2 + w <= room.right ? at.x + 2 : at.x - 2 - w), top = down(at.y + 2 + h <= room.bottom ? at.y + 2 : at.y - 2 - h);
  if (!words || !over(left, top, size, words)) return { left, top };
  const places = [
    { left, top: down(words.bottom + GAP) }, { left, top: down(words.top - GAP - h) },
    { left: across(words.right + GAP), top }, { left: across(words.left - GAP - w), top },
  ].map((p) => ({ ...p, hides: over(p.left, p.top, size, words), far: Math.abs(p.left - left) + Math.abs(p.top - top) }));
  const best = places.sort((a, b) => a.hides - b.hides || a.far - b.far)[0]!;
  return { left: best.left, top: best.top };
}

/** A group's list beside the menu it opened from: on the right, or on the left where the right has no room or lies on the words; level
    with its row, and moved up or down off the words where that is enough. */
export function besideOf(size: Size, row: { top: number }, menu: Box, room: Box, words: Box | null): { left: number; top: number } {
  const { w, h } = size;
  const down = (y: number) => Math.max(room.top, Math.min(y, room.bottom - h));
  const sides = [menu.right + 4, menu.left - w - 4].filter((x) => x >= room.left && x + w <= room.right);
  if (!sides.length) sides.push(Math.max(room.left, room.right - w));
  const tops = [down(row.top), ...(words ? [down(words.bottom + GAP), down(words.top - GAP - h)] : [])];
  const places = sides.flatMap((left, side) => tops.map((top) => ({ left, top, side, hides: words ? over(left, top, size, words) : 0, far: Math.abs(top - tops[0]!) })));
  const best = places.sort((a, b) => a.hides - b.hides || a.far - b.far || a.side - b.side)[0]!;
  return { left: best.left, top: best.top };
}
