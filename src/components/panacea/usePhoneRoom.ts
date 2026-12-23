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
    const measure = () => setSize((was) => {
      const now = phoneRoom(el, was);
      // A piece's own size is not changed by a few pixels; what fills all of the room follows it exactly.
      if (!was || was.width !== now.width || Math.abs(was.height - now.height) >= 8) return now;
      return Math.abs(was.whole - now.whole) < 1 ? was : { ...was, whole: now.whole };
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener(SHEET_MOVED, measure);
    return () => { observer.disconnect(); window.removeEventListener(SHEET_MOVED, measure); };
  }, [root, phone]);
  return size;
}
