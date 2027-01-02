/**
 * A Word file with no styles of its own (made by a script, or saved by a small editor) has no Heading 1 to offer: the editor's menu
 * lists the document's own styles. It is given Word's usual few as it is opened, looking as they do in a blank document, and nothing
 * that is already in it changes: its text names no style, so none applies until the person picks one.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles";
const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml";

const heading = (n: number, size: number) =>
  `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
  `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="${W}">` +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:sz w:val="56"/></w:rPr></w:style>' +
  `${heading(1, 40)}${heading(2, 32)}${heading(3, 28)}</w:styles>`;

/** The document with styles in it: itself when it has them, or cannot be read. */
export function withStyles(docx: Buffer): Buffer {
  let has = false;
  try {
    // Only its parts' names are read: nearly every document has its styles, and is not unpacked to find that out.
    unzipSync(new Uint8Array(docx), { filter: (f) => { has ||= f.name === "word/styles.xml"; return false; } });
    if (has) return docx;
    const files = unzipSync(new Uint8Array(docx));
    const types = files["[Content_Types].xml"], rels = "word/_rels/document.xml.rels";
    if (!files["word/document.xml"] || !types) return docx;
    const links = files[rels] ? strFromU8(files[rels]) : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    // Named in the file under another part, or written in a way this does not know: left as it is.
    if (links.includes(REL)) return docx;
    const open = links.replace(/<Relationships([^>]*)\/>/, "<Relationships$1></Relationships>");
    if (!open.includes("</Relationships>")) return docx;
    files["word/styles.xml"] = strToU8(STYLES);
    files[rels] = strToU8(open.replace("</Relationships>", `<Relationship Id="rIdAutoraStyles" Type="${REL}" Target="styles.xml"/></Relationships>`));
    files["[Content_Types].xml"] = strToU8(strFromU8(types).replace("</Types>", `<Override PartName="/word/styles.xml" ContentType="${TYPE}"/></Types>`));
    return Buffer.from(zipSync(files));
  } catch {
    return docx;
  }
}
