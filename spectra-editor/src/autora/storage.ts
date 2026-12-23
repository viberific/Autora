/**
 * Storage, where the sandbox does not have any.
 *
 * The frame runs without an origin of its own, so touching `localStorage`
 * throws rather than returning null: Spectra's renderer keeps its theme, its
 * panel widths and its recent files there, and one throw on the way up stops
 * the whole app mounting. There is no real storage to be had in a frame like
 * this, so it is kept in memory for as long as the window is open -- which is
 * the lifetime these settings are read for anyway -- and the real thing is
 * used when it is there (the standalone development page).
 */

/**
 * What the page around the frame kept from earlier visits (src/lib/frameStore.ts in Autora): the menu's pins and the like,
 * given as this frame's name. Each `autora-` item written here is handed back to the page to keep, so the next visit starts
 * with it (docs/PANACEA-SPEC.md, S-M5, S-T4).
 */
/** Signatures the person saved: the page keeps them in this browser alone, as their dialog says, and gives them to no other editor. */
const SIGNATURES = "spectra-signatures";
const kept = (key: string) => key === SIGNATURES || /^autora-[\w.-]{1,80}$/.test(key);
function seeded(map: Map<string, string>): void {
  try {
    if (typeof window.name !== "string" || !window.name.startsWith("autora-store:")) return;
    const seed = JSON.parse(window.name.slice("autora-store:".length)) as unknown;
    if (!seed || typeof seed !== "object") return;
    for (const [k, v] of Object.entries(seed)) if (kept(k) && typeof v === "string") map.set(k, v);
  } catch {
    // Nothing kept.
  }
}
function handBack(key: string, value: string | null): void {
  if (window.parent === window || !kept(key)) return;
  window.parent.postMessage({ type: "autora:spectra:store", key, value }, location.origin);
}

function memoryStore(keep = false): Storage {
  const map = new Map<string, string>();
  if (keep) seeded(map);
  const store = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => { map.set(String(k), String(v)); if (keep) handBack(String(k), String(v)); },
    removeItem: (k: string) => { map.delete(k); if (keep) handBack(String(k), null); },
    clear: () => map.clear(),
  };
  return store as Storage;
}

/** One of the two storages, made safe to touch. */
function install(name: "localStorage" | "sessionStorage"): void {
  try {
    // Throws outright in a sandboxed frame; null in a browser where it is off.
    if (window[name]) return;
  } catch {
    // The sandbox case: fall through to the replacement.
  }
  try {
    Object.defineProperty(window, name, { value: memoryStore(name === "localStorage"), configurable: true });
  } catch {
    // A browser that will not let the property be replaced: the renderer's
    // reads will throw, and it says so where it uses them.
  }
}

export function installStorage(): void {
  install("localStorage");
  install("sessionStorage");
}
