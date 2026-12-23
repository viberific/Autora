/**
 * What an editor's frame keeps between reloads (docs/PANACEA-SPEC.md, S-M5, S-T4): the page keeps the small `autora-`
 * items a frame hands it, refuses anything else, and gives them back as the next frame's name. Both frames' storage
 * stand-ins read that name and hand their writes back, which is checked in their source.
 *
 *   npx tsx tests/frame-store.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { adoptFrameItems, frameSeed, keepFrameItem } from "../src/lib/frameStore";
import { withItem } from "../server/framestore";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** A Storage in memory, like the page's. */
function memory() {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

test("a frame's pins are kept under the page's own prefix and come back as the next frame's name", () => {
  const store = memory();
  assert.equal(frameSeed(store), "", "nothing kept: no name");
  assert.equal(keepFrameItem("autora-piece-docs-pins", '["bold","table"]', store), true);
  assert.equal(store.data.get("autora-frame:autora-piece-docs-pins"), '["bold","table"]');
  const seed = frameSeed(store);
  assert.ok(seed.startsWith("autora-store:"));
  assert.deepEqual(JSON.parse(seed.slice("autora-store:".length)), { "autora-piece-docs-pins": '["bold","table"]' });
});

test("a frame can be handed something of its own, which is not kept", () => {
  const store = memory();
  keepFrameItem("autora-piece-pdf-pins", "[]", store);
  assert.deepEqual(JSON.parse(frameSeed(store, { "autora-pdf-view": "{}" }).slice("autora-store:".length)), { "autora-pdf-view": "{}", "autora-piece-pdf-pins": "[]" });
  assert.ok(!frameSeed(store).includes("autora-pdf-view"), "the next frame does not get it");
});

test("a frame can forget what it kept", () => {
  const store = memory();
  keepFrameItem("autora-pdf-pins", "[]", store);
  assert.equal(keepFrameItem("autora-pdf-pins", null, store), true);
  assert.equal(frameSeed(store), "");
});

test("a frame cannot reach other keys or fill the page's storage", () => {
  const store = memory();
  store.setItem("autora-theme", "dark");
  assert.equal(keepFrameItem("autora-theme-but-not-mine", "x".repeat(4001), store), false, "too big");
  assert.equal(keepFrameItem("session", "x", store), false, "not an autora- key");
  assert.equal(keepFrameItem("autora-../../x", "x", store), false, "odd characters");
  assert.equal(keepFrameItem(42, "x", store), false);
  assert.equal(keepFrameItem("autora-ok", 7, store), false, "not a string");
  assert.equal(store.data.get("autora-theme"), "dark", "the page's own items are untouched");
  assert.equal(frameSeed(store), "", "the page's own items are not handed to a frame");
});

test("both frames' storage stand-ins start from the name and hand their writes back", () => {
  const shim = fs.readFileSync(path.join(here, "../office/shim/common.js"), "utf8");
  assert.match(shim, /window\.name\.startsWith\("autora-store:"\)/);
  assert.match(shim, /host\("store", \{ key: k, value: v \}\)/);
  const pdf = fs.readFileSync(path.join(here, "../spectra-editor/src/autora/storage.ts"), "utf8");
  assert.match(pdf, /window\.name\.startsWith\("autora-store:"\)/);
  assert.match(pdf, /type: "autora:spectra:store"/);
  for (const host of ["../src/components/OfficeWindow.tsx", "../src/components/SpectraWindow.tsx"]) {
    const src = fs.readFileSync(path.join(here, host), "utf8");
    assert.match(src, /keepAndShare\(/, `${host} keeps what its frame hands it`);
    assert.match(src, /name=\{seed\}/, `${host} names its frame with what was kept`);
  }
});

test("the server keeps the same small items, so another browser starts with the person's pins (MN-2)", () => {
  const one = withItem({}, "autora-piece-docs-pins", '["bold"]');
  assert.deepEqual(one, { "autora-piece-docs-pins": '["bold"]' });
  assert.deepEqual(withItem(one!, "autora-piece-docs-pins", null), {}, "forgotten");
  assert.equal(withItem({}, "theme", "dark"), null, "not an autora- item");
  assert.equal(withItem({}, "autora-x", "y".repeat(5000)), null, "too big");
  const store = memory();
  keepFrameItem("autora-pdf-pins", '["mine"]', store);
  assert.equal(adoptFrameItems({ "autora-pdf-pins": '["theirs"]', "autora-piece-docs-pins": '["bold"]', other: "x" }, store), 1);
  assert.equal(store.data.get("autora-frame:autora-pdf-pins"), '["mine"]', "this browser's own stay");
  assert.equal(store.data.get("autora-frame:autora-piece-docs-pins"), '["bold"]');
  assert.equal(store.data.has("autora-frame:other"), false);
  assert.equal(adoptFrameItems(null, store), 0);
});

console.log(`\n${passed} passed`);
