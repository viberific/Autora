import { useEffect, useRef } from "react";

/** Marks a box that scrolls sideways while there is more of it to the right (`data-more`), so its edge can fade there: a column cut off at
    the edge otherwise looks like the last one. Marked on the element itself: a table in a long conversation is not drawn again for it. */
export function useMore<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const look = () => box.toggleAttribute("data-more", box.scrollWidth - box.clientWidth - box.scrollLeft > 2);
    look();
    const sizes = new ResizeObserver(look);
    sizes.observe(box);
    if (box.firstElementChild) sizes.observe(box.firstElementChild);
    box.addEventListener("scroll", look, { passive: true });
    return () => { sizes.disconnect(); box.removeEventListener("scroll", look); };
  }, []);
  return ref;
}
