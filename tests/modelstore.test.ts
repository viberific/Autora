/**
 * A vendor's model list, once listed, survives a restart: it is kept on disk and put back into the pickers (the person,
 * 2026-12-13: connected providers did not show all their models).
 *
 *   npx tsx tests/modelstore.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadModelLists, saveModelList } from "../server/modelstore";
import { modelsFor } from "../server/providers";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-models-"));
const id = "openrouter";
const fresh = { id: "vendor/brand-new-model-xyz", label: "Brand new", input: 1, output: 2 } as never;

test("a list kept on disk comes back into the picker when the server starts again", () => {
  assert.ok(!modelsFor(id).some((m) => m.id === "vendor/brand-new-model-xyz"), "not shipped");
  saveModelList(id, [fresh], dir);
  assert.ok(fs.existsSync(path.join(dir, "models.json")));
  assert.equal(loadModelLists(dir), 1);
  assert.ok(modelsFor(id).some((m) => m.id === "vendor/brand-new-model-xyz"), "back after the restart");
});

test("a vendor's new list replaces its old one and leaves the others; a broken file is no lists, not a crash", () => {
  saveModelList("openai", [{ id: "gpt-x", label: "x", input: 1, output: 1 } as never], dir);
  const kept = JSON.parse(fs.readFileSync(path.join(dir, "models.json"), "utf8"));
  assert.deepEqual(Object.keys(kept).sort(), ["openai", "openrouter"]);
  fs.writeFileSync(path.join(dir, "models.json"), "{not json");
  assert.equal(loadModelLists(dir), 0);
  assert.equal(loadModelLists(path.join(dir, "none")), 0);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} passed`);
