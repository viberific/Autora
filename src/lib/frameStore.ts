/**
 * What an editor's frame remembers between reloads: its pins, what is used most and earlier asks (docs/PANACEA-SPEC.md,
 * S-M5, S-T4).
 *
 * The editors run in sandboxed frames with no origin of their own, so their `localStorage` is a stand-in kept in memory
 * (office/shim/common.js) and is gone on every reload. The page around them has real storage. So the frame hands each
 * `autora-` item it writes to the page, which keeps it under its own prefix, and the page gives the frame what it kept as
 * the frame's name when it draws it, which the frame reads before any of its own scripts ask for their pins.
 *
 * Only small items whose keys start with `autora-` are kept: a frame cannot fill the page's storage or reach any other key.
 */

const PREFIX = "autora-frame:";
/** What starts a frame's name when it carries what was kept. */
const SEED_MARK = "autora-store:";
const KEY = /^autora-[\w.-]{1,80}$/;
const MAX_VALUE = 4000;
const MAX_SEED = 32000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const local = (): Store | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

/** Whether a key a frame sent is one it may keep. */
const keepable = (key: unknown): key is string => typeof key === "string" && KEY.test(key);

/** Keep (or with `null`, forget) one item a frame wrote. Anything that is not a small `autora-` item is refused. */
export function keepFrameItem(key: unknown, value: unknown, store: Store | null = local()): boolean {
  if (!store || !keepable(key)) return false;
  if (value === null || value === undefined) { store.removeItem(PREFIX + key); return true; }
  if (typeof value !== "string" || value.length > MAX_VALUE) return false;
  try { store.setItem(PREFIX + key, value); return true; } catch { return false; }
}

/** The frame's name: everything kept, for the frame to start with, or "" when nothing is. `once` is for this frame alone, and is not kept. */
export function frameSeed(store: Store | null = local(), once: Record<string, string> = {}): string {
  const kept: Record<string, string> = { ...once };
  let size = 0;
  for (let i = 0; store && i < store.length; i += 1) {
    const k = store.key(i);
    if (!k || !k.startsWith(PREFIX)) continue;
    const key = k.slice(PREFIX.length);
    const value = store.getItem(k);
    if (!keepable(key) || value === null) continue;
    size += key.length + value.length;
    if (size > MAX_SEED) break;
    kept[key] = value;
  }
  return Object.keys(kept).length ? SEED_MARK + JSON.stringify(kept) : "";
}

/** Keep an item a frame wrote, here and on the server, so the same person's other browsers start with it too (MN-2). */
export function keepAndShare(key: unknown, value: unknown): boolean {
  const kept = keepFrameItem(key, value);
  if (kept) {
    void fetch("/api/frame-store", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value: value ?? null }) })
      .catch(() => undefined);
  }
  return kept;
}

/** Take the server's items that this browser does not have yet (its own stay as they are); how many were taken. */
export function adoptFrameItems(items: unknown, store: Store | null = local()): number {
  if (!store || !items || typeof items !== "object" || Array.isArray(items)) return 0;
  let taken = 0;
  for (const [key, value] of Object.entries(items)) {
    if (!keepable(key) || typeof value !== "string" || value.length > MAX_VALUE || store.getItem(PREFIX + key) !== null) continue;
    try { store.setItem(PREFIX + key, value); taken += 1; } catch { break; }
  }
  return taken;
}

/** Once, as the page starts: what the server keeps for the frames, for a browser that has not seen it. */
export async function pullFrameStore(): Promise<void> {
  try {
    const res = await fetch("/api/frame-store");
    if (res.ok) adoptFrameItems(((await res.json()) as { items?: unknown }).items);
  } catch { /* the browser's own items still work */ }
}
