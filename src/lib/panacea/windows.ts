/**
 * App windows on the canvas (docs/PANACEA-GAPS.md, G2): where each one is, how big, and in front of which. The person
 * moves, sizes, maximises and raises them by hand; the agent does the same through `panacea_arrange`. Both write here,
 * so a reload keeps every window where it was and the agent can see the layout it is working in.
 *
 * Pure: shared by the server and the page.
 */
import { pieceMode, WORKSPACE_MODES, type WorkspaceMode } from "../workspace";

export interface Box { x: number; y: number; w: number; h: number }

/** One app window's place: `id` is `engine:<mode>` as the board names it. `was` is the box it had before it was maximised. */
export interface WinBox extends Box {
  id: string;
  /** Stacking: the higher is in front. */
  z: number;
  was?: Box;
}

const MAX_WINDOWS = 16;
/** The canvas grid a new window's corner lands on (canvas.ts GRID). */
const SNAP = 16;

export const WIN_MIN = { w: 320, h: 240 };
const LIMIT = 100_000;

const num = (v: unknown, fallback: number, lo = -LIMIT, hi = LIMIT) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);
const readBox = (raw: unknown): Box | null => {
  const r = raw as Record<string, unknown> | null;
  return r && typeof r === "object" ? { x: num(r.x, 0), y: num(r.y, 0), w: num(r.w, 640, 120, 8000), h: num(r.h, 480, 120, 8000) } : null;
};

/** The window ids a canvas can hold: an app other than the canvas itself. */
const MODES = (Object.keys(WORKSPACE_MODES) as WorkspaceMode[]).filter((m) => m !== "panacea");
const windowId = (mode: WorkspaceMode) => `engine:${mode}`;
/** The app a window id is of: `engine:pages`, or `engine:pages~2` for a second document (CV-16; only Pages has more than one). */
const modeOf = (id: string): WorkspaceMode | null => {
  if (!id.startsWith("engine:")) return null;
  const key = id.slice(7);
  const mode = pieceMode(key);
  if (!mode || mode === "panacea") return null;
  return key === mode || (mode === "pages" && /^pages~[2-9]$/.test(key)) ? mode : null;
};

export function readWindows(raw: unknown): WinBox[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WinBox[] = [];
  for (const item of raw.slice(0, MAX_WINDOWS)) {
    const r = item as Record<string, unknown> | null;
    const id = typeof r?.id === "string" ? r.id : "";
    const box = readBox(item);
    if (!box || !modeOf(id) || seen.has(id)) continue;
    seen.add(id);
    const was = readBox(r?.was);
    out.push({ id, ...box, z: num(r?.z, out.length, 0, 1_000_000), ...(was ? { was } : {}) });
  }
  return out;
}

/** The window an agent means by a word: a mode id (`studio`), the window's name (`Music`, `3D`) or its board id. */
export function windowNamed(word: unknown): string | null {
  const s = String(word ?? "").trim().toLowerCase();
  if (!s) return null;
  // A second document's window: `pages~2`, `engine:pages~2` or "Documents 2" (CV-16).
  const nth = /^(.+?)(?:~|\s+)([2-9])$/.exec(s);
  if (nth && windowNamed(nth[1]) === "engine:pages") return `engine:pages~${nth[2]}`;
  const mode = MODES.find((m) => m === s || WORKSPACE_MODES[m].name.toLowerCase() === s || windowId(m) === s);
  return mode ? windowId(mode) : null;
}

export const windowTitle = (id: string): string => {
  const m = modeOf(id);
  const slot = /~(\d+)$/.exec(id)?.[1];
  return m ? `${WORKSPACE_MODES[m].name}${slot ? ` ${slot}` : ""}` : id;
};

/** The topmost z, and one above it: what a window raised to the front takes. */
const frontZ = (windows: readonly WinBox[]) => windows.reduce((m, w) => Math.max(m, w.z), 0) + 1;

/** Sets one window's box (adding it if the canvas had none), raising it if it is not already in front. */
export function placeWindow(windows: WinBox[], id: string, box: Partial<Box>, opts: { front?: boolean } = {}): WinBox | null {
  if (!modeOf(id)) return null;
  let w = windows.find((x) => x.id === id);
  if (!w) {
    if (windows.length >= MAX_WINDOWS) return null;
    w = { id, x: 0, y: 0, w: 1056, h: 740, z: frontZ(windows) };
    windows.push(w);
  }
  if (box.x !== undefined) w.x = num(box.x, w.x);
  if (box.y !== undefined) w.y = num(box.y, w.y);
  if (box.w !== undefined) w.w = num(box.w, w.w, WIN_MIN.w, 8000);
  if (box.h !== undefined) w.h = num(box.h, w.h, WIN_MIN.h, 8000);
  if (opts.front) w.z = frontZ(windows.filter((x) => x !== w));
  return w;
}

/** Brings a window to the front; false when it was in front already (nothing to write). */
export function raise(windows: WinBox[], id: string): boolean {
  const w = windows.find((x) => x.id === id);
  if (!w) return false;
  const top = frontZ(windows.filter((x) => x !== w));
  if (w.z >= top) return false;
  w.z = top;
  return true;
}

/** Maximises a window to a room, remembering what it was; again (or `restore`), and it is given back. */
export function maximise(windows: WinBox[], id: string, room: { w: number; h: number }, pad = 16, to?: "max" | "restore"): "maximised" | "restored" | null {
  const w = windows.find((x) => x.id === id);
  if (!w) return null;
  if (w.was && to !== "max") {
    Object.assign(w, w.was);
    delete w.was;
    return "restored";
  }
  if (to === "restore") return null;
  if (!w.was) w.was = { x: w.x, y: w.y, w: w.w, h: w.h };
  w.w = Math.max(WIN_MIN.w, room.w - pad * 2);
  w.h = Math.max(WIN_MIN.h, room.h - pad * 2);
  w.z = frontZ(windows.filter((x) => x !== w));
  return "maximised";
}

/**
 * Lays boxes out in rows with a gap between, none over another, keeping their order (top to bottom, then left to right)
 * and their sizes. `width` is how wide a row may be before the next begins. Returns the new place of each, by id.
 */
export function tidy(items: ReadonlyArray<Box & { id: string }>, opts: { x?: number; y?: number; width?: number; gap?: number } = {}): Map<string, { x: number; y: number }> {
  const gap = opts.gap ?? 40;
  const width = Math.max(opts.width ?? 2400, 400);
  const startX = opts.x ?? Math.min(0, ...items.map((i) => i.x));
  const startY = opts.y ?? Math.min(0, ...items.map((i) => i.y));
  const order = [...items].sort((a, b) => Math.round(a.y / 200) - Math.round(b.y / 200) || a.x - b.x || a.id.localeCompare(b.id));
  const out = new Map<string, { x: number; y: number }>();
  let x = startX, y = startY, row = 0;
  for (const it of order) {
    if (x > startX && x + it.w > startX + width) { x = startX; y += row + gap; row = 0; }
    out.set(it.id, { x, y });
    x += it.w + gap;
    row = Math.max(row, it.h);
  }
  return out;
}

/** The windows in words, for the agent: where each is and which is in front. */
export function describeWindows(windows: readonly WinBox[]): string {
  if (!windows.length) return "";
  const front = [...windows].sort((a, b) => b.z - a.z);
  return `Windows (front first): ${front.map((w) => `${windowTitle(w.id)} ${w.w}x${w.h} at ${w.x},${w.y}${w.was ? " (maximised)" : ""}`).join("; ")}.`;
}

/** Where a new window goes (S-C5, S-C4): somewhere clear of every piece. While Autora frames the canvas, the clear place
    that keeps the work closest together, so showing all of it stays readable; once the person holds the camera, the clear
    place that shows most in their view, so the window lands where it is seen and the camera stays theirs. The places
    tried are the windows' own grid and the spots beside the work there is. */
export function freePlace(taken: readonly Box[], size: { w: number; h: number }, count: number,
  view: Box | null): { x: number; y: number } {
  const gap = 48;
  const hits = (x: number, y: number) => taken.some((b) => x < b.x + b.w + gap / 2 && x + size.w + gap / 2 > b.x && y < b.y + b.h + gap / 2 && y + size.h + gap / 2 > b.y);
  const grid = (slot: number) => ({ x: -(slot % 3 + 1) * 1200, y: Math.floor(slot / 3) * 920 });
  const tries: { x: number; y: number }[] = [];
  for (let slot = count; slot < count + 60; slot++) tries.push(grid(slot));
  if (taken.length) {
    const x0 = Math.min(...taken.map((b) => b.x)), y0 = Math.min(...taken.map((b) => b.y));
    const x1 = Math.max(...taken.map((b) => b.x + b.w)), y1 = Math.max(...taken.map((b) => b.y + b.h));
    tries.push({ x: x1 + gap, y: y0 }, { x: x0 - gap - size.w, y: y0 }, { x: x0, y: y1 + gap }, { x: x0, y: y0 - gap - size.h });
    for (const b of taken) tries.push({ x: b.x + b.w + gap, y: b.y }, { x: b.x - gap - size.w, y: b.y }, { x: b.x, y: b.y + b.h + gap });
  }
  if (view) {
    const cx = view.x + Math.max(0, (view.w - size.w) / 2), cy = view.y + Math.max(0, (view.h - size.h) / 2);
    tries.push({ x: cx, y: cy }, { x: view.x + gap, y: view.y + gap }, { x: view.x + view.w - size.w - gap, y: view.y + gap },
      { x: view.x + gap, y: view.y + view.h - size.h - gap }, { x: view.x + view.w - size.w - gap, y: view.y + view.h - size.h - gap });
  }
  const free = tries.map((t) => ({ x: Math.round(t.x / SNAP) * SNAP, y: Math.round(t.y / SNAP) * SNAP })).filter((t) => !hits(t.x, t.y));
  if (!free.length) return grid(count);
  const seen = (t: { x: number; y: number }) => view ? Math.max(0, Math.min(t.x + size.w, view.x + view.w) - Math.max(t.x, view.x)) * Math.max(0, Math.min(t.y + size.h, view.y + view.h) - Math.max(t.y, view.y)) : 0;
  const spread = (t: { x: number; y: number }) => {
    if (!taken.length) return 0;
    const all = [...taken, { ...t, ...size }];
    return (Math.max(...all.map((b) => b.x + b.w)) - Math.min(...all.map((b) => b.x))) * (Math.max(...all.map((b) => b.y + b.h)) - Math.min(...all.map((b) => b.y)));
  };
  // Seen first (only once the camera is theirs), then closest together; a tie keeps the earlier try (the grid's order).
  return free.reduce((best, t) => (seen(t) - seen(best)) > 1 || (Math.abs(seen(t) - seen(best)) <= 1 && spread(t) < spread(best)) ? t : best);
}

/** The four sides of a piece, each with a link dot at its middle (the person, 2026-12-14; docs/PANACEA-SPEC.md S-L1). */
export const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];

/** The middle of one side of a box. */
export function sideMiddle(box: { x: number; y: number; w: number; h: number }, side: Side): { x: number; y: number } {
  if (side === "top") return { x: box.x + box.w / 2, y: box.y };
  if (side === "bottom") return { x: box.x + box.w / 2, y: box.y + box.h };
  if (side === "left") return { x: box.x, y: box.y + box.h / 2 };
  return { x: box.x + box.w, y: box.y + box.h / 2 };
}

/**
 * Where a link's line runs: from the middle of one of the source's sides to the middle of one of the receiver's, the pair
 * that face each other (a side the line leaves through, not across its own piece) and, among those, the closest.
 */
export function sideLink(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): { p: { x: number; y: number }; q: { x: number; y: number }; from: Side; to: Side } {
  const out: Record<Side, { x: number; y: number }> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
  let best: { p: { x: number; y: number }; q: { x: number; y: number }; from: Side; to: Side } | null = null;
  let bestCost = Infinity;
  for (const from of SIDES) for (const to of SIDES) {
    const p = sideMiddle(a, from), q = sideMiddle(b, to);
    const dx = q.x - p.x, dy = q.y - p.y;
    /* Leaving a side away from the other piece, or arriving at a side turned from the source, crosses a piece: allowed only
       when nothing better exists (pieces that overlap), so it costs extra rather than being refused. */
    const away = (dx * out[from].x + dy * out[from].y < 0 ? 1 : 0) + (dx * out[to].x + dy * out[to].y > 0 ? 1 : 0);
    const cost = Math.hypot(dx, dy) + away * 1e6;
    if (cost < bestCost) { bestCost = cost; best = { p, q, from, to }; }
  }
  return best!;
}
