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

/** The part of a host a menu may sit in, in the host's own pixels: all of it, less what a phone's keyboard covers (S-F2). */
export function roomLeft(host: { top: number; height: number }, view?: { offsetTop: number; height: number } | null): { top: number; bottom: number } {
  if (!view) return { top: 0, bottom: host.height };
  return { top: Math.max(0, view.offsetTop - host.top), bottom: Math.min(host.height, view.offsetTop + view.height - host.top) };
}

/** Where a menu's top goes in the room it has: at the pointer, moved in from an edge; while its Ask Autora box is being typed
    in on a phone, in the middle of what the keyboard leaves, so the box and the menu are both in sight (the person, 2026-12-13). */
export function menuTop(y: number, h: number, room: { top: number; bottom: number }, typing = false): number {
  if (typing) return room.top + Math.max(8, (room.bottom - room.top - h) / 2);
  return Math.max(room.top + 8, Math.min(y, room.bottom - h - 8));
}
