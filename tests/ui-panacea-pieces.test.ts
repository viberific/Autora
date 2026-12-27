/**
 * Many pieces on the canvas (docs/PANACEA-SPEC.md, S-C1a, S-C5a, S-P7), in a real browser on the built app:
 *
 *   - over four pieces, the dock's Pieces list opens whole, inside the window and over the work, on a desktop and on a phone;
 *     it is grouped by kind, finds a piece as its name is typed, and every entry can be reached and goes to its piece;
 *   - app windows picked with Shift+click move together, share one menu and are closed with one question.
 *
 *   npx tsx tests/ui-panacea-pieces.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Canvas } from "../src/lib/panacea/canvas";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const table = (id: string, title: string, x: number, y: number) => ({ id, kind: "data", title, name: `${title}.csv`, x, y, w: 480, h: 128, params: {},
  table: { columns: [{ name: "Name", type: "text" }, { name: "Count", type: "number" }], rows: [["one", 1], ["two", 2]] } });
const board = (id: string, title: string, x: number, y: number) => ({ id, kind: "board", title, name: title, x, y, w: 480, h: 240, params: {},
  board: { mode: "guide", cards: [{ id: "c", x: 24, y: 24, w: 200, text: `${title}'s card`, tone: "yellow", by: "person" }], links: [] } });

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser: Browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  const until = async (what: string, fn: () => Promise<boolean>, ms = 12_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(100); }
    throw new Error(`timed out: ${what}`);
  };
  try {
    const s = await app.newSession("Many pieces", "build");
    assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
    const put = await app.api("PUT", `/api/panacea/${s}/doc`, { doc: { version: 1, name: "Canvas", panels: [], values: {}, focus: null, gone: [],
      surfaces: [table("t1", "Regions", 0, 0), table("t2", "Prices", 528, 0), board("b1", "Story", 0, 192), board("b2", "Places", 528, 192), board("b3", "People", 0, 496)] } });
    assert.equal(put.status, 200, JSON.stringify(put.body));

    /** The list, whole inside the window, with every piece's button where a press on it reaches it. */
    const listed = async (page: Page) => {
      const list = page.getByRole("dialog", { name: "Pieces", exact: true });
      await list.waitFor();
      const seen = await list.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return {
          inside: b.left >= 0 && b.top >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight,
          kinds: Array.from(el.querySelectorAll("h4"), (h) => h.textContent),
          covered: Array.from(el.querySelectorAll<HTMLElement>("[data-jump]")).filter((x) => {
            const r = x.getBoundingClientRect();
            return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[data-jump]") !== x;
          }).map((x) => x.textContent),
        };
      });
      assert.ok(seen.inside, "the whole list is inside the window");
      assert.deepEqual(seen.covered, [], "each entry can be pressed");
      assert.deepEqual(seen.kinds, ["Tables", "Boards"], "grouped by kind");
      return list;
    };
    /** The piece's own corner is on screen and nothing lies over it (a phone may show only the start of a wide one). */
    const shown = (page: Page, id: string) => page.locator(`[data-surface="${id}"]`).evaluate((el) => {
      const b = el.getBoundingClientRect(), at = document.elementFromPoint(b.left + 30, b.top + 30);
      return b.left >= 0 && b.top >= 0 && !!at && el.contains(at);
    });

    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('[data-surface="b3"]', { state: "attached" });

    await test("over four pieces the dock has one Pieces button, and its list opens whole, over the work, by kind (S-C1a)", async () => {
      const button = page.getByRole("button", { name: "Pieces (5)", exact: true });
      await button.click();
      const list = await listed(page);
      assert.equal(await list.locator("[data-jump]").count(), 5);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Find a piece", "ready to type in");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Regions", "the arrows go through it");
      await page.keyboard.press("Escape");
      assert.equal(await list.count(), 0, "Escape puts it away");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Pieces (5)", "and the button has the keys again");
      await button.click();
      await page.mouse.click(700, 860);
      await until("a press elsewhere puts it away", async () => (await list.count()) === 0);
    });

    await test("a piece is found as its name is typed, and Enter goes to it", async () => {
      await page.getByRole("button", { name: "Pieces (5)", exact: true }).click();
      const list = page.getByRole("dialog", { name: "Pieces", exact: true });
      await page.keyboard.type("peo");
      assert.deepEqual(await list.locator("[data-jump]").allTextContents(), ["People"]);
      await page.keyboard.press("Enter");
      await until("the view is on it", () => shown(page, "b3"));
      assert.equal(await list.count(), 0);
      await page.getByRole("button", { name: "Pieces (5)", exact: true }).click();
      await page.keyboard.type("nothing like it");
      await list.getByText("No piece is called that.").waitFor();
      await page.keyboard.press("Escape");
    });
    await page.context().close();

    await test("on a phone the work menu is one button in the header, and its list opens whole over the board", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const phone = await ctx.newPage();
      phone.on("pageerror", (e) => errors.push(e.message));
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('[data-surface="b3"]', { state: "attached" });
      const menu = phone.locator(".phone-work-btn");
      await menu.waitFor();
      await until("the dock is gone on a phone", async () => (await phone.locator(".pw-jump-dock").count()) === 0);
      await menu.tap();
      await sleep(350);
      const list = phone.locator(".phone-work-list");
      await list.waitFor();
      const seen = await list.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { inside: b.left >= 0 && b.top >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight };
      });
      assert.ok(seen.inside, "the whole list is inside the window");
      await list.getByRole("menuitem", { name: "Go to Places", exact: true }).tap();
      await until("the view is on it", () => shown(phone, "b2"));
      await ctx.close();
    });

    const w = await app.newSession("Windows together", "build");
    for (const a of ["studio", "panacea"]) assert.equal((await app.api("POST", `/api/${a}/${w}/open`)).status, 200, a);
    const doc = async () => ((await app.api("GET", `/api/panacea/${w}/doc`)).body as { doc: Canvas }).doc;
    const now = await doc();
    assert.equal((await app.api("PUT", `/api/panacea/${w}/doc`, { doc: { ...now, surfaces: [table("t1", "Regions", 0, 0)] } })).status, 200);
    const desk = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    desk.on("pageerror", (e) => errors.push(e.message));
    await desk.goto(`${app.base}/?session=${w}`);
    const music = desk.locator('.pw-engine[data-work="engine:studio"]'), rows = desk.locator('[data-surface="t1"]');
    await music.waitFor(); await rows.waitFor({ state: "attached" });
    await until("the window's place is written", async () => (await doc()).windows?.length === 1);
    const places = async () => { const d = await doc(); return { music: d.windows!.find((x) => x.id === "engine:studio")!, rows: d.surfaces.find((x) => x.id === "t1")! }; };

    await test("an app's window and a piece of the canvas's own are picked with Shift+click and move together (S-C5a)", async () => {
      await desk.getByRole("button", { name: "Show all work" }).first().click();
      await sleep(900);
      for (const piece of [music, rows]) {
        const b = (await piece.boundingBox())!;
        await desk.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        const handle = piece.locator(":scope > .pw-handle");
        await until("its handle shows", async () => Number(await handle.evaluate((e) => getComputedStyle(e).opacity)) > 0.9);
        const h = (await handle.boundingBox())!;
        await desk.keyboard.down("Shift");
        await desk.mouse.click(h.x + 14, h.y + h.height / 2);
        await desk.keyboard.up("Shift");
      }
      await until("both are picked", async () => (await desk.locator(":is(.pw-engine, .pa-surface).is-picked").count()) === 2);
      assert.equal(await desk.locator(".is-picked > :is(.pa-side-dot, .pa-resize, .pw-resize)").count(), 0, "neither offers what is one piece's alone");
      const was = await places();
      const h = (await music.locator(":scope > .pw-handle").boundingBox())!;
      await desk.mouse.move(h.x + 14, h.y + h.height / 2);
      await desk.mouse.down();
      await desk.mouse.move(h.x + 14 + 90, h.y + h.height / 2 + 45, { steps: 8 });
      await desk.mouse.up();
      await until("both moved by the same", async () => {
        const at = await places();
        const [dx, dy] = [at.music.x - was.music.x, at.music.y - was.music.y];
        return dx > 40 && dy > 16 && Math.abs(at.rows.x - was.rows.x - dx) <= 16 && Math.abs(at.rows.y - was.rows.y - dy) <= 16;
      });
    });

    await test("they share one menu, and are closed with one question; no keeps both", async () => {
      const h = (await music.locator(":scope > .pw-handle").boundingBox())!;
      await desk.mouse.click(h.x + 14, h.y + h.height / 2, { button: "right" });
      const menu = desk.getByRole("menu", { name: "2 pieces", exact: true });
      await menu.waitFor();
      const entries = (await menu.locator("button > span").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      assert.deepEqual(entries, ["Tidy", "Align", "Close 2 pieces"], "what an app's window can do with the rest");
      await menu.getByRole("menuitem", { name: "Close 2 pieces" }).click();
      const ask = desk.getByRole("alertdialog", { name: "Close 2 pieces?" });
      await ask.getByRole("button", { name: "Cancel" }).click();
      assert.deepEqual([await music.count(), await rows.count()], [1, 1]);
      await desk.mouse.click(h.x + 14, h.y + h.height / 2, { button: "right" });
      await menu.getByRole("menuitem", { name: "Close 2 pieces" }).click();
      await ask.getByRole("button", { name: "Close", exact: true }).click();
      await until("both are closed", async () => (await music.count()) + (await rows.count()) === 0);
    });
    assert.deepEqual(errors, [], "no page errors");
  } finally { await browser.close(); await app.stop(); }
  console.log(`\n${passed} passed`);
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
