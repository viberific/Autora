/**
 * The tests that import Autora 3D's source are typechecked by tsconfig.test-3d.json, and only those: the root test
 * typecheck (tsconfig.test.json) must not need `npm --prefix autora-3d ci` (docs/REVIEW-2026-12.md R22). A new test that
 * imports autora-3d/ belongs in both lists, as an exclude in one and an include in the other.
 *
 *   npx tsx tests/tsconfig3d.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const importing = fs.readdirSync(path.join(root, "tests"))
  .filter((n) => n.endsWith(".ts") && /["']\.\.\/autora-3d\//.test(fs.readFileSync(path.join(root, "tests", n), "utf8")))
  .map((n) => `tests/${n}`)
  .sort();

console.log("the Autora 3D tests have their own typecheck");
assert.deepEqual([...read("tsconfig.test-3d.json").include].sort(), importing, "tsconfig.test-3d.json includes exactly the tests that import autora-3d/");
assert.deepEqual([...read("tsconfig.test.json").exclude].sort(), importing, "tsconfig.test.json excludes exactly the tests that import autora-3d/");
console.log("  ok  every test that imports autora-3d/ is in tsconfig.test-3d.json and out of tsconfig.test.json\n1 passed");
