/**
 * The message box, in a real browser: each chat has its own, a reload keeps it, and a button that starts a sentence or a
 * command never takes what was being written (docs/REVIEW-2027-01.md, J-B6, J-B7, J-B9, J-B12, J-B13, J-B15, J-U20).
 *
 * Needs a build (npm run build) and a browser.
 *
 *   npx tsx tests/ui-message-box.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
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
  const errors: string[] = [];
  try {
    const a = await app.newSession("Harvest supper", "build"), b = await app.newSession("Village fair", "build");
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on("pageerror", (e) => errors.push(e.message));
    const box = page.locator("textarea.composer-input, .composer textarea").first();
    const go = (title: string) => page.locator(".rail-recent-row", { hasText: title }).click();
    const has = async (words: string) => {
      for (let i = 0; i < 40 && (await box.inputValue()) !== words; i++) await sleep(100);
      assert.equal(await box.inputValue(), words);
    };

    app.script.push({ text: "Three tents, then." }); // so the header has a model to name
    await app.turn(a, "Hello", 30_000);
    await page.goto(`${app.base}/?session=${a}`);
    await box.waitFor();

    await test("each chat has its own words, and a reload keeps them", async () => {
      await box.fill("Order the tents for Saturday");
      await go("Village fair");
      await has("");
      await box.fill("Ask about the band");
      await go("Harvest supper");
      await has("Order the tents for Saturday");
      await page.reload();
      await has("Order the tents for Saturday");
      await go("Village fair");
      await has("Ask about the band");
    });

    await test("a file waits in the chat it was added to", async () => {
      await page.locator('input[type="file"]').first().setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("three tents") });
      const chip = page.locator(".composer").getByText("plan.txt").first();
      await chip.waitFor();
      await go("Harvest supper");
      await has("Order the tents for Saturday");
      assert.equal(await chip.count(), 0, "not in the other chat");
      await go("Village fair");
      await chip.waitFor();
    });

    await test("a button that starts a sentence puts it under what is there", async () => {
      await go("Harvest supper");
      await has("Order the tents for Saturday");
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("autora:draft", { detail: "Make me an app that " })));
      await has("Order the tents for Saturday\nMake me an app that ");
      await box.fill("Order the tents for Saturday");
    });

    await test("the model's name opens the models, and gives the words back", async () => {
      await page.locator(".chat-model").first().click();
      await has("/model ");
      await box.press("Escape");
      await box.fill("");
      await has("Order the tents for Saturday");
    });

    await test("a refused message says why, and its words come back", async () => {
      await page.route("**/message", (r) => r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "The disk is full." }) }));
      await box.press("Enter");
      await page.getByText("The disk is full. Your message was not sent.").waitFor();
      await has("Order the tents for Saturday");
      await page.unroute("**/message");
    });

    await test("/retry sends the files again too", async () => {
      await go("Village fair");
      await has("Ask about the band");
      await box.press("Enter");
      await has("");
      await sleep(1500);
      const sent = page.waitForRequest((r) => r.url().endsWith("/message") && r.method() === "POST");
      await box.fill("/retry");
      await box.press("Enter");
      const body = (await sent).postDataJSON() as { text: string; attachments?: unknown[] };
      assert.match(body.text, /Ask about the band/);
      assert.equal(body.attachments?.length, 1);
    });

    await test("a press that did not work says so", async () => {
      await page.route("**/reaction", (r) => r.abort());
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("autora:trouble", { detail: "Your reaction was not saved." })));
      await page.getByRole("alert").getByText("Your reaction was not saved.").waitFor();
      await page.getByRole("alert").getByRole("button", { name: "OK" }).click();
    });

    await test("the tab names the page that is open", async () => {
      await page.goto(`${app.base}/?session=${a}&page=automations`);
      await page.waitForFunction(() => document.title.includes("Automations"));
    });

    await test("a link to a chat that is gone says so, and the address is put right", async () => {
      await page.goto(`${app.base}/?session=session-not-here`);
      await page.getByText("That chat is not here any more").waitFor();
      assert.ok([a, b].some((id) => page.url().endsWith(`?session=${id}`)), page.url());
    });

    await test("nothing of an incognito chat is kept in the browser", async () => {
      await page.goto(`${app.base}/?session=${a}`);
      await box.waitFor();
      await page.evaluate(() => localStorage.removeItem("autora-drafts"));
      await page.getByRole("button", { name: "New incognito chat" }).click();
      await page.getByRole("button", { name: "Leave the incognito chat" }).waitFor();
      await box.fill("a secret");
      await sleep(600);
      assert.ok(!(await page.evaluate(() => localStorage.getItem("autora-drafts") ?? "")).includes("secret"));
    });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.stop(); }
  console.log(`\n${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
void main().catch((err) => { console.error(err); process.exit(1); });
