/**
 * A new version started on what an older one left: the chats, files, 3D model, memory and settings in it still open, and an old
 * chat still goes on. The folders in fixtures/old-data were written by those versions themselves (scripts/make-old-data.mjs), and
 * everything in them is made up. The same is done to the image before it is offered, from the version Umbrel offers now
 * (scripts/check-image.mjs); here it is quick, and goes back further.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp } from "./e2e-harness";
import { carryOn, look, missing, startModel, talk } from "../scripts/old-chats.mjs";

const OLD = path.join(import.meta.dirname, "fixtures/old-data");
const now = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8")).version;

for (const version of fs.readdirSync(OLD).sort()) {
  void test(`${version}'s chats and files still open after an update`, { timeout: 120_000 }, async () => {
    const was = JSON.parse(fs.readFileSync(path.join(OLD, version, "was.json"), "utf8"));
    assert.ok(Object.keys(was.chats).length >= 2 && Object.keys(was.files).length >= 3 && Object.keys(was.models).length === 1, "the folder has something in it to lose");
    const model = await startModel();
    const app = await startApp({ data: path.join(OLD, version, "data") });
    try {
      assert.equal((await talk(app.base).must("GET", "/api/origin")).version, now);
      assert.deepEqual(missing(was, await look(app.base)), [], "all there at the first start");
      assert.deepEqual(await carryOn(app.base, model, `http://127.0.0.1:${model.port}/v1`), [], "an old chat goes on");
      // The first start may have written it all down in a newer shape: that is what the next one reads.
      await app.restart();
      const { settings: { address: _, ...settings }, ...rest } = was;
      assert.deepEqual(missing({ settings, ...rest }, await look(app.base)), [], "all there at the second start");
    } finally {
      await app.stop();
      await model.stop();
    }
  });
}

void test("something lost is said, whatever it is", () => {
  const was = { chats: { a: { title: "One", said: ["user: hi", "agent: hello"] }, b: { title: "Two", said: [] } }, files: { f: { name: "x", sum: "1" } } };
  assert.deepEqual(missing(was, structuredClone(was)), []);
  assert.deepEqual(missing(was, { chats: { a: { title: "One", said: ["user: hi", "system: new", "agent: hello", "user: more"] }, b: was.chats.b, c: {} }, files: was.files }), [], "what is new does not matter");
  assert.equal(missing(was, { chats: { a: { title: "One", said: ["agent: hello", "user: hi"] } }, files: { f: { name: "x", sum: "will not open (404)" } } }).length, 3, "out of order, gone, and not opening");
});
