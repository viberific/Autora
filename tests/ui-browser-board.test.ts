/**
 * The browser as a piece on the Panacea board, in the real built app (the person, 2026-12-14):
 *  - Maximise fills the window with the page: the page takes the window's shape instead of sitting letterboxed at 1280x800.
 *  - A tap's ripple lands under the pointer when the board is zoomed.
 *  - A two-finger scroll (a wheel) over the page scrolls the page, leaves the board where it is, and does not slide the
 *    picture ahead of the page.
 *  - A click on the page while the agent has it asks "Take control?", and its button hands the page over.
 *
 *   npx tsx tests/ui-browser-board.test.ts      (needs npm run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SITE = `<!doctype html><body style="margin:0;font:20px sans-serif"><h1>Top</h1>${Array.from({ length: 200 }, (_, i) => `<p>line ${i}</p>`).join("")}</body>`;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const site = http.createServer((req, res) => {
    const reply = () => { res.setHeader("content-type", "text/html"); res.end(SITE); };
    // A page that takes a while, so the agent is still at the wheel when the person clicks.
    if (req.url === "/slow") setTimeout(reply, 9000); else reply();
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const opens = (url: string) => {
    let n = 0;
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (req.tools.length === 0) return { text: "SKIP" };
      return n++ === 0 ? { tools: [{ name: "browser_open", args: { url } }] } : { text: "Opened." };
    };
  };
  const box = (page: import("playwright-core").Page, q: string) =>
    page.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`) as Promise<{ x: number; y: number; w: number; h: number } | null>;
  const lastRipple = (page: import("playwright-core").Page) =>
    page.evaluate(`(() => { const e = Array.from(document.querySelectorAll(".click-ripple")).pop(); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as Promise<{ x: number; y: number } | null>;
  const STAGE = ".pw-engine .shot-stage";
  const IMG = ".pw-engine .shot-stage img.frame";
  try {
    await test("a click on the page while the agent has it asks to take control, and the button hands it over", async () => {
      const s = await app.newSession("Ask", "build");
      const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
      await page.goto(`${app.base}/?session=${s}`);
      await page.waitForSelector(".composer", { timeout: 20_000 });
      opens(siteUrl);
      await app.turn(s, "open my test page", 120_000);
      await page.waitForSelector(IMG, { timeout: 30_000 });
      opens(`${siteUrl}slow`);
      const turn = app.turn(s, "open the slow page", 120_000);
      await sleep(2500);
      const st = (await box(page, STAGE))!;
      await page.mouse.click(st.x + st.w / 2, st.y + st.h / 2);
      await page.waitForSelector(".shot-nudge", { timeout: 3000 });
      assert.match((await page.textContent(".shot-nudge")) ?? "", /Take control\?/);
      await page.locator(".shot-nudge button", { hasText: "Take control" }).click();
      await page.waitForSelector(`${STAGE}.is-usable`, { timeout: 5000 });
      await turn.catch(() => undefined);
      await page.context().close();
    });

    const s = await app.newSession("Board", "build");
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".composer", { timeout: 20_000 });
    opens(siteUrl);
    await app.turn(s, "open my test page", 120_000);
    await page.waitForSelector(IMG, { timeout: 30_000 });
    await sleep(1000);

    await test("Maximise gives the page the window's shape, so it fills the window", async () => {
      const st = (await box(page, STAGE))!;
      await page.mouse.click(st.x + 50, st.y + 50, { button: "right" });
      await page.locator(".pa-board-menu-main > button", { hasText: "File" }).dispatchEvent("click");
      await page.locator(".pa-board-menu-sub").getByRole("menuitem", { name: "Maximise" }).dispatchEvent("click");
      const deadline = Date.now() + 10_000;
      let stage = st, img = st;
      while (Date.now() < deadline) {
        stage = (await box(page, STAGE))!; img = (await box(page, IMG))!;
        if (stage.h - img.h < 40 && stage.w - img.w < 40) break;
        await sleep(200);
      }
      assert.ok(stage.h - img.h < 40 && stage.w - img.w < 40, `the page fills the window (page ${Math.round(img.w)}x${Math.round(img.h)} in ${Math.round(stage.w)}x${Math.round(stage.h)})`);
    });

    await test("a tap's ripple is under the pointer with the board zoomed out", async () => {
      await page.mouse.move(300, 200);
      await page.keyboard.down("Control"); await page.mouse.wheel(0, 200); await page.keyboard.up("Control");
      await sleep(800);
      const st = (await box(page, STAGE))!;
      const at = { x: st.x + st.w * 0.7, y: st.y + st.h * 0.6 };
      await page.mouse.click(at.x, at.y);
      const r = (await lastRipple(page))!;
      assert.ok(r, "a ripple is drawn");
      assert.ok(Math.hypot(r.x - at.x, r.y - at.y) < 4, `the ripple is where the click was (${Math.round(r.x)},${Math.round(r.y)} for ${Math.round(at.x)},${Math.round(at.y)})`);
    });

    await test("a two-finger scroll over the page leaves the board still and the picture unslid", async () => {
      const st = (await box(page, STAGE))!;
      await page.mouse.move(st.x + st.w / 2, st.y + st.h / 2);
      const moves: string[] = [];
      for (let i = 0; i < 5; i++) {
        await page.mouse.wheel(0, 120);
        moves.push(await page.evaluate(`document.querySelector(${JSON.stringify(IMG)}).style.transform`) as string);
        await sleep(30);
      }
      // The picture is not slid up ahead of the page: that read as the whole window being scrolled away.
      assert.deepEqual(moves.filter(Boolean), [], "the picture waits for the page");
      await sleep(800);
      const after = (await box(page, STAGE))!;
      assert.deepEqual([Math.round(after.x), Math.round(after.y)], [Math.round(st.x), Math.round(st.y)], "the board did not move");
    });
  } finally { await browser.close(); await app.stop(); site.close(); }
  console.log(`\n${passed} passed, 0 failed`);
}
void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
