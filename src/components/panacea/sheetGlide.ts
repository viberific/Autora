/**
 * The sheet's glide between heights (ConversationFlow.tsx): the root's own box is animated from the one it was in to the
 * one it is in now, so the conversation slides rather than snaps. Split out of ConversationFlow so that component stays
 * under its function-size ceiling.
 */
interface GlideDeps {
  /** Records the surroundings once for the whole move; `tall` is the height the sheet is laid out at for it. */
  startMoving: (root: HTMLElement, tall?: number) => void;
  /** Keeps painting the sheet's position while it moves. */
  follow: () => void;
  /** Whether a glide owns the sheet right now. */
  gliding: { current: boolean };
  /** A finger on the sheet, which owns it instead of a glide. */
  sheetDrag: { current: { active: boolean } | null };
  /** Puts the sheet at rest where it now is. */
  stopMoving: (root: HTMLElement) => void;
  /** Where the sheet was last seen, for the next glide to start from. */
  lastBox: { current: DOMRect | null };
  /** The heights this glide runs between and how far through it is, so paint() reads the height being shown rather
      than the tall box the clip cuts down. */
  glideSpan: { current: { from: number; to: number; progress: () => number } | null };
}

/** Animates the root from a box it was in to the one it is in now. Returns a way to stop it. */
export function glideSheet(root: HTMLElement, from: DOMRect, to: DOMRect, deps: GlideDeps): (() => void) | undefined {
  const { startMoving, follow, gliding, sheetDrag, stopMoving, lastBox, glideSpan } = deps;
  /* A half sheet is inset 8px and a full one 6px (ConversationFlow.css), so opening to full changes the width as well
     as the height. The glide used to bail on any width change, which is why a flick from half to full snapped while
     a little to half slid. Animate the insets too, as long as it is the same shape (not the foot turning into the
     side, which is a different box entirely). */
  const parent = root.parentElement?.getBoundingClientRect();
  if (!parent || Math.abs(from.height - to.height) < 2 || Math.abs(from.width - to.width) > 24 || typeof root.animate !== "function") return undefined;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
  const style = getComputedStyle(root);
  const duration = (parseFloat(style.getPropertyValue("--dur-3")) || 0.4) * 1000;
  const easing = style.getPropertyValue("--ease").trim() || "ease";
  const big = Math.max(from.height, to.height);
  startMoving(root, big);
  /* The sheet is put at the taller of the two heights at once and revealed by a clip, rather than having its height
     animated. Animating height re-laid out everything inside the sheet on every frame (measured: 5 frames over 25ms on
     a 4x-throttled phone against 2 for the clip, and 9fps while a finger dragged it). The bottom edge is the anchor, so
     a clip from the top looks the same: the sheet grows upward and the message box stays where the thumb is. */
  /* The base height is the one it is coming FROM, not the taller box: with the base at the tall height the browser
     paints one frame at full before the animation's first keyframe applies, so the card flashed to full (its top edge
     jumped to the top of the screen, taking its shadow with it) and that frame was the biggest stall of the move
     (measured: 150-167ms under a 4x throttle). `fill: "backwards"` holds the from height until the run starts. */
  root.style.height = `${Math.round(from.height)}px`;
  root.style.left = `${to.left - parent.left}px`;
  root.style.right = `${parent.right - to.right}px`;
  root.style.bottom = `${parent.bottom - to.bottom}px`;
  /* The height itself is animated, not a clip over a tall box: a clip-path cuts the sheet's own box-shadow away, so
     the shadow vanished for the whole move (2026-12-28). The list is still pinned to the tall height, so the messages
     are already drawn in the part the sheet opens. */
  const run = root.animate([{ height: `${from.height}px` }, { height: `${to.height}px` }], { duration, easing, fill: "backwards" });
  glideSpan.current = { from: from.height, to: to.height, progress: () => (run.effect?.getComputedTiming().progress ?? 1) };
  follow();
  /* A glide that never reports finishing (its run replaced mid-flight, or the finish handler bailing on a finger that
     has since gone) used to leave the sheet stuck at an in-between height with data-gliding still on. Whatever
     happens, once the animation's time is up and no finger owns the sheet, it settles. */
  const guard = window.setTimeout(() => {
    if (gliding.current && !sheetDrag.current?.active) { stopMoving(root); lastBox.current = root.getBoundingClientRect(); }
  }, duration + 250);
  const done = () => {
    // A cancelled run reports late; by then a newer one (or a finger) may own the sheet.
    if (sheetDrag.current?.active) return;
    /* Only another glide of the sheet holds this one back: getAnimations() with subtree (the default) would count the
       working mark breathing or a streaming word landing under the sheet, and the sheet would never settle while
       Autora was working. */
    if (root.getAnimations({ subtree: false }).some((a) => a !== run && a.playState === "running")) return;
    window.clearTimeout(guard);
    glideSpan.current = null;
    stopMoving(root);
    lastBox.current = root.getBoundingClientRect();
  };
  run.onfinish = done;
  run.oncancel = done;
  const clear = () => { root.style.removeProperty("clip-path"); };
  return () => { window.clearTimeout(guard); glideSpan.current = null; clear(); run.cancel(); };
}
