/**
 * Which of the windows open beside the chat is shown, and the order of their tabs: plain functions, so the rule can be
 * read and tested without App around it (useSideWindow.ts holds the state they are asked with).
 */
import type { WorkspaceMode } from "./workspace";

/** A window open beside the chat, and when it opened (or last changed, for the ones the agent works in). */
export interface OpenWindow { pane: WorkspaceMode; since: number }

/** The tabs' settled order, so they do not move about as windows open: every kind of window, once. */
const TAB_ORDER: readonly WorkspaceMode[] = [
  "widget", "pdf", "video", "cad", "game", "phone", "photo", "studio", "panacea", "pages", "sheets", "slides", "browser", "app",
];

/** One tab per open window, in the settled order, shown even when there is only one: a window never disappears from
    under the person. */
export function tabsOf(open: readonly OpenWindow[]): WorkspaceMode[] {
  return TAB_ORDER.filter((pane) => open.some((w) => w.pane === pane));
}

interface PaneChoice {
  /** What is open, in the order ties are settled: a later kind wins a tie (the more specific window). */
  open: readonly OpenWindow[];
  /** Follow is waiting while the person works in what it shows (CV-11). */
  yielding: boolean;
  /** The window shown last time, which stays put while Follow waits. */
  held: WorkspaceMode | null;
  /** Follow is on and not waiting. */
  followNow: boolean;
  /** The window the agent just changed (workspaceFocus.ts), shown while following. */
  changed: WorkspaceMode | null;
  /** The window the agent is working in now (followPane.ts), when following. */
  worked: WorkspaceMode | null;
  /** The tab the person picked, which sticks until that window is put away. */
  picked: WorkspaceMode | null;
}

/**
 * The window shown: while Follow waits, the one the person is in; while following, the one the agent changed or is
 * working in; else the person's pick; else the newest. Null when nothing is open.
 */
export function choosePane(c: PaneChoice): WorkspaceMode | null {
  const isOpen = (pane: WorkspaceMode | null): pane is WorkspaceMode => pane !== null && c.open.some((w) => w.pane === pane);
  if (c.yielding && isOpen(c.held)) return c.held;
  if (c.followNow && isOpen(c.changed)) return c.changed;
  if (isOpen(c.worked)) return c.worked;
  if (isOpen(c.picked)) return c.picked;
  return c.open.length ? c.open.reduce((best, w) => (w.since >= best.since ? w : best)).pane : null;
}
