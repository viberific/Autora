import { useCallback, useEffect, useRef, type RefObject } from "react";

/** How long a touch counts as still on the thread after the finger has gone. */
export const TOUCH_TAIL_MS = 260;

/**
 * A finger on the thread outranks the live edge.
 *
 * Following the bottom during a gesture is what the swipe at the end of a
 * working turn used to do: scroll events that had only gone a few pixels --
 * still inside the stick zone, so still "following" -- kept the thread
 * stuck, and every token, image or resize that landed while the finger was
 * moving scrolled it back to the bottom underneath it. The reader lost the
 * gesture and got a jitter instead, each yank feeding the next.
 *
 * So while a finger is down nothing moves the thread, and a drag that goes
 * up lets go of the live edge at any distance from the bottom, not just past
 * the stick zone. The flag is held a moment past the touch, because on a
 * phone the scroll keeps going after the finger has gone (momentum) and that
 * tail is the reader's too. One catch-up at the end: if the thread is still
 * following, it lands on the live edge where it would have been.
 */
export function useThreadTouch(stuckRef: { current: boolean }, toBottom: (how: ScrollBehavior) => void) {
  const finger = useRef(false);
  const fingerTimer = useRef<number | null>(null);

  const touchStart = useCallback(() => {
    if (fingerTimer.current !== null) {
      window.clearTimeout(fingerTimer.current);
      fingerTimer.current = null;
    }
    finger.current = true;
  }, []);

  const touchEnd = useCallback(() => {
    if (fingerTimer.current !== null) window.clearTimeout(fingerTimer.current);
    fingerTimer.current = window.setTimeout(() => {
      fingerTimer.current = null;
      finger.current = false;
      if (stuckRef.current) toBottom("auto");
    }, TOUCH_TAIL_MS);
  }, [stuckRef, toBottom]);

  useEffect(() => () => {
    if (fingerTimer.current !== null) window.clearTimeout(fingerTimer.current);
  }, []);

  return { finger, touchStart, touchEnd };
}

/**
 * A tap on the blank of the chat: a short, still touch (not a swipe that ends there, which is a scroll) on something that
 * is not a control, a link, a field, the words, or the menu card. That is the one gesture that brings the keyboard up on
 * a phone. Tracked on its own, never as a click handler on the thread: a click there cost the sheet drag its frames
 * (tests/ui-phone-sheet.test.ts), and a swipe that ended over the blank raised the keyboard at the end of every drag.
 */
export function useTapOnBlank(root: RefObject<HTMLElement | null>, focus: () => void, ready: boolean): void {
  const act = useRef(focus);
  act.current = focus;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = null;
      if (e.pointerType !== "touch" || e.button !== 0) return;
      const t = e.target as HTMLElement | null;
      if (!t || t.closest("button, a, input, textarea, select, [contenteditable], summary, .chat-menu, .msg-text")) return;
      down = { x: e.clientX, y: e.clientY, t: Date.now() };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || e.pointerType !== "touch") return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.t > 600) return;
      /* After the click, not during the lift: the browser's own click on a reply (which cannot take focus) blurs whatever
         had it, so a focus set here was undone a moment later. A tick later it sticks, and there is no click listener on
         the thread, which cost the sheet drag its frames (tests/ui-phone-sheet.test.ts). */
      window.setTimeout(() => {
        // A hold that already opened the menu is not a tap: the menu is up, and the keyboard waits for a tap away.
        if (document.querySelector(".chat-menu")) return;
        act.current();
      }, 60);
    };
    const cancel = () => { down = null; };
    el.addEventListener("pointerdown", onDown, { passive: true });
    el.addEventListener("pointerup", onUp, { passive: true });
    el.addEventListener("pointercancel", cancel, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", cancel);
    };
  }, [root, ready]);
}
