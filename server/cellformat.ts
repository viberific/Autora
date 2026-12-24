/**
 * A cell's value as its sheet shows it. A workbook keeps a date as a count of days and a percentage as a fraction, with a number format
 * beside them that says how they are written; read without it, "1 May 2026" is 46143 and "13%" is 0.125. The formats are written out by
 * the library the spreadsheet editor itself uses, so a table linked from a sheet has the same words as the sheet.
 */
import { format, isDateFormat } from "numfmt";

/** The formats a workbook names by number alone (ECMA-376, 18.8.30). */
const BUILT_IN: Record<number, string> = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: '"$"#,##0;-"$"#,##0', 6: '"$"#,##0;-"$"#,##0', 7: '"$"#,##0.00;-"$"#,##0.00', 8: '"$"#,##0.00;-"$"#,##0.00',
  9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM",
  20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm", 37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)",
  41: "#,##0;-#,##0;-", 42: '"$"#,##0;-"$"#,##0;-', 43: "#,##0.00;-#,##0.00;-", 44: '"$"#,##0.00;-"$"#,##0.00;-', 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
};

const unescape = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** How each style of a workbook writes a number (its `s`, from xl/styles.xml): a function from the raw value to what is shown. With
    `dates`, only dates and times are written out, for a reader that counts with the other numbers. */
export function shownBy(styles: string, workbook: string, dates = false): (raw: string, style?: string) => string {
  const own = new Map([...styles.matchAll(/<numFmt\b([^>]*)>/g)].map((m) => [Number(/\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1]), unescape(/\bformatCode="([^"]*)"/.exec(m[1]!)?.[1] ?? "")] as const));
  const cells = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? "";
  const ids = [...cells.matchAll(/<xf\b([^>]*)>/g)].map((m) => Number(/\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1] ?? 0));
  // Workbooks begun on an old Mac count their days from 1904.
  const later = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook) ? 1462 : 0;
  return (raw, style) => {
    const n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) return raw;
    const id = ids[Number(style ?? 0)] ?? 0, code = own.get(id) || BUILT_IN[id] || "General";
    try {
      const dated = isDateFormat(code);
      if (dates && !dated) return raw;
      // Days are counted from the workbook's own first day; hours gone by ("[h]:mm") are not days.
      return format(code, dated && !/\[(h+|m+|s+)\]/i.test(code) ? n + later : n, { throws: true }).trim();
    } catch {
      return raw;
    }
  };
}
