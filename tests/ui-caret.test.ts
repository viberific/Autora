/**
 * The caret is the person's: what they are writing to Autora goes on being written in the message box while a piece opens, while Autora
 * changes it, while the page loads, and while an editor puts away what was done in it. An editor that takes the caret by itself cuts the
 * message in two and is given the rest of it as shortcuts (src/frames/caret.ts).
 *
 * Needs the app and the editors built (npm run build); what is not built is skipped.
 *
 *   npx tsx tests/ui-caret.test.ts [docx|xlsx|pptx|pdf|video|photo|cad|game|studio]
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { until } from "./office-piece";
import { pdfEditor } from "./ui-pdf-menu";

type Step = { name: string; args: Record<string, unknown> };
/** What Autora does with each kind: makes one, then changes it. */
const kinds: Record<string, { built: string; frame: string; steps: Step[] }> = {
  docx: { built: "office/web/docs/index.html", frame: "docs", steps: [
    { name: "office_create", args: { type: "docx", name: "letter", markdown: "# Harbour\n\nThe boats go out on Friday." } },
    { name: "office_edit", args: { file: "letter.docx", ops: [{ op: "findReplace", find: "Friday", replace: "Monday" }] } }] },
  xlsx: { built: "office/web/sheets/index.html", frame: "sheets", steps: [
    { name: "office_create", args: { type: "xlsx", name: "boats", rows: [["Town", "Boats"], ["Amble", 12]] } },
    { name: "office_edit", args: { file: "boats.xlsx", cells: [{ cell: "A3", value: "Blyth" }] } }] },
  pptx: { built: "office/web/slides/index.html", frame: "slides", steps: [
    { name: "office_create", args: { type: "pptx", name: "pitch", spec: { pages: [{ title: "Harbour", type: "cover", elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Harbour", sizePt: 40, color: "#FFFFFF" }] }] }] }] } } },
    { name: "office_edit", args: { file: "pitch.pptx", ops: [{ op: "findReplace", find: "Harbour", replace: "The harbour" }] } }] },
  pdf: { built: "spectra-editor/index.html", frame: "spectra-editor", steps: [
    { name: "pdf_edit", args: { file: "form.pdf", add: [{ type: "text", text: "Seen", page: 1, x: 60, y: 60, size: 16 }] } }] },
  video: { built: "opencut-editor/index.html", frame: "opencut-editor", steps: [
    { name: "video_open", args: { new: "Boats" } }, { name: "video_edit", args: { action: "add_text", text: "Hello", start: 0, duration: 2 } }] },
  photo: { built: "photo/web/index.html", frame: "autora-photo", steps: [
    { name: "photo_open", args: { new: { width: 300, height: 200, background: "white" } } }, { name: "photo_edit", args: { commands: [{ id: "layer.new.layer", params: { name: "Glow" } }] } }] },
  cad: { built: "autora-3d/index.html", frame: "autora-3d", steps: [
    { name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "box", width: 80, depth: 80, height: 80, name: "Block" } }] } },
    { name: "cad_batch", args: { commands: [{ tool: "shape_add", args: { kind: "sphere", width: 80, depth: 80, height: 80, name: "Ball" } }] } }] },
  game: { built: "gdevelop-editor/index.html", frame: "gdevelop-editor", steps: [
    { name: "game_open", args: { name: "Cat jump" } }, { name: "game_edit", args: { ops: [{ op: "set", path: "properties.description", value: "A cat that jumps." }] } }] },
  studio: { built: "index.html", frame: "", steps: [
    { name: "studio_song", args: { bpm: 97 } }] },
};
const only = process.argv.slice(2);
if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html")) { console.log("  skip  no browser here, or the app is not built"); process.exit(0); }

let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

/** Writes in the message box, at a person's pace, until `done` and a moment more; what was taken away is said. */
async function writes(page: Page, when: string, done: () => boolean, rest = 2500): Promise<void> {
  const box = page.locator('textarea[aria-label="Ask Autora"]');
  await box.click();
  await box.fill("");
  const words = "the boats go out on monday and the harbour is quiet ", began = Date.now(), taken: string[] = [];
  let written = "", end = Infinity;
  for (let i = 0; Date.now() < end; i++) {
    if (end === Infinity && done()) end = Date.now() + rest;
    assert.ok(Date.now() - began < 60_000, `${when}: it took over a minute`);
    const c = words[i % words.length]!;
    await page.keyboard.type(c);
    written += c;
    const on = await page.evaluate(() => (document.activeElement instanceof HTMLTextAreaElement ? "" : document.activeElement?.tagName ?? "nothing"));
    if (on) { taken.push(`${Date.now() - began} ms, by ${on}`); await box.focus(); }
    await sleep(80);
  }
  assert.deepEqual(taken, [], `${when}: the caret was taken out of the message box`);
  assert.equal(await box.inputValue(), written, `${when}: every letter is in the message box`);
  await box.fill("");
}

async function formPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create(), page = doc.addPage([420, 420]), font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Harbour permit", { x: 40, y: 360, size: 20, font });
  const form = doc.getForm();
  form.createTextField("name").addToPage(page, { x: 40, y: 280, width: 260, height: 26 });
  form.createCheckBox("insured").addToPage(page, { x: 40, y: 220, width: 20, height: 20 });
  return new Uint8Array(await doc.save());
}

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
try {
  for (const [kind, { built, frame, steps }] of Object.entries(kinds)) {
    if (only.length && !only.includes(kind)) continue;
    if (!fs.existsSync(`dist/${built}`)) { console.log(`  skip  ${kind} is not built`); continue; }
    await test(`${kind}: a message being written is not cut in two as the piece opens, changes and loads`, async () => {
      const s = await app.newSession(`Caret ${kind}`, "build");
      await app.api("POST", `/api/panacea/${s}/open`);
      if (kind === "pdf") await fetch(`${app.base}/api/panacea/${s}/import?name=form.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: await formPdf() });
      const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      await page.addInitScript("window.__name = (f) => f;");
      await page.goto(`${app.base}/?session=${s}`);
      await page.waitForSelector(".pa-board", { timeout: 20_000 });
      await sleep(kind === "pdf" ? 5000 : 800);
      let n = 0, over = false;
      app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : n < steps.length ? { tools: [steps[n++]!] } : { text: "Done." });
      const turn = app.turn(s, "do it", 60_000).finally(() => { over = true; });
      await writes(page, "Autora makes it and changes it", () => over, 6000);
      app.decide = null;
      assert.deepEqual((await turn).filter((e) => e.kind === "tool.error").map((e) => e.payload.error), []);
      if (frame) assert.ok(page.frames().some((f) => f.url().includes(frame)), "the piece is open");
      await page.reload();
      const since = Date.now();
      await page.waitForSelector('textarea[aria-label="Ask Autora"]');
      await writes(page, "the page loads", () => Date.now() - since > 7000);
      if (kind === "pdf") {
        // Out of a form's box and on to the message box: the answer is put in the file meanwhile, and the page with the box is drawn anew.
        const editor = await pdfEditor(page);
        const at = (await editor.locator('[data-testid="form-widget-name"]').boundingBox())!;
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await page.keyboard.type("Ida");
        await writes(page, "a form's answer is kept", () => Date.now() - since > 16_000);
        await until("the answer in the file", async () => (await PDFDocument.load(await (await fetch(`${app.base}/api/pdfdesk/${s}/file`)).arrayBuffer())).getForm().getTextField("name").getText() === "Ida", 4000);
      }
      await page.context().close();
    });
  }
} finally { app.decide = null; await browser.close(); await app.stop(); }
console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
