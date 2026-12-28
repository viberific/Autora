/**
 * The finger's part of the phone sheet (ConversationFlow.tsx): beginning a drag, moving the sheet with the finger, and
 * settling it on the nearest height. Split out of ConversationFlow so that component stays under its function ceiling.
 */
import type { MutableRefObject } from "react";
import { sheetHeights } from "./sheetHeights";

/** A finger must move this far before a press on the handle is a drag rather than a tap. */
const SHEET_SLOP = 8;
/** The handle row, and the column's padding and gap under the entry strip (ConversationFlow.css). */
export const HANDLE_H = 0;
export const SHEET_PAD = 17;

export interface SheetDrag {
  y: number; lastY: number; lastT: number; speed: number; active: boolean;
  startH: number; h: number; parentH: number;
  /** The height the sheet is held at while the finger drags it, which the clip cuts down to the finger's place. */
  tall: number;
  /** The heights it can settle at, measured once when the drag begins (restHeights). */
  heights: number[];
}

export interface DragDeps {
  rootRef: MutableRefObject<HTMLDivElement | null>;
  sheetDrag: MutableRefObject<SheetDrag | null>;
  restBox: MutableRefObject<number | null>;
  locked: boolean;
  level: number;
  lastBox: MutableRefObject<DOMRect | null>;
  startMoving: (root: HTMLElement) => void;
  stopMoving: (root: HTMLElement) => void;
  follow: () => void;
  glide: (root: HTMLElement, from: DOMRect, to: DOMRect) => (() => void) | undefined;
  setLevel: (target: number) => void;
}

/** The heights a finger can settle the sheet at: canvas only, a little, half, full (the first two are out of reach while
    locked). */
function restHeights(deps: Pick<DragDeps, "rootRef" | "restBox" | "locked">, parentH: number): number[] {
  const { low, half } = sheetHeights(parentH);
  // Retracted, the sheet is its handle and the entry strip. Before it has been seen retracted, that is measured.
  const entry = deps.rootRef.current?.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 90;
  const retracted = deps.restBox.current ?? (HANDLE_H + entry + SHEET_PAD);
  return deps.locked ? [half, half, half, parentH] : [Math.min(retracted, low), low, half, parentH];
}

/** A finger went down on the sheet: remember where, and the heights it can settle at. */
export function beginSheetDrag(deps: DragDeps, y: number): void {
  const root = deps.rootRef.current;
  if (!root) return;
  const box = root.getBoundingClientRect();
  const parentH = root.parentElement?.getBoundingClientRect().height ?? box.height;
  deps.sheetDrag.current = {
    y, lastY: y, lastT: performance.now(), speed: 0, active: false,
    startH: box.height, h: box.height,
    tall: box.height,
    parentH,
    /* Measured once for the whole drag: reading the entry area's offsetHeight on every touch move forced a layout of
       the sheet per frame (measured: 887ms of a 40-frame drag on a 6x-throttled phone). */
    heights: restHeights(deps, parentH),
  };
}

/** The finger moved: the sheet follows it. */
export function dragSheet(deps: DragDeps, y: number): void {
  const root = deps.rootRef.current;
  const state = deps.sheetDrag.current;
  if (!root || !state) return;
  const heights = state.heights;
  if (!state.active) {
    if (Math.abs(y - state.y) < SHEET_SLOP) return;
    state.active = true;
    // Measured from here, so the sheet does not jump by the slop the finger travelled before it took hold.
    state.y = y;
    // The finger owns the height now: stop any glide and let the conversation draw while it is pulled open.
    const box = root.getBoundingClientRect();
    for (const run of root.getAnimations()) run.cancel();
    state.startH = box.height;
    deps.startMoving(root);
    /* The sheet is put at the tallest height it can be pulled to at once and clipped to where the finger is, rather than
       having its height written every frame: animating or setting height re-laid out the whole conversation on every
       frame of the drag (measured: 9fps; 22 frames over 25ms against 2 with a clip). */
    const tall = Math.max(state.parentH, ...heights);
    state.tall = tall;
    root.style.height = `${tall}px`;
    deps.follow();
  }
  const h = Math.max(heights[0], Math.min(state.parentH, state.startH - (y - state.y)));
  root.style.clipPath = `inset(${Math.max(0, Math.round(state.tall - h))}px 0px 0px 0px round var(--r-xl))`;
  const now = performance.now();
  state.speed = (y - state.lastY) / Math.max(1, now - state.lastT);
  state.lastY = y;
  state.lastT = now;
  state.h = h;
}

/** The finger let go: settle on the nearest height, carried a little further by a flick. */
export function endSheetGesture(deps: DragDeps): void {
  const root = deps.rootRef.current;
  const state = deps.sheetDrag.current;
  deps.sheetDrag.current = null;
  if (!root || !state) return;
  if (!state.active) return;
  /* The clip and the tall height were the drag's own: cleared before the sheet settles, so the height it is left at is
     the one the level gives it. */
  root.style.removeProperty("clip-path");
  root.style.removeProperty("height");
  const box = root.getBoundingClientRect();
  deps.stopMoving(root);
  deps.follow();
  const heights = restHeights(deps, state.parentH);
  const reach = state.h - state.speed * 180;
  let target = 0;
  heights.forEach((h, i) => { if (Math.abs(h - reach) < Math.abs(heights[target] - reach)) target = i; });
  if (deps.locked) target = Math.max(target, 2);
  if (target === deps.level) {
    deps.glide(root, box, root.getBoundingClientRect());
  } else {
    deps.lastBox.current = box;
    deps.setLevel(target);
  }
}
