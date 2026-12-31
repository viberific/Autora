/**
 * Every app's menu on a phone (docs/PANACEA-SPEC.md, S-F2a, S-F2b), in a real browser: a document's, a workbook's, a deck's and a PDF's,
 * drawn in their own frames (src/frames/menu.ts), and a picture's and the canvas's, drawn by the page (BoardMenu). Each stands over the
 * chat with the work above it, has every group in sight, leaves no hole in its card, and moves up with the message box. 3D's own is
 * ui-phone-3d-menu.test.ts.
 *
 *   npx tsx tests/ui-phone-menus.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { Frame, Locator, Page } from "playwright-core";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { sleep } from "./e2e-harness";
import { OfficePiece, officeTests, openOffice, PHONE, until, type Spot } from "./office-piece";
import { pngFixture } from "./png-fixture";
import { pdfEditor } from "./ui-pdf-menu";

const TALL = PHONE.viewport!, KEYBOARD = 336, ENTRY = ".conversation-flow__entry";
const box = async (at: Locator) => { const b = await at.first().boundingBox(); assert.ok(b, "it is on the screen"); return { ...b, bottom: b.y + b.height, right: b.x + b.width }; };
/** The part of a card's height that its rows reach, of what is in sight. */
const filled = (where: Page | Frame, card: string, rows: string) => where.evaluate(([c, r]) => {
  const at = [...document.querySelectorAll<HTMLElement>(c!)].pop()!, card = at.getBoundingClientRect();
  const foot = Math.max(...[...at.querySelectorAll(r!)].map((b) => b.getBoundingClientRect().bottom));
  return (Math.min(foot, card.bottom) - card.top) / card.height;
}, [card, rows]);

const SHOTS = process.env.MENU_SHOTS;
let nth = 0;
const shot = async (page: Page, name: string) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${++nth}-${name.replace(/\W+/g, "-")}.png` }); } };

/** One editor's menu in its frame, opened by a finger held at `at`. */
async function framed(o: OfficePiece, at: Spot, group: string): Promise<void> {
  const panel = o.frame.locator("#autora-pmenu .pm-panel").last(), entry = o.page.locator(ENTRY), work = o.frame.locator("#root");
  await o.menu(at);
  await sleep(1200);
  const card = await box(panel), said = await box(entry);
  await shot(o.page, group);
  assert.ok(card.y > TALL.height * 0.35, `it stands low, where the chat was (${card.y})`);
  const chat = await box(o.page.locator(".conversation-flow.is-sheet"));
  assert.ok(card.bottom <= chat.y + 1 && chat.y - card.bottom < 40, `just over the conversation (${card.bottom}, ${chat.y})`);
  assert.ok(chat.y < said.y, "which is still there");
  assert.ok(card.width > 340, `as wide as the chat (${card.width})`);
  assert.ok((await box(work)).bottom <= card.y + 1, "the work ends where the menu starts");
  assert.equal(await o.frame.locator('#autora-pmenu [data-group="All commands"]').count(), 0, "no All commands to open first");
  assert.ok(card.height < 62, `one row (${card.height})`);
  const icons = (await o.shown()).icons;
  assert.ok(icons.length > 1 && icons.length <= 7, `seven tools at most (${icons.join(", ")})`);
  await o.group(group);
  await sleep(200);
  const inside = await box(o.frame.locator("#autora-pmenu .pm-panel").last());
  assert.ok(inside.y > TALL.height * 0.35 && Math.abs(inside.x - card.x) < 2 && Math.abs(inside.width - card.width) < 2, "a group is the same card");
  assert.ok(await filled(o.frame, "#autora-pmenu .pm-panel", ".pm-row") > 0.85, "and it is no taller than what is in it");
  await o.click("Back", '#autora-pmenu .pm-panel:last-child .pm-head [aria-label="Back"]');
  // Writing to Autora: the box goes up with the keyboard, and the menu with it.
  await entry.locator("textarea").tap();
  await o.page.setViewportSize({ width: TALL.width, height: TALL.height - KEYBOARD });
  await sleep(1400);
  assert.ok(await o.menuUp(), "a tap in the message box leaves it open");
  const up = await box(panel), saidUp = await box(entry);
  assert.ok(up.y < card.y - 100 && up.bottom <= saidUp.y + 1 && up.width > 340, `it moved up with the box (${card.y} to ${up.y}, box ${saidUp.y})`);
  await o.page.setViewportSize(TALL);
  await sleep(900);
  // Pinning is a press on the entry while the head's pin is on.
  await o.group(group);
  await o.click("the pin", '#autora-pmenu .pm-panel:last-child .pm-head [aria-label="Choose quick icons"]');
  const first = (await o.shown()).entries[0]!;
  await o.click("an entry", `#autora-pmenu .pm-panel:last-child [data-entry="${first}"]`);
  assert.ok(await o.menuUp(), "pinning runs nothing");
  assert.equal(await o.frame.locator(`#autora-pmenu .pm-panel:last-child .pm-row:has([data-entry="${first}"]) .pm-pin`).first().getAttribute("aria-pressed"), "true");
  await o.click("Close", "#autora-pmenu .pm-panel:last-child .pm-x");
  await until("the menu to go", async () => !(await o.menuUp()));
}

await officeTests(async ({ app, browser, test }) => {
  await test("a document's menu", async () => {
    const o = await openOffice(app, browser, "docx", { markdown: Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}, a line of words.`).join("\n\n") }, { look: PHONE });
    const chat = o.page.locator(".conversation-flow");
    await o.page.getByRole("slider", { name: "Conversation size" }).press("ArrowUp");
    await until("the chat to open", async () => !/is-collapsed/.test((await chat.getAttribute("class"))!));
    await sleep(900);
    await framed(o, await o.line(1), "Find & replace");
    assert.doesNotMatch((await chat.getAttribute("class"))!, /is-collapsed/, "the chat only moved down for it");
    await o.page.context().close();
  });
  await test("a workbook's menu, with the picked cell in sight over it", async () => {
    const o = await openOffice(app, browser, "xlsx", { rows: [["Name", "Qty"], ["Oats", 3]] }, { look: PHONE });
    await framed(o, await o.cell("B9"), "Edit");
    await o.page.context().close();
  });
  await test("a deck's menu", async () => {
    const o = await openOffice(app, browser, "pptx", { spec: { pages: [{ title: "Hello", type: "cover", background: "#0E1A2B", elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 200, fill: "#c96442" }] }] } }, { look: PHONE });
    await framed(o, await o.slide(300, 180), "Edit");
    await o.page.context().close();
  });

  const piece = async (title: string, name: string, type: string, bytes: Uint8Array<ArrayBuffer> | null) => {
    const session = await app.newSession(title, "build");
    if (bytes && type === "application/pdf") await fetch(`${app.base}/api/panacea/${session}/import?name=${name}`, { method: "POST", headers: { "Content-Type": type }, body: bytes });
    const page = await (await browser.newContext(PHONE)).newPage();
    await page.addInitScript("window.__name = (f) => f;");
    await page.goto(`${app.base}/?session=${session}`);
    await page.waitForSelector(".pa-board");
    return { session, page };
  };
  if (fs.existsSync("dist/spectra-editor/index.html")) await test("a PDF's menu", async () => {
    const made = await PDFDocument.create();
    made.addPage([595, 842]).drawText("Harbour", { x: 80, y: 600, size: 24, font: await made.embedFont(StandardFonts.Helvetica) });
    const { session, page } = await piece("Papers", "papers.pdf", "application/pdf", new Uint8Array(await made.save()));
    const frame = await pdfEditor(page);
    const o = new OfficePiece(session, page, frame, true, 'iframe[src*="spectra"]');
    await until("the page", async () => !!(await o.spot(".textLayer span")), 40_000);
    await sleep(1500);
    await framed(o, (await o.spot(".textLayer span"))!, "Sign");
    await page.context().close();
  });

  /** A menu the page draws, held open at a place on the board. */
  const held = async (page: Page, x: number, y: number) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await sleep(900);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const menu = page.locator(".pa-board-menu");
    await menu.waitFor({ timeout: 5_000 });
    await sleep(700);
    const card = await box(menu), said = await box(page.locator(ENTRY));
    assert.ok(card.y > TALL.height * 0.35 && card.bottom <= said.y + 1 && card.width > 340, `over the chat, at the message box (${card.y} to ${card.bottom}, ${said.y})`);
    return { menu, card };
  };
  await test("a picture's menu: its sliders follow one another, with a tab for each group", async () => {
    const { page } = await piece("Picture", "", "", null);
    await page.evaluate((b64) => {
      const dt = new DataTransfer(), board = document.querySelector(".pa-board")!, r = board.getBoundingClientRect();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "lake.png", { type: "image/png" }));
      board.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + 200 }));
    }, pngFixture(320, 200).toString("base64"));
    await page.waitForSelector(".pa-surface.is-image canvas");
    await sleep(1500);
    const at = await box(page.locator(".pa-surface.is-image"));
    const { menu, card } = await held(page, at.x + at.width / 2, at.y + at.height / 2);
    assert.ok((await box(page.locator(".pa-surface.is-image"))).bottom <= card.y + 1, "the picture ends above it");
    assert.ok(await menu.locator(".pa-board-menu-icons > button > svg").first().isVisible(), "the icons are pictures");
    await shot(page, "picture");
    assert.ok(card.height < 62, `one row (${card.height})`);
    await menu.locator(".pa-board-menu-icons").getByRole("menuitem", { name: "Light" }).tap();
    const tabs = menu.locator(".pa-board-menu-sections > button");
    assert.deepEqual((await tabs.allInnerTexts()).slice(0, 3), ["Light", "Colour", "Looks"]);
    assert.ok(await filled(page, ".pa-board-menu", ".pa-slider") > 0.75, "a short group leaves no hole");
    await tabs.filter({ hasText: "Looks" }).tap();
    await sleep(200);
    const looks = await box(menu.locator('[data-menu-section="Looks"]')), grown = await box(menu);
    assert.ok(looks.y >= grown.y && looks.y < grown.y + 90, `a tab goes to its group (${looks.y}, card ${grown.y})`);
    await page.context().close();
  });
  await test("the canvas's menu shows what New holds at once", async () => {
    const { page } = await piece("Canvas", "", "", null);
    await sleep(800);
    const { menu } = await held(page, 195, 240);
    await shot(page, "canvas");
    assert.ok(await menu.locator(".pa-board-menu-icons").getByRole("menuitem", { name: "New" }).isVisible());
    await menu.getByRole("button", { name: "More" }).tap();
    await sleep(300);
    await shot(page, "canvas-more");
    for (const name of ["Paste", "Document", "Spreadsheet", "3D model"]) assert.ok(await menu.getByRole("menuitem", { name }).first().isVisible(), name);
    assert.ok(await filled(page, ".pa-board-menu", "button") > 0.9);
    await menu.getByRole("menuitem", { name: "Spreadsheet" }).tap();
    await until("the spreadsheet", async () => (await page.locator(".office-window").count()) > 0, 20_000);
    await page.context().close();
  });
}, { gpu: true });
