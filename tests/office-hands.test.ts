/**
 * What an Office editor in its frame is given from outside it: a file the person chose, kept beside the engine for one call
 * (server/officefiles.ts); a link opened in a tab of its own (src/lib/officeHands.ts); the words typed for Autora in a document
 * (src/lib/officeAsk.ts); and which lines of the editor's hidden status bar are told to the person (office/shim/hands.js, `refuses`).
 * The same against the real editors, with a mouse: tests/ui-office-hands.test.ts.
 *
 *   npx tsx tests/office-hands.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { keepChosen, takeChosen } from "../server/officefiles";
import { askFromDocument, chatFiles } from "../src/lib/officeAsk";
import { onWordsBack } from "../src/lib/sendWords";
import { giveFiles, openLink, sendFiles } from "../src/lib/officeHands";
import { rule } from "./office-shims";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-chosen-"));

await test("a chosen file is kept under a name nobody can guess, with the name it had, and gone after the call", () => {
  const a = keepChosen(home, "lake view.jpg", Buffer.from("jpg")), b = keepChosen(home, "lake view.jpg", Buffer.from("two"));
  assert.match(a, /^[0-9a-f]{24}$/);
  assert.notEqual(a, b);
  const got = takeChosen(home, [a, b]);
  assert.deepEqual(got.files.map((f) => [path.basename(f), fs.readFileSync(f, "utf8")]), [["lake view.jpg", "jpg"], ["lake view.jpg", "two"]]);
  got.done();
  assert.deepEqual(got.files.filter((f) => fs.existsSync(f)), []);
  assert.deepEqual(takeChosen(home, [a, b]).files, []);
});

await test("a chosen file's name is only a name: nothing in it leads out of its folder", () => {
  for (const [name, kept] of [["../../etc/passwd", "etc-passwd"], ["..\\..\\boot.ini", "boot.ini"], ["/abs/olute.png", "olute.png"], ["a\u0000b.png", "a-b.png"], ["..", "file"], ["", "file"], [".hidden", "hidden"]] as const) {
    const { files, done } = takeChosen(home, [keepChosen(home, name, Buffer.from("x"))]);
    assert.equal(files.length, 1);
    assert.equal(path.dirname(path.dirname(files[0]!)), path.join(home, "chosen"), name);
    assert.ok(!/[\\/\u0000]/.test(path.basename(files[0]!)) && !path.basename(files[0]!).startsWith("."), `${JSON.stringify(name)} was kept as ${path.basename(files[0]!)} (${kept})`);
    done();
  }
});

await test("only a name that was given out finds a file: not a path, not another kind of value", () => {
  fs.writeFileSync(path.join(home, "secret.txt"), "no");
  for (const ids of [["../secret.txt"], ["secret.txt"], [".."], [""], [1], "abc", null, undefined, {}, ["f".repeat(24)], ["F".repeat(24)]]) assert.deepEqual(takeChosen(home, ids).files, [], JSON.stringify(ids));
});

/* ---- the page's side, with the few things of a browser it uses */
const opened: string[] = [], asked: { url: string; init?: RequestInit }[] = [], downloads: { name: string; blob: Blob }[] = [];
let answer: (url: string) => { status?: number; body: unknown } = () => ({ body: {} });
let made: Blob | null = null;
Object.assign(globalThis, {
  window: { open: (url: string, _name: string, how: string) => { assert.equal(how, "noopener,noreferrer"); opened.push(url); }, setTimeout: () => 0 },
  document: { body: { append: () => undefined }, createElement: () => ({ href: "", download: "", click(this: { download: string }) { downloads.push({ name: this.download, blob: made! }); }, remove: () => undefined }) },
  fetch: async (url: string, init?: RequestInit) => { asked.push({ url: String(url), init }); const a = answer(String(url)); return new Response(JSON.stringify(a.body), { status: a.status ?? 200 }); },
});
URL.createObjectURL = (blob) => { made = blob as Blob; return "blob:test"; };

await test("a link in a document opens a web address, an email or a phone number, and nothing else", () => {
  for (const url of ["https://example.com/a?b=c", "http://example.com/", "mailto:a@example.com", "tel:+4712345678"]) openLink(url);
  assert.deepEqual(opened.splice(0), ["https://example.com/a?b=c", "http://example.com/", "mailto:a@example.com", "tel:+4712345678"]);
  for (const url of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "blob:https://example.com/x", "/api/reset", "", null, 3]) openLink(url);
  assert.deepEqual(opened, []);
});

await test("a file handed over takes the document's name where the editor says {name}, and is a name any device takes; several go in one archive", async () => {
  await giveFiles([{ name: "{name}.csv", blob: new Blob(["a,b"]) }], undefined, "Q3: sales/north");
  assert.equal(downloads[0]!.name, "Q3- sales-north.csv");
  await giveFiles([{ name: "{name}-1.png", blob: new Blob(["1"]) }, { name: "{name}-2.png", blob: new Blob(["2"]) }], "{name} slides", "Harbour");
  assert.equal(downloads[1]!.name, "Harbour slides.zip");
  assert.equal(Buffer.from(await downloads[1]!.blob.arrayBuffer()).subarray(0, 2).toString(), "PK");
  await assert.rejects(giveFiles([], "x", "y"), /nothing to hand over/);
  await assert.rejects(giveFiles([{ name: "x", blob: "not a file" }], "x", "y"), /nothing to hand over/);
});

await test("a file over 50 MB is refused in plain words before it is sent, and what the server says of one it refuses is told", async () => {
  asked.length = 0;
  const big = new File([], "film.mp4");
  Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 });
  await assert.rejects(sendFiles([big], (n) => `/up?name=${n}`), /film\.mp4 is too large: a file can be 50 MB at most/);
  assert.equal(asked.length, 0);
  answer = () => ({ status: 400, body: { error: "That file is empty." } });
  await assert.rejects(sendFiles([new File([], "a.png")], (n) => `/up?name=${n}`), /That file is empty/);
  answer = () => ({ body: { file: "abc" } });
  assert.deepEqual(await sendFiles([new File(["x"], "a.png"), "not a file"], (n) => `/up?name=${n}`), ["abc"]);
});

await test("the files a document can name are its chat's, and those of the folder the chat is in", async () => {
  answer = () => ({ body: { chats: { s1: "f1", s2: "f1", s3: "f2" }, artifacts: [
    { id: "1", name: "mine.docx", mime: "m", session: "s1" }, { id: "2", name: "beside.xlsx", session: "s2" }, { id: "3", name: "elsewhere.pdf", session: "s3" }, { id: "4", name: "kept.png", folder: "f1" }, { id: "5", name: "loose.txt" }] } });
  assert.deepEqual((await chatFiles("s1")).map((f) => f.name), ["mine.docx", "beside.xlsx", "kept.png"]);
  assert.deepEqual((await chatFiles("s9")).map((f) => f.name), []);
  answer = () => ({ status: 500, body: {} });
  assert.deepEqual(await chatFiles("s1"), []);
});

await test("words for Autora go to the chat as the person's message, with what was picked and what is round it, and never break out of their line", async () => {
  answer = () => ({ body: {} });
  asked.length = 0;
  await askFromDocument("s 1", "docx", { instruction: " shorter ", range: "paragraph 3", text: "The launch is on Friday.", before: 'He said "no"\nand left', after: "", attachments: ["art1", 5, ""] });
  assert.equal(asked[0]!.url, "/api/sessions/s%201/message");
  const said = JSON.parse(String(asked[0]!.init!.body)) as { text: string; fromDoc: boolean; attachments: string[] };
  assert.equal(said.text, "[Autora Pages: paragraph 3] shorter\n<selection before=\"He said \u201dno\u201d and left\">\nThe launch is on Friday.\n</selection>");
  assert.deepEqual([said.fromDoc, said.attachments], [true, ["art1"]]);
  asked.length = 0;
  await askFromDocument("s1", "xlsx", { instruction: "   " });
  assert.equal(asked.length, 0, "nothing said, nothing sent");
  answer = () => ({ status: 503, body: {} });
  const back: string[] = [];
  const page = globalThis as unknown as { window?: EventTarget };
  const before = page.window;
  page.window = new EventTarget();
  const off = [onWordsBack("s1", (w) => back.push(w)), onWordsBack("s2", (w) => back.push(`another chat: ${w}`))];
  assert.equal(await askFromDocument("s1", "pptx", { instruction: "hello", text: "The launch" }), false);
  assert.deepEqual(back, ["hello"], "what they wrote is given back to that chat's message box, without what was added for Autora");
  off.forEach((f) => f());
  page.window = before;
});

await test("of the editor's hidden status bar only what was refused, or came to nothing, is told; what worked can be seen", () => {
  const refuses = rule<(text: string) => boolean>("refuses");
  for (const said of ["Select a cell that has a formula first.", "Cannot merge cells in a table", "No pivot table in this workbook", "Place the cursor in a table", "This sheet is protected", "Could not read that file", "Fill in one example first"]) assert.ok(refuses(said), said);
  for (const said of ["", "Saved", "Sorted A to Z", "Count: 9", "PivotChart inserted", "Pivot chart inserted (too many data points, truncated)", "Sheet added", "First row frozen", "No edits to save yet.", "3 of 12"]) assert.ok(!refuses(said), said);
});

fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${passed} passed`);
