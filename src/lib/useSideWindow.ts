import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bucket } from "./derive";
import { setFollowing, useFollowing, useFollowYielding, yieldFollowing } from "./follow";
import { choosePane, type OpenWindow } from "./sideWindow";
import { pickSurfaces } from "./stage";
import type { WorkspaceMode } from "./workspace";

const PICKED_KEY = "autora.sidePane";

/**
 * Which window beside the chat is shown, with Follow (follow.ts) and the person's own pick. The window shown is the
 * newest, unless the person has picked a tab, and their pick sticks until that window is put away; while Follow is on,
 * the screen goes where the agent works (sideWindow.ts choosePane has the order).
 *
 * `worked` is asked only while following: the window the agent is working in now (followPane.ts lastWorkedPane).
 */
export function useSideWindow(open: readonly OpenWindow[], changed: WorkspaceMode | null, worked: () => WorkspaceMode | null) {
  const [picked, setPickedState] = useState<WorkspaceMode | null>(() => {
    try { return (localStorage.getItem(PICKED_KEY) as WorkspaceMode | null) || null; } catch { return null; }
  });
  // Remembered per browser, like the pane widths: a tab the person chose is still the one shown after a reload.
  const setPicked = useCallback((pane: WorkspaceMode | null) => {
    setPickedState(pane);
    try { if (pane) localStorage.setItem(PICKED_KEY, pane); else localStorage.removeItem(PICKED_KEY); } catch { /* not remembered */ }
  }, []);
  /* Follow: on by default, the screen goes where the agent works. Only the person turning it off (in the dock on a desktop,
     the pill in the header on a phone, or picking a tab themselves) keeps them where they are. */
  const following = useFollowing();
  /* Follow waits while the person works in what it shows (CV-11): it is still on, and carries on by itself afterwards. */
  const yielding = useFollowYielding();
  const followNow = following && !yielding;
  const held = useRef<WorkspaceMode | null>(null);
  const setFollow = useCallback((on: boolean) => {
    setFollowing(on);
    if (on) setPicked(null);
  }, [setPicked]);
  /* Picking a window shows it and holds Follow back while the person is there (CV-11); only the Follow switch turns
     Follow off (S-C1a): a pick that switched it off left it off for good. */
  const pickWindow = useCallback((pane: WorkspaceMode) => {
    setPicked(pane);
    held.current = pane;
    yieldFollowing();
  }, [setPicked]);
  /** A press or wheel on the window Follow shows holds Follow back; picking another window is the person's own pick. */
  const workIn = useCallback((mode: WorkspaceMode) => {
    if (following && mode === (held.current ?? "panacea")) yieldFollowing();
    else pickWindow(mode);
  }, [following, pickWindow]);
  const shown = choosePane({ open, yielding, held: held.current, followNow, changed, worked: followNow ? worked() : null, picked });
  held.current = shown;
  return { shown, following, yielding, setFollow, pickWindow, workIn };
}

/**
 * The newest explainer the agent drew. On a desktop it is a window of its own beside the chat, so a widget is never left
 * behind in a thread that has moved on since; a phone has one column and keeps it in the pinned view (stage.ts). A
 * recorded session is read, not watched, so its widgets stay in the thread (`live` false: none here).
 *
 * `since` is when it arrived, for the tab order (a widget that lands while another window is open takes the pane, the
 * way a page the agent opens does). `close` dismisses this one; the next widget opens a new one.
 */
export function useWidgetWindow(live: boolean, buckets: readonly Bucket[]) {
  const cell = useMemo(() => {
    if (!live) return null;
    const found = pickSurfaces(buckets, null, false).find((s) => s.kind === "widget");
    return found && found.cell.kind === "widget" ? found.cell : null;
  }, [live, buckets]);
  const [since, setSince] = useState(0);
  const [closed, setClosed] = useState<number | null>(null);
  const seq = cell ? cell.widget.seq : null;
  useEffect(() => {
    if (seq !== null) setSince(Date.now());
  }, [seq]);
  const close = useCallback(() => setClosed(seq), [seq]);
  return { widget: cell && cell.widget.seq !== closed ? cell : null, since, close };
}
