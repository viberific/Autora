/**
 * A page's own stylesheet, loaded with the page's chunk instead of the first download (docs/REVIEW-2026-12.md R15).
 * The browser puts such a part after the whole index, not where it sat in it. That keeps the cascade as it was while
 * every rule in the part is scoped to the page's own classes, no index part after its old place styles them, and no
 * other stylesheet loaded on demand (whose order against it is not fixed) styles them either. This holds each part in
 * tests/stylesheet.ts PAGE_PARTS to that, and makes sure no part of src/styles/ is left loaded by neither.
 *
 * A part moved from the middle of the index can still lose to a later part's rule that is not about its classes at all
 * (a `.btn` or `input` rule of the same weight): take parts from the end of the index, as the Code page's was.
 *
 *   npx tsx tests/stylesplit.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { indexParts, PAGE_PARTS, readPart } from "./stylesheet";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

/** Every selector of a stylesheet's rules, outside @keyframes, with comments taken out. */
function selectorsOf(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  const heads: string[] = [];
  let buf = "";
  for (const ch of text) {
    if (ch === "{") {
      const head = buf.trim();
      buf = "";
      heads.push(head);
      if (!head.startsWith("@") && !heads.some((h) => h.startsWith("@keyframes"))) found.push(...head.split(",").map((s) => s.trim()));
    } else if (ch === "}") {
      heads.pop();
      buf = "";
    } else if (ch === ";") {
      buf = "";
    } else {
      buf += ch;
    }
  }
  return found;
}

test("the selector reader finds rules inside at-rules and skips keyframes", () => {
  assert.deepEqual(
    selectorsOf(".a, .b > .c { x: 1; } @media (max-width: 1px) { .d { y: 2; } } @keyframes k { from { z: 0; } to { z: 1; } } /* .e { } */"),
    [".a", ".b > .c", ".d"],
  );
});

test("a page's part is imported by the page alone, not by the index", () => {
  const index = indexParts();
  for (const { part, page } of PAGE_PARTS) {
    assert.ok(!index.includes(part), `${part} is in src/styles.css as well as in its page`);
    const source = fs.readFileSync(path.join("src", page), "utf8");
    const from = path.relative(path.dirname(path.join("src", page)), path.join("src", part)).split(path.sep).join("/");
    assert.ok(source.includes(`import "${from}";`), `${page} does not import ${from}`);
  }
});

test("every rule in a page's part is scoped to the page's own classes", () => {
  for (const { part, scope } of PAGE_PARTS) {
    const loose = selectorsOf(readPart(part)).filter((s) => !scope.test(s));
    assert.deepEqual(loose, [], `${part}: these would reach past the page, and only once it had loaded`);
  }
});

/** Stylesheets a component imports itself: loaded with its chunk, in no fixed order against a page's part. */
const componentSheets = (dir = path.join("src", "components")): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? componentSheets(path.join(dir, e.name)) : e.name.endsWith(".css") ? [path.join(dir, e.name)] : []);

test("a page's part keeps its place in the cascade: nothing after its old place, or loaded on demand, styles its classes", () => {
  const index = indexParts();
  for (const { part, scope, after } of PAGE_PARTS) {
    const at = index.indexOf(after);
    assert.ok(at >= 0, `${part} followed ${after}, which the index no longer has: say which part it follows now`);
    const later = index.slice(at + 1).map((p) => ({ name: p, css: readPart(p) }));
    const onDemand = [
      ...PAGE_PARTS.filter((p) => p.part !== part).map((p) => ({ name: p.part, css: readPart(p.part) })),
      ...componentSheets().map((f) => ({ name: f, css: fs.readFileSync(f, "utf8") })),
    ];
    const crossing = [...later, ...onDemand].flatMap(({ name, css }) => selectorsOf(css).filter((s) => scope.test(s)).map((s) => `${name}: ${s}`));
    assert.deepEqual(crossing, [], `rules that would now come before ${part}, or in no fixed order with it, style its classes`);
  }
});

test("every part of src/styles/ is loaded, by the index or by its page", () => {
  const loaded = new Set([...indexParts(), ...PAGE_PARTS.map((p) => p.part)]);
  const unloaded = fs.readdirSync(path.join("src", "styles")).filter((f) => f.endsWith(".css")).map((f) => `styles/${f}`).filter((f) => !loaded.has(f));
  assert.deepEqual(unloaded, []);
});

console.log(`\nstylesplit: ${passed} passed`);
