/**
 * The kept list for Pages (docs/PANACEA-SPEC.md, S-T3, S-P7): every command Pages had on its bar and card is somewhere in
 * its piece menu, read from the shim itself so a tool added to the one and not the other is caught. Zoom alone is left out
 * on purpose (S-M10: Ctrl+wheel, a pinch, Ctrl+= and Ctrl+- do it).
 *
 *   npx tsx tests/pages-kept-list.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const shim = fs.readFileSync(path.join(here, "../office/shim/rail.js"), "utf8");

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** The text between `start` and the first `end` after it. */
function between(start: string, end: string): string {
  const a = shim.indexOf(start);
  assert.ok(a >= 0, `the shim has ${start.trim()}`);
  const b = shim.indexOf(end, a + start.length);
  assert.ok(b > a, `${start.trim()} ends`);
  return shim.slice(a, b);
}
/** The ids of the tools `t("id", ...)` in a stretch of the shim, with those of any `...LIST` spread into it. */
function toolIds(block: string): string[] {
  const ids = [...block.matchAll(/\bt\("([a-z0-9]+)"/g)].map((m) => m[1]!);
  for (const [, list] of block.matchAll(/\.\.\.([A-Z]+)\b/g)) {
    const spread = shim.match(new RegExp(`const ${list} = \\[([\\s\\S]*?)\\];`));
    if (spread) ids.push(...[...spread[1]!.matchAll(/\bt\("([a-z0-9]+)"/g)].map((m) => m[1]!));
  }
  return ids;
}

const pagesTools = toolIds(between("    docs: [\n", "\n    sheets: ["));
const menu = new Set([...between("const PIECE_GROUPS = [", "\n  ];").matchAll(/"([@#]?[a-z0-9]+)"/g)].map((m) => m[1]!));
const OUT_ON_PURPOSE = new Set(["zoomin", "zoomout", "zoomto"]);

test("the shim's Pages tools were read (a sanity check on the reading itself)", () => {
  for (const id of ["bold", "italic", "undo", "redo", "table", "find"]) assert.ok(pagesTools.includes(id), `read ${id}`);
  assert.ok(pagesTools.length >= 30, `${pagesTools.length} tools`);
});

test("every command Pages had is in its menu, but zoom", () => {
  const missing = pagesTools.filter((id) => !OUT_ON_PURPOSE.has(id) && !menu.has(id));
  assert.deepEqual(missing, [], `not in the menu: ${missing.join(", ")}`);
});

test("zoom stays out of the menu (S-M10)", () => {
  for (const id of OUT_ON_PURPOSE) assert.ok(!menu.has(id), `${id} is not in the menu`);
});

test("File keeps the piece's own actions: Save, Undo, Redo, Rename, Load, Maximise, Close (S-W3)", () => {
  for (const id of ["@save", "undo", "redo", "@rename", "@load", "@max", "@close"]) assert.ok(menu.has(id), `the menu has ${id}`);
});

console.log(`\n${passed} passed`);
