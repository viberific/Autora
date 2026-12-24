/**
 * Linked content written again in the look it has (docs/PANACEA-SPEC.md S-L2, S-L3). The words of a linked table and the lines of a linked
 * document are the source's, but how they look where they are shown is the person's: the widths they gave the columns, a row they coloured,
 * the size and the place. So a change in the source goes into the table or the box that is there, cell by cell and line by line, and
 * only what is new takes a look from its neighbour. Null when that cannot be done (cells merged there, changes being tracked): the caller
 * then writes it afresh.
 *
 * Plain functions on the XML of a Word table (`w:`) and a PowerPoint one (`a:`).
 */
import { escapeHtml } from "./text";

const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * Which of the old rows (or lines) each new one takes its look from. The ones still there keep their own, wherever they are now; one whose
 * words changed in place keeps its place's; one put in takes the look of the one before it, and never the heading's while there is another.
 */
export function looksFrom(old: readonly string[], next: readonly string[]): number[] {
  // The longest run of rows in both, in order.
  const best = Array.from({ length: old.length + 1 }, () => new Array<number>(next.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i -= 1) for (let j = next.length - 1; j >= 0; j -= 1) {
    best[i]![j] = old[i] === next[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  }
  const out: number[] = [];
  let i = 0, j = 0;
  while (j < next.length) {
    // Up to the next row in both: those between are taken to be the same rows with other words, as far as there are any.
    let toOld = i, toNew = j;
    while (toOld < old.length && toNew < next.length && old[toOld] !== next[toNew]) {
      if (best[toOld + 1]![toNew]! >= best[toOld]![toNew + 1]!) toOld += 1; else toNew += 1;
    }
    if (toOld >= old.length || toNew >= next.length) { toOld = old.length; toNew = next.length; }
    for (; j < toNew; j += 1) {
      if (i < toOld) { out.push(i); i += 1; continue; }
      const before = out.at(-1) ?? 0;
      out.push(j > 0 && before === 0 && old.length > 1 ? 1 : before);
    }
    if (j < next.length) { out.push(toOld); i = toOld + 1; j += 1; }
  }
  return out;
}

interface Dialect {
  row: string; cell: string;
  /** What cannot be written into: merged cells, tracked changes, a table in a table. */
  odd: RegExp;
  words: RegExp;
  /** How a cell's words are written, "" for plainly; null when it has none. */
  look: (cell: string) => string | null;
  write: (cell: string, text: string, look: string) => string;
  /** The columns' widths, shared evenly within the width the table has. */
  columns: (table: string, n: number) => string;
  /** What a row or cell used a second time must not carry over: ids that are one row's own. */
  own: RegExp;
}

const WORD: Dialect = {
  row: "w:tr", cell: "w:tc",
  odd: /<w:(?:gridSpan|vMerge|hMerge|ins|del|moveFrom|moveTo|sdt)\b|<w:tbl>[\s\S]*<w:tbl>/,
  words: /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g,
  look: (cell) => { const run = /<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)?/.exec(cell); return run ? run[1] ?? "" : null; },
  write(cell, text, look) {
    const open = /^<w:tc\b[^>]*>(?:\s*<w:tcPr\s*\/>|\s*<w:tcPr>[\s\S]*?<\/w:tcPr>)?/.exec(cell)![0];
    const para = /<w:p(?:\s[^>]*)?>\s*(<w:pPr>[\s\S]*?<\/w:pPr>)/.exec(cell)?.[1] ?? "";
    return `${open}<w:p>${para}${text ? `<w:r>${look}<w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r>` : ""}</w:p></w:tc>`;
  },
  columns(table, n) {
    const total = [...table.matchAll(/<w:gridCol\b[^>]*\bw:w="(\d+)"/g)].reduce((sum, m) => sum + Number(m[1]), 0) || 9360, w = Math.floor(total / n);
    return table.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/, `<w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(n)}</w:tblGrid>`).replace(/<w:tcW\b[^>]*\/>/g, `<w:tcW w:w="${w}" w:type="dxa"/>`);
  },
  own: /\s+w14:(?:paraId|textId)="[^"]*"/g,
};

const RUN_LOOK = /<a:r>\s*(<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>)?/;
const PARA_LOOK = /<a:p(?:\s[^>]*)?>\s*(<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>)/;
const FIRST_PARA = /<a:p(?:\s[^>]*)?\/?>/;

const SLIDE: Dialect = {
  row: "a:tr", cell: "a:tc",
  odd: /<a:tc\b[^>]*\b(?:gridSpan|rowSpan|hMerge|vMerge)=/,
  words: /<a:t>([^<]*)<\/a:t>/g,
  look(cell) {
    const run = RUN_LOOK.exec(cell);
    if (run) return run[1] ?? "";
    // An empty cell says how words typed into it would look.
    return /<a:endParaRPr\b[^>]*\/>|<a:endParaRPr\b[^>]*>[\s\S]*?<\/a:endParaRPr>/.exec(cell)?.[0].replace(/a:endParaRPr/g, "a:rPr") ?? null;
  },
  write(cell, text, look) {
    const at = cell.search(FIRST_PARA), end = cell.indexOf("</a:txBody>");
    if (at < 0 || end < at) return cell;
    return `${cell.slice(0, at)}<a:p>${PARA_LOOK.exec(cell)?.[1] ?? ""}${text ? `<a:r>${look}<a:t>${escapeHtml(text)}</a:t></a:r>` : ""}</a:p>${cell.slice(end)}`;
  },
  columns(table, n) {
    const total = [...table.matchAll(/<a:gridCol\b[^>]*\bw="(\d+)"/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    return total ? table.replace(/<a:tblGrid>[\s\S]*?<\/a:tblGrid>/, `<a:tblGrid>${`<a:gridCol w="${Math.floor(total / n)}"/>`.repeat(n)}</a:tblGrid>`) : table;
  },
  own: /<a:extLst>[\s\S]*?<\/a:extLst>/g,
};

/** The table with these rows in it, in the look it has; null when it has to be written afresh. */
function refill(table: string, rows: readonly string[][], d: Dialect): string | null {
  if (!rows.length || d.odd.test(table)) return null;
  const all = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "g"))];
  const trs = all(table, d.row), cells = trs.map((tr) => all(tr[0], d.cell).map((c) => c[0]));
  const had = cells[0]?.length ?? 0, cols = Math.max(...rows.map((r) => r.length));
  if (!had || !cols || cells.some((r) => r.length !== had)) return null;
  const wordsIn = (cell: string) => [...cell.matchAll(d.words)].map((t) => unesc(t[1]!)).join("");
  const from = looksFrom(cells.map((r) => wordsIn(r[0]!)), rows.map((r) => r[0] ?? ""));
  const used = new Set<number>();
  const written = rows.map((row, i) => {
    const at = from[i]!, again = used.has(at);
    used.add(at);
    const tr = again ? trs[at]![0].replace(d.own, "") : trs[at]![0], was = all(tr, d.cell).map((c) => c[0]);
    const rowLook = was.map(d.look).find((l) => l !== null) ?? "";
    const body = Array.from({ length: cols }, (_, c) => {
      const cell = was[Math.min(c, had - 1)]!, text = row[c] ?? "";
      return c < had && wordsIn(cell) === text ? cell : d.write(c < had ? cell : cell.replace(d.own, ""), text, d.look(cell) ?? rowLook);
    }).join("");
    return tr.slice(0, tr.indexOf(was[0]!)) + body + tr.slice(tr.lastIndexOf(was.at(-1)!) + was.at(-1)!.length);
  });
  const last = trs.at(-1)!, made = table.slice(0, trs[0]!.index) + written.join("") + table.slice(last.index + last[0].length);
  return cols === had ? made : d.columns(made, cols);
}

/** A Word table (`<w:tbl>`) with these rows in it. */
export const refillDocTable = (table: string, rows: readonly string[][]): string | null => refill(table, rows, WORD);

/** A slide's table (its `<p:graphicFrame>`) with these rows in it, the frame as tall as they are. */
export function refillSlideTable(frame: string, rows: readonly string[][]): string | null {
  const made = refill(frame, rows, SLIDE);
  if (!made) return null;
  const tall = [...made.matchAll(/<a:tr\b[^>]*\bh="(\d+)"/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  return tall ? made.replace(/(<p:xfrm\b[^>]*>\s*<a:off\b[^>]*\/>\s*<a:ext\b[^>]*\bcy=")\d+"/, `$1${tall}"`) : made;
}

/** A linked document's line: its words, what it is there, and how it is written on a slide of its own. */
interface FreshLine { text: string; as: string; xml: string }

/** A slide's box (its `<p:sp>`) with these lines in it. */
export function refillLines(shape: string, lines: readonly FreshLine[]): string | null {
  const at = shape.search(FIRST_PARA), end = shape.indexOf("</p:txBody>");
  if (at < 0 || end < at) return null;
  const old = [...shape.slice(at, end).matchAll(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>|<a:p\/>/g)].map((m) => ({ xml: m[0], text: [...m[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => unesc(t[1]!)).join("") }));
  if (!old.length) return null;
  const from = looksFrom(old.map((p) => p.text), lines.map((l) => l.text));
  const still = new Set(lines.map((l) => l.text));
  // A line that is new looks as the others of its kind do by now (a list's mark, a heading's colour).
  const kin = new Map<string, string>();
  lines.forEach((l, i) => { const p = old[from[i]!]!; if (p.text === l.text && !kin.has(l.as)) kin.set(l.as, p.xml); });
  const alike = (a: string, b: string) => [/<a:bu(?:Char|AutoNum)\b/, /\bb="1"/].every((r) => r.test(a) === r.test(b));
  const written = lines.map((l, i) => {
    const p = old[from[i]!]!;
    if (p.text === l.text) return p.xml;
    const like = !still.has(p.text) && alike(p.xml, l.xml) ? p.xml : kin.get(l.as);
    return like ? `<a:p>${PARA_LOOK.exec(like)?.[1] ?? ""}<a:r>${RUN_LOOK.exec(like)?.[1] ?? ""}<a:t>${escapeHtml(l.text)}</a:t></a:r></a:p>` : l.xml;
  });
  return shape.slice(0, at) + written.join("") + shape.slice(end);
}

interface Size { w: number; h: number }
/** Whether two pictures have the same shape, so that one can stand exactly where the other does. */
export const sameShape = (a: Size | null, b: Size | null) => Boolean(a && b && Math.abs(a.w / a.h - b.w / b.h) < 0.01 * (b.w / b.h));
