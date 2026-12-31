import { useCallback, useRef } from "react";
import { scrubField, type Scrub } from "../frames/scrub";

/** A number field that a finger slides along (frames/scrub.ts): give what is returned to the input as its `ref`. */
export function useScrub(of: Scrub): (field: HTMLInputElement | null) => void {
  const latest = useRef(of), off = useRef<(() => void) | null>(null);
  latest.current = of;
  return useCallback((field) => {
    off.current?.();
    off.current = field ? scrubField(field, () => latest.current) : null;
  }, []);
}
