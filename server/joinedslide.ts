import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { refillSlideTable } from "./keeplook";
import { escapeHtml, escapeRegExp } from "./text";

/**
 * A sheet's table on a slide of its own, for a sheet joined into a deck (server/officejoin.ts; the one table's live pair,
 * src/lib/panacea/accepts.ts). The slide carries the join's mark as its name (`<p:cSld name="…">`) and the table's frame
 * carries it as its description, so both are found again: the table is rewritten in place when the sheet changes, and
 * only when its words differ, so the deck editor's own way of saving it never starts a loop.
 *
 * Plain functions on the .pptx bytes; null when there is nothing to change or the deck cannot be read.
 */
interface SlideTable { sheet: string; rows: string[][]; clipped: boolean }

const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const SLIDE_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
const SLIDE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide";
const LAYOUT_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout";
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

/** The slides in order: their part names, read from the presentation's list and its relationships. */
function slideParts(files: Record<string, Uint8Array>): string[] {
  const pres = files["ppt/presentation.xml"], rels = files["ppt/_rels/presentation.xml.rels"];
  if (!pres || !rels) return [];
  const target = new Map<string, string>();
  for (const m of strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1], t = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && t && m[0].includes(SLIDE_REL)) target.set(id, `ppt/${t.replace(/^\//, "").replace(/^ppt\//, "")}`);
  }
  return [...strFromU8(pres).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => target.get(m[1]!)).filter((p): p is string => !!p && !!files[p]);
}

/** The part of the slide the mark names, if the deck has one. */
function markedSlide(files: Record<string, Uint8Array>, mark: string): string | null {
  const re = new RegExp(`<p:cSld\\b[^>]*\\bname="${escapeRegExp(escapeHtml(mark))}"`);
  return slideParts(files).find((p) => re.test(strFromU8(files[p]!))) ?? null;
}

/** The words in a slide's table, cell by cell, to compare with the sheet's. */
export function slideTableWords(xml: string): string[][] {
  return [...xml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((tr) =>
    [...tr[1]!.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map((tc) => [...tc[1]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => unesc(t[1]!)).join("")));
}

/** The rows as they are shown: the sheet's, and one that says so when there are more. */
export function shownRows(table: SlideTable): string[][] {
  const cols = Math.max(1, ...table.rows.map((r) => r.length));
  return [...table.rows, ...(table.clipped ? [[`… more in ${table.sheet}`, ...Array<string>(cols - 1).fill("")]] : [])];
}

/** Which columns hold numbers under their heading (money and percentages too): they are set to the right, as a sheet sets them. */
export function numberColumns(rows: readonly string[][]): boolean[] {
  return (rows[0] ?? []).map((_, c) => {
    const under = rows.slice(1).map((r) => (r[c] ?? "").trim()).filter(Boolean);
    return under.length > 0 && under.every((v) => /^[(+-]?\s?[$£€¥]?\s?-?\d[\d.,\s]*\s?[%$£€¥]?\)?$/.test(v));
  });
}

/** The table as a frame on a slide `w` by `h` EMU: the width of the slide less its margins, a row of a third of an inch each. */
function tableFrame(table: SlideTable, mark: string, w: number): string {
  const rows = shownRows(table), cols = Math.max(1, ...rows.map((r) => r.length));
  const margin = 457200, top = 1143000, rowH = 304800;
  const width = Math.max(cols * 457200, w - margin * 2), colW = Math.floor(width / cols);
  const right = numberColumns(table.rows);
  const cell = (text: string, head: boolean, c: number) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${text
    ? `<a:p>${right[c] ? '<a:pPr algn="r"/>' : ""}<a:r><a:rPr lang="en-US" sz="1200"${head ? ' b="1"' : ""} dirty="0"/><a:t>${escapeHtml(text)}</a:t></a:r></a:p>` : "<a:p/>"}</a:txBody><a:tcPr/></a:tc>`;
  const trs = rows.map((r, i) => `<a:tr h="${rowH}">${Array.from({ length: cols }, (_, c) => cell(r[c] ?? "", i === 0, c)).join("")}</a:tr>`).join("");
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Linked table" descr="${escapeHtml(mark)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${margin}" y="${top}"/><a:ext cx="${colW * cols}" cy="${rowH * rows.length}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr>` +
    `<a:tblGrid>${`<a:gridCol w="${colW}"/>`.repeat(cols)}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

/** Where the marked content is in a slide: [start, end) of its element, a table's `p:graphicFrame`, a picture's `p:pic` or a box's `p:sp`. */
export function markedShape(xml: string, mark: string, tag: "p:graphicFrame" | "p:pic" | "p:sp"): [number, number] | null {
  const hit = new RegExp(`<p:cNvPr\\b[^>]*\\bdescr="${escapeRegExp(escapeHtml(mark))}"`).exec(xml);
  if (!hit) return null;
  const start = Math.max(xml.lastIndexOf(`<${tag}>`, hit.index), xml.lastIndexOf(`<${tag} `, hit.index));
  const end = xml.indexOf(`</${tag}>`, hit.index);
  return start < 0 || end < 0 ? null : [start, end + tag.length + 3];
}

/** The frame in the place and the width another has. */
function inPlaceOf(was: string, fresh: string): string {
  const off = /<p:xfrm\b[^>]*>\s*(<a:off\b[^>]*\/>)/.exec(was)?.[1];
  return off ? fresh.replace(/(<p:xfrm>)<a:off\b[^>]*\/>/, `$1${off}`) : fresh;
}

/**
 * The deck with the joined table on its slide, as the sheet has it now: the marked table given the sheet's words, in the place and
 * the look the person gave it (server/keeplook.ts) and with the rest of its slide left as it is, or a slide
 * added at the end with it the first time. Null when the deck already shows exactly this, or cannot be read.
 */
export function withJoinedSlide(pptx: Buffer, table: SlideTable, mark: string, caption: string): Buffer | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(pptx)); } catch { return null; }
  const pres = files["ppt/presentation.xml"];
  if (!pres) return null;
  const w = Number(/<p:sldSz\b[^>]*\bcx="(\d+)"/.exec(strFromU8(pres))?.[1]) || 12192000;
  const at = markedSlide(files, mark);
  if (at) {
    const was = strFromU8(files[at]!), xml = recaptioned(was, caption);
    const frame = markedShape(xml, mark, "p:graphicFrame");
    const fresh = tableFrame(table, mark, w);
    const now = frame && xml.slice(frame[0], frame[1]);
    if (now && JSON.stringify(slideTableWords(now)) === JSON.stringify(slideTableWords(fresh))) {
      if (xml === was) return null;
      files[at] = strToU8(xml);
      return Buffer.from(zipSync(files));
    }
    // The frame gone from the slide (deleted there): the slide is the link's, so the table goes back on it.
    const end = xml.lastIndexOf("</p:spTree>");
    if (!frame && end < 0) return null;
    files[at] = strToU8(frame ? xml.slice(0, frame[0]) + (refillSlideTable(now!, shownRows(table)) ?? inPlaceOf(now!, fresh)) + xml.slice(frame[1]) : xml.slice(0, end) + fresh + xml.slice(end));
    return Buffer.from(zipSync(files));
  }
  return appendSlide(files, ownSlideXml(mark, caption, w, tableFrame(table, mark, w)), []) ? Buffer.from(zipSync(files)) : null;
}

/** The layout a new slide takes: the one the last slide uses, or the first there is. */
function lastLayout(files: Record<string, Uint8Array>): string | null {
  const last = slideParts(files).at(-1);
  const lastRels = last ? files[last.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")] : undefined;
  return (lastRels && /Target="([^"]*slideLayout[^"]*)"/.exec(strFromU8(lastRels))?.[1])
    ?? (Object.keys(files).find((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f))?.replace(/^ppt\//, "../")) ?? null;
}

const slideRels = (layout: string, more: readonly string[]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${LAYOUT_REL}" Target="${layout}"/>${more.join("")}</Relationships>`;

/** A slide added at the end of the deck, on the layout the last slide uses, with its relationships (`more`, after the
    layout's rId1). False when the deck's parts could not take it; `files` is then left as it was. */
function appendSlide(files: Record<string, Uint8Array>, xml: string, more: readonly string[]): boolean {
  const parts = slideParts(files);
  const used = new Set(Object.keys(files));
  let n = parts.length + 1;
  while (used.has(`ppt/slides/slide${n}.xml`)) n += 1;
  const part = `ppt/slides/slide${n}.xml`;
  const layout = lastLayout(files);
  const pres = files["ppt/presentation.xml"];
  if (!layout || !pres) return false;
  // The presentation's relationship to it, and its place at the end of the list of slides.
  const relsPart = "ppt/_rels/presentation.xml.rels";
  const rels = strFromU8(files[relsPart] ?? strToU8(""));
  if (!rels.includes("</Relationships>")) return false;
  let rid = 1;
  while (new RegExp(`\\bId="rId${rid}"`).test(rels)) rid += 1;
  let list = strFromU8(pres);
  const ids = [...list.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1]));
  const id = Math.max(255, ...ids) + 1;
  list = list.includes("</p:sldIdLst>") ? list.replace("</p:sldIdLst>", `<p:sldId id="${id}" r:id="rId${rid}"/></p:sldIdLst>`)
    : list.replace(/(<\/p:sldMasterIdLst>)/, `$1<p:sldIdLst><p:sldId id="${id}" r:id="rId${rid}"/></p:sldIdLst>`);
  if (!list.includes(`r:id="rId${rid}"`)) return false;
  files[part] = strToU8(xml);
  files[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(slideRels(layout, more));
  files[relsPart] = strToU8(rels.replace("</Relationships>", `<Relationship Id="rId${rid}" Type="${SLIDE_REL}" Target="slides/slide${n}.xml"/></Relationships>`));
  files["ppt/presentation.xml"] = strToU8(list);
  const types = files["[Content_Types].xml"];
  if (types) files["[Content_Types].xml"] = strToU8(strFromU8(types).replace("</Types>", `<Override PartName="/${part}" ContentType="${SLIDE_TYPE}"/></Types>`));
  return true;
}

const IMAGE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";

/** What the caption says it was written for, in its description: how a caption the person has since changed is told from one that is
    still the link's, which follows a rename of what is linked (S-L1). */
const FROM = "Linked from ";

/** The slide with its caption as what is linked is called now; the same slide when it is, or when the person wrote their own. */
function recaptioned(slide: string, caption: string): string {
  const hit = caption ? /<p:cNvPr\b[^>]*\bdescr="Linked from ([^"]*)"/.exec(slide) : null;
  if (!hit || hit[1] === escapeHtml(caption)) return slide;
  const start = Math.max(slide.lastIndexOf("<p:sp>", hit.index), slide.lastIndexOf("<p:sp ", hit.index)), end = slide.indexOf("</p:sp>", hit.index);
  if (start < 0 || end < 0) return slide;
  const box = slide.slice(start, end), runs = [...box.matchAll(/<a:t>([^<]*)<\/a:t>/g)];
  if (runs.map((m) => m[1]).join("") !== hit[1]) return slide;
  let n = 0;
  const next = box.replace(/<a:t>[^<]*<\/a:t>/g, () => (n++ === 0 ? `<a:t>${escapeHtml(caption)}</a:t>` : "<a:t></a:t>"))
    .replace(`descr="Linked from ${hit[1]}"`, () => `descr="${escapeHtml(FROM + caption)}"`);
  return slide.slice(0, start) + next + slide.slice(end);
}

/** A slide's own XML around `shapes`, under a small caption if it has one, named by the mark. */
function ownSlideXml(mark: string, caption: string, w: number, shapes: string): string {
  const title = !caption ? "" : `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Caption" descr="${escapeHtml(FROM + caption)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="381000"/><a:ext cx="${Math.max(914400, w - 914400)}" cy="609600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2000" b="1" dirty="0"/><a:t>${escapeHtml(caption)}</a:t></a:r></a:p></p:txBody></p:sp>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${NS}><p:cSld name="${escapeHtml(mark)}"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${title}${shapes}</p:spTree></p:cSld>` +
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
}

/** The part of the picture a slide's relationship points at, read through the slide's own relationships. */
function pictureAt(files: Record<string, Uint8Array>, part: string, rid: string): string | null {
  const rels = files[part.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")];
  if (!rels) return null;
  const rel = [...strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)].find((m) => new RegExp(`\\bId="${escapeRegExp(rid)}"`).test(m[0]))?.[0];
  const target = rel && /\bTarget="([^"]+)"/.exec(rel)?.[1];
  if (!target) return null;
  const at = target.startsWith("/") ? target.slice(1) : `ppt/slides/${target}`.replace(/[^/]+\/\.\.\//g, "");
  return files[at] ? at : null;
}

/** A link's slide, for the live links besides a sheet's table (server/linkedwork.ts): a picture or a document's words. */
export interface LinkSlide {
  /** The slide's title the first time, the person's to change; "" when what is linked has a title of its own. */
  caption: string;
  /** What goes on the slide under its caption, for a slide `w` by `h` EMU; a picture is related as rId2. */
  shapes: (w: number, h: number) => string;
  /** Whether the marked slide already shows it: its XML, and the bytes behind one of its pictures. */
  same: (slide: string, picture: (rid: string) => Uint8Array | null) => boolean;
  /** The slide with the content as it is now, in the place and the look it has there; null when it is not on the slide any more. A
      picture's new bytes go where its relationship (`rid`) points. */
  refresh: (slide: string, picture: (rid: string) => Uint8Array | null) => { slide: string; rid?: string } | null;
  /** The picture the slide shows (rId2), kept in the deck as ppt/media/<name>. */
  media?: { name: string; data: Uint8Array };
}

/**
 * The deck with a link's slide in it as the source has it now: what is linked given its new words or picture where it stands, the rest
 * of its slide left as it is (made again when the person took the content off it), or a slide added at the end the first time. Null when the slide already shows exactly this, or the deck cannot be read.
 */
export function withLinkSlide(pptx: Buffer, mark: string, link: LinkSlide): Buffer | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(pptx)); } catch { return null; }
  const pres = files["ppt/presentation.xml"];
  if (!pres) return null;
  const size = strFromU8(pres);
  const w = Number(/<p:sldSz\b[^>]*\bcx="(\d+)"/.exec(size)?.[1]) || 12192000;
  const h = Number(/<p:sldSz\b[^>]*\bcy="(\d+)"/.exec(size)?.[1]) || 6858000;
  const at = markedSlide(files, mark);
  if (at) {
    const was = strFromU8(files[at]!), slide = recaptioned(was, link.caption), bytes = (rid: string) => { const p = pictureAt(files, at, rid); return p ? files[p]! : null; };
    if (link.same(slide, bytes)) {
      if (slide === was) return null;
      files[at] = strToU8(slide);
      return Buffer.from(zipSync(files));
    }
    const kept = link.refresh(slide, bytes), into = kept?.rid ? pictureAt(files, at, kept.rid) : null;
    if (kept && (!link.media || into?.endsWith(".png"))) {
      if (link.media && into) files[into] = link.media.data;
      files[at] = strToU8(kept.slide);
      return Buffer.from(zipSync(files));
    }
  }
  // A picture of its own: one an earlier link left as the deck's own (Make a copy) stays as it is.
  let name = link.media?.name ?? "";
  for (let n = 2; link.media && files[`ppt/media/${name}`]; n += 1) name = link.media.name.replace(/\.(\w+)$/, `-${n}.$1`);
  const more = link.media ? [`<Relationship Id="rId2" Type="${IMAGE_REL}" Target="../media/${name}"/>`] : [];
  if (link.media) {
    files[`ppt/media/${name}`] = link.media.data;
    const ext = link.media.name.split(".").pop()!.toLowerCase();
    const types = files["[Content_Types].xml"];
    if (types && !new RegExp(`<Default\\b[^>]*\\bExtension="${ext}"`, "i").test(strFromU8(types))) {
      files["[Content_Types].xml"] = strToU8(strFromU8(types).replace("</Types>", `<Default Extension="${ext}" ContentType="image/${ext === "jpg" ? "jpeg" : ext}"/></Types>`));
    }
  }
  const xml = ownSlideXml(mark, link.caption, w, link.shapes(w, h));
  if (at) {
    const relsPart = at.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels");
    const layout = /Target="([^"]*slideLayout[^"]*)"/.exec(strFromU8(files[relsPart] ?? strToU8("")))?.[1] ?? lastLayout(files);
    if (!layout) return null;
    files[at] = strToU8(xml);
    files[relsPart] = strToU8(slideRels(layout, more));
    return Buffer.from(zipSync(files));
  }
  return appendSlide(files, xml, more) ? Buffer.from(zipSync(files)) : null;
}

/** Whether a deck holds the slide a join put in it. */
export function hasJoinedSlide(pptx: Buffer, mark: string): boolean {
  try { return markedSlide(unzipSync(new Uint8Array(pptx)), mark) !== null; } catch { return false; }
}

/**
 * The line's Make a copy or Unlink (S-L8): the slide becomes the deck's own (its marks taken off, so it is an ordinary
 * slide), or goes with its table. Null when the deck holds no such slide.
 */
export function withoutJoinedSlide(pptx: Buffer, mark: string, how: "copy" | "unlink"): Buffer | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(pptx)); } catch { return null; }
  const at = markedSlide(files, mark);
  if (!at) return null;
  if (how === "copy") {
    const m = escapeRegExp(escapeHtml(mark));
    files[at] = strToU8(strFromU8(files[at]!).replace(new RegExp(`(<p:cSld\\b[^>]*?)\\s+name="${m}"`), "$1").replace(new RegExp(`\\s+descr="(?:${m}|${FROM}[^"]*)"`, "g"), ""));
    return Buffer.from(zipSync(files));
  }
  const file = at.replace(/^ppt\//, "");
  const relsPart = "ppt/_rels/presentation.xml.rels";
  const rels = strFromU8(files[relsPart]!);
  const rid = new RegExp(`<Relationship\\b[^>]*\\bId="([^"]+)"[^>]*\\bTarget="/?(?:ppt/)?${escapeRegExp(file)}"`).exec(rels)?.[1];
  if (!rid) return null;
  files[relsPart] = strToU8(rels.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${escapeRegExp(rid)}"[^>]*/>`), ""));
  files["ppt/presentation.xml"] = strToU8(strFromU8(files["ppt/presentation.xml"]!).replace(new RegExp(`<p:sldId\\b[^>]*\\br:id="${escapeRegExp(rid)}"[^>]*/>`), ""));
  delete files[at];
  delete files[at.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")];
  const types = files["[Content_Types].xml"];
  if (types) files["[Content_Types].xml"] = strToU8(strFromU8(types).replace(new RegExp(`<Override PartName="/${escapeRegExp(at)}"[^>]*/>`), ""));
  return Buffer.from(zipSync(files));
}

/** Each joined slide's table words, by the mark its slide carries. */
function joinedSlideWords(pptx: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(pptx)); } catch { return out; }
  for (const part of slideParts(files)) {
    const xml = strFromU8(files[part]!);
    const mark = /<p:cSld\b[^>]*\bname="(autora-join:[^"]+)"/.exec(xml)?.[1];
    if (mark) out.set(unesc(mark), JSON.stringify(slideTableWords(xml)));
  }
  return out;
}

/** The joined slides an edit changed or took out: a linked table is the sheet's, read-only in the deck (S-L3, S-L11). */
export function joinedSlideTouched(before: Buffer, after: Buffer): string[] {
  const was = joinedSlideWords(before), now = joinedSlideWords(after);
  return [...was.keys()].filter((mark) => now.get(mark) !== was.get(mark));
}
