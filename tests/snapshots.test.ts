/**
 * Version history for the folder the agent builds in: saved after a change,
 * restored on request (files made since removed), and the restore itself kept
 * so it can be undone. The project's own git is never touched.
 *
 *   npx tsx tests/snapshots.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-snap-home-"));
const proj = fs.mkdtempSync(path.join(os.tmpdir(), "autora-snap-proj-"));
// Autora keeps its own things in a folder inside this one, so a project can lie round it.
process.env.AUTORA_HOME = path.join(home, "autora");
fs.mkdirSync(path.join(home, "autora"));

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

async function main() {
  const { snapshot, versions, restore } = await import("../server/snapshots");
  const w = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(proj, name)), { recursive: true });
    fs.writeFileSync(path.join(proj, name), text);
  };
  const r = (name: string) => fs.readFileSync(path.join(proj, name), "utf8");

  w("index.html", "<h1>one</h1>");
  w("node_modules/dep/index.js", "x");
  await test("a change is saved, nothing changed is not, dependencies are left out", async () => {
    const first = await snapshot(proj, "first page");
    assert.ok(first);
    assert.equal(first!.label, "first page");
    assert.equal(await snapshot(proj, "again"), null);
    assert.equal((await versions(proj)).length, 1);
    assert.equal(first!.files, 1);
  });

  await test("restoring puts files back and removes the ones made since", async () => {
    const [v1] = await versions(proj);
    w("index.html", "<h1>two</h1>");
    w("extra.css", "body{}");
    const second = await snapshot(proj, "second");
    assert.ok(second);
    await restore(proj, v1.id);
    assert.equal(r("index.html"), "<h1>one</h1>");
    assert.ok(!fs.existsSync(path.join(proj, "extra.css")));
    assert.ok(fs.existsSync(path.join(proj, "node_modules/dep/index.js")), "untracked dependencies stay");
  });

  await test("a restore can itself be undone", async () => {
    const list = await versions(proj);
    assert.match(list[0].label, /^Restored: first page/);
    const second = list.find((v) => v.label === "second")!;
    await restore(proj, second.id);
    assert.equal(r("index.html"), "<h1>two</h1>");
    assert.ok(fs.existsSync(path.join(proj, "extra.css")));
  });

  await test("History lists them as it does any piece's changes, and going back to before one is a new change on top", async () => {
    const { versionRows, restoreBefore } = await import("../server/snapshots");
    const rows = await versionRows(proj);
    assert.deepEqual(rows.map((x) => x.n), rows.map((_, i) => rows.length - i), "numbered from the first ever saved");
    assert.match(rows[0]!.what, /^Went back to: second/);
    assert.equal(rows[0]!.who, "person");
    const second = rows.find((x) => x.what.startsWith("second"))!, first = rows.at(-1)!;
    assert.deepEqual([second.who, second.back, first.back], ["agent", true, false], "nothing was there before the first");
    await restoreBefore(proj, second.n);
    assert.equal(r("index.html"), "<h1>one</h1>");
    assert.equal((await versionRows(proj)).find((x) => x.n === second.n)!.what, second.what, "its number still means the same change");
    await assert.rejects(() => restoreBefore(proj, 1), /nothing kept from before/);
  });

  await test("Autora's own folder inside the project is left out, a whole machine is not copied, and an app's project is found from where it is served", async () => {
    const { projectOf } = await import("../server/snapshots");
    const { stateDir } = await import("../server/state");
    assert.equal(await snapshot(stateDir(), "itself"), null);
    fs.writeFileSync(path.join(home, "page.html"), "x");
    fs.writeFileSync(path.join(stateDir(), "chats.json"), "{}");
    assert.equal((await snapshot(home, "around it"))!.files, 1, "the page, not the chats");
    const big = fs.mkdtempSync(path.join(os.tmpdir(), "autora-big-"));
    for (let i = 0; i < 5001; i++) fs.writeFileSync(path.join(big, `f${i}`), "");
    assert.equal(await snapshot(big, "too many"), null);
    fs.rmSync(big, { recursive: true, force: true });
    w("package.json", "{}");
    fs.mkdirSync(path.join(proj, "public"), { recursive: true });
    assert.equal(projectOf(path.join(proj, "public"), path.dirname(proj)), path.resolve(proj));
    assert.equal(projectOf(home, home), path.resolve(home));
  });

  await test("the project's own git is untouched, and a bad id is refused", async () => {
    assert.ok(!fs.existsSync(path.join(proj, ".git")));
    await assert.rejects(() => restore(proj, "nonsense"));
    await assert.rejects(() => restore(proj, "0".repeat(40)));
  });

  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(proj, { recursive: true, force: true });
  console.log(`\n${passed} passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
