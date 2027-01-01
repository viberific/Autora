/**
 * The saved log: one file for each version of Autora, what is blanked before it is written, how it is held to a size, what a
 * deleted or incognito chat leaves behind, and the download of one version or several.
 *
 *   npx tsx tests/logstore.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { strFromU8, unzipSync } from "fflate";
import { byVersion, LogStore, type LogLine } from "../server/logstore";
import * as logs from "../server/logs";
import { scrubSecrets } from "../server/scrub";
import { appendTail, exportUrl, logBreak, logSize } from "../src/lib/logTail";
import { ExportLogs } from "../src/components/pages/LogsPage";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "autora-logs-"));
process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));
const fresh = () => fs.mkdtempSync(path.join(scratch, "l-"));
const line = (id: number, message: string, more: Partial<LogLine> = {}): LogLine => ({ id, ts: Date.UTC(2026, 11, 30, 20, 0, id), level: "info", component: "server", message, ...more });
const onDisk = (dir: string, version: string) => fs.readFileSync(path.join(dir, `${version}.jsonl`), "utf8");
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
const gather = () => {
  const got: Buffer[] = [];
  return { out: new Writable({ write(chunk, _e, done) { got.push(Buffer.from(chunk)); done(); } }), all: () => Buffer.concat(got) };
};

console.log("the saved log");

await test("each version of Autora has its own file, only the owner can read it, and versions are in order", () => {
  const dir = fresh();
  for (const [i, v] of ["0.9.553", "0.9.554", "0.10.0"].entries()) { const s = new LogStore(dir, v); s.add(line(i + 1, `from ${v}`)); s.close(); }
  assert.deepEqual(fs.readdirSync(dir).sort(), ["0.10.0.jsonl", "0.9.553.jsonl", "0.9.554.jsonl"]);
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(dir, "0.9.553.jsonl")).mode & 0o777, 0o600);
  const s = new LogStore(dir, "0.10.0");
  assert.deepEqual(s.versions().map((v) => [v.version, v.current]), [["0.10.0", true], ["0.9.554", false], ["0.9.553", false]]);
  assert.deepEqual(s.newest(2).map((l) => [l.message, l.v]), [["from 0.9.554", "0.9.554"], ["from 0.10.0", "0.10.0"]]);
  assert.ok(byVersion("0.9.99", "0.10.1") < 0);
});

await test("lines are gathered for a second and an error is written at once", () => {
  const dir = fresh();
  const s = new LogStore(dir, "1.0.0");
  s.add(line(1, "nothing much"));
  assert.ok(!fs.existsSync(path.join(dir, "1.0.0.jsonl")));
  s.add(line(2, "it broke", { level: "error" }));
  assert.equal(onDisk(dir, "1.0.0").trim().split("\n").length, 2);
});

await test("a line cut short by a power cut costs only itself", () => {
  const dir = fresh();
  fs.writeFileSync(path.join(dir, "1.0.0.jsonl"), `${JSON.stringify(line(1, "whole"))}\n{"id":2,"ts":1,"mess`);
  const s = new LogStore(dir, "1.0.0");
  s.add(line(3, "after"));
  s.flush();
  assert.deepEqual(s.newest(10).map((l) => l.message), ["whole", "after"]);
});

await test("a version is held to its size by losing its own oldest lines, and all of them by losing the oldest version", () => {
  const dir = fresh();
  for (const v of ["1.0.0", "1.0.1"]) { const s = new LogStore(dir, v); for (let i = 1; i <= 50; i++) s.add(line(i, "x".repeat(100))); s.close(); }
  const s = new LogStore(dir, "1.0.2", { each: 4000, total: 14_000 });
  for (let i = 1; i <= 100; i++) { s.add(line(i, `line ${i} ${"y".repeat(100)}`)); if (i % 10 === 0) s.flush(); }
  const kept = s.newest(1000).filter((l) => l.v === "1.0.2");
  assert.ok(fs.statSync(path.join(dir, "1.0.2.jsonl")).size <= 5900, "near its size");
  assert.equal(kept[kept.length - 1].message.slice(0, 8), "line 100");
  assert.ok(!kept.some((l) => l.message.startsWith("line 1 ")));
  assert.ok(!s.has("1.0.0"), "the oldest version went");
  assert.ok(s.has("1.0.1"));
});

await test("an incognito chat is never written, and a deleted chat's lines are taken out of every version", async () => {
  const dir = fresh();
  const old = new LogStore(dir, "1.0.0");
  old.add(line(1, "asked about the flat", { session: "session-abc" }));
  old.add(line(2, "GET /api/sessions/session-abc/files -> 404"));
  old.add(line(3, "kept"));
  old.close();
  const s = new LogStore(dir, "1.0.1");
  s.add(line(4, "hidden", { session: "session-incognito-x1-abcd" }));
  s.add(line(5, "GET /api/sessions/session-incognito-x1-abcd -> 500"));
  s.add(line(6, "answered", { session: "session-abc" }));
  s.add(line(7, "also kept"));
  s.forget("session-abc");
  s.add(line(8, "a late word", { session: "session-abc" }));
  await wait(350);
  s.flush();
  const all = onDisk(dir, "1.0.0") + onDisk(dir, "1.0.1");
  for (const gone of ["flat", "session-abc", "hidden", "incognito", "answered", "late word"]) assert.ok(!all.includes(gone), gone);
  assert.deepEqual(s.newest(10).map((l) => l.message), ["kept", "also kept"]);
});

await test("a folder that cannot be written costs the saved log, not the server", () => {
  const file = path.join(fresh(), "not-a-folder");
  fs.writeFileSync(file, "");
  const told = process.stderr.write;
  const said: string[] = [];
  process.stderr.write = ((t: string) => { said.push(t); return true; }) as typeof process.stderr.write;
  try {
    const s = new LogStore(file, "1.0.0");
    for (let i = 1; i < 5; i++) s.add(line(i, "x", { level: "error" }));
    assert.deepEqual(s.versions(), []);
  } finally {
    process.stderr.write = told;
  }
  assert.equal(said.length, 1, "said once");
});

await test("what looks like a secret is blanked by its shape, and ordinary words are left", () => {
  for (const [text, lost] of [
    ["Authorization: Bearer abc.def-123456", "abc.def"], ['{"authorization":"Basic dXNlcjpwYXNz"}', "dXNl"], ["sent bearer abcdef0123456789", "abcdef0"],
    ["password=hunter2 user=bo", "hunter2"], ['"api_key": "zzz999zzz"', "zzz999"], ["client_secret=s3cr3tvalue&x=1", "s3cr3t"], ["access_token=qwe123rty456", "qwe123"],
    ["GET https://x.y/cb?code=4/0AbCdEf&state=1", "0AbCd"], ["postgres://bo:pa55word@db:5432/x", "pa55"], ["key sk-proj-abcdefghij0123456789", "abcdefghij"],
    ["ghp_abcdefghijklmnopqrstuvwxyz012345", "ghp_"], ["AIzaSyA1234567890abcdefghijklmnopqrstuv", "AIza"], ["jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig", "eyJ"],
    ["-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----", "MIIE"],
  ]) { const out = scrubSecrets(text); assert.ok(!out.includes(lost), `${text} -> ${out}`); assert.ok(out.includes("[hidden]"), out); }
  for (const text of ["tokens: 8123 in, 20 out", "max_tokens=4096", "token: 1200 used", "password required", "password: missing", "the key turned", "cost 0.02", "https://x.y/a?page=2", "secret: [REDACTED_KEY]", "task-list and risk-based", "12:30:45"]) assert.equal(scrubSecrets(text), text);
});

const zone = "America/Edmonton";
await test("the log goes on where the last run left off, across a restart and an update, and can be read back by version", async () => {
  const dir = fresh();
  const before = new LogStore(dir, "0.9.553");
  for (let i = 1; i <= 30; i++) before.add(line(i, `old ${i}`, { level: i % 10 ? "info" : "error" }));
  before.close();
  logs.log("info", "start", "printed before anything was ready, password=letmein99");
  logs.setLogRedactor((t) => t.replaceAll("Calle Ocho", "{{street}}"));
  logs.keepLogs(dir, "0.9.554");
  logs.log("warn", "mcp", "lives in Calle Ocho", "session-one");
  const all = await logs.readLogs({});
  assert.deepEqual(all.lines.slice(0, 2).map((l) => l.message), ["old 1", "old 2"]);
  const ids = all.lines.map((l) => l.id);
  assert.deepEqual(ids, [...new Set(ids)].sort((a, b) => a - b), "every line has an id of its own, in order");
  assert.deepEqual(all.versions?.map((v) => v.version), ["0.9.554", "0.9.553"]);
  assert.equal(all.lines.at(-1)!.message, "lives in {{street}}");
  assert.ok(all.lines.some((l) => l.message.includes("password=[hidden]")) && !JSON.stringify(all.lines).includes("letmein99"));
  const errors = await logs.readLogs({ level: "error" });
  assert.equal(errors.lines.length, 3);
  assert.equal((await logs.readLogs({ level: "error", run: true })).lines.length, 0, "the Status page counts only since the start");
  assert.deepEqual((await logs.readLogs({ version: "0.9.553", limit: 2 })).lines.map((l) => l.message), ["old 29", "old 30"]);
  const page = await logs.readLogs({ version: "0.9.553", before: 29, limit: 3 });
  assert.deepEqual([page.lines.map((l) => l.message), page.more], [["old 26", "old 27", "old 28"], true]);
  const tail = await logs.readLogs({ after: all.latest });
  assert.deepEqual([tail.lines.length, tail.versions], [0, undefined]);
});

await test("lines too old to be held are read from disk, and the search reaches them", async () => {
  const dir = fresh();
  const before = new LogStore(dir, "0.9.553");
  for (let i = 1; i <= 6000; i++) before.add(line(i, i === 7 ? "the needle" : `old ${i}`));
  before.close();
  logs.keepLogs(dir, "0.9.554");
  assert.deepEqual((await logs.readLogs({ q: "Needle" })).lines.map((l) => l.id), [7]);
  const first = await logs.readLogs({ limit: 2000 });
  const second = await logs.readLogs({ limit: 2000, before: first.lines[0].id });
  const third = await logs.readLogs({ limit: 2000, before: second.lines[0].id });
  const last = await logs.readLogs({ limit: 2000, before: third.lines[0].id });
  const got = [...last.lines, ...third.lines, ...second.lines, ...first.lines].filter((l) => l.v === "0.9.553").map((l) => l.id);
  assert.equal(got.length, 6000); assert.deepEqual([got[0], got[5999], last.more], [1, 6000, false]);
});

await test("one version downloads as a text file, several as one zip with a file for each", async () => {
  const dir = fresh();
  for (const v of ["0.9.552", "0.9.553"]) { const s = new LogStore(dir, v); s.add(line(1, `only in ${v}\nsecond row`, { level: "warn", component: "caddy", session: "session-z" })); s.close(); }
  logs.keepLogs(dir, "0.9.554");
  logs.log("info", "server", "now");
  const one = logs.exportOf(["0.9.553"])!;
  assert.equal(one.name, "autora-log-0.9.553.txt");
  const text = gather();
  await logs.writeExport(one.versions, text.out, "Asia/Kolkata");
  const said = text.all().toString("utf8");
  assert.match(said, /^Autora 0\.9\.553: its log/);
  assert.match(said, /2026-12-31 01:30:01\.000 WARN {2}caddy: only in 0\.9\.553\n {4}second row {2}\(session-z\)/);
  const three = logs.exportOf([])!;
  assert.equal(three.name, "autora-logs-0.9.552-to-0.9.554.zip");
  const zip = gather();
  await logs.writeExport(three.versions, zip.out, "Not/AZone");
  const files = unzipSync(new Uint8Array(zip.all()));
  assert.deepEqual(Object.keys(files), ["autora-log-0.9.552.txt", "autora-log-0.9.553.txt", "autora-log-0.9.554.txt"]);
  assert.match(strFromU8(files["autora-log-0.9.552.txt"]), /Times are UTC[\s\S]*only in 0\.9\.552/);
  assert.equal(logs.exportOf(["../../etc/passwd"]), null);
});

await test("a deleted chat leaves the page as well as the disk", async () => {
  const dir = fresh();
  logs.keepLogs(dir, "0.9.554");
  logs.log("info", "agent", "asked about the flat", "session-gone");
  logs.log("info", "agent", "something else", "session-stays");
  logs.forgetLogs("session-gone");
  const { lines } = await logs.readLogs({});
  assert.ok(!lines.some((l) => l.session === "session-gone") && lines.some((l) => l.session === "session-stays"));
});

await test("the page: a heading where the version or the day changes, earlier lines kept under the live tail, and the export panel", () => {
  const day = (ts: number) => `day ${Math.floor(ts / 100)}`;
  const at = (ts: number, v: string) => ({ ts, v });
  assert.equal(logBreak(undefined, at(1, "0.9.553"), day), "Autora 0.9.553 · day 0");
  assert.equal(logBreak(at(1, "0.9.553"), at(2, "0.9.553"), day), null);
  assert.equal(logBreak(at(1, "0.9.553"), at(150, "0.9.553"), day), "day 1");
  assert.equal(logBreak(at(150, "0.9.553"), at(151, "0.9.554"), day), "Autora 0.9.554 · day 1");
  const shown = Array.from({ length: 4000 }, (_, i) => ({ id: i }));
  assert.equal(appendTail(shown, [{ id: 4000 }], 4500).length, 4001);
  assert.equal(exportUrl(["0.9.553", "0.9.554"], zone), "/api/logs/export?version=0.9.553&version=0.9.554&tz=America%2FEdmonton");
  assert.deepEqual([logSize(300), logSize(2.5 * 1024 * 1024)], ["1 KB", "2.5 MB"]);
  const versions = [{ version: "0.9.554", from: 1e12, to: 1e12, bytes: 1000, current: true }, { version: "0.9.553", from: 9e11, to: 9.1e11, bytes: 1000, current: false }];
  const html = renderToStaticMarkup(createElement(ExportLogs, { versions }));
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2);
  assert.equal((html.match(/checked=""/g) ?? []).length, 1, "the one running is ticked to begin with");
  assert.match(html, /href="\/api\/logs\/export\?version=0\.9\.554&amp;tz=[^"]*" download=""/);
  assert.match(html, /Download log</);
});

console.log(`\n${passed} passed`);
