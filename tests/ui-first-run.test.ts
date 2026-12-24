/**
 * The first minutes of a new Autora, in a real browser: nothing is connected, so the chat says what it needs and offers it, on a phone
 * as on a computer, and Settings shows how to connect something instead of the fine tuning of models that are not there.
 *
 * The server is given no vendor program to find (a signed-in Claude Code on the machine that runs the tests is not the test's), and
 * nothing is typed before it has said that nothing is connected. Needs a build (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-first-run.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function waitFor(what: string, ok: () => Promise<boolean>, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok().catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  Autora is not built (npm run build)"); return; }
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "autora-bin-"));
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const app = await startApp({ env: { PATH: `${bin}:/usr/bin:/bin`, AUTORA_AUTO_SUBSCRIPTIONS: "0" } });
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    await app.api("PATCH", "/api/settings", { provider: "auto", models: { local: "" }, base_urls: { local: "" } });
    const now = (await app.api("GET", "/api/settings")).body;
    assert.equal(now.active.connected, false, "nothing is connected");
    for (const id of ["claude-cli", "gemini-cli"]) assert.equal(now.catalog.find((c: { id: string }) => c.id === id).signed_in, false, `${id} is not signed in`);

    for (const [device, view] of [["a phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }], ["a phone on its side", { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }], ["a computer", { viewport: { width: 1440, height: 900 } }]] as const) {
      await test(`on ${device} the first thing said is what Autora needs, with the providers to choose from`, async () => {
        const context = await browser.newContext(view);
        const page = await context.newPage();
        // What the test runner's build wraps named functions in.
        await page.addInitScript("globalThis.__name = globalThis.__name || ((f) => f)");
        await page.goto(app.base);
        const card = page.locator(".setup");
        await card.waitFor({ timeout: 15_000 });
        const inView = () => page.evaluate(() => {
          const on = (e: Element | null) => { if (!e) return false; const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!at && (e === at || e.contains(at)); };
          return { title: on(document.querySelector(".setup h3")), first: on(document.querySelector(".setup-provider")) };
        });
        await waitFor("the card to be in view", async () => { const v = await inView(); return v.title && v.first; });
        assert.equal(await page.locator(".composer-connect:visible").count(), 0, "said once: the message box does not say it too");
        // A subscription has no box to put the caret in: its sign-in comes into view all the same.
        await card.getByRole("radio", { name: "Claude (subscription)" }).click();
        await waitFor("the sign-in to be in view", async () => card.locator(".setup-form .setup-hint").evaluate((e) => { const r = e.getBoundingClientRect(); return e.textContent!.includes("Claude") && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
        await card.getByRole("radio", { name: "OpenAI", exact: true }).click();
        const key = page.getByLabel("OpenAI API key");
        await waitFor("the key's box to be in view", async () => key.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
        await context.close();
      });
    }

    await test("on a phone the card can be folded away, and the message box then says how to get it back", async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await context.newPage();
      await page.goto(app.base);
      await page.locator(".setup").waitFor();
      await sleep(600);
      await page.touchscreen.tap(120, 160); // the canvas
      const connect = page.locator(".composer-connect");
      await waitFor("the message box to say it", async () => connect.isVisible());
      await connect.tap();
      await waitFor("the card again", async () => page.evaluate(() => { const e = document.querySelector(".setup h3")!; const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
      assert.match(page.url(), /^(?!.*page=config)/, "it stayed in the chat");
      await context.close();
    });

    await test("Settings shows how to connect something, and no fine tuning of models that are not there", async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto(`${app.base}/?page=settings`);
      await page.getByText("Which provider answers").waitFor();
      assert.equal(await page.locator(".auto-roles").count(), 0, "no Talk mode, Quick tasks… before there is a model for them");
      const row = page.locator(".prov-others").getByRole("button", { name: /^OpenAI/ });
      assert.ok(await row.isVisible(), "every provider is there to pick, the list already open");
      assert.equal(await page.getByText("is not installed on this host").count(), 0, "a program that is not here is not brought up by itself");
      await page.locator(".prov-others").getByRole("button", { name: /^Claude \(subscription\)/ }).click();
      await page.getByText("Claude Code is not installed on this host").first().waitFor();
      assert.match(await page.locator(".set-active").innerText(), /API key.*sign in to a subscription/s);
      await page.close();
    });
  } finally {
    await browser.close();
    await app.stop();
    fs.rmSync(bin, { recursive: true, force: true });
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
