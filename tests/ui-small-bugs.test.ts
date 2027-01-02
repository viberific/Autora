/**
 * Small things a person met, in a real browser (docs/REVIEW-2027-01.md): a finger held on a starter in Music opens the menu and
 * makes nothing (J-B8); opening an empty chat in two windows saves nothing (J-B10); a phone's conversation is never given a height
 * below nothing (J-B14).
 *
 *   npx tsx tests/ui-small-bugs.test.ts      (needs npm run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

const failed: string[] = [];
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  try {
    await test("an empty canvas opened in two windows is not saved by either", async () => {
      const s = await app.newSession("Nothing yet", "build");
      const puts: string[] = [];
      const open = async () => {
        const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
        page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith("/doc")) puts.push(r.postData() ?? ""); });
        await page.goto(`${app.base}/?session=${s}`);
        return page;
      };
      const pages = await Promise.all([open(), open()]);
      await sleep(4000);
      assert.deepEqual(puts, []);
      for (const p of pages) await p.context().close();
    });

    await test("going from page to page on a phone, the browser has nothing to say about heights", async () => {
      const s = await app.newSession("Here and there", "build");
      app.script.push({ text: "Hello." });
      await app.turn(s, "Hi", 30_000);
      const page: Page = await (await browser.newContext(phone)).newPage();
      const said: string[] = [];
      page.on("console", (m) => { if (/negative|-\d+(\.\d+)?px/i.test(m.text())) said.push(m.text()); });
      for (const to of ["&page=automations", "", "&page=config", ""]) { await page.goto(`${app.base}/?session=${s}${to}`); await sleep(1500); }
      assert.deepEqual(said, []);
      await page.context().close();
    });

    await test("a finger held on a starter in Music opens the menu, and makes no track", async () => {
      const s = await app.newSession("A song", "build");
      await app.api("POST", `/api/studio/${s}/open`, {});
      const page = await (await browser.newContext(phone)).newPage();
      await page.goto(`${app.base}/?session=${s}`);
      const starter = page.locator(".st-start", { hasText: "Melody" });
      await starter.waitFor({ timeout: 20_000 });
      await sleep(1200);
      const box = (await starter.boundingBox())!, cdp = await page.context().newCDPSession(page);
      const at = [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
      await sleep(900);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(600);
      const tracks = async () => ((await app.api("GET", `/api/studio/${s}/project`)).body.project?.tracks ?? []).length;
      assert.ok(await page.locator(".pa-board-menu").count(), "the menu is open");
      assert.equal(await starter.count(), 1, "the starters are still there");
      assert.equal(await tracks(), 0);
      await page.touchscreen.tap(195, 90);
      await sleep(400);
      await starter.tap();
      await starter.waitFor({ state: "detached", timeout: 4000 });
    });
  } finally { await browser.close(); await app.stop(); }
  console.log(`\n${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
void main().catch((err) => { console.error(err); process.exit(1); });
