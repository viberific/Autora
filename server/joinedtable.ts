import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { escapeHtml } from "./text";

/**
 * A joined table in a Word document (server/officejoin.ts): found by the mark it carries in its alt text, and read as its
 * cells' words. Apart from the join itself so that the Office tools (server/office.ts) can tell when an edit would change
 * linked content, which is read-only (docs/PANACEA-SPEC.md, S-L3, S-L11; answer 15).
 */
const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Where the marked table is in a document's body: [start, end) of its `<w:tbl>`, nested tables and all. */
export function markedTable(xml: string, mark: string): [number, number] | null {
  const re = new RegExp(`<w:tblDescription\\b[^>]*\\bw:val="${escapeHtml(mark).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`);
  const hit = re.exec(xml);
  if (!hit) return null;
  // The table that holds the mark: the nearest opening before it whose own end is after it.
  const opening = /<w:tbl>/g;
  let start = -1;
  for (let m = opening.exec(xml); m && m.index < hit.index; m = opening.exec(xml)) start = m.index;
  const end = start < 0 ? null : tableEnd(xml, start);
  return end === null ? null : [start, end];
}

/** Where the table that begins at `start` ends, tables inside it and all; null when it does not. */
export function tableEnd(xml: string, start: number): number | null {
  const tag = /<w:tbl>|<\/w:tbl>/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    depth += m[0] === "<w:tbl>" ? 1 : -1;
    if (depth === 0) return m.index + m[0].length;
  }
  return null;
}

/** The words of a table's cells, row by row, the way they compare with a sheet's. */
export function tableWords(tbl: string): string[][] {
  return [...tbl.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((tr) =>
    [...tr[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((tc) =>
      [...tc[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => unesc(t[1] ?? "")).join("")));
}

/** Every joined table's words in a document, by its mark; empty when it has none or cannot be read. */
export function joinedWords(docx: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const part = unzipSync(new Uint8Array(docx))["word/document.xml"];
    if (!part) return out;
    const xml = strFromU8(part);
    for (const m of xml.matchAll(/<w:tblDescription\b[^>]*\bw:val="(autora-join:[^"]*)"/g)) {
      const mark = unesc(m[1]!);
      const at = markedTable(xml, mark);
      if (at) out.set(mark, JSON.stringify(tableWords(xml.slice(at[0], at[1]))));
    }
  } catch { /* not a document this can read: nothing joined in it */ }
  return out;
}

/** The joined tables an edit changed or took out: their marks. */
export function joinedTouched(before: Buffer, after: Buffer): string[] {
  const was = joinedWords(before), now = joinedWords(after);
  return [...was.keys()].filter((mark) => now.get(mark) !== was.get(mark));
}

/**
 * A join ended from its line's menu (docs/PANACEA-SPEC.md, S-L8; LK-9): "copy" leaves the table in the document as its
 * own, ordinary and editable (its mark and its "Linked from" caption taken off), and "unlink" takes the table out, with
 * the empty paragraph that was put after it. Null when the document holds no such table or cannot be read.
 */
export function withoutJoinedTable(docx: Buffer, mark: string, how: "copy" | "unlink"): Buffer | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(docx));
  } catch {
    return null;
  }
  const part = files["word/document.xml"];
  if (!part) return null;
  const xml = strFromU8(part);
  const had = markedTable(xml, mark);
  if (!had) return null;
  let next: string;
  if (how === "unlink") {
    const after = xml.slice(had[1]).startsWith("<w:p/>") ? had[1] + "<w:p/>".length : had[1];
    next = xml.slice(0, had[0]) + xml.slice(after);
  } else {
    const tbl = xml.slice(had[0], had[1])
      .replace(/<w:tblCaption\b[^>]*\/>/, "")
      .replace(/<w:tblDescription\b[^>]*\/>/, "");
    next = xml.slice(0, had[0]) + tbl + xml.slice(had[1]);
  }
  files["word/document.xml"] = strToU8(next);
  return Buffer.from(zipSync(files));
}
