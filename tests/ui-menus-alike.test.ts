/**
 * One right-click menu (docs/PANACEA-SPEC.md, S-M2, S-M7), in a real browser: a photo's, drawn by the page (BoardMenu), a document's and a
 * PDF's, each drawn in its own frame (src/frames/menu.ts), are the same thing to look at: the same first panel, icons, rows, type and colours.
 *
 *   npx tsx tests/ui-menus-alike.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";
import { openOffice, until } from "./office-piece";
import { pngFixture } from "./png-fixture";
import { openPdfMenu, pdfEditor, pressIn } from "./ui-pdf-menu";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html") || !fs.existsSync("dist/spectra-editor/index.html") || !fs.existsSync("dist/office")) { console.log("  skip  no browser, or the app or an editor is not built"); process.exit(0); }

/** What a menu looks like: sizes to the pixel, colours as the browser has them. */
const seen = (where: Page | Frame, q: { panel: string; field: string; icons: string; row: string; rows: string }) => where.evaluate((sel) => {
  const one = (s: string) => document.querySelector<HTMLElement>(s)!, px = (n: number) => Math.round(n), box = (el: Element) => el.getBoundingClientRect();
  const panel = one(sel.panel), row = one(sel.row), look = getComputedStyle(panel), text = getComputedStyle(row), icons = [...document.querySelectorAll(sel.icons)];
  return {
    width: px(box(panel).width), padding: look.padding, ground: look.backgroundColor, line: look.borderTopColor, corner: look.borderTopLeftRadius,
    field: px(box(one(sel.field)).height), icon: px(box(icons[0]!).height), glyph: px(box(icons[0]!.querySelector("svg")!).width), perRow: icons.filter((b) => px(box(b).top) === px(box(icons[0]!).top)).length,
    row: px(box(row).height), type: text.fontSize, weight: text.fontWeight, colour: text.color, rowGlyph: px(box(row.querySelector("svg")!).width), rows: [...document.querySelectorAll<HTMLElement>(sel.rows)].map((b) => b.innerText.trim()),
  };
}, q);
const FRAMED = { panel: "#autora-pmenu .pm-panel[data-depth='0']", field: "#autora-pmenu .pm-launch-in", icons: "#autora-pmenu .pm-icons [data-entry]", row: "#autora-pmenu .pm-group[data-group='All commands']", rows: "#autora-pmenu .pm-panel[data-depth='0'] .pm-group" };
const PAGES = { panel: ".pa-board-menu-list", field: ".pa-board-menu-ask .pa-input", icons: ".pa-board-menu-icons > button", row: ".pa-board-menu-main > button", rows: ".pa-board-menu-main > button" };

const app = await startApp();
const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
let passed = 0;
try {
  const look = { viewport: { width: 1440, height: 900 } };
  const made = await PDFDocument.create();
  made.addPage([595, 842]).drawText("Harbour", { x: 80, y: 700, size: 24, font: await made.embedFont(StandardFonts.Helvetica) });

  const office = await openOffice(app, browser, "docx", { markdown: "The quick brown fox jumps over the lazy dog." }, { look });
  const session = await app.newSession("Alike", "build");
  await fetch(`${app.base}/api/panacea/${session}/import?name=papers.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(await made.save()) });
  const context = await browser.newContext(look);
  await context.addInitScript("window.__name = (f) => f;");
  const page = await context.newPage(), pictures = await context.newPage();
  // A picture on a canvas of its own, dropped there as a person does.
  await pictures.goto(`${app.base}/?session=${await app.newSession("Picture", "build")}`);
  await pictures.waitForSelector(".pa-board");
  await pictures.evaluate((b64) => {
    const dt = new DataTransfer(), board = document.querySelector(".pa-board")!, r = board.getBoundingClientRect();
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "lake.png", { type: "image/png" }));
    board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width * 0.6, clientY: r.top + 260 }));
  }, pngFixture(320, 200).toString("base64"));
  await pictures.waitForSelector(".pa-surface.is-image canvas");
  for (const theme of ["Light", "Dark"]) {
    await office.page.click(`.mode-switch button[aria-label="${theme}"]`);
    await sleep(400);
    await office.menu((await office.spot(".ProseMirror p", "The quick"))!);
    const doc = await seen(office.frame, FRAMED);
    await office.closeMenu();

    await page.goto(`${app.base}/?session=${session}`);
    await page.click(`.mode-switch button[aria-label="${theme}"]`);
    await until("the PDF's page", async () => (await pdfEditor(page)).evaluate(() => /Harbour/.test(document.querySelector(".textLayer")?.textContent ?? "")).catch(() => false), 40_000);
    await sleep(600);
    const frame = await openPdfMenu(page);
    const pdf = await seen(frame, FRAMED);
    await pressIn(frame, FRAMED.row);
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    assert.deepEqual(pdf, doc, `${theme}: a PDF's menu beside a document's`);

    await pictures.click(`.mode-switch button[aria-label="${theme}"]`);
    await sleep(400);
    await pictures.locator(".pa-surface.is-image .pa-surface-body").click({ button: "right" });
    await pictures.waitForSelector(PAGES.panel);
    await sleep(300);
    const photo = await seen(pictures, PAGES);
    await pictures.keyboard.press("Escape");
    assert.deepEqual(photo, doc, `${theme}: a photo's menu beside a document's`);
    passed += 1; console.log(`  ok  ${theme}: a photo's, a document's and a PDF's menu are one menu (${doc.width} wide, rows of ${doc.row}, ${doc.perRow} icons to a row)`);
  }
} finally {
  await browser.close();
  await app.stop();
}
console.log(`\n${passed} passed`);
process.exit(0);
