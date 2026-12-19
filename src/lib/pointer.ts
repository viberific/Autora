/**
 * Following one pointer from a press to its release, on the element that captured it. A drag that listened only for
 * `pointerup` stayed attached when the browser cancelled the pointer instead (a touch turned into a scroll, a system
 * gesture, the window losing focus): its move handler kept running and whatever it held (Panacea's `hold`) was never let go.
 */
export function followPointer(el: Element, move: (e: PointerEvent) => void, done?: () => void): void {
  const onMove = (e: Event) => move(e as PointerEvent);
  const end = () => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", end);
    el.removeEventListener("pointercancel", end);
    done?.();
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}
