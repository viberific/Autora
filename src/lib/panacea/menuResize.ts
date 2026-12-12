/**
 * A menu closes when the screen is resized (docs/PANACEA-SPEC.md S-M4), because it was placed for the old size. On a touch
 * screen only a change of width counts: the keyboard coming up, or a phone's address bar sliding away, changes the height
 * and must not close a menu the person is typing into.
 */
export function closeOnResize(close: () => void, win: Pick<Window, "innerWidth" | "addEventListener" | "removeEventListener" | "matchMedia"> = window): () => void {
  const width = win.innerWidth;
  let touch = false;
  try { touch = win.matchMedia("(pointer: coarse)").matches; } catch { /* no media queries: a desktop */ }
  const resized = () => { if (!touch || win.innerWidth !== width) close(); };
  win.addEventListener("resize", resized);
  return () => win.removeEventListener("resize", resized);
}
