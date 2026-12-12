/**
 * The Pages window as a new person meets it: on a 1280x800 screen a document opens as the largest surface there is (not a
 * 525x370 card on an empty canvas), its tools are a card that comes to the words picked and is not there otherwise, and on every screen the page is one sheet of white paper with an edge and its margins, with a zoom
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

  /* Panacea's rule: a control is there when the work needs it and gone when it does not. Pages has no row of tools standing across
     the top (the person said so on 2026-11-30); its tools are a card that comes to the words picked. */
  const barState = () => frame.evaluate(`(() => {
    var bar = document.getElementById("autora-rail");
    if (!bar) return null;
    var cs = getComputedStyle(bar), r = bar.getBoundingClientRect();
    return { open: bar.getAttribute("data-open"), shown: cs.visibility !== "hidden" && Number(cs.opacity) > 0 && r.width > 0, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  })()`) as Promise<{ open: string | null; shown: boolean; top: number; bottom: number; left: number; right: number } | null>;

  await test("nothing is standing across the top: no tools show before anything is picked", async () => {
    const st = await barState();
    assert.ok(!st || !st.shown, "no tool bar is drawn while nothing is picked");
    const pad = await frame.evaluate(`parseFloat(getComputedStyle(document.getElementById("root")).paddingTop) || 0`) as number;
    assert.equal(pad, 0, "and no strip is held back for one at the top of the work");
  });

  /* docs/PANACEA-SPEC.md, section 4: Pages has no card and no bar; its tools are its right-click menu, which comes at the pointer
     and goes when anything else happens. */
  const menuOpen = () => frame.evaluate(`!!document.getElementById("autora-pmenu")`) as Promise<boolean>;
  await test("picking words brings nothing up; a right-click in them opens the menu, at the pointer, and Escape puts it away", async () => {
    await frame.click(".ProseMirror p");
    await page.keyboard.press("Control+A");
    await sleep(900);
    const st = await barState();
    assert.ok(!st || !st.shown, "no card or bar comes with the pick");
    assert.equal(await menuOpen(), false, "and no menu until it is asked for");
    await frame.click(".ProseMirror p", { button: "right" });
    await sleep(300);
    assert.equal(await menuOpen(), true, "the right-click opened the menu");
    const groups = await frame.evaluate(`[...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='0'] .pm-group")].map(function (b) { return b.getAttribute("data-group"); })`) as string[];
    assert.deepEqual(groups, ["All commands", "Autora"], "the root is short: S-K1's groups sit under All commands");
    // A hover opens All commands beside it and leaves the caret in the launcher, so Escape still puts the whole menu away.
    await frame.hover("#autora-pmenu .pm-group[data-group='All commands']");
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']");
    const nested = await frame.evaluate(`[...document.querySelectorAll("#autora-pmenu .pm-panel[data-depth='1'] .pm-group")].map(function (b) { return b.getAttribute("data-group"); })`) as string[];
    for (const g of ["Text", "Paragraph", "Insert", "Page", "Review", "File"]) assert.ok(nested.includes(g), `${g} in ${nested.join(", ")}`);
    await page.keyboard.press("Escape");
    await sleep(200);
    assert.equal(await menuOpen(), false, "Escape put it away");
  });

  await test("there is no status bar; the menu has no zoom, in Page or for a typed word (S-M10), and Ctrl+= really changes the page", async () => {
    const hidden = await frame.evaluate(`getComputedStyle(document.querySelector("footer.status-bar")).display`) as string;
    assert.equal(hidden, "none", "no status bar under the page");
    const zoomOf = () => frame.evaluate(`(document.querySelector("footer.status-bar .zoom-value") || {}).textContent || ""`) as Promise<string>;
    const before = await zoomOf();
    await frame.click(".ProseMirror p", { button: "right" });
    // The groups sit under the grid, so the panel is scrolled to reach All commands; Page is in it.
    await frame.evaluate(() => document.querySelector("#autora-pmenu .pm-group[data-group='All commands']")?.scrollIntoView({ block: "center" }));
    await sleep(300);
    await frame.click("#autora-pmenu .pm-group[data-group='All commands']");
    await sleep(300);
    await frame.click("#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group=Page]");
    await sleep(400);
    await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='2'] [data-entry]");
    for (const id of ["zoomin", "zoomout", "zoomto"]) assert.equal(await frame.locator(`#autora-pmenu [data-entry=${id}]`).count(), 0, `no ${id} in the menu`);
    assert.equal(await frame.locator("#autora-pmenu [data-entry=margins]").count(), 1, "Page holds the page's own settings");
    // Nor does typing "zoom" in the launcher offer it (S-M10).
    await frame.fill("#autora-pmenu .pm-launch-in", "zoom");
    await sleep(300);
    const hits = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-hitrow[data-hit-idx]")].map((b) => b.textContent ?? ""));
    assert.ok(!hits.some((t) => /zoom/i.test(t)), `no zoom offered for "zoom": ${hits.join(" | ")}`);
    await page.keyboard.press("Escape");
    await sleep(200);
    // Zoom as everywhere else: Ctrl+= presses the editor's own zoom (office/shim/rail.js).
    await frame.click(".ProseMirror p");
    await page.keyboard.press("Control+Equal");
    await until("the zoom to change", async () => (await zoomOf()) !== before, 5000);
    console.log(`       zoom ${before.trim()} -> ${(await zoomOf()).trim()}`);
  });

  /* A phone opens Pages on the drawn-pages view, one screen wide: a page's 11pt text lands at about 40% and there was no way to
     make it bigger anywhere in the app. Two fingers pinch it bigger, as any page on a phone, and there is no row of buttons over
     the pages for it (Brian, 2026-12-11: that row took too much of the window). (Test drive 2026-11-30.) */
  await test("on a phone one row sits above the pages view, with the window's buttons at its end, and a pinch really enlarges the page", async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      await p.goto(`${app.base}/?session=${s}`);
      await p.waitForSelector('.pw-engine[data-engine="pages"]', { timeout: 60_000 });
      await p.waitForSelector(".office-pages .office-page", { timeout: 60_000 });
      assert.equal(await p.locator(".office-pages-bar, .office-pages-zoom").count(), 0, "no bar and no zoom buttons over the pages");
      /* One row above the page, not two (Brian, 2026-12-11): the window's Maximise, Pin and Close sit at the right end of the
         file's row, and the row stops where they start. */
      const head = (await p.locator('.pw-engine[data-engine="pages"] > .pw-engine-head').boundingBox())!;
      const bar = (await p.locator('.pw-engine[data-engine="pages"] .pw-engine-body .pdf-bar').boundingBox())!;
      assert.ok(Math.abs(head.y - bar.y) <= 1 && Math.abs(head.height - bar.height) <= 1, `the window's buttons are in the file's row (head ${JSON.stringify(head)}, bar ${JSON.stringify(bar)})`);
      assert.ok(Math.abs(bar.x + bar.width - head.x) <= 2, `the file's row ends where the buttons start (bar ends ${bar.x + bar.width}, buttons start ${head.x})`);
      assert.ok(head.x + head.width <= 390 + 1, "the buttons are on the screen");
      for (const name of ["Maximise", "Close"]) assert.ok(await p.locator(`.pw-engine[data-engine="pages"] > .pw-engine-head button[aria-label^="${name}"]`).isVisible(), `${name} is there`);
      assert.equal(await p.locator('.pw-engine[data-engine="pages"] > .pw-engine-head > b').isVisible(), false, "the title row's own name is not drawn: the file's name says it");
      const box = (await p.locator(".office-pages-scroll").boundingBox())!;
      const cx = box.x + box.width / 2, cy = box.y + Math.min(box.height / 2, 200);
      const cdp = await p.context().newCDPSession(p);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", d: number) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }],
      });
      await touch("touchStart", 30);
      for (let d = 40; d <= 120; d += 10) { await touch("touchMove", d); await sleep(16); }
      await p.waitForSelector(".office-pages-zoomfig", { timeout: 2_000 });
      const fig = await p.locator(".office-pages-zoomfig").innerText();
      await touch("touchEnd", 0);
      console.log(`       pinched to ${fig.trim()} on a 390px screen`);
      assert.match(fig.trim(), /^\d+%$/, `the zoom says what it is while the fingers move (was "${fig}")`);
      const zoom = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".office-pages-list") as HTMLElement).zoom || "1"));
      assert.ok(zoom > 1.5, `the page itself is drawn larger (zoom ${zoom})`);
      await sleep(700);
      assert.equal(await p.locator('.pw-engine[data-engine="pages"] .office-pages').count(), 1, "a pinch is not a tap: the pages view is still showing, not the editor");
    } finally { await p.close(); }
  });

  console.log(`\n  ${passed} passed`);
} finally {
  await browser.close();
  await app.stop();
}
