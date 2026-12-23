import { useCallback, useEffect, useState } from "react";

/** Sent to the window when a phone's sheet has settled at a new height. The sheet lies over the canvas, so the board
    does not change size when it moves: this is how it learns the room above the sheet has. */
export const SHEET_MOVED = "autora:conversation-sheet";

/** The open heights of the phone's bottom sheet: a little (about a third of the screen: the message box and the last few
    messages), half and full. Closed (peek) is the retracted conversation. */
export type Sheet = "low" | "half" | "full";

/** One line of the retracted sheet's preview: who said it and a flat, markdown-free run of what they said. */
export type PreviewLine = { who: "You" | "Autora"; text: string };

/** The last `count` things said, oldest first, flattened to plain text for a clamped line. Empty turns are skipped. */
export function previewOf(turns: readonly { role: "user" | "agent"; text: string }[], count = 2): PreviewLine[] {
  const lines: PreviewLine[] = [];
  for (let i = turns.length - 1; i >= 0 && lines.length < count; i -= 1) {
    const text = turns[i].text
      .replace(/```[\s\S]*?```/g, " code ")
      .replace(/[`*_#>~|]+/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (text) lines.unshift({ who: turns[i].role === "user" ? "You" : "Autora", text: text.slice(0, 280) });
  }
  return lines;
}

const SHEET_KEY = "autora.chat.sheet";

function readSheet(): Sheet {
  try {
    const stored = localStorage.getItem(SHEET_KEY);
    return stored === "full" || stored === "half" ? stored : "low";
  } catch { return "low"; }
}

/** The person's chosen sheet height on a phone, remembered between visits. (How wide the conversation is on a desktop is one of the
    window's panes: lib/panes.ts.) */
export function useSheetHeight(): [Sheet, (next: Sheet) => void] {
  const [sheet, setSheetState] = useState<Sheet>(readSheet);
  const setSheet = useCallback((next: Sheet) => {
    setSheetState(next);
    try { localStorage.setItem(SHEET_KEY, next); } catch { /* not remembered */ }
  }, []);
  return [sheet, setSheet];
}

/** A window taller than it is wide, with no room for two columns: a tablet held upright. */
const UPRIGHT = "(max-width: 1179px) and (orientation: portrait)";

/** Whether the conversation stands along the foot of the page rather than at its left (docs/PANACEA-SPEC.md, S-C3d). A tablet whose
    keyboard makes the page shorter while something is typed (Android) has not been turned: that alone changes nothing. */
export function useAtFoot(): boolean {
  const [upright, setUpright] = useState(() => typeof matchMedia === "function" && matchMedia(UPRIGHT).matches);
  useEffect(() => {
    let width = window.innerWidth;
    const look = () => {
      const typing = matchMedia("(pointer: coarse)").matches && !!document.activeElement?.matches("input, textarea, iframe, [contenteditable]");
      if (typing && window.innerWidth === width) return;
      width = window.innerWidth;
      setUpright(matchMedia(UPRIGHT).matches);
    };
    window.addEventListener("resize", look);
    return () => window.removeEventListener("resize", look);
  }, []);
  return upright;
}
