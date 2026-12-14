/**
 * Linking two pieces from the node, by the one table of what accepts what (src/lib/panacea/accepts.ts, S-L1, S-L6), in a
 * real browser: a spreadsheet's node is there although a sheet sends no copy, a line dragged from it lights the document
 * (a live pair) and letting go there joins them, so the sheet's table shows in the document and follows it (S-L2); the
 * node's list offers the same as "Show live in".
 *
 * Needs the app and the Office editors built; skips without them.
 *
 *   npx tsx tests/ui-panacea-link.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const guard = (req: { system: string }) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : null);
async function until(what: string, fn: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(200); }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("link", "build");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [
      { name: "office_create", args: { type: "xlsx", name: "budget", csv: "Item,Cost\nPaper,12\nInk,30\n", header: true } },
      { name: "office_create", args: { type: "docx", name: "report", markdown: "# Report\n\nThe costs are below.\n" } },
    ] } : { text: "Done." });
    await app.turn(s, "make a budget and a report", 180_000);
    app.decide = null;

    const page: Page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await page.goto(`${app.base}/?session=${s}`);
    const sheet = page.locator('.pw-engine[data-work="engine:sheets"]');
    const doc = page.locator('.pw-engine[data-work="engine:pages"]');
    await until("both windows", async () => (await sheet.count()) === 1 && (await doc.count()) === 1, 60_000);
    await sleep(2500);
    // Both in view: the dock's Show all work frames them.
    await page.getByRole("button", { name: "Show all work" }).first().click();
    await sleep(2500);
    const joins = async () => ((await (await fetch(`${app.base}/api/panacea/${s}/doc`)).json()) as { doc: { joins?: Array<{ from: string; to: string }> } }).doc.joins ?? [];

    await test("a sheet has a node although it sends no copy, and dragging it onto the document joins them live (S-L1, S-L2)", async () => {
      await sheet.hover();
      const dot = sheet.locator(".pw-handle .pa-link-dot");
      await dot.waitFor({ state: "attached", timeout: 5000 });
      assert.match(await dot.getAttribute("aria-label") ?? "", /live in another window/);
      const a = (await dot.boundingBox())!;
      const b = (await doc.boundingBox())!;
      // Up from the piece to its handle, as a hand goes: the handle stays while the pointer crosses the gap to it.
      const sb = (await sheet.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, sb.y + 30);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.move(a.x + 40, a.y + 40, { steps: 4 });
      // Its top right: the chat may sit over its lower left.
      await page.mouse.move(b.x + b.width * 0.8, b.y + 40, { steps: 12 });
      assert.equal(await doc.getAttribute("data-link"), "over", "the document lights as the line comes over it");
      await page.mouse.up();
      await until("the join", async () => (await joins()).some((j) => j.from === "engine:sheets" && j.to === "engine:pages"), 10_000);
      await until("the line between them", async () => (await page.locator(".pa-joins line, .pa-joins path, .pa-joins polygon").count()) > 0, 10_000);
    });

    await test("the node's list offers the document under Show live in; picking it again is the same join, not a second (S-L1a)", async () => {
      const dot = sheet.locator(".pw-handle .pa-link-dot");
      const a = (await dot.boundingBox())!, sb = (await sheet.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, sb.y + 30);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.up();
      const menu = page.getByRole("menu", { name: "Link to" });
      await menu.waitFor({ timeout: 5000 });
      assert.match(await menu.innerText(), /Show live in/i);
      await menu.getByRole("menuitem").first().click();
      await sleep(800);
      assert.equal((await joins()).length, 1);
    });
    await page.close();
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
  process.exit(0);
}
main().catch((err) => { console.error(err); process.exit(1); });
