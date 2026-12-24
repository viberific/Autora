/** Words for Autora typed in a piece's menu, when they do not arrive: they come back to the message box instead of being lost with the menu. */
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
    await app.api("POST", `/api/studio/${s}/open`);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    let down = true;
    await page.route("**/api/sessions/*/message", (r) => (down ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    await page.goto(`${app.base}/?session=${s}`);
    const box = page.locator('textarea[aria-label="Ask Autora"]');
    const ask = async (words: string) => {
      const at = (await page.locator('.pw-engine[data-engine="studio"]').boundingBox())!;
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2, { button: "right" });
      await page.locator(".pa-board-menu-ask input").fill(words);
      await page.keyboard.press("Enter");
    };
    await page.locator('.pw-engine[data-engine="studio"]').waitFor({ timeout: 30_000 });
    await sleep(1500);

    await test("the words come back to the box, and a line says why", async () => {
      await ask("give the chorus a soft choir");
      await page.waitForFunction(() => /soft choir/.test((document.querySelector('textarea[aria-label="Ask Autora"]') as HTMLTextAreaElement)?.value), undefined, { timeout: 5_000 });
      assert.equal(await box.inputValue(), "give the chorus a soft choir");
      await page.getByText(/not sent/).first().waitFor({ timeout: 3_000 });
    });

    await test("they go under what is already being written there, which is kept", async () => {
      await box.fill("half a thought");
      await ask("and a slower intro");
      await page.waitForFunction(() => /slower intro/.test((document.querySelector('textarea[aria-label="Ask Autora"]') as HTMLTextAreaElement)?.value), undefined, { timeout: 5_000 });
      assert.equal(await box.inputValue(), "half a thought\nand a slower intro");
    });

    await test("words that arrive leave the box alone", async () => {
      down = false;
      await ask("louder drums");
      await page.getByText("louder drums").first().waitFor({ timeout: 10_000 });
      assert.equal(await box.inputValue(), "half a thought\nand a slower intro");
    });

    await test("while Autora does not answer the box says so, a refusal in JSON breaks nothing, and the chat comes by itself", async () => {
      const late = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const broke: string[] = [];
      late.on("pageerror", (e) => broke.push(e.message));
      let away = true;
      await late.route(/\/api\//, (r) => (away ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"starting"}' }) : r.continue()));
      await late.routeWebSocket(/.*/, (ws) => { if (away) void ws.close(); else ws.connectToServer(); });
      await late.goto(`${app.base}/?session=${s}`);
      await late.getByRole("status").getByText(/not answering/).waitFor({ timeout: 10_000 });
      assert.equal(await late.getByText("Untitled session").count(), 0, "a chat that has not been read yet is not called untitled");
      away = false;
      await late.getByText("louder drums").first().waitFor({ timeout: 20_000 });
      await late.getByText(/not answering/).waitFor({ state: "detached", timeout: 3_000 });
      assert.deepEqual(broke, []);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
