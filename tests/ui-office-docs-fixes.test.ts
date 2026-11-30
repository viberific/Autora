/**
 * Pages, the things a test drive found still broken (2026-11-30), in a real browser with the real editor:
 *  - the editor's own floating "Ask AI" is not on the page when words are picked (Ask Autora, in the card, is the one way);
 *  - Bullets and Numbering are lit only when the caret is in a list of that kind, and say so as aria-pressed;
 *  - the spill chevron is not drawn when nothing waits behind it, and opens a list of what does when something does;
 *  - Font, Font size, Table, Picture, Page break, Comment and the Ruler are tools;
 *  - on a phone the document's name is a field wide enough to read and renaming it renames the document, and the zoom pill's
 *    buttons are fingertip-sized, even scaled down by the board.
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without a browser.
 *
 *   npx tsx tests/ui-office-docs-fixes.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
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
const editorOf = (page: Page): Frame | undefined => page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/office-app/"));

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/docs/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("docs", "build");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [{ name: "office_create", args: { type: "docx", name: "memo", markdown: "# Memo\n\nHello team.\n" } }] } : { text: "Done." });
    await app.turn(s, "go", 120_000);
    app.decide = null;

    const open = async (width: number, phone: boolean) => {
      const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
      await page.goto(`${app.base}/?session=${s}`);
      await page.waitForSelector(".office-window");
      if (phone) { await page.waitForSelector('.office-window [aria-label="Edit"]', { timeout: 40_000 }); await page.click('.office-window [aria-label="Edit"]'); }
      await until("the editor's frame", async () => !!editorOf(page), 40_000);
      const frame = editorOf(page)!;
      await frame.waitForSelector("#autora-rail", { state: "attached", timeout: 40_000 });
      await frame.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
      await sleep(800);
      return { page, frame };
    };
    const tool = (frame: Frame, id: string, attr: string) => frame.evaluate(`(() => { var b = document.querySelector('#autora-rail [data-tool="${id}"]'); return b ? (${JSON.stringify(attr)} === "on" ? b.classList.contains("on") : b.getAttribute(${JSON.stringify(attr)})) : null; })()`);
    const press = (frame: Frame, id: string) => frame.evaluate(`document.querySelector('#autora-rail [data-tool="${id}"]').click()`);

    {
      const { page, frame } = await open(1440, false);

      await test("the editor's own floating Ask AI is never drawn when words are picked", async () => {
        await frame.click(".ProseMirror p");
        await page.keyboard.press("Control+A");
        await sleep(800);
        const drawn = await frame.evaluate(`[...document.querySelectorAll(".ai-ask-trigger, .ai-ask-pop")].filter(function (e) { var r = e.getBoundingClientRect(); return getComputedStyle(e).display !== "none" && r.width > 0; }).length`);
        assert.equal(drawn, 0);
      });

      await test("plain text lights neither Bullets nor Numbering, and each lights only once used", async () => {
        await frame.click(".ProseMirror p");
        await sleep(700);
        for (const id of ["bullets", "numbering"]) {
          assert.equal(await tool(frame, id, "on"), false, `${id} is off on plain text`);
          assert.equal(await tool(frame, id, "aria-pressed"), "false", `${id} says so`);
        }
        await press(frame, "bullets");
        await until("Bullets on", async () => (await tool(frame, "bullets", "aria-pressed")) === "true");
        assert.equal(await tool(frame, "numbering", "aria-pressed"), "false", "Numbering stays off in a bulleted list");
        await press(frame, "numbering");
        await until("Numbering on", async () => (await tool(frame, "numbering", "aria-pressed")) === "true");
        assert.equal(await tool(frame, "bullets", "aria-pressed"), "false", "and Bullets goes off when Numbering takes the paragraph");
        await press(frame, "numbering");
        await until("Numbering off", async () => (await tool(frame, "numbering", "aria-pressed")) === "false");
      });

      await test("Font, Font size, Table, Picture, Page break, Comment and Ruler are tools", async () => {
        await frame.click(".ProseMirror p");
        await page.keyboard.press("Control+A");
        await sleep(600);
        for (const id of ["fontfamily", "fontsize", "table", "picture", "pagebreak", "comment", "ruler"]) {
          assert.equal(await tool(frame, id, "data-need"), "1", `${id} is on the bar for words that are picked`);
        }
      });

      await test("the Ruler tool shows and hides the ruler", async () => {
        const rulers = () => frame.evaluate(`document.querySelectorAll(".ruler").length`) as Promise<number>;
        const before = await rulers();
        await press(frame, "ruler");
        await until("the ruler to change", async () => (await rulers()) !== before);
        await sleep(1200); // the bar is still putting the View tab away: a press now is ignored, as a second tap on a busy tool is
        await press(frame, "ruler");
        await until("the ruler to change back", async () => (await rulers()) === before);
      });

      await test("the Font tool opens the editor's own list of fonts", async () => {
        await frame.click(".ProseMirror p");
        await page.keyboard.press("Control+A");
        await sleep(500);
        await press(frame, "fontfamily");
        await until("the font list", async () => (await frame.evaluate(`(() => { var m = document.querySelector(".rb-font-family-menu"); return !!m && getComputedStyle(m).visibility === "visible" && m.getBoundingClientRect().width > 0; })()`)) === true);
        await page.keyboard.press("Escape");
      });
      await page.close();
    }

    {
      const { page, frame } = await open(390, true);

      await test("on a phone the spill chevron is not drawn while nothing waits behind it", async () => {
        const shown = await frame.evaluate(`(() => { var b = document.getElementById("autora-spill"); return !!b && getComputedStyle(b).display !== "none" && b.getBoundingClientRect().width > 0; })()`);
        assert.equal(shown, false, "the bar holds everything, so there is no chevron");
      });

      await test("on a phone the zoom pill's buttons are fingertip-sized, even scaled down by the board", async () => {
        const sizes = await frame.evaluate(`[...document.querySelectorAll("#autora-docs-zoom button")].map(function (b) { var r = b.getBoundingClientRect(); return [r.width, r.height]; })`) as number[][];
        assert.equal(sizes.length, 3);
        /* In the editor's own page the pill is drawn at its CSS size; the board then scales the whole window (about 0.85), so these must be
           big enough that what is on the screen is still over a fingertip's 32px. */
        for (const [w, h] of sizes) assert.ok(w >= 40 && h >= 40, `${Math.round(w)}x${Math.round(h)} is a fingertip even at 0.85 scale`);
      });

      await test("on a phone the document's name is a field that can be read, and typing a new one renames the document", async () => {
        const input = page.locator(".office-window .office-title");
        const box = await input.boundingBox();
        assert.ok(box && box.width >= 96, `the name has room to be read (${Math.round(box?.width ?? 0)}px)`);
        await input.fill("Launch plan");
        await input.press("Enter");
        await until("the window to carry the new name", async () => {
          const wins = (await app.api("GET", `/api/officedesk/${s}`)).body.windows as { kind: string; name: string }[];
          return wins.find((w) => w.kind === "docx")?.name === "Launch plan.docx";
        });
        await until("the field to show it", async () => (await input.inputValue()) === "Launch plan");
      });

      await page.close();

      /* A narrow phone cannot hold every tool a selection needs: what does not fit waits behind the chevron, named. */
      const narrow = await open(300, true);
      await test("on a narrow phone the chevron shows what did not fit and opens it", async () => {
        await narrow.frame.click(".ProseMirror p");
        await narrow.page.keyboard.press("Control+A");
        await until("the chevron", async () => (await narrow.frame.evaluate(`(() => { var b = document.getElementById("autora-spill"); return !!b && getComputedStyle(b).display !== "none" && b.getBoundingClientRect().width > 0; })()`)) === true);
        await narrow.frame.evaluate(`document.getElementById("autora-spill").click()`);
        await narrow.frame.waitForSelector("#autora-spill-pop .ar-spill-row", { timeout: 5000 });
        assert.ok((await narrow.frame.locator("#autora-spill-pop .ar-spill-row").count()) >= 1, "the list names what is behind it");
      });
      await narrow.page.close();
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
