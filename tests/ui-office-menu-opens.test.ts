/**
 * What a command chosen from the right-click menu opens stays open until the person is done with it (office/shim/rail.js;
 * docs/PANACEA-SPEC.md S-M3, S-M7, S-P7), in the three real editors and with a real mouse. A command on another tab of the
 * unseen ribbon used to close what it had just opened: a dialog (Link) went in a fifth of a second, a drop-down (Table,
 * Layout, Margins) in less than half. So here each one is chosen, left alone for longer than that, and then used: a link and a
 * table go into the document, a table onto the slide, and a sheet's margins are changed.
 *
 * And the menu is the whole menu every time: a command on another tab, or a table just picked (the editor opens a tab for it by
 * itself), leaves the ribbon away from Home, where Bold, AutoSum and the alignments are read from.
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu-opens.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright-core";
import { sleep, startApp, type App } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
const failed: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}
async function until(what: string, fn: () => Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(100); }
  throw new Error(`timed out waiting for ${what}`);
}
/** Longer than anything the menu used to wait before it put things back. */
const LEFT_ALONE = 1_300;

/** A piece in its editor, worked with the mouse. The frame is drawn at the canvas's scale, so a spot in it is scaled to the page. */
class Piece {
  constructor(readonly page: Page, readonly frame: Frame) {}
  async press(x: number, y: number, button: "left" | "right" = "left") {
    const f = (await this.page.locator(".office-window iframe").first().boundingBox())!;
    const k = f.width / (await this.frame.evaluate(() => window.innerWidth));
    await this.page.mouse.move(f.x + x * k, f.y + y * k, { steps: 4 });
    await sleep(60);
    await this.page.mouse.down({ button }); await sleep(30); await this.page.mouse.up({ button });
  }
  /** The middle of the first thing in the frame that answers `find` (a selector, and words it starts with) and can be seen. */
  async spot(sel: string, words = ""): Promise<{ x: number; y: number } | null> {
    return this.frame.evaluate(([q, w]) => {
      for (const el of document.querySelectorAll(q!)) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        if (w && !(el.textContent || "").trim().toLowerCase().startsWith(w.toLowerCase())) continue;
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        // Seen and within reach: in the window, and nothing else in front of it.
        if (top && (el.contains(top) || top.contains(el))) return { x, y };
      }
      return null;
    }, [sel, words]);
  }
  async click(what: string, sel: string, words = "") {
    let at: { x: number; y: number } | null = null;
    await until(`${what} to be there to press`, async () => !!(at = await this.spot(sel, words)), 5_000);
    await this.press(at!.x, at!.y);
  }
  /** Right-click at a spot of the work, then the way through the groups to one entry. */
  async choose(at: { x: number; y: number }, group: string, entry: string) {
    await this.press(at.x, at.y, "right");
    for (const g of ["All commands", group]) await this.click(`the group ${g}`, `#autora-pmenu .pm-group[data-group="${g}"]`);
    await this.click(`the entry ${entry}`, `#autora-pmenu [data-entry="${entry}"]`);
  }
  /** What a right-click there offers: the quick icons, and what is in the groups named. The menu is closed again. */
  async offered(at: { x: number; y: number }, groups: string[]): Promise<{ icons: string[]; has: Record<string, string[]> }> {
    await this.press(at.x, at.y, "right");
    await this.click("All commands", '#autora-pmenu .pm-group[data-group="All commands"]');
    const icons = await this.frame.evaluate(() => [...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-icons [data-entry]")].map((b) => b.dataset.entry!));
    const has: Record<string, string[]> = {};
    for (const g of groups) {
      await this.click(`the group ${g}`, `#autora-pmenu .pm-panel[data-depth="1"] .pm-group[data-group="${g}"]`);
      await sleep(150);
      has[g] = await this.frame.evaluate(() => [...document.querySelectorAll<HTMLElement>('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]')].map((b) => b.dataset.entry!));
    }
    for (let i = 0; i < 4 && (await this.frame.evaluate(() => !!document.querySelector("#autora-pmenu"))); i++) { await this.page.keyboard.press("Escape"); await sleep(80); }
    return { icons, has };
  }
}

async function open(app: App, browser: Browser, type: "docx" | "pptx" | "xlsx", args: Record<string, unknown>): Promise<Piece> {
  const s = await app.newSession(type, "build");
  let n = 0;
  app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
    : req.tools.length === 0 ? { text: "SKIP" }
    : n++ === 0 ? { tools: [{ name: "office_create", args: { type, name: "things", ...args } }] } : { text: "Done." };
  await app.turn(s, "go", 120_000);
  app.decide = null;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`${app.base}/?session=${s}`);
  let frame: Frame | undefined;
  await until("the editor's frame", async () => !!(frame = page.frames().find((f) => f.url().includes("/office-app/"))), 30_000);
  await frame!.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
  await sleep(600);
  return new Piece(page, frame!);
}

async function documents(doc: Piece) {
  const line = (i: number) => doc.frame.evaluate((n) => { const r = document.querySelectorAll(".ProseMirror p")[n]!.getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; }, i);

  await test("Documents: Link's dialog stays, takes an address, and puts the link in", async () => {
    await doc.choose(await line(0), "Insert", "link");
    const field = ".modal input";
    await until("the Link dialog", async () => !!(await doc.spot(field)), 5_000);
    await sleep(LEFT_ALONE);
    assert.ok(await doc.spot(field), "it is still there after a while");
    await doc.click("its first field", field);
    await sleep(LEFT_ALONE);
    assert.ok(await doc.spot(field), "and after a press in it");
    await doc.page.keyboard.type("the boats");
    await doc.click("its address", ".modal input[placeholder^='https']");
    await doc.page.keyboard.type("https://example.org/boats");
    await doc.click("its Insert button", ".modal button", "Insert");
    await until("a link in the document", async () => doc.frame.evaluate(() => { let found = false; (document.querySelector(".ProseMirror") as unknown as { editor: { state: { doc: { descendants: (f: (n: unknown) => void) => void } } } }).editor.state.doc.descendants((n) => { if (JSON.stringify(n).includes("example.org/boats")) found = true; }); return found; }), 5_000);
  });

  await test("Documents: Table's grid of sizes stays until one is picked, and the table goes in", async () => {
    await doc.choose(await line(1), "Insert", "table");
    await until("the sizes", async () => !!(await doc.spot(".table-picker button, .table-picker [role=gridcell]")), 5_000);
    await sleep(LEFT_ALONE);
    assert.ok(await doc.spot(".table-picker button, .table-picker [role=gridcell]"), "still there after a while");
    await doc.click("a size", ".table-picker button, .table-picker [role=gridcell]");
    await until("a table in the document", async () => doc.frame.evaluate(() => !!document.querySelector(".ProseMirror table")), 5_000);
  });

  await test("Documents: a press on the page puts an open list away", async () => {
    await doc.choose(await line(0), "Page", "margins");
    await until("Margins' choices", async () => !!(await doc.spot("button", "Narrow")), 5_000);
    await sleep(LEFT_ALONE);
    assert.ok(await doc.spot("button", "Narrow"), "still there after a while");
    const at = await line(0);
    await doc.press(at.x, at.y);
    await until("the choices to go", async () => !(await doc.spot("button", "Narrow")), 3_000);
  });

  await test("Documents: with the caret in a table, the menu still has the tools for words", async () => {
    const cell = await doc.frame.evaluate(() => { const r = document.querySelector(".ProseMirror table td, .ProseMirror table th")!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await doc.press(cell.x, cell.y);
    await until("the editor's own tab for a table", async () => doc.frame.evaluate(() => [...document.querySelectorAll(".ribbon-tabs button")].some((b) => /table design/i.test(b.textContent || ""))), 5_000);
    const { icons, has } = await doc.offered(cell, ["Text", "Paragraph"]);
    // Redo is passed over: there is nothing to redo (S-M2a).
    assert.deepEqual(icons, ["bold", "italic", "underline", "bullets", "numbering", "h1", "centre", "@save", "undo"]);
    for (const id of ["bold", "color"]) assert.ok(has.Text!.includes(id), `Text has ${id}: ${has.Text!.join(", ")}`);
    assert.ok(has.Paragraph!.includes("centre"), `Paragraph has Centre: ${has.Paragraph!.join(", ")}`);
  });
  await doc.page.close();
}

async function slides(deck: Piece) {
  const stage = () => deck.frame.evaluate(() => { const r = document.querySelector(".stage-wrap canvas")!.getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height * 0.7 }; });

  // The shape on the slide: the canvas has a margin round the slide, the same on all four sides.
  const box = () => deck.frame.evaluate(() => { const r = document.querySelector(".stage-wrap canvas")!.getBoundingClientRect(); const p = (16 * r.height - 9 * r.width) / 14; return { x: r.x + p + (r.width - 2 * p) * 0.3, y: r.y + p + (r.height - 2 * p) * 0.19 }; });

  await test("Slides: Layout's list stays until one is picked", async () => {
    await deck.choose(await stage(), "Slide", "layoutpick");
    await until("the layouts", async () => !!(await deck.spot("button", "Reset Layout")), 5_000);
    await sleep(LEFT_ALONE);
    await deck.click("a layout", "button", "Reset Layout");
  });

  await test("Slides: Table's grid of sizes stays until one is picked, and the slide gets a table", async () => {
    await deck.choose(await stage(), "Insert", "table");
    const size = ".rb-table-picker button, .rb-table-picker [role=gridcell], .rb-table-picker .cell, .rb-table-picker div[class*=cell]";
    await until("the sizes", async () => !!(await deck.spot(size)), 5_000);
    await sleep(LEFT_ALONE);
    await deck.click("a size", size);
    // A table that has just gone in is picked, and the editor opens its own tab for it.
    await until("a picked table", async () => deck.frame.evaluate(() => [...document.querySelectorAll(".ribbon-tabs button")].some((b) => /table design/i.test(b.textContent || ""))), 5_000);
  });

  await test("Slides: after a table went in, the menu still has the tools for words and for placing things", async () => {
    const { icons, has } = await deck.offered(await box(), ["Text", "Arrange"]);
    assert.deepEqual(icons.slice(0, 7), ["bold", "italic", "underline", "color", "newslide", "layoutpick", "present"]);
    for (const id of ["bold", "color"]) assert.ok(has.Text!.includes(id), `Text has ${id}: ${has.Text!.join(", ")}`);
    assert.ok(has.Arrange!.includes("arrange"), `Arrange has Align & distribute: ${has.Arrange!.join(", ")}`);
  });
  await deck.page.close();
}

async function sheets(sheet: Piece) {
  const grid = await sheet.frame.evaluate(() => { const r = document.querySelector("#univer-container")!.getBoundingClientRect(); return { x: r.x + 160, y: r.y + 110 }; });

  await test("Sheets: Margins shows its choices, and they stay until one is picked", async () => {
    await sheet.press(grid.x, grid.y, "right");
    for (const g of ["All commands", "Page"]) await sheet.click(`the group ${g}`, `#autora-pmenu .pm-group[data-group="${g}"]`);
    // The entry may sit in a sub-menu of the group.
    if (!(await sheet.spot('#autora-pmenu [data-entry="r:page layout:margins"]'))) await sheet.click("its sub-menu", "#autora-pmenu .pm-panel[data-depth='2'] .pm-group", "Page layout");
    await sheet.click("Margins", '#autora-pmenu [data-entry="r:page layout:margins"]');
    await until("the choices", async () => !!(await sheet.spot("button", "Narrow")), 5_000);
    await sleep(LEFT_ALONE);
    await sheet.click("a choice", "button", "Narrow");
  });

  await test("Sheets: after Margins, the menu still has the tools for cells and sums", async () => {
    const { icons, has } = await sheet.offered(grid, ["Cell", "Formula", "Numbers"]);
    assert.deepEqual(icons.slice(0, 8), ["bold", "italic", "underline", "fill", "autosum", "sort", "insrow", "@save"]);
    assert.ok(has.Cell!.includes("fill"), `Cell has Fill colour: ${has.Cell!.join(", ")}`);
    assert.ok(has.Formula!.includes("autosum"), `Formula has AutoSum: ${has.Formula!.join(", ")}`);
    assert.ok(has.Numbers!.includes("percent"), `Numbers has Percent: ${has.Numbers!.join(", ")}`);
  });
  await sheet.page.close();
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!["docs", "slides", "sheets"].every((a) => fs.existsSync(`dist/office/web/${a}/index.html`))) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const slide = (title: string) => ({ title, type: "cover", background: "#0E1A2B", elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 120, fill: "#1F3A5F", paragraphs: [{ align: "left", runs: [{ text: title, sizePt: 40, color: "#FFFFFF" }] }] }] });
    // Made one after another (one scripted model), then worked side by side: each is a page of its own.
    const doc = await open(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n\nBring a coat.\n" });
    const deck = await open(app, browser, "pptx", { spec: { pages: [slide("Hello"), slide("Second")] } });
    const sheet = await open(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 12], ["Craster", 4]] });
    await Promise.all([documents(doc), slides(deck), sheets(sheet)]);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
  assert.equal(failed.length, 0);
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
