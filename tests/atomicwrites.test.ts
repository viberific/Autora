/**
 * State files are written with one helper (server/fsx.ts `writeAtomic`), not by hand (docs/REVIEW-2026-12.md R19).
 *
 * Twenty modules used to write a temporary file and rename it themselves, some under one fixed name (`${file}.tmp`) that two
 * writes at once share, and a few wrote their state file in place, where a crash mid-write leaves half of it. A new
 * rename of a temporary, or a private JSON file written in place, outside the files below fails here: use writeAtomic.
 * The read half is `readJsonFile`, tested below too.
 *
 *   npx tsx tests/atomicwrites.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJsonFile, writeAtomic } from "../server/fsx";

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

/** Where a private JSON file is written in place on purpose, with why. */
const IN_PLACE: Record<string, string> = {
  "server/officepages.ts": "pages written into a temporary folder that is swapped in whole",
  "server/llm-warm.ts": "a bridge file a CLI reads, rewritten before each start",
};

/** Every server module, with its source. */
function serverFiles(): [string, string][] {
  const out: [string, string][] = [["server.ts", fs.readFileSync("server.ts", "utf8")]];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(ts|mjs)$/.test(e.name)) out.push([rel, fs.readFileSync(rel, "utf8")]);
    }
  };
  walk("server");
  return out;
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log("atomic writes");

test("no module renames a temporary file into place by hand", () => {
  /* A rename of something called tmp, or a rename in a file that builds a `.tmp` name (mcphost.ts called its
     temporary `aside`, and the first version of this test missed it). */
  const hand = serverFiles()
    .filter(([rel, src]) => !OWN_RENAME[rel] && (/renameSync\(\s*tmp\b/.test(src) || (/renameSync\(/.test(src) && /\.tmp[`"']/.test(src))))
    .map(([rel]) => rel);
  assert.deepEqual(hand, [], "use writeAtomic from server/fsx.ts");
});

test("no module writes a private JSON file in place", () => {
  const inPlace = serverFiles()
    .filter(([rel, src]) => !IN_PLACE[rel] && /writeFileSync\([^;]*JSON\.stringify[^;]*0o600/.test(src))
    .map(([rel]) => rel);
  assert.deepEqual(inPlace, [], "use writeAtomic from server/fsx.ts: a crash mid-write leaves half a file");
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

test("readJsonFile gives the value, or undefined for a missing, unreadable or broken file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-readjson-"));
  const file = path.join(dir, "state.json");
  assert.equal(readJsonFile(file), undefined, "missing");
  fs.writeFileSync(file, '{"a":[1,2]}');
  assert.deepEqual(readJsonFile(file), { a: [1, 2] });
  fs.writeFileSync(file, '{"a":');
  assert.equal(readJsonFile(file), undefined, "half written");
  fs.writeFileSync(file, "null");
  assert.equal(readJsonFile(file), null, "JSON null is a value: the caller checks what it got");
  assert.equal(readJsonFile(dir), undefined, "a folder");
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log(`\natomicwrites: ${passed} passed`);
