import { useEffect, useState, type RefObject } from "react";
import { phoneRoom, type PhoneRoom } from "../../lib/frameCoordinates";
import { SHEET_MOVED } from "./chatLayout";

/** The room a phone draws its pieces to, measured with the conversation at rest: opening it never resizes the work, and the keyboard does
    only for a piece that is being typed in (lib/frameCoordinates.ts, phoneRoom). Null on a larger screen. */
export function usePhoneRoom(root: RefObject<HTMLElement | null>, phone: boolean): PhoneRoom | null {
  const [size, setSize] = useState<PhoneRoom | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!phone || !el) { setSize(null); return; }
    const measure = () => {
      /* While the sheet is being pulled or glided, the focused card's height is written straight to the board as
         --flow-card-h (ConversationFlow.tsx): re-rendering the board on every frame of the move is what made the drag
         choppy. It is measured again when the sheet settles. */
      const sheet = document.querySelector(".conversation-flow.is-sheet");
      if (sheet && "gliding" in (sheet as HTMLElement).dataset) return;
      setSize((was) => {
        const now = phoneRoom(el, was);
        // A piece's own size is not changed by a few pixels; what fills all of the room follows it exactly.
        if (!was || was.width !== now.width || Math.abs(was.height - now.height) >= 8) return now;
        return Math.abs(was.whole - now.whole) < 1 ? was : { ...was, whole: now.whole };
      });
      };
    measure();
    /* The sheet says it has settled on the frame the glide ends. Measuring the room and re-rendering the board on that
       frame stalled the last frames of every move (measured: a 134ms frame under a 4x throttle, 564ms into a 645ms
       glide). Wait until the sheet has been still for a moment instead. */
    let still = 0, drawn = 0;
    /* Not while the sheet is still moving: re-rendering the board mid-glide is the stall this is here to avoid. It is
       measured once the sheet has stopped moving and then been still for a moment. */
    const later = () => {
      const sheet = document.querySelector(".conversation-flow.is-sheet");
      if (sheet && "gliding" in (sheet as HTMLElement).dataset) { still = window.setTimeout(later, 80); return; }
      /* With the next picture of the screen, as the observer below does. Between two of them the page can have a size it does not keep (a phone
         turned and turned back at once): nothing says that it went, and the work stayed at that size. */
      drawn = requestAnimationFrame(measure);
    };
    const measureWhenStill = () => { window.clearTimeout(still); cancelAnimationFrame(drawn); still = window.setTimeout(later, 140); };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener(SHEET_MOVED, measureWhenStill);
    return () => { window.clearTimeout(still); cancelAnimationFrame(drawn); observer.disconnect(); window.removeEventListener(SHEET_MOVED, measureWhenStill); };
  }, [root, phone]);
  return size;
}
