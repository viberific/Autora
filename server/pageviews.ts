/**
 * The windows showing one browser page: what each draws it with (a live copy of its DOM, or pictures) and the room each has for it.
 *
 * Every window says both when it opens, when they change and every so often after (`useViewLease`, src/lib/pageRoom.ts); one that goes
 * without a word (a closed laptop, a phone out of reach) lapses. `LiveBrowser` (browser.ts) asks two things of it: whether anyone
 * needs pictures, and what size the page is to be.
 *
 * The page takes the shape of the window showing it: a phone's own size on a phone. The window that said its room last has it; when it
 * goes, the one before it, and with none left the page is its usual size again, so a phone that is put away does not leave a
 * computer with a phone's page.
 */
export type Size = { width: number; height: number };
type View = "mirror" | "picture";

/** A size a page can be laid out in. */
export const sizeFor = (s: Size): Size => ({
  width: Math.max(240, Math.min(2560, Math.round(s.width))),
  height: Math.max(240, Math.min(2560, Math.round(s.height))),
});

/** How long a window's word holds. It says it again well within this. */
const LEASE_MS = 40_000;

export class PageViews {
  private views = new Map<string, { mode: View; at: number; room: Size | null; roomAt: number }>();
  /** The size chosen for the page (the app window's Phone, Tablet or Desktop size), or null for the room each window has. */
  private chosen: Size | null = null;

  constructor(private readonly usual: Size, private readonly now: () => number = Date.now) {}

  /** A window says how it draws the page and the room it has. True when it is new here, or draws it another way than before. */
  say(viewer: string, mode: View, said: Size | null): boolean {
    const id = viewer.slice(0, 64) || "anon", now = this.now();
    const was = this.views.get(id), room = said && sizeFor(said);
    const same = was?.room?.width === room?.width && was?.room?.height === room?.height;
    this.views.set(id, { mode, at: now, room, roomAt: was && same ? was.roomAt : now });
    return was?.mode !== mode;
  }

  drop(viewer: string) { this.views.delete(viewer.slice(0, 64)); }
  clear() { this.views.clear(); }
  choose(size: Size | null) { this.chosen = size && sizeFor(size); }

  /** Whether a window draws a live copy. */
  mirrored(): boolean { return this.live().some((v) => v.mode === "mirror"); }
  /** Whether every window there is draws a live copy, so none needs a picture. */
  allMirrored(): boolean { const all = this.live(); return all.length > 0 && all.every((v) => v.mode === "mirror"); }

  /** The size the page is to be now. */
  size(): Size {
    if (this.chosen) return this.chosen;
    let want = this.usual, newest = 0;
    for (const v of this.live()) if (v.room && v.roomAt > newest) { want = v.room; newest = v.roomAt; }
    return want;
  }

  private live() {
    const now = this.now();
    for (const [id, v] of this.views) if (now - v.at > LEASE_MS) this.views.delete(id);
    return [...this.views.values()];
  }
}
