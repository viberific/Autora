/**
 * Joined windows, kept live (src/lib/panacea/joins.ts). The person dragged the Sheets window onto the Pages window and
 * let go (or onto Slides: the table goes on a slide of its own, server/joinedslide.ts): the document shows the sheet's table, and every change to the sheet (the person's, the agent's, a version
 * gone back to) is in the document's table a moment later, in the open Pages window, without reopening anything.
 *
 * How: the table in the document is an ordinary Word table that carries a mark in its alt text (`w:tblDescription`,
 * which GenOffice's editor keeps when it saves). When the sheet changes, its first sheet's used cells are read, and the
 * marked table is given their words again, in the look the person gave it there (server/keeplook.ts), or added at the end of the
 * document the first time. It is rewritten only when its words differ from the sheet's, so the editor's own way of saving a
 * table never starts a loop, and an edit the person makes elsewhere in the document is never touched.
 *
 * The table is the sheet's and read-only in the document (S-L3; answer 15): a change made to it there is put back from
 * the sheet once the person stops typing, and office_edit refuses one (server/joinedtable.ts). What it is not: only the first sheet is shown; and an exported .docx holds the table as a copy, not a link.
 */
import crypto from "node:crypto";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { joinKeyOf, joinMark, joinMayWrite, partName, type Join } from "../src/lib/panacea/joins";
import { partNow, partTable, withPartName, withoutPartName } from "./sheetpart";
import { markedTable, tableWords, withoutJoinedTable } from "./joinedtable";
import { hasJoinedSlide, numberColumns, shownRows, withJoinedSlide, withoutJoinedSlide } from "./joinedslide";
import { refillDocTable } from "./keeplook";
import { officeData, officeFile, joinedChange, sincePersonSave, watchOfficeChange, xlsxCells, type OfficeKind } from "./officedesk";
import { escapeHtml, plainName } from "./text";

/** The most of a sheet a document's table shows; the rest is said to be there. */
const MAX_ROWS = 60;
const MAX_COLS = 16;
/** How long a change waits for more (typing in the sheet saves several times), and for the person's typing in the document to settle. */
const SETTLE_MS = 700;
const TYPING_MS = 1500;
/** The width of a page's text on Letter with 1" margins, in twentieths of a point. */
const TEXT_WIDTH = 9360;

const KIND_OF: Record<string, OfficeKind> = { "engine:sheets": "xlsx", "engine:pages": "docx", "engine:slides": "pptx" };

interface SheetTable { sheet: string; rows: string[][]; clipped: boolean }

const colNumber = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** The first sheet's filled cells as rows, from its top-left filled cell to its bottom-right; null when it has none. */
export function sheetTable(xlsx: Buffer): SheetTable | null {
  const cells = xlsxCells(xlsx, { values: true });
  if (!cells || cells.size === 0) return null;
  const first = cells.keys().next().value?.split("!")[0];
  if (first === undefined) return null;
  const at = new Map<string, string>();
  let top = Infinity, left = Infinity, bottom = 0, right = 0;
  for (const [ref, value] of cells) {
    const bang = ref.lastIndexOf("!");
    if (ref.slice(0, bang) !== first) continue;
    const m = /^([A-Z]+)(\d+)$/.exec(ref.slice(bang + 1));
    if (!m || value.trim() === "") continue;
    const c = colNumber(m[1]!), r = Number(m[2]);
    at.set(`${r}:${c}`, value);
    top = Math.min(top, r); left = Math.min(left, c); bottom = Math.max(bottom, r); right = Math.max(right, c);
  }
  if (!at.size) return null;
  const lastRow = Math.min(bottom, top + MAX_ROWS - 1), lastCol = Math.min(right, left + MAX_COLS - 1);
  const rows: string[][] = [];
  for (let r = top; r <= lastRow; r += 1) {
    const row: string[] = [];
    for (let c = left; c <= lastCol; c += 1) row.push(at.get(`${r}:${c}`) ?? "");
    rows.push(row);
  }
  return { sheet: first, rows, clipped: lastRow < bottom || lastCol < right };
}


/** The table, as Word writes one: bordered, the first row bold, the page's width shared between the columns. */
function tableXml(table: SheetTable, mark: string, caption: string): string {
  const rows = shownRows(table), cols = Math.max(1, ...rows.map((r) => r.length));
  const w = Math.floor(TEXT_WIDTH / cols);
  const right = numberColumns(table.rows);
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
  const tr = rows.map((row, i) => {
    const bold = i === 0 ? "<w:rPr><w:b/></w:rPr>" : "";
    const tcs = Array.from({ length: cols }, (_, c) => {
      const text = row[c] ?? "";
      // A row's own height, not a paragraph's room after it as well.
      const p = `<w:p><w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/>${right[c] ? '<w:jc w:val="right"/>' : ""}</w:pPr>${text ? `<w:r>${bold}<w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r>` : ""}</w:p>`;
      return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${p}</w:tc>`;
    }).join("");
    return `<w:tr>${tcs}</w:tr>`;
  }).join("");
  return "<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/>" +
    `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("")}</w:tblBorders>` +
    "<w:tblLook w:val=\"04A0\" w:firstRow=\"1\" w:lastRow=\"0\" w:firstColumn=\"0\" w:lastColumn=\"0\" w:noHBand=\"0\" w:noVBand=\"1\"/>" +
    `<w:tblCaption w:val="${escapeHtml(caption)}"/><w:tblDescription w:val="${escapeHtml(mark)}"/></w:tblPr>` +
    `<w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(cols)}</w:tblGrid>${tr}</w:tbl>`;
}

/** Whether a document already holds the table a join put in it. */
function hasJoinedTable(docx: Buffer, mark: string): boolean {
  try {
    const part = unzipSync(new Uint8Array(docx))["word/document.xml"];
    return Boolean(part && markedTable(strFromU8(part), mark));
  } catch {
    return false;
  }
}

/**
 * The document with the joined table in it, as the sheet has it now: the marked table rewritten in place, or added at
 * the end the first time. Null when the document already shows exactly this, or cannot be read.
 */
export function withJoinedTable(docx: Buffer, table: SheetTable, mark: string, caption: string): Buffer | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(docx));
  } catch {
    return null;
  }
  const part = files["word/document.xml"];
  if (!part) return null;
  const xml = strFromU8(part);
  const fresh = tableXml(table, mark, caption);
  const had = markedTable(xml, mark);
  // Its "Linked from" title (read aloud, and shown by Word) says what the sheet is called now; one the person wrote stays.
  const captioned = (t: string) => t.replace(/<w:tblCaption w:val="Linked from [^"]*"\/>/, () => `<w:tblCaption w:val="${escapeHtml(caption)}"/>`);
  let next: string;
  if (had) {
    const now = xml.slice(had[0], had[1]);
    if (JSON.stringify(tableWords(now)) === JSON.stringify(tableWords(fresh)) && captioned(now) === now) return null;
    // Its words are the sheet's; its widths, borders and colours are the person's (server/keeplook.ts).
    next = xml.slice(0, had[0]) + captioned(refillDocTable(now, shownRows(table)) ?? fresh) + xml.slice(had[1]);
  } else {
    // Before the body's own section properties (its last child), with the empty paragraph Word wants after a table.
    const end = xml.lastIndexOf("</w:body>");
    if (end < 0) return null;
    const sect = xml.lastIndexOf("<w:sectPr", end);
    const at = sect >= 0 && !xml.slice(sect, end).includes("</w:p>") ? sect : end;
    next = `${xml.slice(0, at)}${fresh}<w:p/>${xml.slice(at)}`;
  }
  files["word/document.xml"] = strToU8(next);
  return Buffer.from(zipSync(files));
}

// --------------------------------------------------------- keeping it live --

interface JoinHooks {
  /** The joins on a chat's canvas (server/panacea.ts). */
  joinsOf(session: string): readonly Join[];
  /** What a document's table is called, from the file in the joined window. */
  nameOf(session: string, kind: OfficeKind): string;
}

/**
 * Per chat: what was last seen of each joined window's work and of its joins, the change waiting to go in, and which
 * file each join's document window held when the join first wrote into it.
 */
const seen = new Map<string, { sheets: Map<string, string>; joins: string; docs: Map<string, string>; timer?: NodeJS.Timeout }>();

const hashOf = (data: Buffer | null) => (data ? crypto.createHash("sha1").update(data).digest("hex") : "");

let hooks: JoinHooks | null = null;

/** Joins ended from a line's menu whose canvas has not yet dropped them: not written again in the meantime. */
const ended = new Map<string, Set<string>>();

/**
 * The line's Make a copy or Unlink (S-L8): the document's table becomes its own, or goes. The join itself is taken off
 * the canvas by the person's board; until that lands it is not written again. False when there was no table to change.
 */
export function endJoin(session: string, from: string, to: string, how: "copy" | "unlink", partId?: string): boolean {
  const part = partId ? hooks?.joinsOf(session).find((j) => j.from === from && j.to === to && j.part?.id === partId)?.part ?? { id: partId, range: "" } : undefined;
  const set = ended.get(session) ?? new Set<string>();
  set.add(joinKeyOf({ from, to, part }));
  ended.set(session, set);
  const toKind = KIND_OF[to];
  if (toKind !== "docx" && toKind !== "pptx") return false;
  const mark = joinMark(from, part);
  const doc = officeData(session, toKind);
  const next = !doc ? null : toKind === "docx" ? withoutJoinedTable(doc, mark, how) : withoutJoinedSlide(doc, mark, how);
  // A part's link is over either way: the workbook's name for its cells goes too.
  const sheet = part ? officeData(session, "xlsx") : null;
  const unnamed = sheet && part ? withoutPartName(sheet, part.id) : null;
  if (unnamed) joinedChange(session, "xlsx", unnamed, `the name kept for the cells ${part!.range ? partName(part!) : "of a link"} was taken away with the link`);
  if (!next) return false;
  const name = hooks?.nameOf(session, KIND_OF[from] ?? "xlsx") ?? "the sheet";
  const what = part?.range ? `the cells ${partName(part)} of ${name}` : `the table from ${name}`;
  const where = toKind === "docx" ? "the document" : "the deck";
  return joinedChange(session, toKind, next, how === "copy"
    ? `${what} became ${where}'s own (no longer joined to Autora Sheets)`
    : `${what} (joined from Autora Sheets) was taken out${toKind === "pptx" ? " with its slide" : ""}`);
}

/** Bring every join of the chat up to date, now. What it changed, in words, one line per document. */
function syncJoins(session: string): string[] {
  if (!hooks) return [];
  const docs = seen.get(session)?.docs ?? new Map<string, string>();
  const said: string[] = [];
  for (const join of hooks.joinsOf(session)) {
    const fromKind = KIND_OF[join.from], toKind = KIND_OF[join.to];
    if (fromKind !== "xlsx" || (toKind !== "docx" && toKind !== "pptx")) continue;
    const sheet = officeData(session, fromKind), doc = officeData(session, toKind);
    if (!sheet || !doc) continue;
    const key = joinKeyOf(join), file = officeFile(session, toKind) ?? "", mark = joinMark(join.from, join.part);
    if (ended.get(session)?.has(key)) continue;
    const carries = toKind === "docx" ? hasJoinedTable(doc, mark) : hasJoinedSlide(doc, mark);
    if (!joinMayWrite(docs.get(key), file, carries)) continue;
    docs.set(key, file);
    const name = hooks.nameOf(session, fromKind);
    let table = join.part ? null : sheetTable(sheet);
    let what = `the table from ${name}`, caption = name;
    if (join.part) {
      /* A part (LK-5): where its cells are now, by the workbook's name for them, made the first time. Cells deleted in the
         sheet leave the last table the document had (S-L4a, S-L9). */
      let at = partNow(sheet, join.part.id);
      if (at === null) {
        const named = withPartName(sheet, join.part.id, join.part.range);
        if (named) joinedChange(session, "xlsx", named, `kept a name for the cells ${partName(join.part)}, so their link follows them`);
        if (named) at = partNow(named, join.part.id);
        const bang = join.part.range.lastIndexOf("!");
        if (at === null) at = bang >= 0 ? { sheet: join.part.range.slice(0, bang), range: join.part.range.slice(bang + 1) } : null;
        if (at === null) { const first = sheetTable(sheet)?.sheet; at = first ? { sheet: first, range: join.part.range } : null; }
      }
      if (!at || at === "gone") continue;
      table = partTable(sheet, at);
      what = `the cells ${at.range} of ${name}`;
      caption = `${name}, ${at.range}`;
    }
    if (!table) continue;
    const next = toKind === "docx" ? withJoinedTable(doc, table, mark, `Linked from Autora Sheets: ${caption}`)
      : withJoinedSlide(doc, table, mark, plainName(name));
    if (!next) continue;
    const label = `${what} (joined from Autora Sheets) ${what.startsWith("the cells") ? "were" : "was"} brought up to date${toKind === "pptx" ? " on its slide" : ""}`;
    if (joinedChange(session, toKind, next, label)) said.push(label);
  }
  return said;
}

function schedule(session: string) {
  const s = seen.get(session);
  if (!s) return;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(function run() {
    // The person is typing in a joined document: their next save is not overtaken by a document without it.
    const busy = hooks?.joinsOf(session).some((j) => KIND_OF[j.to] && sincePersonSave(session, KIND_OF[j.to]!) < TYPING_MS);
    if (busy) { s.timer = setTimeout(run, TYPING_MS); return; }
    s.timer = undefined;
    syncJoins(session);
  }, SETTLE_MS);
  s.timer.unref?.();
}

/**
 * Something changed in a chat: its canvas (a join made or taken away) or one of its windows. A join is brought up to
 * date when it is new, or when the work it shows changed; a change to the document it shows in is that document's own.
 */
export function joinsTouched(session: string) {
  if (!hooks) return;
  const joins = hooks.joinsOf(session);
  if (!joins.length && !seen.has(session)) return;
  const s = seen.get(session) ?? { sheets: new Map<string, string>(), joins: "", docs: new Map<string, string>() };
  seen.set(session, s);
  const key = joins.map(joinKeyOf).sort().join("|");
  // A join taken away forgets its file, so joining again starts from the document the window holds then.
  for (const k of [...s.docs.keys()]) if (!joins.some((j) => joinKeyOf(j) === k)) s.docs.delete(k);
  const done = ended.get(session);
  if (done) for (const k of [...done]) if (!joins.some((j) => joinKeyOf(j) === k)) done.delete(k);
  let due = key !== s.joins && joins.length > 0;
  s.joins = key;
  for (const j of joins) {
    const kind = KIND_OF[j.from];
    if (!kind) continue;
    // Its name too: a caption in the document or the deck says what the sheet is called.
    const h = `${hashOf(officeData(session, kind))} ${hooks.nameOf(session, kind)}`;
    if (s.sheets.get(j.from) !== h) { s.sheets.set(j.from, h); due = true; }
  }
  if (!joins.length) { forgetJoins(session); return; }
  if (due) schedule(session);
}

/** The chat is gone. */
export function forgetJoins(session: string) {
  const s = seen.get(session);
  if (s?.timer) clearTimeout(s.timer);
  seen.delete(session);
  ended.delete(session);
}

/** Wired once by server.ts: told of every window's change, and of every canvas's (it calls `joinsTouched`). */
export function startOfficeJoins(h: JoinHooks) {
  hooks = h;
  watchOfficeChange((session, kind) => {
    if (kind === "xlsx") { joinsTouched(session); return; }
    /* A linked table is read-only (answer 15): a change to the document or deck that touched it is put back from the sheet
       once the person stops typing. A change that left it alone finds nothing to do. */
    if (seen.has(session) && hooks?.joinsOf(session).some((j) => KIND_OF[j.to] === kind)) schedule(session);
  });
}
