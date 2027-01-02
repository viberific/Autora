import { useSyncExternalStore } from "react";
import type { PieceKey } from "./workspace";

/**
 * The editors' windows Autora has just changed: each glows for a moment where it stands on the canvas, as a photo or a table of the
 * canvas's own does (S-G7, AG-4). Read off the log as it arrives, never off a replay: what was done before the page opened is not news.
 */
const MODES: Record<string, string> = { "cad.command": "cad", "photo.command": "photo", "video.command": "video", "studio.command": "studio", "pdf.command": "pdf", "game.command": "game" };
const GLOW_MS = 2200;

const timers = new Map<PieceKey, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
let now: ReadonlySet<PieceKey> = new Set();
function put(next: Set<PieceKey>) { now = next; for (const l of [...listeners]) l(); }

/** The window an event says Autora changed, or null. */
export function touchedBy(e: { kind?: unknown; actor?: unknown; payload?: unknown }): PieceKey | null {
  if (e.actor !== "agent" || typeof e.kind !== "string") return null;
  const piece = (e.payload as { piece?: unknown } | null)?.piece;
  return e.kind === "office.command" ? (typeof piece === "string" ? piece : null) : MODES[e.kind] ?? null;
}

/** One event, as it arrives. */
export function noteTouched(e: { kind?: unknown; actor?: unknown; payload?: unknown }): void {
  const key = touchedBy(e);
  if (!key) return;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => { timers.delete(key); const next = new Set(now); next.delete(key); put(next); }, GLOW_MS));
  if (!now.has(key)) put(new Set([...now, key]));
}

const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** The windows glowing now. */
export const useTouched = (): ReadonlySet<PieceKey> => useSyncExternalStore(listen, () => now, () => now);
