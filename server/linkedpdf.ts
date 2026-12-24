/**
 * A picture from Autora Photo linked into a PDF (the one table's live pair, src/lib/panacea/accepts.ts, S-L2; kept up to date
 * by server/linkedwork.ts): it goes on a page of its own at the end of the PDF, under a small caption, and that page is
 * made again when the photo changes.
 *
 * The page is found again by a key of Autora's own in its dictionary (`/AutoraLink`, the join's mark), with the picture's
 * hash beside it (`/AutoraLinkHash`), so the same picture changes nothing and the PDF editor's own saves start no loop. The
 * page is the photo's, read-only in the PDF (S-L3): a change made to it there is put back from the photo.
 *
 * Plain functions on the PDF's bytes; null when there is nothing to change or the PDF cannot be read.
 */
import crypto from "node:crypto";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFPage } from "@cantoo/pdf-lib";

const KEY = PDFName.of("AutoraLink");
const HASH = PDFName.of("AutoraLinkHash");
const hashOf = (png: Uint8Array) => crypto.createHash("sha1").update(png).digest("hex");

/** A page's own key, as text; null when it has none. */
function keyOf(page: PDFPage, name: PDFName): string | null {
  const v = page.node.get(name);
  return v instanceof PDFString ? v.decodeText() : null;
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
 * The PDF with the linked picture on its page as the photo has it now: the marked page made again in its place, or added
 * at the end the first time, the size of the PDF's first page. Null when the page already shows exactly this picture.
 */
export async function withLinkedPage(pdf: Uint8Array, mark: string, png: Uint8Array, caption: string): Promise<Buffer | null> {
  const doc = await open(pdf);
  if (!doc) return null;
  const at = markedPage(doc, mark);
  const hash = hashOf(png);
  if (at >= 0 && keyOf(doc.getPage(at), HASH) === hash) return null;
  const first = doc.getPageCount() ? doc.getPage(0).getSize() : { width: 612, height: 792 };
  if (at >= 0) doc.removePage(at);
  const page = at >= 0 ? doc.insertPage(at, [first.width, first.height]) : doc.addPage([first.width, first.height]);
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
  }
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}
