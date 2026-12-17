import { useEffect, useState } from "react";

/**
 * Themes, fonts, sizes and the corner widgets.
 *
 * There are two themes, both a slab of cleft slate: Charcoal (dark) and
 * Sandstone (light sand). A theme is a set of CSS custom properties keyed off
 * `data-theme` on <html> (see the "Themes" section of styles.css). Which one
 * is on is chosen by `mode` -- dark, light or auto -- and auto follows the
 * local clock: Sandstone by day (7am-7pm), Charcoal by night, so it is light
 * at 11am whatever the device is set to. A font is `data-font`. Two more
 * things are here because they are the same kind of choice:
 *
 *   - text size and icon size, as multipliers -- `--ts` and `--is` on <html>,
 *     which every font-size in styles.css and every icon in Icons.tsx read.
 *     Two controls rather than one because a phone wants bigger text without
 *     cartoon icons, and a desktop often wants the opposite.
 *   - how wide the text column runs (`data-col`), and which of the app's
 *     pages are pinned to the four corners of the conversation pane (`dock`).
 *
 * The whole lot is saved on the server so it follows you between devices, and
 * cached in this browser so the right sizes are there on the very first paint
 * rather than after a fetch.
 */

export type ThemeId = "charcoal" | "sandstone";
export type ModeId = "dark" | "light" | "auto";
export type FontId = "inter" | "system" | "rounded" | "mono";
export type TextSizeId = "small" | "default" | "large" | "largest";
export type IconSizeId = TextSizeId;
/** How wide the conversation runs inside its pane. `comfort` is the default
    the stylesheet already picks per window width. */
export type ColumnId = "comfort" | "wide" | "fill";

export const THEMES: { id: ThemeId; label: string; swatch: [string, string, string] }[] = [
  { id: "charcoal", label: "Charcoal", swatch: ["#f1ede5", "#a79f92", "#191a1c"] },
  { id: "sandstone", label: "Sandstone", swatch: ["#35312d", "#7b746a", "#f1ece3"] },
];

/** Which of the two is on. Auto follows the local clock: day is Sandstone, night is Charcoal. */
export const MODES: { id: ModeId; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Sandstone by day, Charcoal by night (7am to 7pm)" },
  { id: "light", label: "Light", hint: "Sandstone" },
  { id: "dark", label: "Dark", hint: "Charcoal" },
];

/** Auto's day window, in the device's own local hours: 7am up to 7pm is light. */
export const AUTO_DAY_START = 7;
export const AUTO_DAY_END = 19;

/** True when the local clock is in the night span that auto shows Charcoal in. */
export function clockNight(now: Date = new Date()): boolean {
  const h = now.getHours();
  return h < AUTO_DAY_START || h >= AUTO_DAY_END;
}

/** The theme a mode shows right now; auto reads the local clock, not the device. */
export function themeForMode(mode: ModeId, night = clockNight()): ThemeId {
  if (mode === "dark") return "charcoal";
  if (mode === "light") return "sandstone";
  return night ? "charcoal" : "sandstone";
}

export const FONTS: { id: FontId; label: string; family: string }[] = [
  { id: "inter", label: "Inter", family: "Inter" },
  { id: "system", label: "System", family: "system-ui" },
  { id: "rounded", label: "Rounded", family: "Nunito" },
  { id: "mono", label: "Mono", family: "JetBrains Mono" },
];

/** Modest steps on purpose: past about 1.25 the fixed-height rows in the
    sidebar and the cards start to clip rather than grow. */
export const TEXT_SIZES: { id: TextSizeId; label: string; scale: number }[] = [
  { id: "small", label: "Small", scale: 0.9 },
  { id: "default", label: "Default", scale: 1 },
  { id: "large", label: "Large", scale: 1.12 },
  { id: "largest", label: "Largest", scale: 1.25 },
];

export const ICON_SIZES: { id: IconSizeId; label: string; scale: number }[] = [
  { id: "small", label: "Small", scale: 0.85 },
  { id: "default", label: "Default", scale: 1 },
  { id: "large", label: "Large", scale: 1.18 },
  { id: "largest", label: "Largest", scale: 1.35 },
];

export const COLUMNS: { id: ColumnId; label: string; hint: string }[] = [
  { id: "comfort", label: "Comfort", hint: "Around 900-1220px, following the window" },
  { id: "wide", label: "Wide", hint: "Up to 1400px, less empty margin on a big screen" },
  { id: "fill", label: "Fill", hint: "As wide as the pane allows" },
];

/** The four corners of the conversation pane a widget can be pinned to. */
export type DockSlot = "tl" | "tr" | "bl" | "br";

export const DOCK_SLOTS: { id: DockSlot; label: string; where: string }[] = [
  { id: "tl", label: "Top left", where: "top left" },
  { id: "tr", label: "Top right", where: "top right" },
  { id: "bl", label: "Bottom left", where: "bottom left" },
  { id: "br", label: "Bottom right", where: "bottom right" },
];

export type DockWidgetId =
  | "none" | "system" | "usage" | "schedules" | "mind"
  | "artifacts" | "sessions" | "integrations" | "settings";

/** Each widget is a small version of a page in the rail, and clicking it opens
    that page -- so the corner is a shortcut as well as a glance. */
export const DOCK_WIDGETS: { id: DockWidgetId; label: string; hint: string }[] = [
  { id: "none", label: "Empty", hint: "Nothing pinned" },
  { id: "system", label: "System", hint: "Processor, memory and disk" },
  { id: "usage", label: "Usage", hint: "What this month has cost" },
  { id: "schedules", label: "Automations", hint: "What is running, and what is next" },
  { id: "mind", label: "Mind", hint: "The last thing it remembered" },
  { id: "artifacts", label: "Artifacts", hint: "How many files, newest first" },
  { id: "sessions", label: "Sessions", hint: "Recent conversations" },
  { id: "integrations", label: "Integrations", hint: "MCP servers and their health" },
  { id: "settings", label: "Settings", hint: "Shortcuts to Appearance, keys and voice" },
];

export type DockConfig = Record<DockSlot, DockWidgetId>;

export type Appearance = {
  /** The theme actually on the page, resolved from `mode`. */
  theme: ThemeId;
  /** What the person chose: dark, light or auto (the default). */
  mode: ModeId;
  font: FontId;
  text: TextSizeId;
  icons: IconSizeId;
  column: ColumnId;
  dock: DockConfig;
};

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "charcoal",
  mode: "auto",
  font: "inter",
  text: "default",
  icons: "default",
  column: "comfort",
  dock: { tl: "none", tr: "none", bl: "none", br: "none" },
};

const KEY = "autora.appearance";

const idIn = <T extends string>(list: { id: T }[], v: unknown, fallback: T): T =>
  (list.some((x) => x.id === v) ? (v as T) : fallback);

const one = <T extends string>(list: { id: T }[], v: unknown): T | null =>
  (list.some((x) => x.id === v) ? (v as T) : null);

const scaleOf = (list: { id: string; scale: number }[], id: string) =>
  list.find((x) => x.id === id)?.scale ?? 1;

export const textScale = (id: TextSizeId) => scaleOf(TEXT_SIZES, id);
export const iconScale = (id: IconSizeId) => scaleOf(ICON_SIZES, id);

/** How many corners hold something -- the stylesheet narrows the text column
    to make room when this is more than none. */
export const dockCount = (dock: DockConfig) =>
  DOCK_SLOTS.filter((s) => dock[s.id] !== "none").length;

/**
 * Anything at all as a usable Appearance: what the server sent, an older
 * cached copy with fields this version does not have, or a hand-edited file.
 */
export function saneAppearance(raw: unknown): Appearance {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = (r.dock && typeof r.dock === "object" ? r.dock : {}) as Record<string, unknown>;
  const dock = { ...DEFAULT_APPEARANCE.dock };
  for (const slot of DOCK_SLOTS) {
    const pick = one(DOCK_WIDGETS, d[slot.id]);
    if (pick) dock[slot.id] = pick;
  }
  const mode = idIn(MODES, r.mode, DEFAULT_APPEARANCE.mode);
  return {
    theme: themeForMode(mode),
    mode,
    font: idIn(FONTS, r.font, DEFAULT_APPEARANCE.font),
    text: idIn(TEXT_SIZES, r.text, DEFAULT_APPEARANCE.text),
    icons: idIn(ICON_SIZES, r.icons, DEFAULT_APPEARANCE.icons),
    column: idIn(COLUMNS, r.column, DEFAULT_APPEARANCE.column),
    dock,
  };
}

export function cachedAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return saneAppearance(JSON.parse(raw));
  } catch { /* storage blocked or garbled: defaults */ }
  return { ...DEFAULT_APPEARANCE, dock: { ...DEFAULT_APPEARANCE.dock } };
}

/**
 * Put the appearance on the page, and remember it in this browser.
 *
 * Sizes go on as custom properties rather than data attributes so the one
 * place that has to know -- the stylesheet, and the icon grid -- reads a
 * number, and calc() can do the arithmetic.
 */
/** The appearance with its theme resolved from the mode for this hour. */
export function resolved<T extends Appearance>(next: T): T {
  return { ...next, theme: themeForMode(next.mode) };
}

/**
 * Call back when the local clock crosses between day and night (7am, 7pm), so
 * an open page in auto changes without a reload. Only auto follows it; dark
 * and light stay put. A half-minute timer, not a repaint, so it costs nothing.
 */
export function watchClock(onChange: () => void): () => void {
  let was = clockNight();
  const timer = setInterval(() => {
    const now = clockNight();
    if (now !== was) { was = now; onChange(); }
  }, 30_000);
  return () => clearInterval(timer);
}

export function applyAppearance(next: Appearance) {
  const html = document.documentElement;
  // `theme` is the resolved look; `mode` is the choice. Auto is resolved here,
  // against the local clock, so a saved "auto" is never stale.
  const theme = themeForMode(next.mode);
  html.dataset.theme = theme;
  html.dataset.mode = next.mode;
  html.dataset.font = next.font;
  html.dataset.col = next.column;
  html.style.setProperty("--ts", String(textScale(next.text)));
  html.style.setProperty("--is", String(iconScale(next.icons)));
  try { localStorage.setItem(KEY, JSON.stringify({ ...next, theme })); } catch { /* fine */ }
  // The phone's status bar and the installed app's frame follow the theme.
  const bg = getComputedStyle(html).getPropertyValue("--bg").trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && bg) meta.setAttribute("content", bg);
  window.dispatchEvent(new CustomEvent("autora-theme"));
}

/** Save to the server so the choice follows you; the page already shows it. */
export async function saveAppearance(next: Appearance) {
  const settled = resolved(next);
  applyAppearance(settled);
  await fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appearance: settled }),
  }).catch(() => undefined);
}

export type ThemeColors = {
  accent: string; accent2: string; glow: string; glowDeep: string;
  glowLight: string; glowText: string;
};

function readColors(): ThemeColors {
  // Rendered with no page (a server render in a test), every colour is its fallback.
  const css = typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  // The mark reads its own stone palette first, so buttons and links keep
  // --accent while the mark is pale stone on Charcoal and dark stone on Sandstone.
  return {
    accent: v("--mark-accent", v("--accent", "#f1ede5")),
    accent2: v("--mark-accent2", v("--accent-2", "#c9c2b4")),
    glow: v("--mark-glow", v("--glow", "#a79f92")),
    glowDeep: v("--mark-glow-deep", v("--glow-deep", "#8e877c")),
    glowLight: v("--mark-glow-light", v("--glow-light", "#cdc6b9")),
    glowText: v("--mark-glow-text", v("--glow-text", "#efeae1")),
  };
}

/**
 * The current theme's colours as plain values, for the few places CSS
 * variables cannot reach: SVG gradient stops and SMIL animation values.
 */
export function useThemeColors(): ThemeColors {
  const [colors, setColors] = useState<ThemeColors>(readColors);
  useEffect(() => {
    const update = () => setColors(readColors());
    window.addEventListener("autora-theme", update);
    return () => window.removeEventListener("autora-theme", update);
  }, []);
  return colors;
}
