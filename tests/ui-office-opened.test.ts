/**
 * What a document's window says about opening. One that opened is never said not to have (it was, twenty seconds after every
 * document opened: the timer that waits for the editor was not stopped by the editor answering), and one whose editor never
 * comes is said not to have opened, with a way to try again. The page's clock is moved on, so nothing waits twenty seconds.
 *
 * Needs the app and the Office editors built (npm run build; the editors come from scripts/build-office.mjs).
 *
 *   npx tsx tests/ui-office-opened.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Browser } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html") || !fs.existsSync("dist/office/web/docs/index.html")) {
  console.log("  skip  no browser, or the app or the Office editors are not built");
  process.exit(0);
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const app = await startApp();
  const browser: Browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  const window_ = async (comes: boolean) => {
    const id = await app.newSession("Opening");
    const res = await fetch(`${app.base}/api/sessions/${id}/new`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "docx" }) });
    assert.ok(res.ok, `a new document: ${res.status}`);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.clock.install();
    if (!comes) await page.route("**/office-app/**", (r) => r.abort());
    await page.goto(`${app.base}/?session=${id}`);
    await page.waitForSelector('.pw-engine[data-engine="pages"] iframe', { timeout: 20_000 });
    return page;
  };
  try {
    await test("a document that opened is not said, a while later, not to have opened", async () => {
      const page = await window_(true);
      const frame = page.frames().find((f) => f.url().includes("/office-app/"));
      assert.ok(frame);
      await frame.waitForFunction(() => document.documentElement.getAttribute("data-rail-scanned") === "1", undefined, { timeout: 30_000 });
      await page.clock.fastForward(60_000);
      await page.waitForTimeout(300);
      assert.deepEqual(await page.locator(".pw-engine .pdf-problem").allTextContents(), []);
      await page.close();
    });

    await test("one whose editor never comes is said not to have opened, and can be tried again", async () => {
      const page = await window_(false);
      assert.deepEqual(await page.locator(".pw-engine .pdf-problem").allTextContents(), []);
      await page.clock.fastForward(60_000);
      const said = page.locator('.pw-engine .pdf-problem[role="alert"]');
      await said.waitFor({ timeout: 5_000 });
      assert.match(await said.innerText(), /did not open\.\s*Reload/);
      await page.unroute("**/office-app/**");
      await said.getByRole("button", { name: "Reload" }).click();
      await said.waitFor({ state: "detached", timeout: 5_000 });
      await page.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
