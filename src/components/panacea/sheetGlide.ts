/**
 * The sheet's glide between heights (ConversationFlow.tsx): the root's own box is animated from the one it was in to the
 * one it is in now, so the conversation slides rather than snaps. Split out of ConversationFlow so that component stays
 * under its function-size ceiling.
 */
interface GlideDeps {
  /** Records the surroundings once for the whole move. */
  startMoving: (root: HTMLElement) => void;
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
}

/** Animates the root from a box it was in to the one it is in now. Returns a way to stop it. */
export function glideSheet(root: HTMLElement, from: DOMRect, to: DOMRect, deps: GlideDeps): (() => void) | undefined {
  const { startMoving, follow, gliding, sheetDrag, stopMoving, lastBox } = deps;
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
  startMoving(root);
  const box = (r: DOMRect) => ({
    height: `${r.height}px`,
    left: `${r.left - parent.left}px`,
    right: `${parent.right - r.right}px`,
    bottom: `${parent.bottom - r.bottom}px`,
  });
  const run = root.animate([box(from), box(to)], { duration, easing });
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
    stopMoving(root);
    lastBox.current = root.getBoundingClientRect();
  };
  run.onfinish = done;
  run.oncancel = done;
  return () => { window.clearTimeout(guard); run.cancel(); };
}
