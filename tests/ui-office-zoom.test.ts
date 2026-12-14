/**
 * A document's zoom, in a real browser with the real editor (Brian, 2026-12-14):
 *  - a pinch on a phone is smooth: while the fingers move the page is scaled as a picture, and when they lift the editor takes
 *    that exact zoom (137%, not the nearest ten);
 *  - Ctrl with a trackpad's pinch on a desktop is the same: no tens, one layout when it rests;
 *  - a change Autora makes to the document keeps the zoom the person chose, even zoomed in past the page's width (the editor
 *    used to fit any such zoom back to the width on every change).
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without a browser.
 *
 *   npx tsx tests/ui-office-zoom.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guard = (req: { system: string }) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);
async function until(what: string, fn: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(200); }
  throw new Error(`timed out waiting for ${what}`);
}
const editorOf = (page: Page): Frame | undefined => page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/office-app/"));
/** The editor's zoom, in per cent, as its own slider holds it. */
const zoomOf = async (frame: Frame) => Number(await frame.evaluate(`(document.querySelector("footer.status-bar input.zoom-slider") || {}).value || "0"`));

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("zoom", "build");
    const body = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1} of the memo, with enough words to fill a line or two of the page.`).join("\n\n");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: `# Memo\n\n${body}\n` } }] } : { text: "Done." });
    await app.turn(s, "go", 120_000);
    app.decide = null;

    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.goto(`${app.base}/?session=${s}`);
      await page.waitForSelector(".office-window .office-page img", { timeout: 40_000 });
      await page.tap(".office-window .office-page");
      await until("the editor's frame", async () => !!editorOf(page), 40_000);
      const frame = editorOf(page)!;
      await frame.waitForSelector(".editor-scroll .doc-page", { timeout: 60_000 });
      await sleep(1500);
      const cdp = await ctx.newCDPSession(page);
      const box = (await frame.locator(".editor-scroll").boundingBox())!;
      const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 3);
      const two = (type: "touchStart" | "touchMove" | "touchEnd", d: number) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }],
      });

      let chosen = 0;
      await test("a pinch on a phone follows the fingers as a picture, and the editor takes the exact zoom when they lift", async () => {
        const before = await zoomOf(frame);
        assert.ok(before > 0, "the editor has a zoom");
        await two("touchStart", 100);
        let scaled = false;
        for (let i = 1; i <= 10; i++) {
          await two("touchMove", 100 + i * 3.7);
          await sleep(16);
          if (i === 5) {
            scaled = /scale\(1\.1/.test(await frame.evaluate(`document.querySelector(".editor-scroll").style.transform`) as string);
            // Mid-pinch the editor has not been asked to lay the pages out again: its zoom is still what it was.
            assert.equal(await zoomOf(frame), before, "no layout while the fingers move");
          }
        }
        await two("touchEnd", 137);
        assert.ok(scaled, "the page was scaled as a picture while the fingers moved");
        await until("the zoom to land", async () => (await zoomOf(frame)) !== before, 5000);
        await sleep(300);
        chosen = await zoomOf(frame);
        const want = before * 1.37;
        console.log(`       pinched ${before}% -> ${chosen}% (wanted about ${want.toFixed(1)}%)`);
        assert.ok(Math.abs(chosen - want) < 1.5, `the zoom is where the fingers left it: ${chosen} vs ${want}`);
        assert.equal(await frame.evaluate(`document.querySelector(".editor-scroll").style.transform`), "", "the picture is put away");
      });

      await test("a change Autora makes to the document keeps the zoom the person chose", async () => {
        /* Zoomed in past the page's width, as to read on a phone: the editor fits any zoom wider than that back to the width
           when the document changes, which is what the person saw after every change Autora made. */
        await two("touchStart", 80);
        for (let i = 1; i <= 10; i++) { await two("touchMove", 80 + i * 14); await sleep(16); }
        await two("touchEnd", 220);
        await until("the zoom to land", async () => (await zoomOf(frame)) > chosen + 10, 5000);
        await sleep(300);
        chosen = await zoomOf(frame);
        const width = await frame.evaluate(`(() => { const s = document.querySelector(".editor-scroll"), p = s.querySelector(".doc-page"); return p.getBoundingClientRect().width > s.clientWidth; })()`);
        assert.ok(width, `the page is wider than the screen at ${chosen}%`);
        let k = 0;
        app.decide = (req) => guard(req) ?? (k++ === 0 ? { tools: [{ name: "office_edit", args: { file: "memo.docx", track: false, ops: [{ op: "findReplace", find: "Paragraph 3 of", replace: "Paragraph three of" }] } }] } : { text: "Changed." });
        await app.turn(s, "change it", 120_000);
        app.decide = null;
        await until("the change to reach the editor", async () => (await frame.evaluate(`document.querySelector(".editor-scroll").innerText`) as string).includes("Paragraph three of"), 30_000);
        await sleep(3000);
        const after = await zoomOf(frame);
        assert.ok(Math.abs(after - chosen) < 0.6, `the zoom stayed at ${chosen}% (it is ${after}%)`);
      });
      await page.close();
    }

    {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${app.base}/?session=${s}`);
      await until("the editor's frame", async () => !!editorOf(page), 40_000);
      const frame = editorOf(page)!;
      await frame.waitForSelector(".editor-scroll .doc-page", { timeout: 60_000 });
      await sleep(1500);
      await test("a trackpad's pinch on a desktop is smooth too: no tens, one zoom when it rests", async () => {
        const before = await zoomOf(frame);
        const box = (await frame.locator(".editor-scroll").boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
        await page.keyboard.down("Control");
        for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -2.5); await sleep(16); }
        await page.keyboard.up("Control");
        await until("the zoom to land", async () => (await zoomOf(frame)) !== before, 5000);
        await sleep(400);
        const after = await zoomOf(frame);
        const want = before * Math.exp(0.3);
        console.log(`       pinched ${before}% -> ${after}% (wanted about ${want.toFixed(1)}%)`);
        assert.ok(Math.abs(after - want) < 2, `the zoom followed the pinch: ${after} vs ${want}`);
        assert.ok(after % 10 !== 0, "not a step of ten");
      });
      await page.close();
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
