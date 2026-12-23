/**
 * Paper in the dark: what a PDF's page looks like when pages are dark (src/lib/darkPages.ts, docs/PANACEA-SPEC.md S-W1a).
 *
 * A document's page is darkened by its editor, colour by colour (GenOffice's `editor/dark-page.ts`). A PDF's page is a picture
 * pdf.js draws, so here the same mapping is done on that picture: white becomes the dark paper, black becomes white, and a
 * colour keeps its hue. Only what is shown changes: the file, what is printed and what is saved keep their own colours.
 *
 * - A photo is left as it is, words over it too. pdf.js is asked to draw the page's pictures once more, alone, so where they
 *   are is exact whatever cuts, turns or fades them.
 * - A picture that is a drawing on white (a chart, an equation, a logo, a signature) goes dark with the page around it, and
 *   so does a scan, where the picture is the page.
 * - A page that is dark of its own stays as it was made: darkening it would turn it white.
 *
 * One function that uses nothing from outside itself, because it runs in two places: in the PDF editor's frame, and, as text,
 * in the page the server draws a phone's pages in (server/pdfrender.ts). For that reason it names no DOM types either.
 */

/** The dark paper: Sheets' ground and the document editor's dark page too (office/patches/0011 and 0014). */
export const DARK_PAPER = "#1b1c1f";

type Pixels = Uint8ClampedArray;
interface Context { getImageData(x: number, y: number, w: number, h: number): { data: Pixels }; putImageData(data: unknown, x: number, y: number): void; drawImage(...args: unknown[]): void; imageSmoothingEnabled: boolean }
interface Canvas { width: number; height: number; getContext(kind: "2d", how?: { willReadFrequently?: boolean }): unknown }
interface Ops { fnArray: number[]; argsArray: unknown[] }
interface Drawing { promise: Promise<unknown> }
interface Known { get(id: string): unknown; has(id: string): boolean }
/** As much of pdf.js's page as is used here. */
interface PdfPage { render(how: object): Drawing; getOperatorList(): Promise<Ops>; objs: Known; commonObjs: Known }

/** What to do with a page: darken "all" of it, everything "but" its pictures, or "none" of it. */
type Look = "all" | "but" | "none";

export interface DrawnPage {
  /** pdf.js's own table of what a page is drawn with. */
  ops: Record<string, number>;
  page: PdfPage;
  /** The render that has finished, and the canvas and view it was asked for. */
  drawn: Drawing;
  canvas: Canvas;
  view: { viewport: unknown; transform?: number[] };
  /** Whether that is the whole page: a part of one waits to hear what the whole page is. */
  whole: boolean;
  canvasOf(width: number, height: number): Canvas;
  onTask?(task: Drawing): void;
  cancelled?(): boolean;
}

export function darkPaperKit() {
  /** What black, white and everything between become, a table for each of red, green and blue: 0 is the paper, 255 is white. */
  const PAPER = [0x1b, 0x1c, 0x1f];
  const tones = PAPER.map((low) => Uint8Array.from({ length: 768 }, (_, i) => Math.round(low + (Math.min(255, Math.max(0, i - 256)) * (255 - low)) / 255)));
  /** How far a colour is moved, by the sum of its three parts: its brightness turned over, its hue kept. */
  const shift = Uint16Array.from({ length: 766 }, (_, sum) => Math.round(255 - 0.667 * sum) + 256);

  /** Darken pixels where they are. `over` is the page's pictures alone, on nothing: those pixels are left, their edges blended. */
  function darken(px: Pixels, over: Pixels | null): void {
    const [tr, tg, tb] = tones;
    let last = -1, r1 = 0, g1 = 0, b1 = 0;
    for (let i = 0; i < px.length; i += 4) {
      const a = over ? over[i + 3] : 0;
      if (a === 255) continue;
      let r = px[i], g = px[i + 1], b = px[i + 2];
      if (a) { // the page behind a picture's edge or a see-through part of it, with the picture taken off
        const m = a / 255, rest = 1 - m;
        r = Math.min(255, Math.max(0, Math.round((r - over![i] * m) / rest)));
        g = Math.min(255, Math.max(0, Math.round((g - over![i + 1] * m) / rest)));
        b = Math.min(255, Math.max(0, Math.round((b - over![i + 2] * m) / rest)));
      }
      const colour = (r << 16) | (g << 8) | b;
      if (colour !== last) {
        const by = shift[r + g + b];
        last = colour; r1 = tr[r + by]; g1 = tg[g + by]; b1 = tb[b + by];
      }
      if (a) {
        const m = a / 255;
        px[i] = over![i] * m + r1 * (1 - m); px[i + 1] = over![i + 1] * m + g1 * (1 - m); px[i + 2] = over![i + 2] * m + b1 * (1 - m);
      } else { px[i] = r1; px[i + 1] = g1; px[i + 2] = b1; }
    }
  }

  const light = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

  /** What to do with a whole page, from its pixels and its pictures'. */
  function lookOf(px: Pixels, over: Pixels | null, w: number, h: number): Look {
    let all = 0, bright = 0, bare = 0, bareBright = 0, rim = 0, rimBright = 0;
    const dx = Math.max(1, Math.round(w / 220)), dy = Math.max(1, Math.round(h / 300));
    const near = Math.max(1, Math.round(Math.min(w, h) * 0.04));
    for (let y = dy >> 1; y < h; y += dy) for (let x = dx >> 1; x < w; x += dx) {
      const i = (y * w + x) * 4, l = light(px[i], px[i + 1], px[i + 2]);
      all += 1; if (l > 184) bright += 1;
      if (over && over[i + 3] > 127) continue;
      bare += 1; if (l > 150) bareBright += 1;
      if (x < near || y < near || x >= w - near || y >= h - near) { rim += 1; if (l > 150) rimBright += 1; }
    }
    if (bare < all * 0.4 && bright > all * 0.7) return "all"; // a scan: the picture is the page
    if (bare < all * 0.03) return "none";
    return bareBright >= bare * 0.5 || (rim > 0 && rimBright >= rim * 0.6) ? "but" : "none";
  }

  /** Whether a picture is ink on white (a chart, an equation, a logo, a scan of a page) or the page's own light ground, and not a photo. */
  function isDrawing(px: Pixels, w: number, h: number): boolean {
    let all = 0, white = 0, pale = 0, pairs = 0, soft = 0;
    for (let y = 0; y < h; y += 1) {
      let wasWhite = true, pr = 255, pg = 255, pb = 255;
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4, a = px[i + 3] / 255;
        // Over white, as it would be on paper.
        const r = px[i] * a + 255 * (1 - a), g = px[i + 1] * a + 255 * (1 - a), b = px[i + 2] * a + 255 * (1 - a);
        const isWhite = r > 243 && g > 243 && b > 243;
        all += 1;
        if (isWhite) white += 1;
        else if (light(r, g, b) > 200 && Math.max(r, g, b) - Math.min(r, g, b) < 34) pale += 1;
        if (x && !(isWhite && wasWhite)) { // next to each other: the same, a clean edge, or the slow drift of a photo
          const by = Math.max(Math.abs(r - pr), Math.abs(g - pg), Math.abs(b - pb));
          pairs += 1; if (by >= 1.5 && by <= 26) soft += 1;
        }
        wasWhite = isWhite; pr = r; pg = g; pb = b;
      }
    }
    if (!all) return true;
    return pale >= (all - white) * 0.8 || (white >= all * 0.3 && soft < pairs * 0.5);
  }

  /** A picture as pdf.js holds it, small enough to look through: every nth pixel as it is, so an edge stays an edge. */
  function sample(img: any, canvasOf: DrawnPage["canvasOf"]): { px: Pixels; w: number; h: number } | "ink" | null {
    const W = Number(img?.width ?? img?.displayWidth), H = Number(img?.height ?? img?.displayHeight);
    if (!(W > 0 && H > 0)) return null;
    if (img.kind === 1) return "ink"; // one bit a pixel
    const by = Math.max(1, Math.ceil(Math.max(W, H) / 420)), w = Math.max(1, Math.floor(W / by)), h = Math.max(1, Math.floor(H / by));
    if (img.data && (img.kind === 2 || img.kind === 3)) {
      const step = img.kind === 2 ? 3 : 4, px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        const from = (y * by * W + x * by) * step, to = (y * w + x) * 4;
        px[to] = img.data[from]; px[to + 1] = img.data[from + 1]; px[to + 2] = img.data[from + 2]; px[to + 3] = step === 4 ? img.data[from + 3] : 255;
      }
      return { px, w, h };
    }
    const bitmap = img.bitmap ?? img;
    const ctx = canvasOf(w, h).getContext("2d", { willReadFrequently: true }) as Context;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, 0, 0, W, H, 0, 0, w, h);
    return { px: ctx.getImageData(0, 0, w, h).data, w, h };
  }

  /** Which of a page's operations draw its photos, and what those need to be drawn alone; null when it has none. */
  const plans = new WeakMap<object, Uint8Array | null>();
  function planOf(list: Ops, page: PdfPage, OPS: Record<string, number>, canvasOf: DrawnPage["canvasOf"]): Uint8Array | null {
    const had = plans.get(list);
    if (had !== undefined) return had;
    const { fnArray, argsArray } = list;
    const pictures = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageXObjectRepeat]);
    const text = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
    const paint = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.rawFillPath]);
    const ink = new Set([...paint, OPS.shadingFill, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask]);
    const drawings = new Map<string, boolean>();
    const drawing = (args: any): boolean => {
      const named = typeof args?.[0] === "string" ? args[0] as string : null;
      if (named !== null && drawings.has(named)) return drawings.get(named)!;
      let is = false;
      try {
        const held = named === null ? args?.[0] : (named.startsWith("g_") ? page.commonObjs : page.objs).get(named);
        const seen = sample(held, canvasOf);
        is = seen === "ink" || (!!seen && isDrawing(seen.px, seen.w, seen.h));
      } catch { /* not to be had: taken for a photo, and left as it is */ }
      if (named !== null) drawings.set(named, is);
      return is;
    };
    const run = new Uint8Array(fnArray.length).fill(1);
    let photos = 0, mask = 0, clipping = false, outline = false;
    const depth: boolean[] = [], states: boolean[] = [];
    for (let i = 0; i < fnArray.length; i += 1) {
      const fn = fnArray[i], args = argsArray[i] as any;
      if (fn === OPS.beginGroup) { const is = !!args?.[0]?.smask; depth.push(is); if (is) mask += 1; }
      else if (fn === OPS.endGroup) { if (depth.pop()) mask -= 1; }
      else if (fn === OPS.save) states.push(outline);
      else if (fn === OPS.restore) outline = states.pop() ?? false;
      else if (fn === OPS.setTextRenderingMode) outline = Number(args?.[0]) >= 4; // letters a picture shows through
      if (mask) continue; // what fades a picture is drawn whole
      if (pictures.has(fn)) { if (drawing(args)) run[i] = 0; else photos += 1; }
      else if (text.has(fn)) { if (!outline) run[i] = 0; }
      else if (fn === OPS.constructPath) { if (!clipping && paint.has(args?.[0])) run[i] = 0; }
      else if (ink.has(fn)) run[i] = 0;
      clipping = fn === OPS.clip || fn === OPS.eoClip;
    }
    const plan = photos ? run : null;
    plans.set(list, plan);
    return plan;
  }

  /** What each page is, once its whole picture has been seen. */
  const looks = new WeakMap<object, { known: Promise<Look>; tell(look: Look): void }>();
  function lookOn(page: object) {
    let had = looks.get(page);
    if (!had) {
      let tell: (look: Look) => void = () => {};
      const known = new Promise<Look>((ok) => { tell = ok; });
      looks.set(page, had = { known, tell });
    }
    return had;
  }

  /** Put a page pdf.js has just drawn, or a part of one, on dark paper. False when it was left as it is. */
  async function onDarkPaper(d: DrawnPage): Promise<boolean> {
    const { width: w, height: h } = d.canvas;
    if (!w || !h) return false;
    const page = lookOn(d.page);
    let look = d.whole ? null : await page.known;
    if (look === "none" || d.cancelled?.()) return false;
    let over: Pixels | null = null;
    if (look !== "all") {
      // What the page is drawn with is in the render that has just finished; asking pdf.js for it reads the page again.
      const list = (d.drawn as { _internalRenderTask?: { operatorList?: Ops } })._internalRenderTask?.operatorList ?? await d.page.getOperatorList();
      const plan = planOf(list, d.page, d.ops, d.canvasOf);
      if (plan) {
        const alone = d.canvasOf(w, h), ctx = alone.getContext("2d", { willReadFrequently: true }) as Context;
        const task = d.page.render({ ...d.view, canvas: alone, canvasContext: ctx, background: "rgba(0,0,0,0)", operationsFilter: (i: number) => plan[i] === 1 });
        d.onTask?.(task);
        await task.promise;
        if (d.cancelled?.()) return false;
        over = ctx.getImageData(0, 0, w, h).data;
      }
    }
    const ctx = d.canvas.getContext("2d") as Context;
    const picture = ctx.getImageData(0, 0, w, h);
    if (look === null) page.tell(look = lookOf(picture.data, over, w, h));
    if (look === "none") return false;
    darken(picture.data, look === "all" ? null : over);
    ctx.putImageData(picture, 0, 0);
    return true;
  }

  return { darken, lookOf, isDrawing, onDarkPaper };
}
