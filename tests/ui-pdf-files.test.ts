/**
 * Files into and out of the PDF editor, in a real browser with the real editor and its engine: what it makes for the person is kept in Artifacts and
 * said so with a way to have it; what it asks for is picked in Autora's own picker, from Artifacts or from the device; and what would have
 * been a second tab is kept instead, as the window is one document's.
 *
 *   npx tsx tests/ui-pdf-files.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { until } from "./office-piece";
import { strToU8, zipSync } from "fflate";
import { pdfCommand, pdfEditor } from "./ui-pdf-menu";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html") || !fs.existsSync("dist/spectra-editor/index.html")) { console.log("  skip  no browser, or the app or the PDF editor is not built"); process.exit(0); }
let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

const made = await PDFDocument.create(), font = await made.embedFont(StandardFonts.Helvetica);
for (const word of ["Harbour", "Lantern", "Compass"]) made.addPage([595, 842]).drawText(word, { x: 80, y: 700, size: 24, font });
// A ruled table on the last page, as an export to Excel is of the tables.
const last = made.getPage(2);
for (let i = 0; i <= 3; i += 1) {
  last.drawLine({ start: { x: 80, y: 640 - i * 30 }, end: { x: 380, y: 640 - i * 30 } });
  last.drawLine({ start: { x: 80 + i * 100, y: 640 }, end: { x: 80 + i * 100, y: 550 } });
}
[["Boat", "Berth", "Tons"], ["Heron", "12", "40"], ["Wren", "7", "18"]].forEach((row, y) => row.forEach((cell, x) => last.drawText(cell, { x: 88 + x * 100, y: 620 - y * 30, size: 12, font })));
const pdf = new Uint8Array(await made.save());
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC", "base64");

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
try {
  const session = await app.newSession("Papers", "build");
  const up = await fetch(`${app.base}/api/panacea/${session}/import?name=papers.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf });
  assert.ok(up.ok, await up.text());
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript("window.__name = (f) => f;");
  await page.goto(`${app.base}/?session=${session}`);
  const words = async (): Promise<string[]> => (await pdfEditor(page)).evaluate(() => [...document.querySelectorAll(".textLayer")].map((l) => l.textContent?.trim() ?? ""));
  await until("the first page", async () => (await words().catch((): string[] => [])).includes("Harbour"), 40_000);
  await sleep(500);
  const files = async (): Promise<{ id: string; name: string }[]> => (await app.api("GET", "/api/artifacts")).body.artifacts;
  const kept = page.locator(".pdf-kept");
  /** The window's file as Artifacts has it: the document with all that has been done to it. */
  const fileOf = async (id: string): Promise<ArrayBuffer | null> => {
    const { working } = (await app.api("GET", `/api/pdfdesk/${id}`)).body as { working: string | null };
    return working ? (await fetch(`${app.base}/api/artifacts/${working}?download`)).arrayBuffer() : null;
  };
  const button = async (label: RegExp, within = "[role=dialog]") => {
    const frame = await pdfEditor(page);
    await frame.locator(`${within} button`, { hasText: label }).last().dispatchEvent("click");
  };

  await test("one click with Add text puts a box there, and what is typed goes in it", async () => {
    await pdfCommand(page, "text");
    await sleep(600);
    const box = (await page.locator('.pw-engine[data-engine="pdf"] iframe').first().boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.down();
    await sleep(40);
    await page.mouse.up();
    await until("the box, ready to write in", async () => (await pdfEditor(page)).evaluate(() => document.activeElement?.tagName === "TEXTAREA"));
    await page.keyboard.type("Hello there", { delay: 30 });
    assert.equal(await (await pdfEditor(page)).evaluate(() => (document.activeElement as HTMLTextAreaElement).value), "Hello there");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
  });

  await test("an export is kept in Artifacts, and the window says so with Download", async () => {
    await pdfCommand(page, "cmd:exporttext");
    await button(/^Export/);
    await kept.waitFor({ timeout: 20_000 });
    assert.match(await kept.innerText(), /papers\.txt/);
    const file = (await files()).find((f) => f.name === "papers.txt");
    assert.ok(file, "in Artifacts");
    const text = await (await fetch(`${app.base}/api/artifacts/${file.id}?download`)).text();
    for (const word of ["Harbour", "Lantern", "Compass"]) assert.ok(text.includes(word), text);
    assert.equal(await kept.locator("a[download]").getAttribute("href"), `/api/artifacts/${file.id}?download`);
    await kept.getByRole("button", { name: "Put this away" }).click();
    assert.equal(await kept.count(), 0);
    await page.keyboard.press("Escape");
  });

  await test("Excel and PowerPoint come out of a PDF too: what the engine needs for them is there", async () => {
    for (const [command, name] of [["cmd:exportexcel", "papers.xlsx"], ["cmd:exportpowerpoint", "papers.pptx"]] as const) {
      await pdfCommand(page, command);
      await button(/^Export/);
      await until(`${name} in Artifacts`, async () => (await files()).some((f) => f.name === name), 25_000);
      const said = async () => (await pdfEditor(page)).evaluate(() => document.querySelector("[role=dialog]")?.textContent ?? "");
      await until(`the dialog to say ${name}`, async () => (await said()).includes(` to ${name}`), 5_000);
      assert.doesNotMatch(await said(), /\/tmp\/|\/output\//, "a file is named, not where it lies on the server");
      await kept.getByRole("button", { name: "Put this away" }).click();
      await page.keyboard.press("Escape");
      await (await pdfEditor(page)).evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => /^(Close|Cancel)$/.test(b.textContent?.trim() ?? ""))?.click());
    }
  });

  await test("a picture for a watermark is picked in Autora's picker, from the device, goes on the pages, and is not kept anywhere", async () => {
    const frame = await pdfCommand(page, "watermark");
    await frame.waitForSelector("[data-testid=watermark-source]");
    await frame.selectOption("[data-testid=watermark-source]", "image");
    await frame.locator("[data-testid=watermark-pick-image]").dispatchEvent("click");
    const dialog = page.getByRole("dialog", { name: "Pick a picture" });
    await dialog.waitFor({ timeout: 5_000 });
    assert.equal(await dialog.locator(".lib-row").count(), 0, "a PDF and a text file are not pictures");
    await dialog.locator("input[type=file]").setInputFiles({ name: "seal.png", mimeType: "image/png", buffer: PIXEL });
    await dialog.waitFor({ state: "detached" });
    await until("its name in the panel", async () => /seal\.png/.test(await frame.locator("[data-testid=watermark-image-name]").innerText()), 10_000);
    const size = async () => (await fileOf(session))?.byteLength ?? 0;
    const before = pdf.byteLength;
    await frame.locator("[data-testid=watermark-apply]").dispatchEvent("click");
    await until("the stamped PDF in the window's file", async () => (await size()) > before, 25_000);
    assert.ok(!(await files()).some((f) => f.name === "seal.png"), "lent to the editor, not kept");
  });

  await test("a picker closed with nothing picked leaves things as they were", async () => {
    const frame = await pdfEditor(page);
    await frame.locator("[data-testid=watermark-pick-image]").dispatchEvent("click");
    const dialog = page.getByRole("dialog", { name: "Pick a picture" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await sleep(300);
    assert.match(await frame.locator("[data-testid=watermark-image-name]").innerText(), /seal\.png/);
    await page.keyboard.press("Escape");
  });

  await test("what is drawn on a page is kept as it is drawn, with no Save: it is there when the page is loaded again, and Undo still takes it back", async () => {
    const id = await app.newSession("Drawn on", "build");
    await fetch(`${app.base}/api/panacea/${id}/import?name=drawn.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf });
    const other = await page.context().newPage();
    await other.addInitScript("window.__name = (f) => f;");
    const marks = async () => {
      const file = await fileOf(id);
      return file ? (await PDFDocument.load(file)).getPage(0).node.Annots()?.size() ?? 0 : 0;
    };
    const ready = async () => {
      await other.goto(`${app.base}/?session=${id}`);
      await until("the page's words", async () => (await pdfEditor(other)).evaluate(() => /Harbour/.test(document.querySelector(".textLayer")?.textContent ?? "")).catch(() => false), 40_000);
      await sleep(500);
    };
    await ready();
    const draw = async (down: number) => {
      const box = (await other.locator('.pw-engine[data-engine="pdf"] iframe').boundingBox())!, x = box.x + box.width * 0.3, y = box.y + box.height * down;
      await other.mouse.move(x, y); await other.mouse.down(); await other.mouse.move(x + 90, y + 50, { steps: 6 }); await other.mouse.up();
    };
    await pdfCommand(other, "shape");
    await draw(0.4);
    await until("the first mark in the file, with no Save", async () => await marks() === 1, 15_000);
    await draw(0.6);
    await until("the second", async () => await marks() === 2, 15_000);
    await pdfCommand(other, "cmd:undo");
    await until("one taken back, in the file too", async () => await marks() === 1, 15_000);
    await ready();
    assert.equal(await marks(), 1, "still in the file");
    await pdfCommand(other, "shape");
    await draw(0.6);
    await until("another on top of the one that was there", async () => await marks() === 2, 15_000);
    await other.close();
  });

  /** Whether the window's own file has these answers in it (null: no such field). */
  const answers = async (id: string) => {
    const form = (await PDFDocument.load(await (await fetch(`${app.base}/api/pdfdesk/${id}/file`)).arrayBuffer())).getForm();
    return { name: form.getTextField("name").getText() ?? "", insured: form.getCheckBox("insured").isChecked() };
  };

  await test("a form is filled in by pressing its boxes, and the answers are in the file with nothing to apply; a download has them", async () => {
    const paper = await PDFDocument.create(), form = paper.getForm(), sheet = paper.addPage([595, 842]);
    sheet.drawText("Mooring permit", { x: 80, y: 740, size: 22, font: await paper.embedFont(StandardFonts.Helvetica) });
    form.createTextField("name").addToPage(sheet, { x: 200, y: 660, width: 240, height: 22 });
    form.createCheckBox("insured").addToPage(sheet, { x: 200, y: 610, width: 16, height: 16 });
    const id = await app.newSession("Permit", "build");
    await fetch(`${app.base}/api/panacea/${id}/import?name=permit.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(await paper.save()) });
    const other = await page.context().newPage();
    await other.addInitScript("window.__name = (f) => f;");
    await other.goto(`${app.base}/?session=${id}`);
    await until("the form", async () => (await pdfEditor(other)).evaluate(() => !!document.querySelector("[data-testid=form-widget-name]") && /Mooring/.test(document.querySelector(".textLayer")?.textContent ?? "")).catch(() => false), 40_000);
    await sleep(500);
    const frame = await pdfEditor(other), box = (await other.locator('.pw-engine[data-engine="pdf"] iframe').boundingBox())!;
    // Where a field is on the screen: the piece can be drawn smaller than its frame thinks it is.
    const press = async (field: string, button: "left" | "right" = "left") => {
      const at = await frame.evaluate((name) => { const r = document.querySelector(`[data-testid=form-widget-${name}]`)!.getBoundingClientRect(); return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; }, field);
      await other.mouse.click(box.x + at.x * box.width, box.y + at.y * box.height, { button });
    };
    assert.deepEqual(await answers(id), { name: "", insured: false });
    await press("name", "right");
    await frame.waitForSelector("#autora-pmenu", { timeout: 5_000 });
    await other.keyboard.press("Escape");
    // The file is read again after the answers are put in it. However long that takes, the boxes show what was answered.
    await other.route("**/api/spectra/invoke*", async (route) => { if ((route.request().postData() ?? "").includes("read_form_fields")) await sleep(2_500); await route.continue().catch(() => {}); });
    await press("name");
    await other.keyboard.type("Ida Lund");
    await press("insured");
    assert.equal(await frame.locator("[data-testid=forms-fill-btn]:visible").count(), 0, "nothing to press for it");
    await until("the answers in the file", async () => { const a = await answers(id); return a.name === "Ida Lund" && a.insured; }, 20_000);
    // Out of one box and on writing in another while the first one's answer is put in the file and the page is drawn anew: every letter is there.
    await press("insured");
    await press("name");
    await other.keyboard.press("End");
    const long = " of the harbour office in Amble by the sea";
    for (const c of long) { await other.keyboard.type(c); await sleep(80); }
    assert.equal(await frame.locator("[data-testid=form-widget-name]").inputValue(), `Ida Lund${long}`, "the box has all of it");
    for (const _ of long) await other.keyboard.press("Backspace");
    // Written and asked for at once: the copy that comes out has it.
    await until("the box again", () => frame.evaluate(() => !!document.querySelector("[data-testid=form-widget-name]")), 10_000);
    const shown = await frame.evaluate(() => [document.querySelector<HTMLInputElement>("[data-testid=form-widget-name]")!.value, document.querySelector<HTMLElement>("[data-testid=form-widget-insured]")!.matches("[aria-checked=true], .checked, :checked")]);
    assert.equal(shown[0], "Ida Lund", "the box holds its answer while the file is read again");
    await press("name");
    await other.keyboard.press("End");
    await other.keyboard.type(" Berg");
    const [out] = await Promise.all([other.waitForEvent("download", { timeout: 20_000 }), pdfCommand(other, "@download")]);
    assert.equal(out.suggestedFilename(), "permit.pdf");
    assert.equal((await PDFDocument.load(fs.readFileSync(await out.path()))).getForm().getTextField("name").getText(), "Ida Lund Berg");
    await other.close();
  });

  await test("a PDF nothing was done to is downloaded as it is", async () => {
    const id = await app.newSession("Untouched", "build");
    await fetch(`${app.base}/api/panacea/${id}/import?name=as-it-is.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf });
    const res = await fetch(`${app.base}/api/pdfdesk/${id}/file`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-disposition") ?? "", /as-it-is\.pdf/);
    assert.equal((await PDFDocument.load(await res.arrayBuffer())).getPageCount(), 3);
  });

  await test("Sign starts by making a signature, has it in hand once saved, puts it where the page is pressed, and knows it again after a reload", async () => {
    const id = await app.newSession("Signed", "build");
    await fetch(`${app.base}/api/panacea/${id}/import?name=to-sign.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf });
    const other = await page.context().newPage();
    await other.addInitScript("window.__name = (f) => f;");
    const ready = () => until("the page's words", async () => (await pdfEditor(other)).evaluate(() => /Harbour/.test(document.querySelector(".textLayer")?.textContent ?? "")).catch(() => false), 40_000);
    await other.goto(`${app.base}/?session=${id}`);
    await ready();
    await sleep(500);
    const frame = await pdfCommand(other, "sign");
    await frame.locator("[data-testid=signature-door-type]").dispatchEvent("click");
    await frame.locator("[data-testid=signature-typed-text]").fill("Ida Lund");
    await frame.locator("[data-testid=signature-save]:enabled").dispatchEvent("click"); // Not before its handwriting is loaded.
    await frame.waitForSelector("[role=dialog]", { state: "detached", timeout: 20_000 });
    assert.equal(await frame.locator(".signature-preset[aria-pressed=true]").count(), 1, "the one just saved is in hand");
    const box = (await other.locator('.pw-engine[data-engine="pdf"] iframe').boundingBox())!;
    await other.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await until("it on the page, in the file", async () => ((await PDFDocument.load(await (await fetch(`${app.base}/api/pdfdesk/${id}/file`)).arrayBuffer())).getPage(0).node.Annots()?.size() ?? 0) === 1, 15_000);
    await other.reload();
    await ready();
    await sleep(500);
    const again = await pdfCommand(other, "sign");
    await again.waitForSelector(".signature-preset[aria-pressed=true]", { timeout: 5_000 });
    assert.equal(await again.locator("[role=dialog]").count(), 0, "nothing to make again");
    assert.ok(!JSON.stringify((await app.api("GET", "/api/frame-store")).body).includes("Ida Lund"), "and it is in this browser alone");
    await other.close();
  });

  if (fs.existsSync("dist/office/web/docs/index.html")) await test("a Word file picked for a merge comes in as its pages, laid out as Documents lays it out; one that cannot be read says so and leaves the list as it was", async () => {
    const frame = await pdfCommand(page, "cmd:merge");
    await frame.waitForSelector("[data-testid=combine-pick]");
    const pick = async (name: string, data: Uint8Array) => {
      await frame.locator("[data-testid=combine-pick]").dispatchEvent("click");
      const dialog = page.getByRole("dialog", { name: "Pick files to put together" });
      await dialog.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(data) });
      await dialog.waitFor({ state: "detached" });
    };
    const rows = () => frame.locator("[data-testid=combine-row]").allInnerTexts();
    const part = (xml: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`), W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    await pick("letter.docx", zipSync({
      "[Content_Types].xml": part('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": part('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/document.xml": part(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Dear harbour master</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/><w:t>Yours</w:t></w:r></w:p></w:body></w:document>`),
    }));
    assert.match(await page.locator(".pdf-notice").innerText({ timeout: 2_000 }), /Making pages of letter\.docx/);
    await until("the letter in the list, as a PDF", async () => /letter\.pdf/.test((await rows()).join()), 40_000);
    assert.equal(await page.locator(".pdf-notice").count(), 0, "said while it goes on, and no longer");
    await until("its two pages counted", async () => /2 pages/.test(await frame.locator("[role=dialog]").innerText()), 10_000);
    await pick("broken.docx", strToU8("not a document"));
    await until("why not", async () => /broken\.docx/.test(await page.locator(".pdf-problem").innerText().catch(() => "")), 40_000);
    assert.equal((await rows()).length, 1);
    await button(/^Close$/);
  });

  await test("files combined into a new PDF are kept, with Open to put it in this one's place; the window stays one document's", async () => {
    const other = await PDFDocument.create();
    other.addPage([595, 842]).drawText("Anchor", { x: 80, y: 700, size: 24, font: await other.embedFont(StandardFonts.Helvetica) });
    await fetch(`${app.base}/api/artifacts`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": "anchor.pdf", "X-File-Type": "application/pdf" }, body: new Uint8Array(await other.save()) });
    const frame = await pdfCommand(page, "cmd:merge");
    await frame.waitForSelector("[data-testid=combine-pick]");
    await frame.locator("[data-testid=combine-pick]").dispatchEvent("click");
    const dialog = page.getByRole("dialog", { name: "Pick files to put together" });
    for (const name of ["papers.pdf", "anchor.pdf", "drawn.pdf"]) await dialog.locator(".lib-row", { hasText: name }).first().click();
    await dialog.getByRole("button", { name: /^Use/ }).click();
    const rows = async () => (await frame.locator("[data-testid=combine-row]").allInnerTexts()).map((t) => `${/\w+\.pdf/.exec(t)?.[0]} ${/\d+ pages?/.exec(t)?.[0]}`).join(", ");
    await until("the three, in the order they were picked, each with its pages counted", async () => (await rows()) === "papers.pdf 3 pages, anchor.pdf 1 page, drawn.pdf 3 pages", 10_000)
      .catch(async () => assert.equal(await rows(), "papers.pdf 3 pages, anchor.pdf 1 page, drawn.pdf 3 pages"));
    await frame.locator("[data-testid=combine-target-new]").dispatchEvent("click");
    await until("Combine to be on", async () => frame.locator("[data-testid=combine-run]").isEnabled(), 10_000);
    await frame.locator("[data-testid=combine-run]").dispatchEvent("click");
    await kept.waitFor({ timeout: 30_000 });
    const name = path.basename((await kept.locator("b").innerText()).trim());
    const file = (await files()).find((f) => f.name === name);
    assert.ok(file, `${name} is in Artifacts`);
    assert.equal((await PDFDocument.load(await (await fetch(`${app.base}/api/artifacts/${file.id}?download`)).arrayBuffer())).getPageCount(), 7);
    assert.equal(await (await pdfEditor(page)).locator("[data-testid=combine-error]").count(), 0);
    await kept.getByRole("button", { name: "Open", exact: true }).click();
    await until("the combined PDF in the window", async () => {
      const yes = page.getByRole("button", { name: "Replace work" });
      if (await yes.count()) await yes.click().catch(() => undefined);
      return (await app.api("GET", `/api/pdfdesk/${session}`)).body.name === name;
    }, 15_000);
  });
} finally {
  await browser.close();
  await app.stop();
}
console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
