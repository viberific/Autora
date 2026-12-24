/**
 * Dark pages in the PDF editor (docs/PANACEA-SPEC.md, S-W1a): Autora says whether pages are dark (`--autora-pages`, src/lib/frameTheme.ts),
 * and a page is put on dark paper as it is drawn (src/lib/darkPaper.ts). Only what is shown changes, never the file.
 *
 * What the editor lays over a page before it is saved (marks, fields, words being edited) is made for white paper. It goes through
 * the same change of colours, as a filter (autora.css), so a mark looks the same before it is saved and after.
 */
import type { PDFPageProxy, RenderTask } from "pdfjs-dist";
import { darkPaperKit } from "../../../src/lib/darkPaper";

const kit = darkPaperKit();
type DrawnPage = Parameters<typeof kit.onDarkPaper>[0];
let dark = false;
const heard = new Set<() => void>();

/** Pages wait to hear which paper they are on, so none is drawn white first. Opened on its own, there is nobody to say. */
let told: () => void = () => {};
const known = new Promise<void>((ok) => { told = ok; });
if (window.parent === window) told();
else setTimeout(told, 2000);

const INK = "autora-dark-ink";
/** The change of colours as a filter: the figures are darkPaper.ts's own, and the region is wide so nothing beside a mark is cut. */
function filterReady(): void {
  if (document.getElementById(INK)) return;
  const box = document.createElement("div");
  box.innerHTML = `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="${INK}" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" x="-6000" y="-6000" width="12000" height="12000">`
    + `<feColorMatrix type="matrix" values=".333 -.667 -.667 0 1 -.667 .333 -.667 0 1 -.667 -.667 .333 0 1 0 0 0 1 0"/>`
    + `<feComponentTransfer><feFuncR type="linear" slope=".894" intercept=".106"/><feFuncG type="linear" slope=".89" intercept=".11"/><feFuncB type="linear" slope=".878" intercept=".122"/></feComponentTransfer></filter></svg>`;
  document.body.append(...box.childNodes);
}

export function takePages(next: unknown): void {
  if (next !== "dark" && next !== "light") return;
  told();
  if (dark === (next === "dark")) return;
  dark = next === "dark";
  if (dark) filterReady();
  document.documentElement.dataset.autoraPages = next;
  for (const fn of heard) fn();
}

export const pagesDark = (): boolean => dark;

/** For what draws pages: a change draws them again. */
export function onPagesChange(fn: () => void): () => void {
  heard.add(fn);
  return () => { heard.delete(fn); };
}

/** Say to Autora that the person wants pages dark, or not (it remembers, for every PDF and document). */
export function choosePages(on: boolean): void {
  if (window.parent === window) takePages(on ? "dark" : "light");
  else window.parent.postMessage({ type: "autora:dark-pages", on }, location.origin);
}

/**
 * A page pdf.js has just drawn, put on the paper in use. Gives back the paper it ended on: "dark", or "own" for a light page and for
 * one that is dark of its own. What goes wrong here never keeps a page from being shown.
 */
export async function onPaper(d: Pick<DrawnPage, "canvas" | "view" | "whole" | "cancelled"> & { page: PDFPageProxy; drawn: RenderTask; onTask: (task: RenderTask) => void }): Promise<"dark" | "own"> {
  await known;
  if (!dark) return "own";
  try {
    const { OPS } = await import("pdfjs-dist"); // the editor's own, loaded long since
    return await kit.onDarkPaper({
      ...d, page: d.page as unknown as DrawnPage["page"], onTask: (t) => d.onTask(t as RenderTask),
      ops: OPS as unknown as Record<string, number>, canvasOf: (width, height) => Object.assign(document.createElement("canvas"), { width, height }),
    }) ? "dark" : "own";
  } catch (error) {
    if ((error as Error)?.name === "RenderingCancelledException") throw error;
    console.warn("A page could not be darkened:", error);
    return "own";
  }
}
