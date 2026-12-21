/**
 * The app's stylesheet as one text, the way the bundle sees it: src/styles.css is an index of `@import`s
 * (src/styles/*.css, in cascade order), and a test that reads the styles reads them all, in that order. A part loaded
 * with its page's chunk (PAGE_PARTS) comes after the index, where the browser puts it.
 */
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "..", "src");

/** Parts of src/styles/ that a lazily loaded page imports itself: the classes every one of their rules is scoped to, and
    the index part each followed before it moved (tests/stylesplit.test.ts holds them to both). */
export const PAGE_PARTS: readonly { part: string; page: string; scope: RegExp; after: string }[] = [
  { part: "styles/22-code-page.css", page: "components/pages/CodePage.tsx", scope: /\.cp-[a-z]/, after: "styles/21-touch.css" },
];

/** The parts src/styles.css imports, in cascade order. */
export function indexParts(): string[] {
  const index = fs.readFileSync(path.join(SRC, "styles.css"), "utf8");
  const parts = [...index.matchAll(/^@import "\.\/(styles\/[^"]+\.css)";$/gm)].map((m) => m[1]);
  if (!parts.length) throw new Error("src/styles.css imports no parts: update tests/stylesheet.ts");
  return parts;
}

export const readPart = (part: string) => fs.readFileSync(path.join(SRC, part), "utf8");

export function stylesheet(): string {
  return [...indexParts(), ...PAGE_PARTS.map((p) => p.part)].map(readPart).join("\n");
}
