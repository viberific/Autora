/**
 * The three Dockerfiles agree, and the prebuilt base image is used only for what it was built from.
 *
 * Dockerfile.base is built once per hash (scripts/base-hash.sh) and reused by every release with the same hash, so a file it copies
 * and the hash leaves out goes into every later release as it was the first time. No Docker is needed to see that.
 *
 *   npx tsx tests/dockerfiles.test.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

/** What a stage copies out of the repository (not from another stage), without a trailing slash. */
function copied(dockerfile: string, stage?: string): string[] {
  let text = read(dockerfile);
  if (stage) {
    const from = text.search(new RegExp(`^FROM .* AS ${stage}$`, "m"));
    assert.ok(from >= 0, `${dockerfile} has a stage called ${stage}`);
    const next = text.slice(from + 4).search(/^FROM /m);
    text = next < 0 ? text.slice(from) : text.slice(from, from + 4 + next);
  }
  return [...text.matchAll(/^COPY (?!--from)(.+)$/gm)].flatMap((m) => m[1].trim().split(/\s+/).slice(0, -1)).map((f) => f.replace(/\/$/, ""));
}
const covers = (sources: string[], file: string) => sources.some((s) => file === s || file.startsWith(`${s}/`));
/** Every file in the repository under a path. */
function filesUnder(where: string): string[] {
  if (fs.statSync(path.join(root, where)).isFile()) return [where];
  return fs.readdirSync(path.join(root, where), { withFileTypes: true }).flatMap((e) => filesUnder(`${where}/${e.name}`));
}

console.log("the container image");

test("what Dockerfile.base and Dockerfile.fast copy out of Dockerfile is the same there", () => {
  const r = spawnSync("node", ["scripts/check-dockerfile-parity.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("the stage that builds the picture editor has every file its script reads", () => {
  const reads = [...read("scripts/build-photo.mjs").matchAll(/path\.join\(root, "([^"]+)"/g)].map((m) => m[1]).filter((f) => !f.startsWith("dist") && !f.startsWith(".cache"));
  assert.ok(reads.length >= 3, "the script's files were found");
  for (const dockerfile of ["Dockerfile", "Dockerfile.base"]) {
    const has = copied(dockerfile, "photo");
    assert.deepEqual(reads.filter((f) => !covers(has, f)), [], `${dockerfile} does not copy these into its photo stage`);
  }
});

test("a change to anything in the prebuilt base gives it a new hash", () => {
  const sources = copied("Dockerfile.base");
  const files = sources.flatMap(filesUnder);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-base-hash-"));
  try {
    for (const f of new Set([...files, "Dockerfile.base", "scripts/base-hash.sh"])) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(root, f), path.join(dir, f));
    }
    const hash = () => {
      const r = spawnSync("bash", ["scripts/base-hash.sh"], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const before = hash();
    assert.match(before, /^[0-9a-f]{12}$/);
    const missed = files.filter((f) => {
      const full = path.join(dir, f), text = fs.readFileSync(full, "utf8");
      fs.writeFileSync(full, f.endsWith(".json") ? JSON.stringify({ ...JSON.parse(text), changed: true }) : `${text}\n// changed\n`);
      const same = hash() === before;
      fs.writeFileSync(full, text);
      return same;
    });
    assert.deepEqual(missed, [], "Dockerfile.base copies these and the hash does not count them: a release would be given the old ones");
    // The app's own version is left out on purpose: a release that only raises it is given the base there is.
    const pkg = path.join(dir, "package.json");
    fs.writeFileSync(pkg, JSON.stringify({ ...JSON.parse(fs.readFileSync(pkg, "utf8")), version: "99.0.0" }));
    assert.equal(hash(), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a change to anything in the prebuilt base has it built, on main and in a pull request", () => {
  const lists = [...read(".github/workflows/base-image.yml").matchAll(/^ {4}paths:\n((?: {6}- ".+"\n)+)/gm)].map((m) => [...m[1].matchAll(/"(.+)"/g)].map((p) => p[1].replace(/\/\*\*$/, "")));
  assert.equal(lists.length, 2, "a list for pushes and one for pull requests");
  for (const list of lists) assert.deepEqual(copied("Dockerfile.base").flatMap(filesUnder).filter((f) => !covers(list, f)), []);
});

console.log(`\n${passed} passed`);
