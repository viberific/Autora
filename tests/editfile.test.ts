/**
 * Editing a file without losing what the person saved meanwhile.
 *
 *   npx tsx tests/editfile.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { editFile, type EditDeps } from "../server/editfile";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "autora-edit-"));
const own = path.join(root, ".autora-data");
fs.mkdirSync(own);
const write = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const deps = (over: Partial<EditDeps> = {}): EditDeps => ({ root, protect: [own], base: () => null, held: () => null, ...over });
const SRC = "const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\nconst e = 5;\nconst f = 6;\n";

console.log("edit_file");

await test("a replacement is made once, exactly, and the file says so", async () => {
  write("a.js", SRC);
  const r = (await editFile({ path: "a.js", edits: [{ old: "const b = 2;", new: "const b = 20;" }] }, deps()));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("a.js"), SRC.replace("const b = 2;", "const b = 20;"));
  assert.match(r.summary, /Edited a\.js \(1 edit\)/);
  assert.deepEqual(r.wrote, { path: "a.js", created: false });
});

await test("text that is not there, or is in several places, is not guessed at", async () => {
  write("b.js", "x = 1;\nx = 1;\nz = 2;\n");
  assert.match((await editFile({ path: "b.js", edits: [{ old: "nothing", new: "y" }] }, deps())).summary, /not in the file/);
  const many = (await editFile({ path: "b.js", edits: [{ old: "x = 1;", new: "x = 9;" }] }, deps()));
  assert.equal(many.ok, false);
  assert.match(many.summary, /in 2 places/);
  assert.equal(read("b.js"), "x = 1;\nx = 1;\nz = 2;\n", "nothing was written");
  assert.equal((await editFile({ path: "b.js", edits: [{ old: "x = 1;", new: "x = 9;", all: true }] }, deps())).ok, true);
  assert.equal(read("b.js"), "x = 9;\nx = 9;\nz = 2;\n");
});

await test("a new file is made, folders and all; an existing one is not replaced by accident", async () => {
  assert.equal((await editFile({ path: "deep/new/c.js", content: "hello\n" }, deps())).ok, true);
  assert.equal(read("deep/new/c.js"), "hello\n");
  const again = (await editFile({ path: "deep/new/c.js", content: "other\n" }, deps()));
  assert.equal(again.ok, false);
  assert.match(again.summary, /already exists/);
  assert.equal((await editFile({ path: "deep/new/c.js", content: "other\n", overwrite: true }, deps())).ok, true);
  assert.equal(read("deep/new/c.js"), "other\n");
});

await test("when the person changed other lines since the agent looked, both changes are in the file", async () => {
  write("m.js", SRC);
  const seen = SRC;
  // The person saves a change to line 5 after the agent last read the file.
  write("m.js", SRC.replace("const e = 5;", "const e = 'person';"));
  const r = (await editFile({ path: "m.js", edits: [{ old: "const b = 2;", new: "const b = 'agent';" }] }, deps({ base: () => seen })));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("m.js"), SRC.replace("const b = 2;", "const b = 'agent';").replace("const e = 5;", "const e = 'person';"));
  assert.match(r.summary, /Their changes .* are kept alongside yours/);
});

await test("when the person changed the same line, nothing is written and the agent is told what they have", async () => {
  write("n.js", SRC);
  write("n.js", SRC.replace("const c = 3;", "const c = 'PERSON';"));
  const r = (await editFile({ path: "n.js", edits: [{ old: "const c = 3;", new: "const c = 'AGENT';" }] }, deps({ base: () => SRC })));
  assert.equal(r.ok, false);
  assert.match(r.summary, /their change clashes with yours/);
  assert.match(r.summary, /they have:\s+"const c = 'PERSON';"/);
  assert.match(r.summary, /you wanted:\s+"const c = 'AGENT';"/);
  assert.equal(read("n.js"), SRC.replace("const c = 3;", "const c = 'PERSON';"), "their file is untouched");
});

await test("an edit the agent made from the newer file is applied to it directly", async () => {
  write("p.js", SRC);
  write("p.js", SRC.replace("const e = 5;", "const e = 'person';"));
  // The agent has already read the newer file and edits the line the person wrote.
  const r = (await editFile({ path: "p.js", edits: [{ old: "const e = 'person';", new: "const e = 'both';" }] }, deps({ base: () => SRC })));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("p.js"), SRC.replace("const e = 5;", "const e = 'both';"));
});

await test("a file the person is working in is edited, with a warning to read it again", async () => {
  write("h.js", SRC);
  const r = (await editFile({ path: "h.js", edits: [{ old: "const a = 1;", new: "const a = 0;" }] }, deps({ held: () => "working on it" })));
  assert.equal(r.ok, true);
  assert.match(r.summary, /read it again before your next change/);
});

await test("Autora's own data, folders, binaries and big files are refused", async () => {
  fs.writeFileSync(path.join(own, "settings.json"), "{}");
  assert.match((await editFile({ path: ".autora-data/settings.json", edits: [{ old: "{}", new: "{1}" }] }, deps())).summary, /Autora's own data/);
  assert.match((await editFile({ path: ".", content: "x" }, deps())).summary, /folder/);
  fs.writeFileSync(path.join(root, "bin.dat"), Buffer.from([1, 2, 0, 3]));
  assert.match((await editFile({ path: "bin.dat", edits: [{ old: "a", new: "b" }] }, deps())).summary, /not a text file/);
  fs.writeFileSync(path.join(root, "big.txt"), "x".repeat(1024 * 1024 + 10));
  assert.match((await editFile({ path: "big.txt", edits: [{ old: "x", new: "y" }] }, deps())).summary, /over 1 MB/);
});

await test("a missing file, missing edits and an empty path are said plainly, with a pointer to the place", async () => {
  assert.match((await editFile({ path: "nope.js", edits: [{ old: "a", new: "b" }] }, deps())).summary, /There is no file nope\.js/);
  assert.match((await editFile({ path: "a.js" }, deps())).summary, /Give edits/);
  assert.match((await editFile({ path: " " }, deps())).summary, /Say which file/);
  write("q.js", "function start() {\n  return 1;\n}\n");
  const near = (await editFile({ path: "q.js", edits: [{ old: "function start () {", new: "x" }] }, deps()));
  assert.match(near.summary, /Near it the file has:/);
});

await test("the edits of one call are found in the file as it was read, and made together", async () => {
  // From the logs: edit 2 named text edit 1 had already changed, and was told it was not in the file.
  write("e.ts", "export class RateLimitError extends Error {}\nexport class IpNotAuthorizedError extends Error {}\n\nconst x = 1;\n");
  const r = (await editFile({ path: "e.ts", edits: [
    { old: "const x = 1;", new: "const x = 2;" },
    { old: "export class RateLimitError extends Error {}\n", new: "/** Too many calls. */\nexport class RateLimitError extends Error {}\n" },
  ] }, deps()));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("e.ts"), "/** Too many calls. */\nexport class RateLimitError extends Error {}\nexport class IpNotAuthorizedError extends Error {}\n\nconst x = 2;\n");
  // An edit that names what an earlier one wrote still works, made in turn.
  write("f.ts", "a();\n");
  const chain = (await editFile({ path: "f.ts", edits: [{ old: "a();", new: "a();\nb();" }, { old: "b();", new: "c();" }] }, deps()));
  assert.equal(chain.ok, true, chain.summary);
  assert.equal(read("f.ts"), "a();\nc();\n");
  // Two edits of the same lines are named as that, not as text that is missing.
  write("g.ts", "one\ntwo\nthree\n");
  const clash = (await editFile({ path: "g.ts", edits: [{ old: "one\ntwo", new: "1\n2" }, { old: "two\nthree", new: "II\nIII" }] }, deps()));
  assert.equal(clash.ok, false);
  assert.match(clash.summary, /Edits 1 and 2 change the same text \(around line 2\): make them one edit/);
  assert.equal(read("g.ts"), "one\ntwo\nthree\n");
});

await test("a failing edit's hint is about that edit, not the first one", async () => {
  write("h.ts", "function alpha() {}\nfunction beta() {}\nfunction gamma() {}\n");
  const r = (await editFile({ path: "h.ts", edits: [{ old: "function alpha() {}", new: "function alpha() { return 1 }" }, { old: "function gamma () {}", new: "x" }] }, deps()));
  assert.equal(r.ok, false);
  assert.match(r.summary, /^Edit 2: that text is not in the file\. Near it the file has:[\s\S]*3: function gamma\(\) \{\}/);
  assert.doesNotMatch(r.summary, /1: function alpha/);
});

await test("a block sent with different indentation is matched line for line and moved to fit, and the result says so", async () => {
  // From the logs: the agent's block was two spaces out from the file's.
  write("i.ts", "async function call() {\n  let body: any\n  try { body = JSON.parse(text) } catch {\n    throw new Error('no JSON')\n  }\n}\n");
  const r = (await editFile({ path: "i.ts", edits: [{
    old: "    try { body = JSON.parse(text) } catch {\n      throw new Error('no JSON')\n    }",
    new: "    try { body = JSON.parse(text) } catch {\n      // An empty body.\n      throw new Error('no JSON body')\n    }",
  }] }, deps()));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("i.ts"), "async function call() {\n  let body: any\n  try { body = JSON.parse(text) } catch {\n    // An empty body.\n    throw new Error('no JSON body')\n  }\n}\n");
  assert.match(r.summary, /indentation differs from what you sent, and was moved to fit: check it/);
  // Whole lines deleted with their newline, spacing aside.
  write("j.ts", "a\n  b\nc\n");
  assert.equal((await editFile({ path: "j.ts", edits: [{ old: "    b\n", new: "" }] }, deps())).ok, true);
  assert.equal(read("j.ts"), "a\nc\n");
  // Not guessed when the spacing-free lines fit more than one place, or the words differ.
  write("k.ts", "  x()\n    x()\n");
  assert.match((await editFile({ path: "k.ts", edits: [{ old: "x()\n", new: "y()\n" }] }, deps())).summary, /in 2 places/);
  assert.match((await editFile({ path: "k.ts", edits: [{ old: "z()", new: "y()" }] }, deps())).summary, /not in the file/);
});

await test("a file with Windows line ends takes an edit written with plain ones, and keeps its own", async () => {
  write("w.txt", "one\r\ntwo\r\nthree\r\n");
  const r = (await editFile({ path: "w.txt", edits: [{ old: "one\ntwo", new: "one\nTWO" }] }, deps()));
  assert.equal(r.ok, true, r.summary);
  assert.equal(read("w.txt"), "one\r\nTWO\r\nthree\r\n");
  write("w2.txt", "  one\r\n  two\r\n");
  assert.equal((await editFile({ path: "w2.txt", edits: [{ old: "one\ntwo", new: "one\nbig two" }] }, deps())).ok, true);
  assert.equal(read("w2.txt"), "  one\r\n  big two\r\n");
});

await test("the file's permissions survive the edit", async () => {
  write("x.sh", "echo hi\n");
  fs.chmodSync(path.join(root, "x.sh"), 0o755);
  (await editFile({ path: "x.sh", edits: [{ old: "hi", new: "there" }] }, deps()));
  assert.equal(fs.statSync(path.join(root, "x.sh")).mode & 0o777, 0o755);
  assert.deepEqual(fs.readdirSync(root).filter((f) => f.includes(".tmp")), [], "no temporary file is left");
});

fs.rmSync(root, { recursive: true, force: true });
console.log(`${passed} passed`);
