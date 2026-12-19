/**
 * A part of a sheet linked into a document or a deck (S-L1, S-L4, S-L4a; LK-5): a cell range rather than the whole sheet.
 *
 * The part follows its cells as a formula's reference does: the workbook keeps a name for the range (`AutoraLink_<id>`, a
 * defined name like any other in the Name Manager), and the spreadsheet engine moves a name's reference when rows or columns
 * go in or out around it. The link reads the name each time, so rows put in above the range do not break it. When the cells
 * are deleted the name says `#REF!`: the link keeps the last table it showed (S-L9) rather than show nothing.
 *
 * Plain functions on the workbook's bytes; null when there is nothing to change or the workbook cannot be read.
 */
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { xlsxCells } from "./officedesk";

/** The most of a part a document's table shows. */
const MAX_ROWS = 60;
const MAX_COLS = 16;

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const reEsc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The name the workbook keeps for a part. */
export const partNameIn = (id: string) => `AutoraLink_${id}`;

const colNumber = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colLetters = (n: number) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** A range's corners, from "B2:D9" (any `$` ignored); null when it is not one. */
function corners(range: string): { top: number; left: number; bottom: number; right: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/.exec(range);
  if (!m) return null;
  const a = { c: colNumber(m[1]!), r: Number(m[2]) }, b = { c: colNumber(m[3]!), r: Number(m[4]) };
  return { top: Math.min(a.r, b.r), left: Math.min(a.c, b.c), bottom: Math.max(a.r, b.r), right: Math.max(a.c, b.c) };
}

function workbook(xlsx: Buffer): { files: Record<string, Uint8Array>; xml: string } | null {
  try {
    const files = unzipSync(new Uint8Array(xlsx));
    const part = files["xl/workbook.xml"];
    return part ? { files, xml: strFromU8(part) } : null;
  } catch {
    return null;
  }
}

/** The sheets' names, in order. */
const sheetNames = (xml: string) => [...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => unesc(m[1]!));

/** A sheet and a range as a defined name writes them: 'Sheet 1'!$B$2:$D$9. */
function refText(sheet: string, range: string): string | null {
  const c = corners(range);
  if (!c) return null;
  return `'${sheet.replace(/'/g, "''")}'!$${colLetters(c.left)}$${c.top}:$${colLetters(c.right)}$${c.bottom}`;
}

/** Where a part is now: its sheet and range, by the workbook's name for it; "gone" when its cells were deleted (#REF!), null
    when the workbook has no such name. */
export function partNow(xlsx: Buffer, id: string): { sheet: string; range: string } | "gone" | null {
  const book = workbook(xlsx);
  if (!book) return null;
  const m = new RegExp(`<definedName\\b[^>]*\\bname="${reEsc(partNameIn(id))}"[^>]*>([^<]*)</definedName>`).exec(book.xml);
  if (!m) return null;
  const ref = unesc(m[1]!).trim();
  if (/#REF!/i.test(ref)) return "gone";
  const hit = /^(?:'((?:[^']|'')+)'|([^!]+))!(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)$/.exec(ref);
  if (!hit) return "gone";
  const sheet = (hit[1] ?? hit[2]!).replace(/''/g, "'");
  const range = hit[3]!.includes(":") ? hit[3]! : `${hit[3]}:${hit[3]}`;
  return { sheet, range: range.replace(/\$/g, "") };
}

/**
 * The workbook with a name kept for the part: its range on the sheet it names, or on the first sheet. Null when the name is
 * there already, or the range cannot be read.
 */
export function withPartName(xlsx: Buffer, id: string, picked: string): Buffer | null {
  const book = workbook(xlsx);
  if (!book || new RegExp(`<definedName\\b[^>]*\\bname="${reEsc(partNameIn(id))}"`).test(book.xml)) return null;
  const bang = picked.lastIndexOf("!");
  const sheet = bang >= 0 ? picked.slice(0, bang) : sheetNames(book.xml)[0];
  if (!sheet || (bang >= 0 && !sheetNames(book.xml).includes(sheet))) return null;
  const ref = refText(sheet, picked.slice(bang + 1));
  if (!ref) return null;
  const name = `<definedName name="${esc(partNameIn(id))}">${esc(ref)}</definedName>`;
  let xml = book.xml;
  if (xml.includes("</definedNames>")) xml = xml.replace("</definedNames>", `${name}</definedNames>`);
  else if (/<definedNames\s*\/>/.test(xml)) xml = xml.replace(/<definedNames\s*\/>/, `<definedNames>${name}</definedNames>`);
  // In the schema's order: after the sheets, before the workbook's calculation properties and anything after them.
  else if (xml.includes("</sheets>")) xml = xml.replace("</sheets>", `</sheets><definedNames>${name}</definedNames>`);
  else return null;
  book.files["xl/workbook.xml"] = strToU8(xml);
  return Buffer.from(zipSync(book.files));
}

/** The workbook without the part's name (its link ended). Null when it has none. */
export function withoutPartName(xlsx: Buffer, id: string): Buffer | null {
  const book = workbook(xlsx);
  if (!book) return null;
  const re = new RegExp(`<definedName\\b[^>]*\\bname="${reEsc(partNameIn(id))}"[^>]*>[^<]*</definedName>`);
  if (!re.test(book.xml)) return null;
  book.files["xl/workbook.xml"] = strToU8(book.xml.replace(re, "").replace(/<definedNames>\s*<\/definedNames>/, ""));
  return Buffer.from(zipSync(book.files));
}

/** The part's cells as rows, its values as the sheet shows them; null when the workbook cannot be read. */
export function partTable(xlsx: Buffer, at: { sheet: string; range: string }): { sheet: string; rows: string[][]; clipped: boolean } | null {
  const c = corners(at.range);
  const cells = xlsxCells(xlsx, { values: true });
  if (!c || !cells) return null;
  const bottom = Math.min(c.bottom, c.top + MAX_ROWS - 1), right = Math.min(c.right, c.left + MAX_COLS - 1);
  const rows: string[][] = [];
  for (let r = c.top; r <= bottom; r += 1) {
    const row: string[] = [];
    for (let col = c.left; col <= right; col += 1) {
      const v = cells.get(`${at.sheet}!${colLetters(col)}${r}`) ?? "";
      row.push(/^-?\d+\.\d{9,}$/.test(v) ? String(Number(Number(v).toPrecision(12))) : v);
    }
    rows.push(row);
  }
  return { sheet: at.sheet, rows, clipped: bottom < c.bottom || right < c.right };
}
