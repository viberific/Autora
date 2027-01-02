import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

/** Sent to the window when a phone's sheet has settled at a new height. The sheet lies over the canvas, so the board
    does not change size when it moves: this is how it learns the room above the sheet has. */
export const SHEET_MOVED = "autora:conversation-sheet";

/** Sent to the window when a menu docked on a phone (menuDock.ts) leaves an open conversation this much height, in pixels, or gives it all
    back (null): the sheet glides to it (sheetMotion.ts). */
const SHEET_ROOM = "autora:sheet-room";
let sheetRoom: number | null = null;
export const sheetRoomNow = (): number | null => sheetRoom;
export function leaveSheet(room: number | null): void {
  if (room === sheetRoom) return;
  sheetRoom = room;
  window.dispatchEvent(new Event(SHEET_ROOM));
}
export function onSheetRoom(heard: () => void): () => void {
  window.addEventListener(SHEET_ROOM, heard);
  return () => window.removeEventListener(SHEET_ROOM, heard);
}

/** The open heights of the phone's bottom sheet: half and full. Closed (peek) is the retracted conversation. */
export type Sheet = "half" | "full";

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
    // "low" was the old in-between stop; it is gone, and a remembered one opens at half.
    return stored === "full" ? "full" : "half";
  } catch { return "half"; }
}

/* The sheet's height is a small store of its own, not app state: a level change used to re-render the whole app in the
   middle of the glide (measured: 137ms of one frame under a 4x throttle), which is what dropped frames on the flick from
   half to full. Only the sheet subscribes, so a move re-renders nothing else. */
let sheetNow: Sheet | null = null;
const sheetWatchers = new Set<() => void>();

/** The height the sheet is at, read without subscribing (a render that only needs it once). */
export function sheetHeight(): Sheet {
  if (sheetNow === null) sheetNow = readSheet();
  return sheetNow;
}

/** Sets the sheet's height: remembered, and told to the sheet alone. */
export function setSheetHeight(next: Sheet): void {
  if (next === sheetHeight()) return;
  sheetNow = next;
  try { localStorage.setItem(SHEET_KEY, next); } catch { /* not remembered */ }
  for (const tell of sheetWatchers) tell();
}

/** The person's chosen sheet height on a phone, remembered between visits. (How wide the conversation is on a desktop is one of the
    window's panes: lib/panes.ts.) */
export function useSheetHeight(): [Sheet, (next: Sheet) => void] {
  const [sheet, setSheetState] = useState<Sheet>(sheetHeight);
  useEffect(() => {
    const tell = () => setSheetState(sheetHeight());
    sheetWatchers.add(tell);
    tell();
    return () => { sheetWatchers.delete(tell); };
  }, []);
  return [sheet, setSheetHeight];
}

/* Whether the sheet is folded, answered at once for the sheet itself. App keeps the remembered answer (useSheetFolded
   below), but App's copy only arrives after a re-render of the whole app, and that re-render (measured: an 81ms React
   commit and 64ms of layout under a 4x throttle) landed on the first frames of every open and close from the strip. The
   sheet reads this instead, and App catches up once the sheet has come to rest. */
let foldedAtOnce: boolean | null = null;
const foldedWaiting = new Set<() => void>();

/** Whether the sheet was just folded or opened, before App has been told. Null when App's own answer stands. */
function foldedNow(): boolean | null {
  return foldedAtOnce;
}

/** Tells the sheet at once that it has been folded or opened, and nothing else. */
function setFoldedNow(next: boolean | null): void {
  if (next === foldedAtOnce) return;
  foldedAtOnce = next;
  for (const tell of foldedWaiting) tell();
}

/** The sheet's own answer to whether it is folded: immediate, and not App's. */
export function useFoldedNow(): boolean | null {
  const [now, setNow] = useState<boolean | null>(foldedNow);
  useEffect(() => {
    const tell = () => setNow(foldedNow());
    foldedWaiting.add(tell);
    tell();
    return () => { foldedWaiting.delete(tell); };
  }, []);
  return now;
}

/* A phone with a window open and nothing said yet keeps the sheet as a strip until the person asks for it (App's
   quietPhone). That ask used to be App state set on the tap, so the whole app re-rendered on the first frame of the
   opening (measured: a 71ms React commit and an 83ms frame at normal speed). The sheet is told at once here; App's own
   copy follows once the sheet has come to rest. */
let askedAtOnce = false;
const askedWaiting = new Set<() => void>();

/** Whether the sheet has been asked for, at once. */
export function sheetAskedNow(): boolean {
  return askedAtOnce;
}

/** Tells the sheet at once that it has been asked for. */
export function setSheetAskedNow(next: boolean): void {
  if (next === askedAtOnce) return;
  askedAtOnce = next;
  for (const tell of askedWaiting) tell();
}

/** The sheet's own answer to whether it has been asked for: immediate, and not App's. */
export function useSheetAskedNow(): boolean {
  const [now, setNow] = useState(askedAtOnce);
  useEffect(() => {
    const tell = () => setNow(sheetAskedNow());
    askedWaiting.add(tell);
    tell();
    return () => { askedWaiting.delete(tell); };
  }, []);
  return now;
}

/* Whether the canvas has nothing on it, said by the board (Board.tsx) and heard by the conversation alone: with no work to look at,
   the conversation has the room (docs/PANACEA-SPEC.md, S-C3d, S-F1a). */
let bare = false;
const bareWatchers = new Set<() => void>();
export function setCanvasBare(next: boolean): void {
  if (next === bare) return;
  bare = next;
  for (const tell of bareWatchers) tell();
}
const watchBare = (tell: () => void) => { bareWatchers.add(tell); return () => { bareWatchers.delete(tell); }; };
export const useCanvasBare = (): boolean => useSyncExternalStore(watchBare, () => bare, () => false);

const FOLDED_KEY = "autora.chat.folded";

function foldedIn(chat: string | null): boolean {
  try { return !!chat && localStorage.getItem(FOLDED_KEY) === chat; } catch { return false; }
}

/** Whether the phone's sheet is folded to its strip. The chat it was last folded in opens folded again: a page loaded anew does not
    spread the conversation over the work the person was in the middle of (docs/PANACEA-SPEC.md, S-F1a). */
export function useSheetFolded(chat: string | null): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [folded, setFoldedState] = useState(() => foldedIn(chat));
  const latest = useRef(folded);
  latest.current = folded;
  const owed = useRef<boolean | null>(null);
  /* The sheet is told at once (setFoldedNow) and App's own copy follows once the sheet has come to rest: App's re-render
     of the whole app is what landed on the first frames of every open and close from the strip (measured: an 81ms React
     commit and 64ms of layout under a 4x throttle). The sheet is right at once; App catches up a moment later. */
  // One function for good: App's effects hang on it, and one of them opens the conversation when it is taken down.
  const setFolded: Dispatch<SetStateAction<boolean>> = useCallback((next) => {
    const value = typeof next === "function" ? (next as (prev: boolean) => boolean)(latest.current) : next;
    owed.current = value;
    setFoldedNow(value);
  }, []);
  useEffect(() => {
    /* SHEET_MOVED is sent on every frame of a move, so App's copy is only taken once the sheet is at rest: taking it
       mid-glide re-rendered the whole app in the middle of the animation. */
    const settle = () => {
      const sheet = document.querySelector(".conversation-flow.is-sheet");
      if (sheet && "gliding" in (sheet as HTMLElement).dataset) return;
      if (owed.current === null) { setFoldedNow(null); return; }
      const value = owed.current;
      owed.current = null;
      /* Both updates in one deferred pass, so App's re-render of the whole app lands on the frame after the move rather
         than on the animation's last one (measured: 133ms under a 4x throttle), and the sheet never sees a frame where
         its own answer has gone but App's has not arrived. */
      window.setTimeout(() => { setFoldedState(value); setFoldedNow(null); }, 0);
    };
    window.addEventListener(SHEET_MOVED, settle);
    return () => window.removeEventListener(SHEET_MOVED, settle);
  }, []);
  const opened = useRef(false);
  useEffect(() => {
    if (!chat) return;
    const first = !opened.current;
    opened.current = true;
    // The page was opened with no chat in its address: which one it is was only known now.
    if (first && !folded && foldedIn(chat)) { setFolded(true); return; }
    try {
      if (folded) localStorage.setItem(FOLDED_KEY, chat);
      else if (foldedIn(chat)) localStorage.removeItem(FOLDED_KEY);
    } catch { /* not remembered */ }
  }, [chat, folded, setFolded]);
  return [folded, setFolded];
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
