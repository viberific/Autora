/**
 * State files are written with one helper (server/fsx.ts `writeAtomic`), not by hand (docs/REVIEW-2026-12.md R19).
 *
 * Twenty modules used to write a temporary file and rename it themselves, some under one fixed name (`${file}.tmp`) that two
 * writes at once share. A new `renameSync(tmp, ...)` outside the files below fails here: use writeAtomic.
 *
 *   npx tsx tests/atomicwrites.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeAtomic } from "../server/fsx";

/** Where a rename of a temporary is its own thing, with why. */
const OWN_RENAME: Record<string, string> = {
  "server/fsx.ts": "the helper itself",
  "server/codepage.ts": "the person's own file: keeps its mode, not 0600",
  "server/editfile.ts": "the person's own file: keeps its mode, not 0600",
  "server/officepages.ts": "a whole folder of pages swapped in at once",
  "server/opencut.ts": "an upload streamed to a temporary file, then put in place",
  "server/llm-warm.ts": "a CLI's own config in the person's home, which keeps its usual mode",
  "server/delegates/gemini-call.mjs": "a script run on its own, outside the server's modules",
};

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("atomic writes");

test("no module renames a temporary file into place by hand", () => {
  const hand: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(ts|mjs)$/.test(e.name) && /renameSync\(\s*tmp\b/.test(fs.readFileSync(rel, "utf8")) && !OWN_RENAME[rel]) hand.push(rel);
    }
  };
  walk("server");
  if (/renameSync\(\s*tmp\b/.test(fs.readFileSync("server.ts", "utf8"))) hand.push("server.ts");
  assert.deepEqual(hand, [], "use writeAtomic from server/fsx.ts");
});

test("writeAtomic makes the folder, keeps the file private and leaves no temporary behind", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-atomic-"));
  const file = path.join(dir, "deep", "state.json");
  writeAtomic(file, '{"a":1}');
  writeAtomic(file, '{"a":2}');
  assert.equal(fs.readFileSync(file, "utf8"), '{"a":2}');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["state.json"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log(`\natomicwrites: ${passed} passed`);
