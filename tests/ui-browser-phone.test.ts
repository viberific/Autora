/**
 * The browser window on a phone: the paired-down one. A toolbar of back, reload, the address, drag and enlarge (no window
 * bar over it, no strip of tabs while there is one); Enlarge goes straight to full screen, magnified, with one button for
 * the page's size; and the toolbar is on top of the app's own header, not under it.
 *
 *   npx tsx tests/ui-browser-phone.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { openWorkButtons } from "./ui-workspace-ready";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const s = await app.newSession("Browse", "build");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });
    let n = 0;
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (req.tools.length === 0) return { text: "SKIP" };
      return n++ === 0 ? { tools: [{ name: "browser_open", args: { url: `${app.base}/?page=tools` } }] } : { text: "Opened." };
    };
    await app.turn(s, "open the app's tools page", 120_000);
    await page.waitForSelector('.pw-engine[data-engine="browser"] .cell.shot', { timeout: 30_000 });
    await openWorkButtons(page);
    await page.getByRole("navigation", { name: "Jump to work" }).getByRole("button", { name: "Jump to Web", exact: true }).click();

    const piece = '.pw-engine[data-engine="browser"] .cell.shot';
    const menu = page.locator(".pa-board-menu");
    const cdp0 = await ctx.newCDPSession(page);
    /** A finger held still on the page: the piece's menu opens there (S-M1, S-X7). */
    const holdOn = async () => {
      const b = (await page.locator(`${piece} .shot-stage`).boundingBox())!;
      const point = [{ x: b.x + b.width / 2, y: b.y + Math.min(60, b.height / 4), radiusX: 4, radiusY: 4, force: 1, id: 1 }];
      await cdp0.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point });
      await page.waitForTimeout(800);
      await cdp0.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await menu.waitFor({ timeout: 5000 });
    };
    const inMenu = async (group: string, entry: RegExp) => {
      if (!(await menu.count())) await holdOn();
      await menu.locator(".pa-board-menu-main > button", { hasText: group }).dispatchEvent("click");
      await menu.locator(".pa-board-menu-sub").getByRole("menuitem", { name: entry }).dispatchEvent("click");
    };
    const closeMenu = async () => {
      for (let i = 0; i < 3 && await menu.count(); i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(120); }
    };

    await test("the browser is a piece: no bar, toolbar or tab strip; a press and hold opens its menu (MD-3)", async () => {
      assert.equal(await page.locator(`${piece} .pdf-bar, ${piece} .cell-top, ${piece} .shot-tabs`).count(), 0);
      await holdOn();
      const rows = await menu.locator(".pa-board-menu-main > button > span").allTextContents();
      for (const g of ["View", "File"]) assert.ok(rows.includes(g), `${g} is in the menu: ${rows}`);
      await closeMenu();
      assert.equal(await menu.count(), 0);
    });

    await test("View's Bigger magnifies the page, and Back to fit puts it back", async () => {
      await inMenu("View", /^Bigger/);
      await page.waitForSelector(`${piece} .shot-stage.is-zoomed`, { timeout: 5000 });
      await closeMenu();
      await inMenu("View", /^Back to fit/);
      await page.waitForSelector(`${piece} .shot-stage.is-zoomed`, { state: "detached", timeout: 5000 });
      await closeMenu();
    });

    await test("a finger's drag moves the picture at once, and each scroll step is answered without waiting for the page to settle", async () => {
      await page.waitForSelector(`${piece} .shot-stage.is-dragging-page img.frame`, { timeout: 10_000 });
      const took: number[] = [];
      const began = new Map<object, number>();
      page.on("request", (r) => { if (r.url().endsWith("/browser/scroll")) began.set(r, Date.now()); });
      page.on("requestfinished", (r) => { const t = began.get(r); if (t) took.push(Date.now() - t); });
      const box = (await page.locator(`${piece} img.frame`).boundingBox())!;
      const x = Math.round(box.x + box.width / 2);
      const y0 = Math.round(box.y + box.height * 0.7);
      const cdp = await ctx.newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", y: number) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
      });
      await touch("touchStart", y0);
      let moved = false;
      for (let i = 1; i <= 12; i++) {
        await touch("touchMove", y0 - i * 12);
        await page.waitForTimeout(16);
        if (i === 3) {
          // Three moves in, about 50 ms: no picture of the scroll can be back yet, and the one on screen is already moved.
          moved = await page.evaluate(() => /translate3d\(0px, -[1-9]/.test(
            (document.querySelector('.pw-engine[data-engine="browser"] .cell.shot img.frame') as HTMLElement).style.transform));
        }
      }
      await touch("touchEnd", y0 - 144);
      await page.waitForTimeout(1500);
      assert.ok(moved, "the picture did not move under the finger before the server answered");
      assert.ok(took.length >= 2, `scroll steps sent: ${took.length}`);
      // Each step used to wait up to 150 ms for the page to go quiet and then map its fields: 210-310 ms a step here.
      const median = [...took].sort((a, b) => a - b)[Math.floor(took.length / 2)];
      assert.ok(median < 160, `a scroll step takes ${median} ms (each one waits for the page to settle): ${took.join(" ")}`);
    });
    await test("two fingers are a pinch: the page is neither scrolled nor tapped while they move", async () => {
      await page.waitForSelector(`${piece} .shot-stage.is-dragging-page img.frame`, { timeout: 10_000 });
      const sent: string[] = [];
      const seen = (r: { url: () => string }) => { if (/\/browser\/(scroll|click|drag)$/.test(r.url())) sent.push(r.url().split("/").pop()!); };
      page.on("request", seen);
      const box = (await page.locator(`${piece} img.frame`).boundingBox())!;
      const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2);
      const cdp = await ctx.newCDPSession(page);
      const two = (type: "touchStart" | "touchMove" | "touchEnd", d: number) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x: cx - d, y: cy - d, id: 1 }, { x: cx + d, y: cy + d, id: 2 }],
      });
      await two("touchStart", 20);
      for (let i = 1; i <= 10; i++) { await two("touchMove", 20 + i * 8); await page.waitForTimeout(16); }
      await two("touchEnd", 100);
      await page.waitForTimeout(800);
      page.off("request", seen);
      assert.deepEqual(sent, [], "nothing was sent to the page for a pinch");
    });

  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
