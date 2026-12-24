/**
 * The Mind page when Autora does not answer: nothing the person wrote is lost, what was on the page stays on it, and it says
 * what is the matter ("Memory is off" was said of a page still loading, and an edit the server refused closed as if saved).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    assert.equal((await app.api("POST", "/api/memory", { title: "Likes short replies", body: "Two sentences are enough.", kind: "preference", tags: [] })).status, 200);
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    let refuse = "";
    await page.route("**/api/memory{,/**}", (r) => (refuse.includes(r.request().method()) ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    const row = page.getByRole("button", { name: /Likes short replies/ });

    await test("an edit that was not kept stays open with its words, and says so beside Save", async () => {
      await page.goto(`${app.base}/?page=mind`);
      await row.click();
      const body = page.locator(".mind-item.is-open textarea").first();
      await body.fill("One sentence is enough.");
      refuse = "PATCH";
      await page.locator(".mind-item.is-open").getByRole("button", { name: "Save" }).click();
      await page.locator(".mind-item.is-open").getByRole("alert").waitFor({ timeout: 5_000 });
      assert.equal(await body.inputValue(), "One sentence is enough.");
      refuse = "";
      await page.locator(".mind-item.is-open").getByRole("button", { name: "Save" }).click();
      // Closed once it is kept, with the new words in the list. (The box itself holds them before that.)
      await page.locator(".mind-item.is-open").waitFor({ state: "detached", timeout: 5_000 });
      await page.getByText("One sentence is enough.").waitFor({ timeout: 5_000 });
    });

    await test("a refresh that does not come leaves the page as it was", async () => {
      refuse = "GET";
      const asked = page.waitForResponse((r) => r.url().endsWith("/api/memory") && r.status() === 503);
      await page.evaluate(() => window.dispatchEvent(new Event("autora:memory-changed")));
      await asked;
      await row.waitFor({ timeout: 2_000 });
      assert.equal(await row.count(), 1);
    });

    await test("a page that cannot be read says that, not that memory is off, and Try again brings it", async () => {
      await page.reload();
      await page.getByRole("alert").getByText(/could not be read/).waitFor({ timeout: 10_000 });
      assert.doesNotMatch(await page.locator(".mind-page").innerText(), /Memory is off|Nothing remembered/);
      refuse = "";
      await page.getByRole("button", { name: "Try again" }).click();
      await row.waitFor({ timeout: 5_000 });
    });

    await test("the map says nothing while it loads, and the same when it cannot be read", async () => {
      let go = () => {};
      const held = new Promise<void>((r) => { go = r; });
      await page.unroute("**/api/memory{,/**}");
      await page.route("**/api/memory", async (r) => { await held; await r.fulfill({ status: 503, body: "" }); });
      await page.getByRole("button", { name: /map/i }).first().click();
      await page.locator(".kweb").waitFor();
      assert.doesNotMatch(await page.locator(".kweb-body").innerText(), /off|harness/i);
      go();
      await page.locator(".kweb").getByRole("alert").waitFor({ timeout: 5_000 });
      await page.unroute("**/api/memory");
      await page.locator(".kweb").getByRole("button", { name: "Try again" }).click();
      await page.locator(".kweb").getByRole("alert").waitFor({ state: "detached", timeout: 5_000 });
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
