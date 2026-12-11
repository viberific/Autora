/**
 * Dev mode (server/devmode.ts): which requests go to the dev copy, the release it raises when it ships, what it says
 * does not show live, that the agent finds the tool when the person asks to change Autora itself, and what the copy's
 * address answers while no copy is running.
 *
 *   npx tsx tests/devmode.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "autora-devmode-"));

const dev = await import("../server/devmode");
const { FAMILIES } = await import("../server/toolload");
const { findTool } = await import("../server/tools");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

await test("the copy's names come from AUTORA_DEV_HOSTS, and only they are sent to it", () => {
  const hosts = dev.devHosts(" autora-dev.example.com, https://Second.Example.org/ ,nodots, bad host.com");
  assert.deepEqual(hosts, ["autora-dev.example.com", "second.example.org"]);
  assert.equal(dev.isDevHost("autora-dev.example.com", hosts), true);
  assert.equal(dev.isDevHost("AUTORA-DEV.example.com:443", hosts), true);
  assert.equal(dev.isDevHost("autora.example.com", hosts), false);
  assert.equal(dev.isDevHost("evil-autora-dev.example.com", hosts), false);
  assert.equal(dev.isDevHost(undefined, hosts), false);
  assert.equal(dev.isDevHost("autora-dev.example.com", []), false, "no names set: nothing is proxied");
  assert.equal(dev.devUrl(hosts), "https://autora-dev.example.com/");
  assert.equal(dev.devUrl([]), null);
});

await test("the release goes above main's and stays put on a later ship", () => {
  assert.equal(dev.nextVersion("0.9.438", "0.9.438"), "0.9.439");
  assert.equal(dev.nextVersion("0.9.438", "0.9.441"), "0.9.441", "the branch already raised it");
  assert.equal(dev.nextVersion("0.9.442", "0.9.441"), "0.9.443", "main moved past the branch");
  assert.equal(dev.nextVersion("0.9.9", "0.10.0"), "0.10.0", "numbers, not text: 0.10 is above 0.9");
});

await test("package.json and the lock's top two versions change, nothing else", () => {
  const pkg = `{\n  "name": "autora",\n  "version": "0.9.438",\n  "dependencies": { "x": { "version": "1.0.0" } }\n}`;
  assert.match(dev.setPackageVersion(pkg, "0.9.440"), /"version": "0\.9\.440"/);
  assert.match(dev.setPackageVersion(pkg, "0.9.440"), /"x": \{ "version": "1\.0\.0" \}/);
  const lock = `{"version": "0.9.438", "packages": {"": {"version": "0.9.438"}, "node_modules/a": {"version": "2.0.0"}}}`;
  const out = dev.setLockVersion(lock, "0.9.440");
  assert.equal((out.match(/0\.9\.440/g) ?? []).length, 2);
  assert.match(out, /"version": "2\.0\.0"/);
});

await test("release notes go on top, and a second ship adds to the same entry", () => {
  const yml = "id: x\nreleaseNotes: >-\n  0.9.438: Before.\n\n  0.9.429: Older.\n";
  const once = dev.setReleaseNotes(yml, "0.9.440", "A  new\nthing.");
  assert.equal(once, "id: x\nreleaseNotes: >-\n  0.9.440: A new thing.\n\n  0.9.438: Before.\n\n  0.9.429: Older.\n");
  const twice = dev.setReleaseNotes(once, "0.9.440", "And more.");
  assert.match(twice, /^ {2}0\.9\.440: A new thing\. And more\.$/m);
  assert.equal((twice.match(/0\.9\.440/g) ?? []).length, 1);
  assert.throws(() => dev.setReleaseNotes("id: x\n", "0.9.440", "x"));
});

await test("what needs a release, and what does not show live", () => {
  assert.equal(dev.needsRelease(["docs/MAP.md", "tests/a.test.ts"]), false);
  assert.equal(dev.needsRelease(["src/App.tsx"]), true);
  assert.equal(dev.needsRelease(["server.ts"]), true);
  assert.equal(dev.needsRelease(["autora-3d/node_modules"]), false);
  assert.deepEqual(dev.notLive(["src/App.tsx", "office/shim/rail.js", "spectra-editor/overlay/x.ts"]),
    ["office/shim/rail.js", "spectra-editor/overlay/x.ts"]);
});

await test("the tool exists and comes in when the person asks to change Autora itself", () => {
  assert.ok(findTool("autora_dev"));
  const fam = FAMILIES.find((f) => f.id === "dev");
  assert.ok(fam && fam.match("autora_dev"));
  for (const text of [
    "I want to make edits to Autora", "turn on dev mode", "I'd like to see the edits to the harness live",
    "change Autora itself", "edit your own interface", "make some changes to autora's code",
  ]) assert.equal(fam!.words.test(text), true, text);
  for (const text of ["edit this document", "make changes to the spreadsheet", "edit the doc in autora", "fix the code in my project"]) {
    assert.equal(fam!.words.test(text), false, text);
  }
});

await test("with no copy running, its name answers with a page saying so", async () => {
  const front = http.createServer((req, res) => dev.proxyDev(req, res));
  await new Promise<void>((r) => front.listen(0, "127.0.0.1", r));
  const port = (front.address() as net.AddressInfo).port;
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /dev copy of Autora is not running/);
  front.close();
});

await test("start refuses inside the dev copy itself", async () => {
  process.env.AUTORA_DEV_CHILD = "1";
  try {
    assert.equal(dev.insideDevCopy(), true);
    const r = await dev.startDev(() => undefined, () => false);
    assert.equal(r.ok, false);
  } finally {
    delete process.env.AUTORA_DEV_CHILD;
  }
});

await test("off by default: status says nothing is being edited", async () => {
  const r = await dev.devStatus();
  assert.equal(r.ok, true);
  assert.match(r.summary, /off/);
});

console.log(`\n${passed} passed`);
