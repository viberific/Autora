/**
 * Settings, System, Addresses in a real browser: a domain typed there is saved and in force, a value the server's
 * environment sets is shown as such, and a refusal is said in the card (server/addresses.ts, AddressesCard.tsx).
 *
 * Needs a build (npm run build) and a browser.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no configured browser here"); return; }
  if (!fs.existsSync(path.join("dist", "index.html"))) { console.log("  skip  no app build here"); return; }
  const app = await startApp({ env: { AUTORA_LAN_HOST: "box.example.com" } });
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    await page.goto(`${app.base}/?page=system&tab=host`);
    const card = page.locator("section.set-card", { has: page.locator("h3", { hasText: "Addresses" }) });
    await card.waitFor({ timeout: 15_000 });

    await card.getByText("Also set by the server's environment: box.example.com.").waitFor();
    console.log("  ok  a value the environment sets is shown as the environment's");

    const domains = card.getByRole("textbox", { name: "Your own domains" });
    await domains.fill("Autora.Example.org, home.example.org");
    await domains.press("Enter");
    // The field takes the saved names from the PUT's own answer: waited for there, since the server has saved them a
    // moment before the page has read that answer.
    const saved = "autora.example.org, home.example.org";
    for (let i = 0; i < 50 && (await domains.inputValue()) !== saved; i++) await page.waitForTimeout(100);
    assert.equal(await domains.inputValue(), saved, "the field shows the names as saved");
    assert.deepEqual((await app.api("GET", "/api/addresses")).body.effective.allowedHosts, ["autora.example.org", "home.example.org"]);
    console.log("  ok  domains typed in the card are saved, cut down to the name, and in force");

    await domains.fill("not a name");
    await domains.press("Enter");
    await card.getByRole("alert").filter({ hasText: "not a domain name" }).waitFor();
    assert.equal(await domains.inputValue(), "autora.example.org, home.example.org", "a refused value goes back to what is saved");
    console.log("  ok  a refusal is said in the card, and the field goes back");
  } finally {
    await browser.close();
    await app.stop();
  }
}

await main();
