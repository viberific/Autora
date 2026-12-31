/**
 * The line under the thread while the agent works, opened on a phone, in a real browser on the built app: what it opens is
 * read whole under the line at every height of the sheet. At half, where the turn's steps are put away, the box was put
 * away with them but still drawn (its own entrance animation outranked the opacity that hid it): a 22px sliver pulled up
 * over the line, both lines of words cut (Brian's screenshot, 2026-12-31).
 *
 *   npx tsx tests/ui-phone-working.test.ts      (needs npm run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const s = await app.newSession("Working", "build");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem("autora.chat.sheet", "half"); } catch { /* none */ } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]', { timeout: 20_000 });

    let step = 0;
    app.decide = () => {
      step += 1;
      return step === 1 ? { tools: [{ name: "terminal", args: { command: "sleep 12; echo done" } }] } : { text: "Finished." };
    };
    await page.fill('textarea[aria-label="Ask Autora"]', "Make a 3d 2 stroke engine.");
    await page.keyboard.press("Control+Enter");
    await app.until(s, (ev) => ev.some((e) => e.kind === "tool.call"), "the slow step to start");
    await page.waitForSelector(".conversation-flow.is-half .working-top");

    /** Where the line, its box and the box's words are, and what of the box can be seen. */
    // A string, not a function: tsx would wrap the named function inside in a helper the page does not have.
    const look = () => page.evaluate(`(() => {
      const at = (q) => document.querySelector(q).getBoundingClientRect();
      const peek = document.querySelector(".working-peek"), words = peek.lastElementChild.getBoundingClientRect(), box = at(".working-peek");
      return {
        lineFoot: at(".working-top").bottom, top: box.top, foot: box.bottom, wordsTop: words.top, wordsFoot: words.bottom,
        listFoot: at(".conversation-flow .thread").bottom, opacity: Number(getComputedStyle(peek).opacity),
      };
    })()`) as Promise<{ lineFoot: number; top: number; foot: number; wordsTop: number; wordsFoot: number; listFoot: number; opacity: number }>;
    const readable = async (where: string) => {
      const b = await look(), seen = JSON.stringify(b);
      assert.equal(b.opacity, 1, `${where}: shown (${seen})`);
      assert.ok(b.top >= b.lineFoot, `${where}: the box is under the line, not over it (${seen})`);
      assert.ok(b.wordsFoot - b.wordsTop > 8 && b.wordsTop >= b.top && b.wordsFoot <= b.foot, `${where}: its words are not cut (${seen})`);
      assert.ok(b.foot <= b.listFoot + 1, `${where}: it is in view over the message box (${seen})`);
    };

    await test("opened at half, what the agent is doing is read whole, under its line", async () => {
      await page.locator(".working-top").tap();
      await page.waitForSelector(".working-peek");
      await sleep(600);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
      await readable("half");
    });

    await test("and the same with the sheet pulled to full, and back at half", async () => {
      for (const [key, cls] of [["End", "is-full"], ["ArrowDown", "is-half"]]) {
        await page.evaluate(() => document.querySelector<HTMLElement>(".conversation-flow__handle")!.focus({ preventScroll: true }));
        await page.keyboard.press(key);
        await page.waitForSelector(`.conversation-flow.${cls}:not([data-gliding])`);
        await sleep(900);
        await readable(cls);
      }
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
