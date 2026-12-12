import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

/**
 * A Word document put into the one that is open (docs/PANACEA-SPEC.md, S-C7; Brian's answer 5, 2026-12-12): a file dropped
 * on the Documents piece can Replace it or be put in (Insert). Inserted, its paragraphs and tables go in at the end of the
 * open document, keeping their words and run formatting. What hangs on the dropped file's own parts is left behind:
 * pictures (their files are not in the open document), list numbering and comments are dropped, and a link keeps its
 * words. Its section settings (page size, margins) are the open document's.
 *
 * Null when either is not a document this can read.
 */
export function insertDocx(open: Buffer, add: Buffer): Buffer | null {
  let files: Record<string, Uint8Array>, addXml: string;
  try {
    files = unzipSync(new Uint8Array(open));
    const part = unzipSync(new Uint8Array(add), { filter: (f) => f.name === "word/document.xml" })["word/document.xml"];
    if (!files["word/document.xml"] || !part) return null;
    addXml = strFromU8(part);
  } catch {
    return null;
  }
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(addXml)?.[1];
  if (body === undefined) return null;
  const blocks = cleaned(body.replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>\s*$/, "").replace(/<w:sectPr\b[^>]*\/>\s*$/, ""));
  if (!blocks.trim()) return null;
  const xml = strFromU8(files["word/document.xml"]);
  const end = xml.lastIndexOf("</w:body>");
  if (end < 0) return null;
  // Before the body's own section settings (its last child, when it has them), as Word wants.
  const sect = xml.lastIndexOf("<w:sectPr", end);
  const at = sect >= 0 && !xml.slice(sect, end).includes("</w:p>") ? sect : end;
  files["word/document.xml"] = strToU8(`${xml.slice(0, at)}${blocks}${xml.slice(at)}`);
  return Buffer.from(zipSync(files));
}

/** The parts of the dropped document's body that point at its own files (pictures, numbering, comments, links) taken out. */
function cleaned(xml: string): string {
  return xml
    // Paragraph section breaks carry their own page settings and header references.
    .replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, "")
    .replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/g, "")
    .replace(/<w:pict\b[\s\S]*?<\/w:pict>/g, "")
    .replace(/<w:object\b[\s\S]*?<\/w:object>/g, "")
    .replace(/<w:numPr\b[\s\S]*?<\/w:numPr>/g, "")
    .replace(/<w:commentRangeStart\b[^>]*\/>|<w:commentRangeEnd\b[^>]*\/>/g, "")
    .replace(/<w:r>\s*(?:<w:rPr>[\s\S]*?<\/w:rPr>)?\s*<w:commentReference\b[^>]*\/>\s*<\/w:r>/g, "")
    .replace(/<w:hyperlink\b[^>]*>([\s\S]*?)<\/w:hyperlink>/g, "$1")
    .replace(/<w:footnoteReference\b[^>]*\/>|<w:endnoteReference\b[^>]*\/>/g, "");
}
