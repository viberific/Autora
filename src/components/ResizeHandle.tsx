import { useCallback, useRef } from "react";

/**
 * The seam after a pane, to drag. A pointer takes hold of it (so the drag
 * carries on over a frame, which would otherwise swallow it), the arrow keys move
 * it, and a double click puts it back.
 */
export function ResizeHandle(props: {
  label: string;
  /** The width of the pane it sizes, the element before it, in pixels; its height, for a seam along the pane's top. */
  value: number;
  min: number;
  max: number;
  onChange: (px: number) => void;
  onReset: () => void;
  /** Which way a pull makes the pane larger: to the right, or up for a pane along the foot, whose seam is its top edge. */
  grows?: "right" | "up";
  className?: string;
}) {
  const { label, value, min, max, onChange, onReset, grows = "right", className = "" } = props;
  const up = grows === "up";
  const start = useRef<{ at: number; size: number } | null>(null);
  /** The pane's size as it is on screen: it may not have been set yet (a default is a range, not a number). */
  const sizeOf = useCallback((seam: Element) => {
    const box = seam.previousElementSibling?.getBoundingClientRect();
    return box ? Math.round(up ? box.height : box.width) : 0;
  }, [up]);

  const move = useCallback((e: React.PointerEvent) => {
    if (start.current) onChange(start.current.size + (up ? start.current.at - e.clientY : e.clientX - start.current.at));
  }, [up, onChange]);

  const end = useCallback((e: React.PointerEvent) => {
    /* What is kept is the width the person let go at, as it is on screen: a pane is never narrower than its own contents,
       so the number asked for can be less than what they saw, and the pane came back narrower after a reload. */
    if (start.current && (up ? e.clientY : e.clientX) !== start.current.at) {
      const seen = sizeOf(e.currentTarget);
      if (seen > 0) onChange(seen);
    }
    start.current = null;
    document.body.classList.remove("is-resizing", "is-resizing-up");
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already let go */ }
  }, [up, sizeOf, onChange]);

  return (
    <div
      className={`pane-handle${up ? " is-flat" : ""} ${className}`}
      role="separator"
      aria-orientation={up ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      title={`${label} (drag, or double-click to reset)`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start.current = { at: up ? e.clientY : e.clientX, size: sizeOf(e.currentTarget) || value };
        document.body.classList.add("is-resizing");
        if (up) document.body.classList.add("is-resizing-up");
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16, now = sizeOf(e.currentTarget) || value;
        if (e.key === (up ? "ArrowUp" : "ArrowRight")) { onChange(now + step); e.preventDefault(); }
        else if (e.key === (up ? "ArrowDown" : "ArrowLeft")) { onChange(now - step); e.preventDefault(); }
        else if (e.key === "Home") { onReset(); e.preventDefault(); }
      }}
    />
  );
}
