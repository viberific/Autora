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
  startMoving: (root: HTMLElement, tall?: number) => void;
  stopMoving: (root: HTMLElement) => void;
  follow: () => void;
  glide: (root: HTMLElement, from: DOMRect, to: DOMRect) => (() => void) | undefined;
  setLevel: (target: number) => void;
}

/** The heights a finger can settle the sheet at: canvas only, half, full (the first is out of reach while locked). */
function restHeights(deps: Pick<DragDeps, "rootRef" | "restBox" | "locked">, parentH: number): number[] {
  const { half } = sheetHeights(parentH);
  // Retracted, the sheet is its handle and the entry strip. Before it has been seen retracted, that is measured.
  const entry = deps.rootRef.current?.querySelector<HTMLElement>(".conversation-flow__entry-area")?.offsetHeight ?? 90;
  const retracted = deps.restBox.current ?? (HANDLE_H + entry + SHEET_PAD);
  return deps.locked ? [half, half, parentH] : [Math.min(retracted, half), half, parentH];
}

/** A finger went down on the sheet: remember where, and the heights it can settle at. */
export function beginSheetDrag(deps: DragDeps, y: number): void {
  const root = deps.rootRef.current;
  if (!root) return;
  /* A finger on the handle arrives as BOTH a touchstart (the root's own listener) and a pointerdown (the handle's), so
     this runs twice for one press. The first call has already made the sheet tall and clipped it; measuring again here
     read that tall box as the height the drag started from, so the sheet flashed to full and every later frame was
     offset by the difference (R16, 2026-12-29). A press that is already pending is the same press. */
  if (deps.sheetDrag.current) { deps.sheetDrag.current.y = y; return; }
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
    for (const run of root.getAnimations()) run.cancel();
    /* The sheet is put at the tallest height it can be pulled to at once and clipped to where the finger is, rather than
       having its height written every frame: animating or setting height re-laid out the whole conversation on every
       frame of the drag (measured: 9fps; 22 frames over 25ms against 2 with a clip). The list is pinned to that same
       tall height so the messages are already drawn in the strip the clip opens (R15). */
    const tall = Math.max(state.parentH, ...heights);
    state.tall = tall;
    /* startH was measured at the press (beginSheetDrag). Re-measuring it here read the TALL box this function had just
       set, so the drag started from full height and the sheet flashed open before collapsing (R16, 2026-12-29). */
    deps.startMoving(root, tall);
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
  /* A clip does not change the element's box, so getBoundingClientRect() here reports the TALL height the drag held the
     sheet at, not the height the finger left it at. Gliding from that made the sheet flash open to full and then
     collapse — the hitch at an in-between height (R16, 2026-12-29). The box it was really at is built from state.h. */
  const rect = root.getBoundingClientRect();
  const box = new DOMRect(rect.left, rect.bottom - state.h, rect.width, state.h);
  deps.stopMoving(root);
  deps.follow();
  const heights = restHeights(deps, state.parentH);
  const reach = state.h - state.speed * 180;
  let target = 0;
  heights.forEach((h, i) => { if (Math.abs(h - reach) < Math.abs(heights[target] - reach)) target = i; });
  if (deps.locked) target = Math.max(target, 1);
  if (target === deps.level) {
    deps.glide(root, box, root.getBoundingClientRect());
  } else {
    deps.lastBox.current = box;
    deps.setLevel(target);
  }
}
