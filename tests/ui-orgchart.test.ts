/**
 * The organization chart as it is drawn: the lead at the top, centred over the page, with no line above it (a line
 * there says it reports to someone), and a phone's indented tree from the app's own phone width down.
 *
 *   npx tsx tests/ui-orgchart.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** Where the lead's card sits against the chart, and whether anything is drawn above it. */
const leadShape = (page: Page) => page.evaluate(() => {
  const chart = document.querySelector(".orgchart")!.getBoundingClientRect();
  const card = document.querySelector(".org-card.is-lead")!.getBoundingClientRect();
  const li = document.querySelector(".org-card.is-lead")!.closest("li")!;
  // Inline, not a named helper: tsx would wrap a named one in a function the page does not have.
  const lineAbove = ["::before", "::after"].some((pseudo) => {
    const s = getComputedStyle(li, pseudo);
    return s.display !== "none" && s.content !== "none" && (parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderLeftWidth) > 0 || parseFloat(s.borderRightWidth) > 0);
  });
  return { off: Math.round((card.left + card.width / 2) - (chart.left + chart.width / 2)), gap: Math.round(card.top - chart.top), lineAbove };
});

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") && !process.env.CI) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Org");
    const open = async (width: number) => {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${app.base}/?session=${s}&page=organization`);
      await page.waitForSelector(".org-card.is-lead");
      return page;
    };

    await test("on a desktop the lead is centred over the chart, with nothing drawn above it", async () => {
      for (const width of [1000, 720]) {
        const page = await open(width);
        const shape = await leadShape(page);
        assert.ok(Math.abs(shape.off) <= 4, `at ${width}px the lead is ${shape.off}px off the chart's centre`);
        assert.equal(shape.lineAbove, false, `at ${width}px a line is drawn above the lead`);
        assert.ok(shape.gap < 26, `at ${width}px the lead starts ${shape.gap}px down, as if a line led to it`);
        await page.close();
      }
    });

    await test("the tree turns into the phone's indented list at the app's phone width, not before", async () => {
      const tree = async (width: number) => {
        const page = await open(width);
        const shown = await page.evaluate(() => getComputedStyle(document.querySelector(".org-tap-hint")!).display !== "none");
        await page.close();
        return shown;
      };
      assert.equal(await tree(690), false, "690px is not a phone (lib/stage.ts)");
      assert.equal(await tree(680), true, "680px is a phone");
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
