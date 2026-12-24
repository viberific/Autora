/**
 * The title in a Pages / Sheets / Slides window is a field: editing it renames the document (server/officedesk.ts
 * `renameDocument`, POST /api/officedesk/:session/rename). The file keeps its kind whatever was typed, the artifact kept from it
 * is called the same, nothing but a name can come out of it (no path, no extension of another kind), and the agent is told.
 *
 * The real server and a fake model, no browser.
 *
 *   npx tsx tests/office-rename.test.ts
 */
import assert from "node:assert/strict";
import { officeDir } from "../server/office";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guard = (req: { system: string }) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);

/* office_create opens a window only with the Office tools built; without them every assertion below would fail as if
   renaming were broken (office.test.ts skips the same way). */
if (!officeDir()) {
  console.log("office rename\n  (not built: node scripts/build-office.mjs -- skipped)\n0 passed");
  process.exit(0);
}

const app = await startApp();
try {
  const s = await app.newSession("docs", "build");
  let n = 0;
  app.decide = (req) => guard(req) ?? (n++ === 0
    ? { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nHello team.\n" } }] }
    : { text: "Done." });
  await app.turn(s, "go", 120_000);
  app.decide = null;
  const rename = (name: unknown, kind = "docx") => app.api("POST", `/api/officedesk/${s}/rename?kind=${kind}`, { name });
  const nameNow = async (kind = "docx") => ((await app.api("GET", `/api/officedesk/${s}`)).body.windows as { kind: string; name: string }[]).find((w) => w.kind === kind)?.name;
  const named = async () => {
    const list = (await app.api("GET", "/api/artifacts")).body as { artifacts?: { name: string }[] } | { name: string }[];
    const files = Array.isArray(list) ? list : list.artifacts ?? [];
    return files.map((f) => f.name);
  };

  await test("editing the title renames the document, keeping its kind", async () => {
    assert.equal(await nameNow(), "memo.docx");
    const r = await rename("Launch plan");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.name, "Launch plan.docx");
    assert.equal(await nameNow(), "Launch plan.docx");
  });

  await test("the file kept from the document is called the same, so Artifacts shows what the window shows", async () => {
    const names = await named();
    assert.ok(names.includes("Launch plan.docx"), `artifacts: ${names.join(", ")}`);
    assert.ok(!names.includes("memo.docx"), "no copy under the old name is left behind");
  });

  await test("an extension typed by hand does not change the kind, and a path is only a name", async () => {
    assert.equal((await rename("Report.pptx")).body.name, "Report.docx", "a .pptx name on a document is still a .docx");
    assert.equal((await rename("../../etc/passwd")).body.name, "passwd.docx");
    assert.equal((await rename('a:b*c?"d<e>f|g')).body.name, "a b c d e f g.docx");
  });

  await test("a name with nothing in it is refused, and the window has not changed", async () => {
    const before = await nameNow();
    for (const bad of ["", "   ", ".docx", undefined, null]) {
      const r = await rename(bad);
      assert.equal(r.status, 400, `${JSON.stringify(bad)} is not a name`);
    }
    assert.equal(await nameNow(), before, "a refused name changes nothing");
  });

  await test("a window with no document open has nothing to rename", async () => {
    const r = await rename("Anything", "pptx");
    assert.equal(r.status, 404);
  });

  await test("a file put on the canvas and only renamed is still one file, a document and a PDF alike", async () => {
    const files = async (session: string) => ((await app.api("GET", "/api/artifacts")).body.artifacts as { session?: string; name: string }[]).filter((f) => f.session === session).map((f) => f.name);
    const at = (await app.api("GET", `/api/officedesk/${s}`)).body.windows[0].working as string;
    const docx = Buffer.from(await (await fetch(`${app.base}/api/artifacts/${at}`)).arrayBuffer());
    const { PDFDocument } = await import("@cantoo/pdf-lib");
    const blank = await PDFDocument.create(); blank.addPage();
    const pdf = Buffer.from(await blank.save());
    for (const [ext, body, to] of [["docx", docx, "officedesk"], ["pdf", pdf, "pdfdesk"]] as const) {
      const id = await app.newSession(`one ${ext}`, "build");
      const sent = await fetch(`${app.base}/api/panacea/${id}/import?name=trip.${ext}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(body) });
      assert.equal(sent.status, 200, await sent.text());
      await sleep(1_000);
      assert.deepEqual(await files(id), [`trip.${ext}`], "opened: no second file");
      const r = await app.api("POST", `/api/${to}/${id}/rename?kind=docx`, { name: "Autumn" });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await sleep(1_000);
      assert.deepEqual(await files(id), [`Autumn.${ext}`], "renamed: the same file");
    }
  });

  await test("a new file closed with nothing in it leaves no empty file behind; one with a name or words stays", async () => {
    const id = await app.newSession("blanks", "build");
    const files = async () => ((await app.api("GET", "/api/artifacts")).body.artifacts as { session?: string; name: string }[]).filter((f) => f.session === id).map((f) => f.name);
    const begin = async () => { const r = await app.api("POST", `/api/sessions/${id}/new`, { kind: "docx", slot: 1 }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.name as string; };
    const close = () => app.api("POST", `/api/officedesk/${id}/close?kind=docx`);
    await begin(); await close();
    assert.deepEqual(await files(), [], "nothing was in it");
    await begin(); const second = await begin();
    assert.deepEqual(await files(), [second], "a new one over an empty one takes its place");
    await app.api("POST", `/api/officedesk/${id}/rename?kind=docx`, { name: "Budget" }); await close();
    assert.deepEqual(await files(), ["Budget.docx"], "the person gave it a name");
  });
} finally {
  await app.stop();
}
console.log(`\n${passed} passed`);
