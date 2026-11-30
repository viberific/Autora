/**
 * The Pages window as a new person meets it: on a 1280x800 screen a document opens as the largest surface there is (not a
 * 525x370 card on an empty canvas), its tools are a row of the window's own chrome that is always there and never over the
 * line being typed, and on every screen the page is one sheet of white paper with an edge and its margins, with a zoom
 * figure that says what it really is. (Test drive 2026-11-29, findings 1, 2, 3, 12, 13.)
 *
 * Needs the app and the Office editors built (npm run build; the editors come from scripts/build-office.mjs).
 * Skips without a browser or the editors.
 *
 *   npx tsx tests/ui-office-docshell.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const guardOk = (req: { system: string; tools: string[] }) =>
  /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
    : req.tools.length === 0 ? { text: "SKIP" }
      : null;

async function until<T>(what: string, fn: () => Promise<T | null | false>, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const got = await fn().catch(() => null);
    if (got) return got as T;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

const editorOf = (page: Page) => page.frames().find((f) => f.url().includes("/office-app/docs/"));

/** The window's box, the board it sits on, and how big the sheet of paper is inside the editor. */
async function look(page: Page, frame: Frame) {
  const win = await page.locator('.pw-engine[data-engine="pages"]').boundingBox();
  const board = await page.locator(".pa-board").boundingBox();
  const world = await page.evaluate(() => ({
    transform: (document.querySelector(".pa-world") as HTMLElement | null)?.style.transform ?? "",
    box: (() => { const e = document.querySelector('.pw-engine[data-engine="pages"]') as HTMLElement | null; return e ? { w: e.offsetWidth, h: e.offsetHeight, left: e.style.left, top: e.style.top } : null; })(),
  }));
  const sheet = await frame.evaluate(() => {
    const paper = document.querySelector(".doc-page") as HTMLElement | null;
    const bar = document.getElementById("autora-rail");
    const text = document.querySelector(".ProseMirror") as HTMLElement | null;
    const zoom = document.querySelector(".zoom-value") as HTMLElement | null;
    if (!paper) return null;
    const cs = getComputedStyle(paper);
    const r = paper.getBoundingClientRect();
    return {
      paper: { x: r.x, y: r.y, w: r.width, h: r.height },
      background: cs.backgroundColor,
      shadow: cs.boxShadow,
      padLeft: parseFloat(cs.paddingLeft),
      padRight: parseFloat(cs.paddingRight),
      paperWidth: parseFloat(cs.getPropertyValue("--page-w")) || 0,
      bar: bar ? (() => { const b = bar.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, open: bar.getAttribute("data-open"), h: b.height }; })() : null,
      text: text ? (() => { const t = text.getBoundingClientRect(); return { top: t.top, left: t.left }; })() : null,
      undo: !!bar?.querySelector('button[aria-label="Undo"]'),
      zoom: zoom ? { shown: zoom.textContent, real: Math.round((r.width / (parseFloat(cs.getPropertyValue("--page-w")) || r.width)) * 100) } : null,
    };
  });
  return { win, board, sheet, world };
}

let browser: Browser;
if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }
if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the Office editors are not built"); process.exit(0); }
if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); process.exit(0); }
try {
  browser = await chromium.launch({ executablePath: CHROME });
} catch {
  console.log("  skip  no browser");
  process.exit(0);
}
const app = await startApp();

try {
  const s = await app.newSession("Doc shell", "build");
  const create = { name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nThe launch is on Friday and the team is ready.\n\nSecond paragraph for the caret.\n" } };
  app.decide = (req) => guardOk(req);
  app.script = [{ tools: [create] }, { text: "Made memo.docx." }, { text: "Done." }, { text: "Done." }];
  await app.turn(s, "make a document", 120_000);
  app.decide = null;

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${app.base}/?session=${s}`);
  try {
    await page.waitForSelector('.pw-engine[data-engine="pages"]', { timeout: 60_000 });
  } catch (err) {
    console.log("DIAG state=" + JSON.stringify((await app.api("GET", `/api/officedesk/${s}`)).body).slice(0, 400));
    console.log("DIAG page=" + JSON.stringify(await page.evaluate(() => ({
      engines: [...document.querySelectorAll(".pw-engine")].map((e) => e.getAttribute("data-engine")),
      panes: [...document.querySelectorAll(".app-pane")].map((e) => e.getAttribute("data-pane")),
      text: document.body.innerText.replace(/\s+/g, " ").slice(0, 300),
    }))));
    console.log("DIAG log=" + app.log().slice(-1500));
    throw err;
  }
  const frame = await until("the document's editor", async () => editorOf(page) ?? null, 60_000);
  await until("the pages to be laid out", async () => (await frame.evaluate(() => !!document.querySelector(".doc-page") && (document.querySelector(".doc-page") as HTMLElement).getBoundingClientRect().width > 80)), 60_000);
  await sleep(1500);

  await test("a document opens as the largest surface there is, not as a card on an empty canvas", async () => {
    const { win, board, sheet, world } = await look(page, frame);
    assert.ok(win && board && sheet, "the window, the board and the sheet are all on screen");
    console.log(`       world ${world.transform} box ${JSON.stringify(world.box)}`);
    if (process.env.OFFICE_SHOT) await page.screenshot({ path: `${process.env.OFFICE_SHOT}-arrival.png` });
    const share = (win!.width * win!.height) / (board!.width * board!.height);
    console.log(`       window ${Math.round(win!.width)}x${Math.round(win!.height)} of board ${Math.round(board!.width)}x${Math.round(board!.height)} (${Math.round(share * 100)}%), sheet ${Math.round(sheet!.paper.w)}px`);
    /* The room there is for work is the board less the column the conversation floats in, so the window is measured against the
       board: it fills the height, takes most of the width, and its page is drawn at a size 11pt can be read at. A card of
       525x370 on this screen (the finding) fails all three. */
    assert.ok(win!.height >= board!.height * 0.8, `the window fills the room there is for work (${Math.round(win!.height)}px of ${Math.round(board!.height)}px)`);
    assert.ok(win!.width >= board!.width * 0.5, `and takes the width a page needs (${Math.round(win!.width)}px of ${Math.round(board!.width)}px)`);
    assert.ok(share >= 0.45, `most of the screen is the document, not empty canvas (${Math.round(share * 100)}%)`);
    assert.ok(sheet!.paper.w >= 600, `the page is drawn at a size its 11pt text can be read at (${Math.round(sheet!.paper.w)}px of ${Math.round(sheet!.paperWidth)}px paper)`);
  });

  await test("the page is one sheet of white paper with an edge and its margins", async () => {
    const { sheet } = await look(page, frame);
    assert.equal(sheet!.background, "rgb(255, 255, 255)", `the page is white paper, not a dark slab (was ${sheet!.background})`);
    assert.notEqual(sheet!.shadow, "none", "the sheet has an edge: it is not a slab of the same colour as the room");
    assert.ok(sheet!.padLeft >= 40 && sheet!.padRight >= 40, `its margins are the document's own (${Math.round(sheet!.padLeft)}px / ${Math.round(sheet!.padRight)}px)`);
  });

  await test("the tools are a row of the window's chrome, there before anything is clicked", async () => {
    const { sheet } = await look(page, frame);
    assert.ok(sheet!.bar, "the tools are in the window");
    assert.equal(sheet!.bar!.open, "1", "they are there as soon as the document is open, without a click");
    assert.ok(sheet!.bar!.h >= 20, "and at their real size");
    assert.ok(sheet!.undo, "undo is one of them: the document's own history is in the window, not on the canvas");
  });

  await test("the row is never over the line being written, at any window size", async () => {
    const check = async (label: string) => {
      const { sheet } = await look(page, frame);
      assert.ok(sheet!.bar && sheet!.text, `${label}: the row and the text flow are both on screen`);
      assert.ok(sheet!.bar!.bottom <= sheet!.text!.top + 1,
        `${label}: the row ends above the words, never over them (row to ${Math.round(sheet!.bar!.bottom)}px, text from ${Math.round(sheet!.text!.top)}px)`);
    };
    await check("small window");
    await page.setViewportSize({ width: 1000, height: 760 });
    await sleep(600);
    await check("narrow window");
    await page.setViewportSize({ width: 1280, height: 800 });
    await sleep(600);
  });

  await test("maximising and restoring the window keeps the tools, without a click", async () => {
    const maxButton = page.locator('.pw-engine[data-engine="pages"] button[aria-label^="Maximise"], .pw-engine[data-engine="pages"] button[aria-label^="Restore"]').first();
    await maxButton.click();
    await sleep(900);
    let { sheet } = await look(page, frame);
    assert.equal(sheet!.bar?.open, "1", "the tools are still there after maximising");
    await page.locator('.pw-engine[data-engine="pages"] button[aria-label^="Restore"], .pw-engine[data-engine="pages"] button[aria-label^="Maximise"]').first().click();
    await sleep(900);
    ({ sheet } = await look(page, frame));
    assert.equal(sheet!.bar?.open, "1", "and after restoring");
    assert.ok(sheet!.bar!.bottom <= sheet!.text!.top + 1, "still above the words");
  });

  await test("undo appears in the row once there is something to take back", async () => {
    await frame.click(".doc-page");
    await page.keyboard.type(" typed by hand");
    await sleep(1200);
    const undo = await frame.evaluate(() => {
      const button = document.querySelector('#autora-rail button[aria-label="Undo"]') as HTMLElement | null;
      const bar = document.getElementById("autora-rail");
      const text = document.querySelector(".ProseMirror") as HTMLElement | null;
      if (!button || !bar) return null;
      const b = button.getBoundingClientRect(), row = bar.getBoundingClientRect();
      return { shown: getComputedStyle(button).display !== "none" && b.width > 0, inside: b.left >= row.left - 1 && b.right <= row.right + 1 && b.top >= row.top - 1 && b.bottom <= row.bottom + 1, rowBottom: row.bottom, textTop: text ? text.getBoundingClientRect().top : 0 };
    });
    assert.ok(undo, "the row has the document's own Undo in it");
    assert.ok(undo!.shown, "and offers it as soon as there is something to take back");
    assert.ok(undo!.inside, "inside the window's row, not on the canvas");
    assert.ok(undo!.rowBottom <= undo!.textTop + 1, "still clear of the words");
  });

  await test("the zoom figure says the scale the page is really drawn at", async () => {
    const { sheet } = await look(page, frame);
    assert.ok(sheet!.zoom, "the window has a zoom figure");
    const shown = parseInt(String(sheet!.zoom!.shown), 10);
    console.log(`       zoom says ${sheet!.zoom!.shown}, the sheet is drawn at ${sheet!.zoom!.real}% of its paper width`);
    assert.ok(Number.isFinite(shown), `the figure is a number or says Fit (was "${sheet!.zoom!.shown}")`);
    assert.ok(Math.abs(shown - sheet!.zoom!.real) <= 3, `the figure and the sheet agree (${shown}% vs ${sheet!.zoom!.real}%)`);
  });

  /* A phone opens Pages on the drawn-pages view, one screen wide: a page's 11pt text lands at about 40% and there was no way to
     make it bigger anywhere in the app. This is that view's own zoom, and it has to move the page it draws. (Test drive 2026-11-30.) */
  await test("on a phone the pages view has a zoom that really enlarges the page", async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      await p.goto(`${app.base}/?session=${s}`);
      await p.waitForSelector('.pw-engine[data-engine="pages"]', { timeout: 60_000 });
      await p.waitForSelector(".office-pages-zoom", { timeout: 30_000 });
      const fig = await p.locator(".office-pages-zoom .z-fit").innerText();
      assert.match(fig.trim(), /^\d+%$/, `the zoom says what it is (was "${fig}")`);
      const zoomIn = p.getByRole("button", { name: "Zoom in" });
      const before = await p.locator(".office-pages-zoom .z-fit").innerText();
      await zoomIn.tap();
      await sleep(300);
      const after = await p.locator(".office-pages-zoom .z-fit").innerText();
      console.log(`       zoom ${before.trim()} -> ${after.trim()} on a 390px screen`);
      assert.notEqual(after.trim(), before.trim(), "the zoom in button changes the figure");
      const grown = await p.evaluate(() => {
        const page = document.querySelector(".office-page") as HTMLElement | null;
        const list = document.querySelector(".office-pages-list") as HTMLElement | null;
        return { page: page ? page.getBoundingClientRect().width : 0, zoom: list ? getComputedStyle(list).zoom : "" };
      });
      if (grown.page) assert.ok(parseFloat(grown.zoom) > 1, `and the page itself is drawn larger (zoom ${grown.zoom}, page ${Math.round(grown.page)}px)`);
    } finally { await p.close(); }
  });

  console.log(`\n  ${passed} passed`);
} finally {
  await browser.close();
  await app.stop();
}
