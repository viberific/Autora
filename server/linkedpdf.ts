/**
 * A picture from Autora Photo linked into a PDF (the one table's live pair, src/lib/panacea/accepts.ts, S-L2; kept up to date
 * by server/linkedwork.ts): it goes on a page of its own at the end of the PDF, under a small caption, and that page is
 * drawn again when the photo or its name changes. It stays the same page: notes, highlights and signatures put on it (its
 * annotations), its size and what points at it are kept.
 *
 * The page is found again by a key of Autora's own in its dictionary (`/AutoraLink`, the join's mark), with the picture's
 * hash beside it (`/AutoraLinkHash`), so the same picture changes nothing and the PDF editor's own saves start no loop. The
 * page is the photo's, read-only in the PDF (S-L3): a change made to it there is put back from the photo.
 *
 * Plain functions on the PDF's bytes; null when there is nothing to change or the PDF cannot be read.
 */
import crypto from "node:crypto";
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts, rgb, type PDFPage } from "@cantoo/pdf-lib";

const KEY = PDFName.of("AutoraLink");
const HASH = PDFName.of("AutoraLinkHash");
/** The caption it was drawn with, so a photo renamed since is captioned anew. */
const CAPTION = PDFName.of("AutoraLinkCaption");
const hashOf = (png: Uint8Array) => crypto.createHash("sha1").update(png).digest("hex");

/** A page's own key, as text; null when it has none. */
function keyOf(page: PDFPage, name: PDFName): string | null {
  const v = page.node.get(name);
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : null;
}

/** The index of the page the mark names, or -1. */
function markedPage(doc: PDFDocument, mark: string): number {
  return doc.getPages().findIndex((p) => keyOf(p, KEY) === mark);
}

async function open(pdf: Uint8Array): Promise<PDFDocument | null> {
  try {
    return await PDFDocument.load(pdf, { updateMetadata: false });
  } catch {
    return null;
  }
}

/** Whether a PDF holds the page a link put in it. */
export async function hasLinkedPage(pdf: Uint8Array, mark: string): Promise<boolean> {
  const doc = await open(pdf);
  return doc ? markedPage(doc, mark) >= 0 : false;
}

/**
 * The PDF with the linked picture on its page as the photo has it now: the marked page drawn again, or one added at the end
 * the first time, the size of the PDF's first page. Null when the page already shows exactly this picture under this caption.
 */
export async function withLinkedPage(pdf: Uint8Array, mark: string, png: Uint8Array, caption: string): Promise<Buffer | null> {
  const doc = await open(pdf);
  if (!doc) return null;
  const at = markedPage(doc, mark);
  const hash = hashOf(png);
  // A page from before the caption was written down keeps the one it has until its picture changes.
  if (at >= 0 && keyOf(doc.getPage(at), HASH) === hash && (keyOf(doc.getPage(at), CAPTION) ?? caption) === caption) return null;
  const first = doc.getPageCount() ? doc.getPage(0).getSize() : { width: 612, height: 792 };
  const page = at >= 0 ? doc.getPage(at) : doc.addPage([first.width, first.height]);
  // What is drawn on it goes; what is attached to it (its notes) stays.
  if (at >= 0) { page.node.delete(PDFName.of("Contents")); page.node.set(PDFName.of("Resources"), doc.context.obj({})); }
  const { width, height } = page.getSize();
  const margin = 48, top = 40;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  // The PDF's own typeface has the western letters only: a name in others goes without a caption rather than without its picture.
  try { if (caption) page.drawText(caption, { x: margin, y: height - margin - 12, size: 12, font, color: rgb(0.35, 0.35, 0.38) }); } catch { /* no caption */ }
  let image;
  try { image = await doc.embedPng(png); } catch { return null; }
  const roomW = width - margin * 2, roomH = height - margin * 2 - top;
  const k = Math.min(roomW / image.width, roomH / image.height, 1.5);
  const w = image.width * k, h = image.height * k;
  page.drawImage(image, { x: (width - w) / 2, y: height - margin - top - h, width: w, height: h });
  page.node.set(KEY, PDFString.of(mark));
  page.node.set(HASH, PDFString.of(hash));
  page.node.set(CAPTION, PDFHexString.fromText(caption));
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}

/**
 * The line's Make a copy or Unlink (S-L8): the page becomes the PDF's own (its marks taken off), or goes. Null when the
 * PDF holds no such page.
 */
export async function withoutLinkedPage(pdf: Uint8Array, mark: string, how: "copy" | "unlink"): Promise<Buffer | null> {
  const doc = await open(pdf);
  if (!doc) return null;
  const at = markedPage(doc, mark);
  if (at < 0) return null;
  if (how === "unlink") {
    if (doc.getPageCount() === 1) return null;
    doc.removePage(at);
  } else {
    const page = doc.getPage(at);
    page.node.delete(KEY);
    page.node.delete(HASH);
    page.node.delete(CAPTION);
  }
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}
