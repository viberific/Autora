/**
 * The app's stylesheet as one text, the way the bundle sees it: src/styles.css is an index of `@import`s
 * (src/styles/*.css, in cascade order), and a test that reads the styles reads them all, in that order.
 */
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "..", "src");

export function stylesheet(): string {
  const index = fs.readFileSync(path.join(SRC, "styles.css"), "utf8");
  const parts = [...index.matchAll(/^@import "\.\/(styles\/[^"]+\.css)";$/gm)].map((m) => m[1]);
  if (!parts.length) throw new Error("src/styles.css imports no parts: update tests/stylesheet.ts");
  return parts.map((part) => fs.readFileSync(path.join(SRC, part), "utf8")).join("\n");
}
