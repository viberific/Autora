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
import { MODEL_LIST_MAX_AGE_MS, loadModelLists, refreshModelLists, saveModelList } from "../server/modelstore";
import { modelsFor } from "../server/providers";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-models-"));
const id = "openrouter";
const fresh = { id: "vendor/brand-new-model-xyz", label: "Brand new", input: 1, output: 2 } as never;

await test("a list kept on disk comes back into the picker when the server starts again", () => {
  assert.ok(!modelsFor(id).some((m) => m.id === "vendor/brand-new-model-xyz"), "not shipped");
  saveModelList(id, [fresh], dir);
  assert.ok(fs.existsSync(path.join(dir, "models.json")));
  assert.equal(loadModelLists(dir), 1);
  assert.ok(modelsFor(id).some((m) => m.id === "vendor/brand-new-model-xyz"), "back after the restart");
});

await test("a vendor's new list replaces its old one and leaves the others; a broken file is no lists, not a crash", () => {
  saveModelList("openai", [{ id: "gpt-x", label: "x", input: 1, output: 1 } as never], dir);
  const kept = JSON.parse(fs.readFileSync(path.join(dir, "models.json"), "utf8"));
  assert.deepEqual(Object.keys(kept).sort(), ["openai", "openrouter"]);
  fs.writeFileSync(path.join(dir, "models.json"), "{not json");
  assert.equal(loadModelLists(dir), 0);
  assert.equal(loadModelLists(path.join(dir, "none")), 0);
});

await test("connected vendors are asked again on their own, so a model added since the last Refresh turns up", async () => {
  const asked: string[] = [];
  const dated = { id: "deepseek-v4.1-flash-1214", label: "DeepSeek V4.1 Flash 1214", input: 0, output: 0, priced: false };
  const list = async (provider: string) => {
    asked.push(provider);
    if (provider === "lebrel") throw new Error("down");
    return [dated];
  };
  const usable = (provider: string) => provider === "deepseek" || provider === "lebrel" || provider === "claude-cli";
  const answered = await refreshModelLists({ list, usable, dir, now: Date.now() + 2 * MODEL_LIST_MAX_AGE_MS });
  assert.deepEqual(asked.sort(), ["deepseek", "lebrel"], "only connected vendors that publish a list; never a subscription CLI");
  assert.deepEqual(answered, ["deepseek"], "a vendor that fails keeps its old list and does not stop the others");
  assert.ok(modelsFor("deepseek").some((m) => m.id === "deepseek-v4.1-flash-1214"), "the new model is in the picker");
  asked.length = 0;
  await refreshModelLists({ list, usable, dir });
  assert.deepEqual(asked, ["lebrel"], "a list that just answered is not asked again until it is stale");
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} passed`);
