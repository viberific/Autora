import { useRef, type ReactNode } from "react";
import { useRaised } from "../../lib/topLayer";

/** A short list floating at a spot of the board, above everything on the page (lib/topLayer.ts). */
export function FloatingMenu({ x, y, className, label, children }: { x: number; y: number; className: string; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { from } = useRaised(box);
  return <div ref={box} className={className} role="menu" aria-label={label} style={{ left: from.x + x, top: from.y + y }}>{children}</div>;
}
