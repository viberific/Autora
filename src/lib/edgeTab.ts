/**
 * Where Autora's tab stands while a tool has the whole of a phone's screen (components/AutoraTab.tsx): against the left or the right edge of
 * what is left of the screen for the work, at a share of its height, so its place survives the phone turning, the keyboard and the
 * conversation coming in. It slides along the edge under a finger, and over to the other one; where it was left is kept for the next tool.
 */

/** How tall the tab is (`.autora-tab`). */
export const TAB_H = 56;
/** A finger must move this far before a press on the tab is a drag rather than a tap. */
export const TAB_SLOP = 6;

export interface EdgeSpot { side: "left" | "right"; at: number }

/** The first time: low on the right, under the thumb of the hand holding the phone, and clear of what tools have at their foot (a sheet's tabs). */
export const DEFAULT_SPOT: EdgeSpot = { side: "right", at: 0.84 };

/** The spot for a tab held at `x`, its top at `y`, in this room: the nearer edge, inside the room's height. */
export function spotAt(x: number, y: number, room: { left: number; top: number; width: number; height: number }): EdgeSpot {
  const along = room.height - TAB_H, at = along > 0 ? Math.min(1, Math.max(0, (y - room.top) / along)) : 0;
  return { side: x < room.left + room.width / 2 ? "left" : "right", at: Math.round(at * 1000) / 1000 };
}

const KEY = "autora.tab";

export function loadSpot(): EdgeSpot {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<EdgeSpot> | null;
    if (kept && (kept.side === "left" || kept.side === "right") && typeof kept.at === "number" && Number.isFinite(kept.at)) {
      return { side: kept.side, at: Math.min(1, Math.max(0, kept.at)) };
    }
  } catch { /* not kept in this browser: where it starts */ }
  return DEFAULT_SPOT;
}

export function saveSpot(spot: EdgeSpot) {
  try { localStorage.setItem(KEY, JSON.stringify(spot)); } catch { /* it lasts this visit */ }
}
