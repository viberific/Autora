/**
 * A long hold on a phone is felt once (docs/PANACEA-SPEC.md, S-F2a). The browser buzzes by itself when a long press asks for a menu, so a call to
 * navigator.vibrate beside it is a second buzz. Images' canvas (photo/overlay, Rust) gets no long press from the browser and is not looked at here.
 *
 *   npx tsx tests/one-buzz.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const PLACES = ["src", "office/shim", "autora-3d/src", "spectra-editor/src/autora", "spectra-editor/overlay", "opencut-editor/overlay", "gdevelop-editor/overlay"];
const found: string[] = [];
let read = 0;
for (const place of PLACES) {
  const dir = path.join(root, place);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!/\.(tsx?|jsx?)$/.test(f) || f.includes("node_modules")) continue;
    read += 1;
    // A comment may name it.
    fs.readFileSync(path.join(dir, f), "utf8").split("\n").forEach((line, i) => { if (/\bvibrate\b\s*(\?\.)?\s*\(/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) found.push(`${place}/${f}:${i + 1}`); });
  }
}
assert.ok(read > 200, `the sources were read (${read})`);
assert.deepEqual(found, [], "no surface buzzes a second time");
console.log(`  ok  one buzz for a long hold (${read} files)\n\n1 passed`);
