/**
 * Autora at a plain http address, as a home server is reached (http://umbrel.local): a browser gives such a page no clipboard,
 * no `crypto.randomUUID` and no `crypto.subtle`, and what leans on them failed without a word. In a real browser, with the
 * real PDF editor and its engine (that part is left out where they are not built).
 *
 *   npx tsx tests/ui-plain-http.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { until } from "./office-piece";
import { openPdfGroup, openPdfMenu, pdfEditor, pressIn } from "./ui-pdf-menu";
import { emptySpot } from "./ui-workspace-ready";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html")) { console.log("  skip  no browser or no build here"); process.exit(0); }
const HOST = "umbrel.local";
let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

const app = await startApp();
const plain = app.base.replace(/127\.0\.0\.1|localhost/, HOST);
// No proxy: the address is this machine's own, whatever the machine sends out through.
const browser = await chromium.launch({ executablePath: CHROME, args: [...GPU_ARGS, `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, "--no-proxy-server"] });
const open = async (session: string): Promise<Page> => {
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 880 } })).newPage();
  page.setDefaultTimeout(8_000);
  await page.goto(`${plain}/?session=${session}`);
  await page.locator('textarea[aria-label="Ask Autora"]').waitFor();
  assert.equal(await page.evaluate(() => window.isSecureContext || !!navigator.clipboard), false, "a page the browser does not call secure");
  return page;
};
/** What a paste gives now: into the message box, which is emptied again. */
const pasted = async (page: Page): Promise<string> => {
  const box = page.locator('textarea[aria-label="Ask Autora"]');
  await box.click();
  await page.keyboard.press("Control+V");
  await sleep(150);
  const got = await box.inputValue();
  await box.fill("");
  return got;
};

const said = async () => {
  const s = await app.newSession("Copying");
  app.script = [{ text: "Run this:\n\n```sh\nnpm run harbour -- --lights\n```\n" }];
  await app.turn(s, "How do I start it?");
  const page = await open(s);
  await test("Copy on a block of code copies it, and says so", async () => {
    const copy = page.locator(".md-code .md-copy").first();
    await copy.click();
    await until("the button to say it was copied", async () => /copied/i.test(await copy.innerText()), 2_000);
    assert.equal((await pasted(page)).trim(), "npm run harbour -- --lights");
  });
  await page.context().close();
};

const canvas = async () => {
  const s = await app.newSession("Pieces");
  await app.api("POST", `/api/panacea/${s}/open`, {});
  const put = await app.api("PUT", `/api/panacea/${s}/doc`, { doc: { version: 1, name: "Canvas", panels: [], values: {}, focus: null, gone: [], surfaces: [
    { id: "towns", kind: "data", title: "Towns", name: "Towns.csv", x: 0, y: 0, w: 320, h: 128, params: {},
      table: { columns: [{ name: "Town", type: "text" }, { name: "Boats", type: "number" }], rows: [["Amble", 12], ["Craster", 4]] } }] } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const page = await open(s);
  const pieces = page.locator(".pa-surface.is-data");
  await test("a piece copied is put down by the canvas menu's Paste, and by Ctrl+V", async () => {
    await pieces.first().waitFor();
    await sleep(800);
    await pieces.first().click();
    await page.locator(".pa-board").focus();
    await page.keyboard.press("Control+C");
    const at = await emptySpot(page);
    await page.mouse.click(at.x, at.y, { button: "right" });
    await page.locator(".pa-board-menu").getByRole("menuitem", { name: /^Paste/ }).click();
    await until("a second table", async () => (await pieces.count()) === 2, 3_000);
    await page.keyboard.press("Control+V");
    await until("a third table", async () => (await pieces.count()) === 3, 3_000);
  });
  await page.context().close();
};

const pdf = async () => {
  if (!fs.existsSync("dist/spectra-editor/index.html") || !fs.existsSync("dist/spectra-engine")) { console.log("  skip  the PDF editor is not built here"); return; }
  const s = await app.newSession("A guide");
  await app.api("POST", `/api/panacea/${s}/open`, {});
  const made = await PDFDocument.create();
  const font = await made.embedFont(StandardFonts.Helvetica);
  for (const words of ["Harbour guide", "Tides"]) made.addPage([420, 595]).drawText(words, { x: 40, y: 540, size: 20, font });
  const up = await fetch(`${app.base}/api/panacea/${s}/import?name=guide.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: Buffer.from(await made.save()) });
  assert.equal(up.status, 200);
  const page = await open(s);
  const now = () => pdfEditor(page);
  await until("the pages drawn", async () => (await (await now()).locator(".textLayer").count()) === 2, 40_000);
  await sleep(1_000);
  const run = async (group: string, entry: string): Promise<Frame> => {
    const frame = await openPdfGroup(await openPdfMenu(page), group);
    await pressIn(frame, `#autora-pmenu .pm-panel[data-depth='2'] [data-entry='${entry}']`);
    return frame;
  };
  const trouble = async () => (await page.locator(".pdf-problem").allInnerTexts()).join(" ");
  await test("a PDF: a blank page goes in and Undo takes it out", async () => {
    await run("Insert", "cmd:blank");
    await until("a third page", async () => (await (await now()).locator("[data-page-id], .page-cell").count()) >= 3, 8_000);
    await run("File", "cmd:undo");
    await until("two pages again", async () => (await (await now()).locator("[data-page-id], .page-cell").count()) === 2, 8_000);
    assert.equal(await trouble(), "");
  });
  await test("a PDF: the words picked on the page are copied", async () => {
    await (await now()).evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents([...document.querySelectorAll(".textLayer span")].find((x) => x.textContent!.includes("Harbour"))!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    await sleep(300);
    await run("Edit", "cmd:copy");
    await sleep(300);
    assert.equal(await trouble(), "");
    assert.equal((await pasted(page)).trim(), "Harbour guide");
  });
  await page.context().close();
};

// One after the other: they copy and paste, and this machine has one clipboard.
try { await said(); await canvas(); await pdf(); } finally { await browser.close(); await app.stop(); }
console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
