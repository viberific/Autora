/**
 * The colour and thickness each marking tool uses next (Highlight, Pen highlight, Text, Draw, Note, Callout, Shapes), shared by
 * the tool's tray (rail.tsx) and the PDF's menu (piece.tsx), where the same values are controls under the tool's entry
 * (docs/PANACEA-SPEC.md, S-M3; MN-3). Keyed by Spectra's mode for the tool; `toolMode` maps a menu entry's id to it.
 */
import { getAutoraDetect, setAutoraColor, setAutoraDetect, setAutoraWidth, type Detect, type WidthMode } from "../renderer/autora-style";

/** The modes that get a tray, and what each shows. Anything else keeps Spectra's own strip. */
export const TRAYS: Record<string, { tool: string; width?: { mode: WidthMode; min: number; max: number; step: number; start: number; label: string }; presets: string[]; start: string; hint?: string }> = {
  highlight: { tool: "highlight", presets: ["#ffd54a", "#2fbf71", "#ff8fc7"], start: "#ffd54a", hint: "Select text to highlight it." },
  inkhighlight: { tool: "inkhighlight", width: { mode: "inkhighlight", min: 6, max: 28, step: 1, start: 14, label: "Thickness" }, presets: ["#ffd54a", "#2fbf71", "#ff8fc7"], start: "#ffd54a", hint: "Drag over anything, text or not." },
  freetext: { tool: "text", presets: ["#e0393e", "#2f6fed", "#16161a"], start: "#16161a", hint: "Drag a box where the text goes, then type." },
  ink: { tool: "draw", width: { mode: "ink", min: 1, max: 12, step: 1, start: 2, label: "Thickness" }, presets: ["#e0393e", "#2f6fed", "#16161a"], start: "#2f6fed" },
  note: { tool: "note", presets: ["#ffd54a", "#e0393e", "#2f6fed"], start: "#ffd54a", hint: "Click the page to drop a note." },
  callout: { tool: "callout", presets: ["#e0393e", "#2f6fed", "#16161a"], start: "#e0393e", hint: "Drag a box for the text; the pointer follows." },
  shape: { tool: "shape", width: { mode: "shape", min: 1, max: 10, step: 1, start: 2, label: "Thickness" }, presets: ["#e0393e", "#2f6fed", "#16161a"], start: "#e0393e" },
};

/** The colour each mode last had, and each thickness. */
export const remembered: Record<string, string> = {};
export const widths: Record<string, number> = {};

const listeners = new Set<() => void>();
/** Called whenever the menu changes a value, so an open tray shows it. Returns the way to stop. */
export function onToolValues(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The tray mode for a menu entry's tool id (Draw is "ink", Text is "freetext"), or null when the tool takes no values. */
export function toolMode(toolId: string): string | null {
  return Object.keys(TRAYS).find((m) => TRAYS[m].tool === toolId) ?? null;
}

export function setToolColor(mode: string, color: string): void {
  remembered[mode] = color;
  setAutoraColor(color);
  listeners.forEach((fn) => fn());
}

export function setToolWidth(mode: string, points: number): void {
  const spec = TRAYS[mode]?.width;
  if (!spec) return;
  widths[spec.mode] = points;
  setAutoraWidth(spec.mode, points);
  listeners.forEach((fn) => fn());
}

/** Arming a tool takes the colour (and thickness) it last had: what its tray used to do, now that the menu holds them. */
export function armValues(mode: string): void {
  const spec = TRAYS[mode];
  if (!spec) return;
  setAutoraColor(remembered[mode] ?? spec.start);
  if (spec.width) setAutoraWidth(spec.width.mode, widths[spec.width.mode] ?? spec.width.start);
}

/** The shapes Spectra draws, their names, and the one drawn next. Spectra's own strip holds the figure; its buttons are in
    the DOM (hidden) and are the one way to read and set it. */
export const SHAPES = ["rect", "ellipse", "line", "arrow", "polygon", "polyline", "cloud"] as const;
export const SHAPE_NAMES: Record<string, string> = { rect: "Box", ellipse: "Circle", line: "Line", arrow: "Arrow", polygon: "Polygon", polyline: "Polyline", cloud: "Cloud" };
export const SHAPE_ICONS: Record<string, string> = { rect: "shape", ellipse: "circle", line: "line", arrow: "arrow", polygon: "polygon", polyline: "polyline", cloud: "cloud" };
export const shapeNow = (): string => SHAPES.find((s) => document.querySelector(`[data-testid="shape-type-${s}"]`)?.getAttribute("aria-pressed") === "true") ?? "rect";
export const setShapeTo = (s: string): void => { document.querySelector<HTMLElement>(`[data-testid="shape-type-${s}"]`)?.click(); listeners.forEach((fn) => fn()); };

/** What a click or tap with Redact takes: a word or a line. */
export const detectNow = (): Detect => getAutoraDetect();
export function setDetect(d: Detect): void {
  setAutoraDetect(d);
  listeners.forEach((fn) => fn());
}
