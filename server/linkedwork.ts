/**
 * The live links besides a sheet's table (server/officejoin.ts keeps that one): the one table's other live pairs
 * (src/lib/panacea/accepts.ts, S-L2).
 *
 *   - Autora Photo into Documents: the picture, as it is now, in the document (a picture of its own at the end the first time).
 *   - Autora Photo into Slides: the picture on a slide of its own at the end of the deck.
 *   - Autora Photo into a PDF: the picture on a page of its own at the end of the PDF (server/linkedpdf.ts).
 *   - Documents into Slides: the document's words on a slide of its own (its first paragraphs; the rest is said to be there).
 *
 * Each is found again by the join's mark, carried in the picture's or the slide's description, so the editor's own way of
 * saving (renamed parts, new ids) never loses it. It is written again when the source changes and only when what it shows
 * differs, so a save that changes nothing starts no loop; and a change the person makes to it in the receiver is put back
 * from the source once they stop typing (S-L3: the linked content is the source's, read-only where it is shown). Its place, its size
 * and its look there are the person's, and stay (server/keeplook.ts).
 *
 * A join keeps to the file it was made with (S-L10, joins.ts joinMayWrite), and only the first window of each app is
 * joined, as for the sheet's table.
 */
import crypto from "node:crypto";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { joinMark, joinMayWrite, type Join } from "../src/lib/panacea/joins";
import { hasJoinedSlide, markedShape, withLinkSlide, withoutJoinedSlide, type LinkSlide } from "./joinedslide";
import { tableEnd, tableWords } from "./joinedtable";
import { joinedChange, officeData, officeFile, paragraphWords, pptxParagraphs, sincePersonSave, watchOfficeChange, type OfficeKind } from "./officedesk";
import { sheetTable } from "./officejoin";
import { onPhotoChange, photoPicture, photoState } from "./photodesk";
import { deskBase, deskState, linkedPages } from "./pdfdesk";
import { hasLinkedPage, withLinkedPage, withoutLinkedPage } from "./linkedpdf";
import { refillLines, sameShape } from "./keeplook";
import { ellipsize, escapeHtml, escapeRegExp, plainName } from "./text";

const KIND_OF: Record<string, OfficeKind> = { "engine:pages": "docx", "engine:slides": "pptx" };
const PHOTO = "engine:photo";
const PDF = "engine:pdf";
/** The pairs kept here: source window, then the receiving app's file. */
const HANDLED = new Set(["engine:photo>docx", "engine:photo>pptx", "engine:pages>pptx"]);
const handled = (j: Join) => (j.from === PHOTO && j.to === PDF) || (Boolean(KIND_OF[j.to]) && HANDLED.has(`${j.from}>${KIND_OF[j.to]}`));
/** Whether the person is typing in a receiver: a link waits for them. */
const typing = (session: string, j: Join) => Boolean(KIND_OF[j.to]) && sincePersonSave(session, KIND_OF[j.to]!) < TYPING_MS;

/** How long a change waits for more, and for the person's typing in the receiver to settle. */
const SETTLE_MS = 900;
const TYPING_MS = 1500;
/** The most of a document a slide shows: its first paragraphs, each cut to a line or two. */
const MAX_LINES = 12;
const MAX_CHARS = 180;

const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** A PNG's size in pixels, from its header; null for anything else. */
export function pngSize(png: Uint8Array): { w: number; h: number } | null {
  if (png.length < 24 || png[0] !== 0x89 || png[1] !== 0x50) return null;
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const w = v.getUint32(16), h = v.getUint32(20);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** A picture `size` fitted into a box of `maxW` by `maxH` EMU, its shape kept. */
function fitted(size: { w: number; h: number } | null, maxW: number, maxH: number): { cx: number; cy: number } {
  const s = size ?? { w: 4, h: 3 };
  const k = Math.min(maxW / s.w, maxH / s.h);
  return { cx: Math.max(1, Math.round(s.w * k)), cy: Math.max(1, Math.round(s.h * k)) };
}

/** The name the link's picture is kept under in a file: one per join, so writing it again replaces it. */
const mediaName = (mark: string) => `autora-link-${crypto.createHash("sha1").update(mark).digest("hex").slice(0, 10)}.png`;

// ------------------------------------------------------------ a document --

const REL_IMAGE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const NS_WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** A page's text width on Letter with 1" margins, and a picture's most height, in EMU. */
const DOC_W = 5943600, DOC_H = 7315200;

/** Where the marked picture's drawing is in the document's XML: [start, end) of its `<w:drawing>`, and the picture it embeds. */
function markedDrawing(xml: string, mark: string): { at: [number, number]; rid: string | null } | null {
  const hit = new RegExp(`<wp:docPr\\b[^>]*\\bdescr="${escapeRegExp(escapeHtml(mark))}"`).exec(xml);
  if (!hit) return null;
  const start = xml.lastIndexOf("<w:drawing", hit.index);
  const close = xml.indexOf("</w:drawing>", hit.index);
  if (start < 0 || close < 0) return null;
  const end = close + "</w:drawing>".length;
  const rid = /\br:embed="([^"]+)"/.exec(xml.slice(start, end))?.[1] ?? null;
  return { at: [start, end], rid };
}

function drawingXml(mark: string, rid: string, size: { cx: number; cy: number }, id: number): string {
  const ext = `cx="${size.cx}" cy="${size.cy}"`;
  return `<w:drawing><wp:inline xmlns:wp="${NS_WP}" distT="0" distB="0" distL="0" distR="0"><wp:extent ${ext}/>` +
    `<wp:docPr id="${id}" name="Linked picture" descr="${escapeHtml(mark)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS_A}" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="${NS_A}"><a:graphicData uri="${NS_PIC}"><pic:pic xmlns:pic="${NS_PIC}"><pic:nvPicPr><pic:cNvPr id="0" name="Linked picture" descr="${escapeHtml(mark)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip xmlns:r="${NS_R}" r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}

/** The part a document's relationship points at, and the relationships' XML. */
function docTarget(files: Record<string, Uint8Array>, rid: string): string | null {
  const rels = files["word/_rels/document.xml.rels"];
  if (!rels) return null;
  const rel = [...strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)].find((m) => new RegExp(`\\bId="${escapeRegExp(rid)}"`).test(m[0]))?.[0];
  const target = rel && /\bTarget="([^"]+)"/.exec(rel)?.[1];
  return target ? (target.startsWith("/") ? target.slice(1) : `word/${target}`) : null;
}

/** Whether a document holds the picture a link put in it. */
export function hasLinkedPicture(docx: Buffer, mark: string): boolean {
  try {
    const part = unzipSync(new Uint8Array(docx))["word/document.xml"];
    return Boolean(part && markedDrawing(strFromU8(part), mark));
  } catch {
    return false;
  }
}

/**
 * The document with the linked picture in it as the source has it now: the picture behind the marked drawing replaced,
 * or a paragraph with it added at the end the first time. Null when the document already shows exactly this, or cannot
 * be read.
 */
export function withLinkedPicture(docx: Buffer, mark: string, png: Uint8Array): Buffer | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(docx)); } catch { return null; }
  const part = files["word/document.xml"];
  if (!part) return null;
  const xml = strFromU8(part);
  const size = fitted(pngSize(png), DOC_W, DOC_H);
  const had = markedDrawing(xml, mark);
  if (had?.rid) {
    const target = docTarget(files, had.rid);
    if (target && files[target] && Buffer.from(files[target]!).equals(Buffer.from(png))) return null;
    if (target?.endsWith(".png")) {
      /* The same picture part, new bytes: whatever the editor named it, the drawing keeps pointing at it, where it stands and as large as
         the person made it. A picture of another shape keeps that width (unless it would be taller than a page). */
      const drawing = xml.slice(had.at[0], had.at[1]), was = files[target] ? pngSize(files[target]!) : null, now = pngSize(png);
      if (!sameShape(was, now)) {
        const wide = Number(/<wp:extent\b[^>]*\bcx="(\d+)"/.exec(drawing)?.[1]) || DOC_W, box = fitted(now, wide, DOC_H);
        const fit = (tag: string) => tag.replace(/\bcx="\d+"/, `cx="${box.cx}"`).replace(/\bcy="\d+"/, `cy="${box.cy}"`);
        const next = drawing.replace(/<wp:extent\b[^>]*>/, fit).replace(/<pic:spPr\b[\s\S]*?<a:ext\b[^>]*>/, (part) => part.replace(/<a:ext\b[^>]*>$/, fit)).replace(/<a:srcRect\b[^>]*\/>/g, "");
        files["word/document.xml"] = strToU8(xml.slice(0, had.at[0]) + next + xml.slice(had.at[1]));
      }
      files[target] = png;
      return Buffer.from(zipSync(files));
    }
  }
  // A relationship to a picture part of the link's own, then a paragraph holding it, before the body's section properties.
  const relsPart = "word/_rels/document.xml.rels";
  const rels = strFromU8(files[relsPart] ?? strToU8(""));
  if (!rels.includes("</Relationships>")) return null;
  let n = 1;
  while (new RegExp(`\\bId="rIdAutoraLink${n}"`).test(rels)) n += 1;
  const rid = `rIdAutoraLink${n}`;
  // A picture of its own: one an earlier link left as the document's own (Make a copy) stays as it is.
  let name = mediaName(mark);
  for (let k = 2; files[`word/media/${name}`]; k += 1) name = mediaName(mark).replace(/\.png$/, `-${k}.png`);
  files[`word/media/${name}`] = png;
  files[relsPart] = strToU8(rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="${REL_IMAGE}" Target="media/${name}"/></Relationships>`));
  const types = files["[Content_Types].xml"];
  if (types && !/<Default\b[^>]*\bExtension="png"/i.test(strFromU8(types))) {
    files["[Content_Types].xml"] = strToU8(strFromU8(types).replace("</Types>", `<Default Extension="png" ContentType="image/png"/></Types>`));
  }
  const drawing = drawingXml(mark, rid, size, 7001);
  let next: string;
  if (had) {
    // The drawing is there but its picture is not: it is drawn again around a picture of the link's own.
    next = xml.slice(0, had.at[0]) + drawing + xml.slice(had.at[1]);
  } else {
    const end = xml.lastIndexOf("</w:body>");
    if (end < 0) return null;
    const sect = xml.lastIndexOf("<w:sectPr", end);
    const at = sect >= 0 && !xml.slice(sect, end).includes("</w:p>") ? sect : end;
    next = `${xml.slice(0, at)}<w:p><w:r>${drawing}</w:r></w:p>${xml.slice(at)}`;
  }
  files["word/document.xml"] = strToU8(next);
  return Buffer.from(zipSync(files));
}

/**
 * The line's Make a copy or Unlink (S-L8) for a picture: it becomes the document's own (its mark taken off), or its
 * paragraph goes. Null when the document holds no such picture.
 */
export function withoutLinkedPicture(docx: Buffer, mark: string, how: "copy" | "unlink"): Buffer | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(docx)); } catch { return null; }
  const part = files["word/document.xml"];
  if (!part) return null;
  const xml = strFromU8(part);
  const had = markedDrawing(xml, mark);
  if (!had) return null;
  if (how === "copy") {
    files["word/document.xml"] = strToU8(xml.replace(new RegExp(`\\s+descr="${escapeRegExp(escapeHtml(mark))}"`, "g"), ""));
    return Buffer.from(zipSync(files));
  }
  // The paragraph holding it, when it holds nothing else; otherwise only the drawing.
  const pStart = Math.max(xml.lastIndexOf("<w:p>", had.at[0]), xml.lastIndexOf("<w:p ", had.at[0]));
  const pEnd = xml.indexOf("</w:p>", had.at[1]);
  const para = pStart >= 0 && pEnd >= 0 ? xml.slice(pStart, pEnd + 6) : "";
  const alone = para && !/<w:t\b/.test(para) && (para.match(/<w:drawing\b/g) ?? []).length === 1;
  files["word/document.xml"] = strToU8(alone ? xml.slice(0, pStart) + xml.slice(pEnd + 6) : xml.slice(0, had.at[0]) + xml.slice(had.at[1]));
  return Buffer.from(zipSync(files));
}

// ---------------------------------------------------------------- a deck --

/** The picture on its slide, as large as the slide allows under the caption. */
function pictureShapes(mark: string, png: Uint8Array) {
  return (w: number, h: number): string => {
    const top = 1143000, margin = 457200;
    const box = fitted(pngSize(png), w - margin * 2, h - top - margin);
    const x = Math.round((w - box.cx) / 2);
    return `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Linked picture" descr="${escapeHtml(mark)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
      `<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      `<p:spPr><a:xfrm><a:off x="${x}" y="${top}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  };
}

/** The slide shows this picture already: its marked picture's bytes are these. */
function samePicture(mark: string, png: Uint8Array) {
  return (slide: string, picture: (rid: string) => Uint8Array | null): boolean => {
    const hit = new RegExp(`<p:cNvPr\\b[^>]*\\bdescr="${escapeRegExp(escapeHtml(mark))}"`).exec(slide);
    if (!hit) return false;
    const end = slide.indexOf("</p:pic>", hit.index);
    const rid = /\br:embed="([^"]+)"/.exec(slide.slice(hit.index, end < 0 ? undefined : end))?.[1];
    const bytes = rid ? picture(rid) : null;
    return Boolean(bytes && Buffer.from(bytes).equals(Buffer.from(png)));
  };
}

/** What a line of a document is there, which its place on a slide keeps. */
type LineKind = "title" | "heading" | "item" | "text";
interface Line { text: string; as: LineKind }

/** What a paragraph is, by its style or its place in a list. A style is known by its name ("heading 1" in every language), its id if it has none. */
function kindOfPara(para: string, names: ReadonlyMap<string, string>): LineKind {
  const id = /<w:pStyle\b[^>]*\bw:val="([^"]+)"/.exec(para)?.[1] ?? "", style = (names.get(id) ?? id).replace(/[\s_-]/g, "");
  if (/^(title|heading1)$/i.test(style)) return "title";
  if (/^(subtitle|heading\d)$/i.test(style)) return "heading";
  return /<w:numPr>(?![\s\S]*?<w:numId\b[^>]*\bw:val="0")/.test(para) || /^list(bullet|number|paragraph)/i.test(style) ? "item" : "text";
}

/** A document's words as a slide shows them: its first lines that have any, each no more than a line or two, a table's rows as lines. */
export function wordsOf(docx: Buffer): { lines: Line[]; clipped: boolean } | null {
  let xml: string, styles: string;
  try {
    const files = unzipSync(new Uint8Array(docx), { filter: (f) => f.name === "word/document.xml" || f.name === "word/styles.xml" });
    xml = strFromU8(files["word/document.xml"]!);
    styles = files["word/styles.xml"] ? strFromU8(files["word/styles.xml"]) : "";
  } catch { return null; }
  const names = new Map([...styles.matchAll(/<w:style\b[^>]*\bw:styleId="([^"]+)"[^>]*>\s*<w:name\b[^>]*\bw:val="([^"]+)"/g)].map((m) => [m[1]!, m[2]!] as const));
  const said: Line[] = [];
  const add = (text: string, as: LineKind) => { const t = text.replace(/\s+/g, " ").trim(); if (t) said.push({ text: ellipsize(t, MAX_CHARS), as }); };
  const next = /<w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  for (let m = next.exec(xml); m && said.length <= MAX_LINES; m = next.exec(xml)) {
    if (m[0] !== "<w:tbl>") { add(paragraphWords(m[0]), kindOfPara(m[0], names)); continue; }
    const end = tableEnd(xml, m.index) ?? xml.length;
    for (const row of tableWords(xml.slice(m.index, end))) add(row.map((c) => c.trim()).filter(Boolean).join(" · "), "text");
    next.lastIndex = end;
  }
  // A document's first heading is its title only when it opens with it; one of two headings of the first level is not.
  said.forEach((l, i) => { if (i && l.as === "title") l.as = "heading"; });
  return { lines: said.slice(0, MAX_LINES), clipped: said.length > MAX_LINES };
}

/** A line as a paragraph on a slide: a title larger, a heading bold with room above it, a list's line with its mark. */
function lineXml(l: Line, first: boolean): string {
  const look = l.as === "title" || (first && l.as === "heading") ? 'sz="2000" b="1"' : l.as === "heading" ? 'sz="1600" b="1"' : 'sz="1600"';
  const para = l.as === "item" ? '<a:pPr marL="285750" indent="-285750"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>'
    : l.as === "heading" && !first ? '<a:pPr><a:spcBef><a:spcPts val="600"/></a:spcBef></a:pPr>' : "";
  return `<a:p>${para}<a:r><a:rPr lang="en-US" ${look} dirty="0"/><a:t>${escapeHtml(l.text)}</a:t></a:r></a:p>`;
}

function wordsShapes(mark: string, lines: readonly Line[], top: number) {
  return (w: number, h: number): string => {
    const margin = 457200;
    return `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Linked words" descr="${escapeHtml(mark)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="${margin}" y="${top}"/><a:ext cx="${w - margin * 2}" cy="${h - top - margin}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${lines.map((l, i) => lineXml(l, i === 0)).join("") || "<a:p/>"}</p:txBody></p:sp>`;
  };
}

/** The words in the slide's marked box, paragraph by paragraph. */
export function linkedWords(slide: string, mark: string): string[] | null {
  const hit = new RegExp(`<p:cNvPr\\b[^>]*\\bdescr="${escapeRegExp(escapeHtml(mark))}"`).exec(slide);
  if (!hit) return null;
  const end = slide.indexOf("</p:sp>", hit.index);
  const box = slide.slice(hit.index, end < 0 ? undefined : end);
  return [...box.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>|<a:p\/>/g)].map((p) => [...(p[1] ?? "").matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => unesc(t[1]!)).join(""));
}

/** The slide with a change made to the marked element on it; null when it is not there. */
function onShape(slide: string, mark: string, tag: "p:pic" | "p:sp", change: (shape: string) => string | null): string | null {
  const at = markedShape(slide, mark, tag), next = at && change(slide.slice(at[0], at[1]));
  return at && next ? slide.slice(0, at[0]) + next + slide.slice(at[1]) : null;
}

/** A photo's picture on a link's slide. Where it stands, a picture of another shape goes in the middle of the room the last one had. */
export const pictureLinkSlide = (mark: string, name: string, png: Uint8Array): LinkSlide => ({
  caption: plainName(name), shapes: pictureShapes(mark, png), same: samePicture(mark, png), media: { name: mediaName(mark), data: png },
  refresh(slide, picture) {
    const at = markedShape(slide, mark, "p:pic"), rid = at && /\br:embed="([^"]+)"/.exec(slide.slice(at[0], at[1]))?.[1];
    const was = rid ? picture(rid) : null;
    if (!rid || !was) return null;
    if (sameShape(pngSize(was), pngSize(png))) return { slide, rid };
    const next = onShape(slide, mark, "p:pic", (pic) => pic.replace(/<a:srcRect\b[^>]*\/>/, "")
      .replace(/<a:off\b[^>]*\bx="(-?\d+)"[^>]*\by="(-?\d+)"[^>]*\/>\s*<a:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"[^>]*\/>/, (_, ...n: string[]) => {
        const [x, y, cx, cy] = n.slice(0, 4).map(Number) as [number, number, number, number], box = fitted(pngSize(png), cx, cy);
        return `<a:off x="${Math.round(x + (cx - box.cx) / 2)}" y="${Math.round(y + (cy - box.cy) / 2)}"/><a:ext cx="${box.cx}" cy="${box.cy}"/>`;
      }));
    return next ? { slide: next, rid } : null;
  },
});

/** A document's words on a link's slide: its first lines, and one saying there is more. */
export function wordsLinkSlide(mark: string, name: string, words: { lines: Line[]; clipped: boolean }): LinkSlide {
  const lines: Line[] = [...words.lines, ...(words.clipped ? [{ text: `… more in ${plainName(name)}`, as: "text" as const }] : [])];
  // A document that opens with its title gives the slide its own; another is named.
  const titled = lines[0]?.as === "title" || lines[0]?.as === "heading";
  return {
    caption: titled ? "" : plainName(name),
    shapes: wordsShapes(mark, lines, titled ? 381000 : 1143000),
    same: (slide) => JSON.stringify(linkedWords(slide, mark)) === JSON.stringify(lines.length ? lines.map((l) => l.text) : [""]),
    refresh(slide) {
      const next = onShape(slide, mark, "p:sp", (box) => refillLines(box, lines.map((l, i) => ({ text: l.text, as: l.as, xml: lineXml(l, i === 0) }))));
      return next ? { slide: next } : null;
    },
  };
}

// --------------------------------------------------------- keeping it live --

interface LinkHooks {
  /** The joins on a chat's canvas (server/panacea.ts). */
  joinsOf(session: string): readonly Join[];
  /** What a window's file is called, for a slide's caption. */
  nameOf(session: string, kind: OfficeKind): string;
  /** The working folder: the PDF window draws its pages there. */
  cwd(): string;
}

let hooks: LinkHooks | null = null;
const state = new Map<string, { timer?: NodeJS.Timeout; docs: Map<string, string>; paged: Set<string> }>();
/** The last picture drawn of each chat's photo, by the change it was drawn at: a sync that finds the photo unchanged draws nothing. */
const drawn = new Map<string, { rev: number; png: Buffer }>();
/** Links ended from a line's menu whose canvas has not yet dropped them: not written again in the meantime. */
const ended = new Map<string, Set<string>>();

/** What a linked photo is called where it is shown: its name, or nothing until it has one. */
const photoName = (session: string) => plainName(photoState(session).name ?? "");

async function pictureOf(session: string): Promise<Buffer | null> {
  const had = drawn.get(session);
  if (had && had.rev === photoState(session).rev) return had.png;
  const got = await photoPicture(session);
  if (!got) return drawn.get(session)?.png ?? null;
  drawn.set(session, got);
  return got.png;
}

/** Bring every link this module keeps up to date, now. What it changed, in words. */
async function syncLinks(session: string): Promise<string[]> {
  if (!hooks) return [];
  const s = state.get(session);
  if (!s) return [];
  const said: string[] = [];
  const joins = hooks.joinsOf(session).filter(handled);
  let picture: Buffer | null | undefined;
  for (const join of joins) {
    const key = `${join.from}>${join.to}`, toKind = KIND_OF[join.to]!;
    if (ended.get(session)?.has(key)) continue;
    if (join.to === PDF) {
      const base = deskBase(session);
      if (!base) continue;
      const mark = joinMark(join.from), file = String(deskState(session).name ?? "");
      const carries = await hasLinkedPage(base, mark);
      if (!joinMayWrite(s.docs.get(key), file, carries)) continue;
      /* Put on once and gone since (the person took the page out, or the editor saved the PDF without Autora's key on it):
         not put on again, which could only stack a second copy of the picture on every save. */
      if (!carries && s.paged.has(key)) continue;
      s.docs.set(key, file);
      if (picture === undefined) picture = await pictureOf(session);
      if (!picture) continue;
      const next = await withLinkedPage(base, mark, picture, photoName(session));
      const label = "the picture from Autora Photo was brought up to date on its page";
      if (next && linkedPages(session, next, label, hooks.cwd())) { said.push(label); s.paged.add(key); }
      continue;
    }
    const doc = officeData(session, toKind);
    if (!doc) continue;
    const mark = joinMark(join.from), file = officeFile(session, toKind) ?? "";
    const carries = toKind === "docx" ? hasLinkedPicture(doc, mark) : hasJoinedSlide(doc, mark);
    if (!joinMayWrite(s.docs.get(key), file, carries)) continue;
    s.docs.set(key, file);
    let next: Buffer | null = null, label = "";
    if (join.from === PHOTO) {
      if (picture === undefined) picture = await pictureOf(session);
      if (!picture) continue;
      next = toKind === "docx" ? withLinkedPicture(doc, mark, picture) : withLinkSlide(doc, mark, pictureLinkSlide(mark, photoName(session), picture));
      label = `the picture from Autora Photo was brought up to date${toKind === "pptx" ? " on its slide" : ""}`;
    } else {
      const source = officeData(session, "docx");
      const words = source ? wordsOf(source) : null;
      if (!words) continue;
      const name = hooks.nameOf(session, "docx");
      next = withLinkSlide(doc, mark, wordsLinkSlide(mark, name, words));
      label = `the words from ${name} (linked from Autora Documents) were brought up to date on their slide`;
    }
    if (next && joinedChange(session, toKind, next, label)) said.push(label);
  }
  return said;
}

function schedule(session: string) {
  const s = state.get(session);
  if (!s) return;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(function run() {
    // The person is typing in a receiving document: their next save is not overtaken.
    const busy = hooks?.joinsOf(session).some((j) => handled(j) && typing(session, j));
    if (busy) { s.timer = setTimeout(run, TYPING_MS); return; }
    s.timer = undefined;
    void syncLinks(session).catch(() => undefined);
  }, SETTLE_MS);
  s.timer.unref?.();
}

/** Something changed in a chat that may touch a link: its canvas, a source, or a receiver. */
export function linksTouched(session: string) {
  if (!hooks) return;
  const joins = hooks.joinsOf(session).filter(handled);
  if (!joins.length) { forgetLinks(session); return; }
  const s = state.get(session) ?? { docs: new Map<string, string>(), paged: new Set<string>() };
  state.set(session, s);
  // A link taken away forgets its file, and one ended from its line is let go once the canvas has dropped it.
  for (const k of [...s.docs.keys()]) if (!joins.some((j) => `${j.from}>${j.to}` === k)) s.docs.delete(k);
  for (const k of [...s.paged]) if (!joins.some((j) => `${j.from}>${j.to}` === k)) s.paged.delete(k);
  const done = ended.get(session);
  if (done) for (const k of [...done]) if (!joins.some((j) => `${j.from}>${j.to}` === k)) done.delete(k);
  schedule(session);
}

/**
 * The line's Make a copy or Unlink (S-L8) for one of these links: what it put in the receiver becomes the receiver's own,
 * or goes. False when the link is not one of these, or there was nothing to change.
 */
export async function endLink(session: string, from: string, to: string, how: "copy" | "unlink"): Promise<boolean> {
  if (!handled({ from, to, at: 0 })) return false;
  const set = ended.get(session) ?? new Set<string>();
  set.add(`${from}>${to}`);
  ended.set(session, set);
  if (to === PDF) {
    const base = deskBase(session);
    const next = base ? await withoutLinkedPage(base, joinMark(from), how) : null;
    return Boolean(next && linkedPages(session, next, how === "copy" ? "the picture from Autora Photo became the PDF's own (no longer linked)" : "the picture from Autora Photo was taken out with its page", hooks?.cwd() ?? process.cwd()));
  }
  const toKind = KIND_OF[to]!;
  const doc = officeData(session, toKind);
  const mark = joinMark(from);
  const next = !doc ? null : toKind === "docx" ? withoutLinkedPicture(doc, mark, how) : withoutJoinedSlide(doc, mark, how);
  if (!next) return false;
  const what = from === PHOTO ? "the picture from Autora Photo" : `the words from ${hooks?.nameOf(session, "docx") ?? "the document"}`;
  return joinedChange(session, toKind, next, how === "copy" ? `${what} became ${toKind === "docx" ? "the document" : "the deck"}'s own (no longer linked)` : `${what} was taken out`);
}

// ------------------------------------------------------------ a live card --

/** What a live card on a board shows of an app's window (BoardView; S-L2): a few lines, a few rows, or a small picture. */
interface LiveCard { lines?: string[]; rows?: string[][]; picture?: string }
const small = new Map<string, { rev: number; url: string }>();

/** The work of an app's window as a board's live card shows it now; null when that window has nothing to show. */
export async function linkCard(session: string, from: string): Promise<LiveCard | null> {
  const mode = /^engine:([a-z]+)$/.exec(from)?.[1];
  if (mode === "pages") {
    const data = officeData(session, "docx");
    const words = data ? wordsOf(data) : null;
    return words ? { lines: words.lines.slice(0, 5).map((l) => l.text) } : null;
  }
  if (mode === "slides") {
    const data = officeData(session, "pptx");
    const lines = data ? pptxParagraphs(data)?.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean) : null;
    return lines ? { lines: lines.slice(0, 5).map((l) => (l.length > MAX_CHARS ? `${l.slice(0, MAX_CHARS - 1)}…` : l)) } : null;
  }
  if (mode === "sheets") {
    const data = officeData(session, "xlsx");
    const table = data ? sheetTable(data) : null;
    return table ? { rows: table.rows.slice(0, 6).map((r) => r.slice(0, 5)) } : null;
  }
  if (mode === "photo") {
    const rev = photoState(session).rev ?? 0;
    const had = small.get(session);
    if (had && had.rev === rev) return { picture: had.url };
    const got = await photoPicture(session, 480);
    if (!got) return null;
    const url = `data:image/png;base64,${got.png.toString("base64")}`;
    small.set(session, { rev, url });
    return { picture: url };
  }
  return null;
}

/** The chat is gone. */
export function forgetLinks(session: string) {
  const s = state.get(session);
  if (s?.timer) clearTimeout(s.timer);
  state.delete(session);
  ended.delete(session);
  drawn.delete(session);
  small.delete(session);
}

/** A change in the PDF window (told by server.ts, which holds the desk's one listener): its linked page is put back from the
    photo if the change touched it (S-L3). */
export function linksPdfChanged(session: string) {
  if (hooks?.joinsOf(session).some((j) => handled(j) && j.to === PDF)) linksTouched(session);
}

/** Wired once by server.ts: told of every window's change and every photo's (and, by server.ts, every canvas's). */
export function startLinkedWork(h: LinkHooks) {
  hooks = h;
  watchOfficeChange((session) => { if (state.has(session) || hooks?.joinsOf(session).some(handled)) linksTouched(session); });
  onPhotoChange((session) => { if (hooks?.joinsOf(session).some((j) => handled(j) && j.from === PHOTO)) linksTouched(session); });

}
