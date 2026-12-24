/**
 * How a page starts. A browser that has never been here opens in the saved look before the app's script has come, and
 * Settings and the other pages open without the canvas behind them: the editors of the last chat (a game's is tens of
 * megabytes) load when the conversation is first shown, or when a turn may need them, and then stay for the visit.
 *
 * Needs a build (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-light-pages.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const s = await app.newSession("Harbour songs", "build");
    await app.api("POST", `/api/panacea/${s}/open`);
    assert.equal((await app.api("POST", `/api/studio/${s}/open`)).status, 200);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const song = page.locator('.pw-engine[data-engine="studio"]'), canvas = page.locator(".pa-board");

    await test("Settings opens with no canvas and no editor behind it", async () => {
      await page.goto(`${app.base}/?session=${s}&page=config`);
      await page.locator(".page-host").getByRole("heading").first().waitFor({ timeout: 20_000 });
      await sleep(2500);
      assert.equal(await canvas.count(), 0);
      assert.equal(await song.count(), 0);
    });

    await test("the chat brings the work up, and it stays while another page is looked at", async () => {
      await page.goto(`${app.base}/?session=${s}`);
      await song.waitFor({ timeout: 20_000 });
      await canvas.first().evaluate((el) => el.setAttribute("data-was", "here"));
      await page.getByRole("button", { name: /^Settings/ }).first().click();
      await page.locator(".page-host").waitFor({ timeout: 10_000 });
      assert.equal(await canvas.first().getAttribute("data-was"), "here");
    });

    await test("a browser that has never been here opens in the saved look, before the app's own script has come", async () => {
      for (const [mode, ground] of [["light", "rgb(241, 236, 227)"], ["dark", "rgb(25, 26, 28)"]] as const) {
        await app.api("PATCH", "/api/settings", { appearance: { mode } });
        const fresh = await browser.newPage();
        await fresh.route(/\/assets\/.*\.js/, (r) => r.abort());
        await fresh.goto(app.base);
        assert.equal(await fresh.evaluate(() => getComputedStyle(document.body).backgroundColor), ground, `a ${mode} page`);
        await fresh.close();
      }
    });

    await test("a turn that starts while a page is open has its windows", async () => {
      await page.goto(`${app.base}/?session=${s}&page=config`);
      await page.locator(".page-host").getByRole("heading").first().waitFor({ timeout: 20_000 });
      assert.equal(await song.count(), 0);
      // Slowly: an answer that is over before the page has drawn once leaves nothing to bring up.
      app.script.push({ text: "Two bars of it, then.", slow: true });
      await app.turn(s, "how long should the intro be?");
      await song.waitFor({ state: "attached", timeout: 10_000 });
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
