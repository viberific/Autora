/**
 * A PDF opens as its pages, in a real browser with the real editor and its engine (skipped where they are not built): the editor's own start
 * page (Home: a grid of tool names, "Drop PDF files anywhere", "No recent files yet") is never on the screen, neither while the file is on
 * its way nor when it cannot be opened. Then the window says that it did not open, why in plain words, and offers another try
 * (docs/PANACEA-SPEC.md, S-P4: nothing standing on the canvas).
 *
 *   npx tsx tests/ui-pdf-open.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { until } from "./office-piece";
import { pdfEditor } from "./ui-pdf-menu";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html") || !fs.existsSync("dist/spectra-editor/index.html")) { console.log("  skip  no browser, or the app or the PDF editor is not built"); process.exit(0); }
let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function letter(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText("Dear all", { x: 60, y: 760, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return doc.save();
}

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
async function open(name: string, bytes: Uint8Array): Promise<Page> {
  const session = await app.newSession(name, "build");
  const res = await fetch(`${app.base}/api/panacea/${session}/import?name=${name}.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(bytes) });
  assert.ok(res.ok, await res.text());
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript("window.__name = (f) => f;");
  // Whether Home was ever to be seen, looked at each time the frame is drawn.
  await page.addInitScript(() => {
    if (!location.pathname.startsWith("/spectra-editor/")) return;
    const seen = window as unknown as { __home?: boolean };
    const look = () => { if (document.querySelector(".home-shell")?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) seen.__home = true; requestAnimationFrame(look); };
    look();
  });
  await page.goto(`${app.base}/?session=${session}`);
  await page.waitForSelector('.pw-engine[data-engine="pdf"] iframe', { timeout: 40_000 });
  return page;
}
const sawHome = async (page: Page) => (await pdfEditor(page)).evaluate(() => (window as unknown as { __home?: boolean }).__home === true);

try {
  await test("a PDF opens as its pages, with nothing of the editor's own before them", async () => {
    const page = await open("letter", await letter());
    await until("its words", async () => (await pdfEditor(page)).evaluate(() => /Dear all/.test(document.querySelector(".textLayer")?.textContent ?? "")), 40_000);
    assert.equal(await sawHome(page), false);
    assert.equal(await page.locator(".pdf-problem, .pdf-missing").count(), 0);
    await page.close();
  });

  // The first has nothing a PDF needs, and the engine refuses it; of the second the engine takes the file, and no page can be drawn.
  for (const [what, part] of [["not a PDF inside", 0.02], ["half of it missing", 0.5]] as const) await test(`one that cannot be opened (${what}): the window says so and why, with another try, and no dialog or start page is left behind`, async () => {
    const whole = await letter();
    const page = await open("torn", whole.slice(0, Math.max(9, Math.floor(whole.length * part))));
    const said = page.locator(".pdf-missing");
    await said.waitFor({ timeout: 40_000 });
    assert.equal((await said.innerText()).replace(/\s+/g, " ").trim(), "torn did not open. The file is damaged, or is not a PDF. Try again");
    const left = await (await pdfEditor(page)).evaluate(() => ({ dialogs: document.querySelectorAll("[role=dialog], [role=alertdialog]").length, words: /No documents open|Drop PDF/.test(document.querySelector(".canvas-view")?.textContent ?? "") }));
    assert.deepEqual(left, { dialogs: 0, words: false });
    await said.getByRole("button", { name: "Try again" }).click();
    await until("the try", async () => (await said.count()) === 0, 5_000);
    await until("its answer", async () => (await said.count()) === 1, 30_000);
    await sleep(300);
    assert.equal(await sawHome(page), false);
    await page.close();
  });
} finally {
  await browser.close();
  await app.stop();
}
console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
