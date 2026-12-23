/**
 * The colour, thickness and figure each marking tool uses next: controls under the tool's entry in the PDF's menu (piece.ts,
 * docs/PANACEA-SPEC.md, S-M3; MN-3), and what the canvas draws with (renderer/autora-style.ts).
 */
import { setAutoraColor, setAutoraWidth, type WidthMode } from "../renderer/autora-style";

export interface Colour { name: string; rgb: string }
const YELLOW = { name: "Yellow", rgb: "#ffd54a" }, GREEN = { name: "Green", rgb: "#2fbf71" }, PINK = { name: "Pink", rgb: "#ff8fc7" };
const RED = { name: "Red", rgb: "#e0393e" }, BLUE = { name: "Blue", rgb: "#2f6fed" }, BLACK = { name: "Black", rgb: "#16161a" };
const PENS = [YELLOW, GREEN, PINK], INKS = [RED, BLUE, BLACK];

/** What a tool has to set, by the canvas mode it arms; the first thing drawn is in `start`. */
export const VALUES: Record<string, { colours: Colour[]; start: Colour; width?: { mode: WidthMode; least: number; most: number; start: number } }> = {
  highlight: { colours: PENS, start: YELLOW },
  inkhighlight: { colours: PENS, start: YELLOW, width: { mode: "inkhighlight", least: 6, most: 28, start: 14 } },
  freetext: { colours: INKS, start: BLACK },
  ink: { colours: INKS, start: BLUE, width: { mode: "ink", least: 1, most: 12, start: 2 } },
  note: { colours: [YELLOW, RED, BLUE], start: YELLOW },
  callout: { colours: INKS, start: RED },
  shape: { colours: INKS, start: RED, width: { mode: "shape", least: 1, most: 10, start: 2 } },
};

const colours: Record<string, string> = {};
const widths: Record<string, number> = {};

export const colourOf = (mode: string): string => colours[mode] ?? VALUES[mode]?.start.rgb ?? BLACK.rgb;
export const widthOf = (mode: string): number => widths[mode] ?? VALUES[mode]?.width?.start ?? 1;

export function setColour(mode: string, rgb: string): void {
  colours[mode] = rgb;
  setAutoraColor(rgb);
}
export function setWidth(mode: string, points: number): void {
  const spec = VALUES[mode]?.width;
  if (!spec) return;
  widths[mode] = points;
  setAutoraWidth(spec.mode, points);
}
/** Taking a tool up again takes the colour and the thickness it last had. */
export function armValues(mode: string): void {
  const spec = VALUES[mode];
  if (!spec) return;
  setAutoraColor(colourOf(mode));
  if (spec.width) setAutoraWidth(spec.width.mode, widthOf(mode));
}

/** The figures Shapes draws. Spectra's own strip holds which one is next, and its buttons are the one way to read and to set it: they are
    in the page, unseen, once Shapes is in hand. */
export const FIGURES: { id: string; name: string; icon: string }[] = [
  { id: "rect", name: "Box", icon: "square" }, { id: "ellipse", name: "Circle", icon: "circle" }, { id: "line", name: "Line", icon: "slash" },
  { id: "arrow", name: "Arrow", icon: "arrow-up-right" }, { id: "polygon", name: "Polygon", icon: "pentagon" }, { id: "polyline", name: "Joined lines", icon: "spline" },
  { id: "cloud", name: "Cloud", icon: "cloud" },
];
const figureButton = (id: string) => document.querySelector<HTMLElement>(`[data-testid="shape-type-${id}"]`);
export const figureNow = (): string => FIGURES.find((f) => figureButton(f.id)?.getAttribute("aria-pressed") === "true")?.id ?? "rect";
/** Whether it could be set: false until Shapes is in hand. */
export function setFigure(id: string): boolean {
  const b = figureButton(id);
  b?.click();
  return !!b;
}
