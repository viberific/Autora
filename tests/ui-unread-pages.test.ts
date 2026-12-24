/**
 * A page whose list cannot be read says so and offers Try again; it never says there is nothing ("No skills yet", "Nothing has
 * broken"), never takes the server's refusal for the list, and the line goes once the list has come.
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

/** Each page, and what it must not claim while it does not know. */
const PAGES: Record<string, RegExp> = {
  sessions: /No (chats|sessions)/i, artifacts: /Nothing (here|yet)|No files/i, notebooks: /No notebooks/i, automations: /Nothing scheduled/i, code: /\bSaved\b/, mind: /Nothing remembered|Memory is off/,
  skills: /No skills yet/, organization: /No agents/, threads: /Nothing posted/, tools: /Switched off/, integrations: /None (yet|added)/i,
  system: /not connected|Nothing has broken|no servers added|Nothing used yet|No turns scored/,
};

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    await Promise.all([0, 1, 2].map(async (lane) => {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      let down = true;
      await page.route(/\/api\//, (r) => (down && r.request().method() === "GET" ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"starting"}' }) : r.continue()));
      for (const id of Object.keys(PAGES).filter((_, i) => i % 3 === lane)) {
        await test(`${id}: says it could not be read, and Try again brings it`, async () => {
          down = true;
          await page.goto(`${app.base}/?page=${id}`);
          const line = page.getByRole("alert").filter({ hasText: /could not be read/ });
          await line.first().waitFor({ timeout: 15_000 });
          assert.doesNotMatch(await page.locator(".page-host").innerText(), PAGES[id]!);
          down = false;
          // Integrations has two parts, each read on its own.
          for (const again = line.first().getByRole("button", { name: "Try again" }), end = Date.now() + 10_000; await line.count(); await page.waitForTimeout(200)) {
            assert.ok(Date.now() < end, "the line goes once the list has come");
            await again.click({ timeout: 2_000 }).catch(() => undefined);
          }
          assert.doesNotMatch(await page.locator(".page-host").innerText(), /could not be read|Could not load/i);
        });
      }
    }));
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
