import { useSyncExternalStore } from "react";

/**
 * How wide the panes are on a desktop (the menu, the conversation), and whether the menu is folded to a strip of icons. Kept in this
 * browser (it is about this screen); a phone has one column, with the conversation in a sheet over it.
 */
export const RAIL = {
  min: 48, max: 520,
  /** Icons only: a square for each icon and its margins. */
  fallback: 48,
  /** Below this the labels do not fit, so the menu shows icons only. The
      labels need about 157px uncut, so a menu narrower than this is a strip of
      icons: at 120 the words appeared at a width they could not sit in, and the
      pane was dragged wide by its own content rather than by hand. */
  words: 128,
  /** What "show the whole menu" widens to. */
  whole: 132,
};
/** The conversation, set into the left of the chat page (docs/PANACEA-SPEC.md, S-C3d). `fallback` is its width on a laptop; it grows with
    a large screen, and is never wider than the work beside it (components/panacea/ConversationFlow.css). */
export const CHAT = { min: 340, max: 720, fallback: 360 };
/** The same, along the foot of a tablet held upright: its height. */
export const CHAT_FOOT = { min: 240, max: 900, fallback: 400 };

/* The menu is never folded away on a desktop any more: whole, or a strip of icons. An old `collapsed` in storage is ignored, and so is
   an old `chat`: the width of a column the page had long ago, before the conversation floated. */
type Panes = {
  rail: number | null;
  /** How wide the conversation is, and how tall where it stands along the foot; null until the person has pulled it. */
  column: number | null; foot: number | null;
  /** Folded to a strip of icons. */
  mini: boolean;
};

/* Until the person has chosen, a short or narrow screen starts with the menu as a strip of icons: the whole menu is 11% of
   a 1280 px window, and the work needs it more. Their own fold or unfold is remembered and wins from then on. */
const smallScreen = () => typeof window !== "undefined" && window.innerWidth > 680 && window.innerWidth < 1366;

const KEY = "autora.panes";
function read(): Panes {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Panes>;
    const num = (n: unknown, lo: number, hi: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null);
    return {
      rail: num(raw.rail, RAIL.min, RAIL.max), column: num(raw.column, CHAT.min, CHAT.max), foot: num(raw.foot, CHAT_FOOT.min, CHAT_FOOT.max),
      mini: typeof raw.mini === "boolean" ? raw.mini : smallScreen(),
    };
  } catch {
    return { rail: null, column: null, foot: null, mini: smallScreen() };
  }
}

let panes: Panes = read();
const listeners = new Set<() => void>();

function set(next: Partial<Panes>) {
  panes = { ...panes, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(panes)); } catch { /* this browser keeps nothing */ }
  for (const l of listeners) l();
}

const within = (px: number | null, { min, max }: { min: number; max: number }) => (px === null ? null : Math.min(max, Math.max(min, Math.round(px))));
export const setRailWidth = (px: number | null) => set({ rail: within(px, RAIL) });
/** null puts it back to its own size. */
export const setChatWidth = (px: number | null) => set({ column: within(px, CHAT) });
export const setChatHeight = (px: number | null) => set({ foot: within(px, CHAT_FOOT) });
export const setRailMini = (mini: boolean) => set({ mini });

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** One pane's number, by name: pulling one seam draws only what is as wide as it, not the whole app, for every pixel. */
export function usePane<K extends keyof Panes>(name: K): Panes[K] {
  return useSyncExternalStore(subscribe, () => panes[name], () => panes[name]);
}
