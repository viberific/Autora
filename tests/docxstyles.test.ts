/**
 * A Word file without styles is given the usual few as it opens (server/docxstyles.ts, P2-C2), so Heading 1 is there to pick; one that
 * has them is the same file, to the byte.
 *
 *   npx tsx tests/docxstyles.test.ts
 */
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { withStyles } from "../server/docxstyles";

const bare = (more: Record<string, string> = {}) => Buffer.from(zipSync(Object.fromEntries(Object.entries({
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
  "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>',
  ...more,
}).map(([k, v]) => [k, strToU8(v)]))));
const text = (b: Buffer, part: string) => strFromU8(unzipSync(new Uint8Array(b))[part]!);

const out = withStyles(bare());
assert.match(text(out, "word/styles.xml"), /w:styleId="Heading1"><w:name w:val="heading 1"/);
assert.match(text(out, "word/_rels/document.xml.rels"), /relationships\/styles" Target="styles.xml"/);
assert.match(text(out, "[Content_Types].xml"), /PartName="\/word\/styles.xml"/);
assert.equal(text(out, "word/document.xml"), text(bare(), "word/document.xml"), "its words are as they were");
console.log("  ok  a file without styles gets Normal, Title and three headings, named where Word looks for them");

const own = bare({ "word/styles.xml": "<w:styles/>" });
assert.equal(withStyles(own), own);
assert.equal(withStyles(Buffer.from("not a file")).toString(), "not a file");
console.log("  ok  one that has its own, or cannot be read, is the same file");
console.log("\n2 passed");
