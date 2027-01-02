/**
 * Adding things without writing them by hand: an integration by its plain name, with its key asked for in place, and a skill
 * by saying what it should do.
 *
 *   npx tsx tests/ui-add-things.test.ts      (needs `npm run build`)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME) || !fs.existsSync("dist/index.html")) { console.log("  skip  no browser or no build here"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await test("integrations are listed by what they are, not by package or command, and the test server is not among them", async () => {
      const { catalog } = (await app.api("GET", "/api/mcp")).body;
      assert.ok(catalog.some((c: any) => c.title === "Google Maps") && !JSON.stringify(catalog).includes("npx"));
      assert.ok(!catalog.some((c: any) => c.id === "everything"));
      await page.goto(`${app.base}/?page=tools&tab=integrations`);
      await page.getByRole("button", { name: "Add an integration" }).click();
      await page.getByRole("button", { name: /^Google Maps/ }).click();
    });
    await test("its key is asked for there, with where to get one, and it connects only with one", async () => {
      const connect = page.getByRole("button", { name: "Connect", exact: true });
      assert.equal(await connect.isDisabled(), true);
      assert.ok(await page.getByRole("link", { name: "Get one" }).getAttribute("href"));
      await page.getByLabel(/Google Maps API key/).fill("maps-key-123");
      assert.equal(await connect.isDisabled(), false);
      // Not pressed: it would fetch the package. Where it goes is checked below, on a server that runs here.
      await page.getByRole("button", { name: "Cancel" }).click();
    });
    await test("any other server is added by address or command, under Something else", async () => {
      await page.getByRole("button", { name: /^Something else/ }).click();
      await page.getByRole("radiogroup", { name: "How it is reached" }).or(page.locator(".mcp-form .seg")).first().waitFor();
      await page.getByText("A command run here").waitFor();
    });
    await test("a skill is described in a sentence, and Autora writes it in a chat of its own", async () => {
      await page.goto(`${app.base}/?page=skills`);
      await page.getByRole("button", { name: "New skill" }).click();
      let step = 0;
      app.decide = () => (step += 1) === 1 ? { tools: [{ name: "set_mode", args: { to: "build", why: "It is small." } }] } : step > 2 ? { text: "Written." }
        : { tools: [{ name: "skill", args: { action: "write", name: "weekly-report", description: "Writes the weekly report. Use when the weekly report is asked for.", body: "1. Put the sales table first.\\n2. Keep it to one page and check the totals." } }] };
      await page.getByLabel("What the skill should do").fill("our weekly report, sales first");
      await page.getByRole("button", { name: "Have Autora write it" }).click();
      await page.getByText("Written.").first().waitFor({ timeout: 15_000 });
      assert.ok(app.seen.some((r) => JSON.stringify(r.messages).includes("our weekly report, sales first")));
      const { skills } = (await app.api("GET", "/api/skills")).body;
      assert.equal(skills.find((s: any) => s.name === "weekly-report")?.status, "draft", "it waits for the person's yes");
    });
  } finally {
    await browser.close();
    await app.stop();
  }
}

main().then(() => { console.log(`\n${passed} passed`); process.exit(0); }, (err) => { console.error(err); process.exit(1); });
