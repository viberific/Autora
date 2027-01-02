/** Settings: every tab in plain words, nothing that moves under the pointer, and no choice that harms the conversation. */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1680, height: 950 } });
    const tab = (name: string) => page.locator('.page-host [role="tab"]').filter({ hasText: name });
    await page.goto(`${app.base}/?page=config`);
    await tab("Model").waitFor();

    await test("every tab stands still as they are gone through, and none is written in code", async () => {
      const at = new Set<string>();
      for (const name of ["Model", "Keys", "Voice & alerts", "Appearance"]) {
        await tab(name).click();
        await sleep(300);
        const box = (await tab("Model").boundingBox())!, card = (await page.locator(".page-host .set-card, .page-host .sched-body > *").first().boundingBox())!;
        at.add(`${Math.round(box.y)} ${Math.round(card.y)}`);
        const words = await page.locator("#set-panel").innerText();
        assert.doesNotMatch(words, /—/, `${name}: no long dash`);
      }
      assert.equal(at.size, 1, `the tabs and the first card keep their place: ${[...at].join(" / ")}`);
    });

    await test("Keys asks only for a key where there is one: a subscription is signed in to, under Model", async () => {
      await tab("Keys").click();
      const words = await page.locator("#set-panel .set-card").first().innerText();
      assert.match(words, /OpenAI/);
      assert.doesNotMatch(words, /subscription/i);
    });

    await test("Tools holds all three: an old link to Settings' Tools or to Integrations opens its section there", async () => {
      for (const [old, name] of [["config&tab=tools", "Computer & web"], ["mcp", "Integrations"], ["tools", "Canvas"]] as const) {
        await page.goto(`${app.base}/?page=${old}`);
        await tab(name).waitFor();
        assert.equal(await tab(name).getAttribute("aria-selected"), "true", old);
        await sleep(400);
        // A name to type (a variable, a command, a path) is in capitals or in code; a tool's own name is neither.
        assert.doesNotMatch(await page.locator(".system-body").innerText(), /\b(browser_\w+|run_background|memory_\w+|edit_file)\b|—/, "no tool names, no long dash");
      }
      await tab("Integrations").click();
      await page.reload();
      await tab("Integrations").waitFor();
      assert.equal(await tab("Integrations").getAttribute("aria-selected"), "true", "a reload stays on the section");
    });

    await test("a change says it is saved, for a moment", async () => {
      await tab("Computer & web").click();
      const field = page.locator(".limit-grid input").first();
      await field.fill("4");
      const said = page.locator(".save-state");
      await said.getByText("Saved").waitFor({ timeout: 5_000 });
      await said.waitFor({ state: "hidden", timeout: 5_000 });
      assert.equal((await (await fetch(`${app.base}/api/settings`)).json()).loop.warnAt, 4);
    });

    await test("a look chosen just before the page goes is the one it comes back in", async () => {
      for (const mode of ["Light", "Dark", "Light", "Dark", "Light"]) {
        await page.goto(`${app.base}/?page=config`);
        // Pressed and gone in one breath, as a reload straight after is.
        await page.locator(`.mode-switch button[aria-label="${mode}"]`).evaluate((b) => { (b as HTMLElement).click(); location.reload(); });
        await page.waitForLoadState("load");
        await sleep(600);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), mode.toLowerCase());
        assert.equal((await (await fetch(`${app.base}/api/settings`)).json()).appearance.mode, mode.toLowerCase());
      }
    });

    await test("widgets an older Autora had pinned to the corners do not squeeze the conversation away", async () => {
      await app.api("PATCH", "/api/settings", { appearance: { column: "fill", dock: { tl: "system", tr: "usage", bl: "sessions", br: "mind" } } });
      const id = await app.newSession("Corners", "build");
      app.script.push({ text: "Hello there, this is the answer." });
      await app.turn(id, "hello");
      await page.goto(`${app.base}/?session=${id}`);
      const answer = page.getByText("Hello there, this is the answer.").last();
      await answer.waitFor();
      assert.ok((await answer.boundingBox())!.width > 180, "the answer has the column's width");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
