/**
 * What Autora does itself where a browser leaves it out of a page at a plain http address (a home server): the PDF editor's ids and
 * SHA-256 (spectra-editor/src/autora/plain.ts), and one way of copying words that every part of the app goes through
 * (src/lib/clipboard.ts). In a browser: tests/ui-plain-http.test.ts.
 *
 *   npx tsx tests/plain-http.test.ts
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sha256, uuid } from "../spectra-editor/src/autora/plain";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("the SHA-256 is the one everything else makes, at every length round a block's edge and for a file", () => {
  for (const n of [...Array(131).keys(), 1000, 4096, 1_048_579]) {
    const data = crypto.randomBytes(n);
    assert.equal(hex(sha256(data)), crypto.createHash("sha256").update(data).digest("hex"), `${n} bytes`);
  }
  // A view into the middle of a larger buffer is only its own bytes.
  const whole = crypto.randomBytes(500), part = new Uint8Array(whole.buffer, whole.byteOffset + 7, 201);
  assert.equal(hex(sha256(part)), crypto.createHash("sha256").update(part).digest("hex"));
});

test("an id is a version 4 UUID, and no two are the same", () => {
  const made = new Set(Array.from({ length: 2000 }, uuid));
  assert.equal(made.size, 2000);
  for (const id of made) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("words are copied through one helper: nothing else in the app writes to a clipboard that a plain address does not have", () => {
  const wrong: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) walk(at);
      // officeHands.ts puts pictures and rows there too, and says so when it cannot.
      else if (/\.tsx?$/.test(e.name) && !/lib\/(clipboard|officeHands)\.ts$/.test(at) && /clipboard\s*\??\.\s*write/.test(fs.readFileSync(at, "utf8"))) wrong.push(at);
    }
  };
  walk("src");
  assert.deepEqual(wrong, [], "use copyText (src/lib/clipboard.ts)");
});

console.log(`\n${passed} passed`);
