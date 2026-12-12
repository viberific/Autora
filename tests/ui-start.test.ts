/**
 * Starting work in a real browser, as a person on a desk would (docs/TRY-IT-2026-11-05.md and the follow-up pass):
 * Enter sends and Shift+Enter writes a line, the Capabilities chooser says plainly which editors this server does not have,
 * and a blank screen carries no Follow switch, context meter or canvas bar.
 *
 *   npx tsx tests/ui-start.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const exe = CHROME;
  if (!exe || !fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the page is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(app.base);
    const box = page.locator('textarea[aria-label="Ask Autora"]');
    await box.waitFor();

    await test("a blank screen has no Follow pill in the header, no context meter and no canvas bar in sight", async () => {
      // A desktop's Follow is in the dock (S-C1a, CV-2), not a pill in the header.
      assert.equal(await page.locator("button.stage-follow", { hasText: "Follow" }).count(), 0);
      assert.equal(await page.locator(".rail-ctxbar").count(), 0);
      assert.equal(await page.locator(".pa-canvas-bar:not([data-idle])").count(), 0);
    });

    await test("Shift+Enter writes a line and Enter sends it", async () => {
      app.decide = () => ({ text: "Got it." });
      await box.fill("line one");
      await box.press("Shift+Enter");
      await page.keyboard.type("line two");
      assert.equal(await box.inputValue(), "line one\nline two");
      await box.press("Enter");
      await page.waitForFunction(() => document.body.innerText.includes("Got it."), null, { timeout: 15_000 });
      assert.equal(await box.inputValue(), "");
      assert.match(await page.innerText("body"), /\byou\b/i, "the message is labelled You");
    });

    await test("the chooser shows every capability at once, and a missing editor is called missing", async () => {
      await page.locator('button[aria-label="Panacea capabilities"]').first().click();
      await page.waitForSelector(".tool-tiles");
      const installed = ((await app.api("GET", "/api/settings")).body.tools.installed ?? {}) as Record<string, boolean>;
      assert.equal(typeof installed.pdf, "boolean");
      const tiles = await page.locator(".tool-tile").evaluateAll((els) => els.map((e) => ({ name: e.querySelector("b")?.textContent ?? "", text: (e as HTMLElement).innerText, off: (e as HTMLButtonElement).disabled })));
      // With every editor built there is a tile for each; an editor that is not built has none (the chooser offers only what works here).
      assert.ok(tiles.length >= (Object.values(installed).every(Boolean) ? 12 : 6), `${tiles.length} tiles`);
      const body = page.locator(".tools-body");
      const fits = await body.evaluate((e) => e.scrollHeight <= e.clientHeight + 40);
      assert.ok(fits, "the list does not hide capabilities below a scroll");
      const sheets = tiles.find((t) => t.name === "Spreadsheets");
      if (installed.sheets === false) {
        // Not installed: no tile, or one that says so and cannot be pressed.
        if (sheets) {
          assert.ok(sheets.off);
          assert.match(sheets.text, /Not installed on this server/);
        }
      } else assert.ok(sheets && !sheets.off, "Spreadsheets is offered when its editor is built");
      await page.keyboard.press("Escape");
      await sleep(200);
    });

    await test("a missing editor says so in its frame, and opening Canvas says it is open and nothing more", async () => {
      const built = fs.existsSync("dist/spectra-editor/index.html");
      const res = await fetch(`${app.base}/spectra-editor/index.html`);
      if (!built) {
        assert.equal(res.status, 503);
        assert.match(await res.text(), /not installed on this server/);
      } else assert.equal(res.status, 200);
      const sid = await app.newSession("Canvas", "agent");
      await page.goto(`${app.base}/?session=${sid}`);
      await page.locator('button[aria-label="Panacea capabilities"]').first().click();
      await page.locator('.tool-tile:has(.tool-tile-main b:text-is("Canvas"))').click();
      // It says the canvas is open, and prints no instructions about what to do on it (CLAUDE.md: no standing instructions).
      await page.waitForFunction(() => document.body.innerText.includes("is open."), null, { timeout: 10_000 });
      assert.ok(!(await page.innerText("body")).includes("Drop a photo or a table"), "no instructions are printed for the blank canvas");
      assert.ok(!(await page.innerText("body")).includes("mode is now"), "opening a capability does not change the chat's mode");
    });

    await test("a dropped table arrives alone, in view: no chart or panel of its own (PANACEA-SPEC S-A1)", async () => {
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(["month,rent\nJan,1200\nFeb,1200\nMar,1450\n"], "budget.csv", { type: "text/csv" }));
        const t = document.querySelector(".pa-board") as HTMLElement;
        for (const type of ["dragenter", "dragover", "drop"]) t.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 400, clientY: 300 }));
      });
      await page.waitForSelector(".pa-surface.is-data", { timeout: 15_000 });
      await sleep(1500);
      assert.equal(await page.locator(".pa-panel").count(), 0, "nothing came with it");
      const board = (await page.locator(".pa-board").boundingBox())!;
      const r = (await page.locator(".pa-surface.is-data").boundingBox())!;
      assert.ok(r.x < board.x + board.width && r.x + r.width > board.x, "the table is in view");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed, 0 failed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
