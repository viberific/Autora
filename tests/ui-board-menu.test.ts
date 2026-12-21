/**
 * The board's right-click menu (src/components/panacea/BoardMenu.tsx), in a real browser: a right-click on the empty board
 * gives New, Open file and Add piece (View only once there is work to move around); New opens a blank file in its window,
 * or a native piece where the click was; Add piece opens the picker there; the keys and Escape work it. A right-click on a
 * piece is that piece's menu (tests/ui-surface-menu.test.ts).
 *
 * Needs a build (npm run build); New Spreadsheet needs the Office editors (node scripts/build-office.mjs) and is skipped
 * without them.
 *
 *   npx tsx tests/ui-board-menu.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { shrinkConversation, workspaceReady } from "./ui-workspace-ready";
import { pickControl } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("Board menu", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    await shrinkConversation(page);
    const area = (await page.locator(".pa-board").boundingBox())!;
    const spot = { x: area.x + area.width - 420, y: area.y + 120 };
    const menu = page.getByRole("menu", { name: "Board", exact: true });
    // An entry's words, without the shortcut shown beside it (S-S4).
    const top = () => menu.getByRole("menuitem").evaluateAll((els) => els.map((e) => (e.querySelector(":scope > span")?.textContent ?? (e as HTMLElement).innerText)));
    /** A point on the board with nothing over it: no work, no chrome, no conversation. */
    const emptySpot = async () => (await page.evaluate(() => {
      const r = document.querySelector(".pa-board")!.getBoundingClientRect();
      for (let y = r.top + 60; y < r.bottom - 60; y += 40) for (let x = r.left + 60; x < r.right - 60; x += 40) {
        const el = document.elementFromPoint(x, y) as HTMLElement | null;
        if (el && el.closest(".pa-board") && !el.closest(".pa-panel, .pa-surface, .pa-summon, .pa-chrome, .pw-engine, .conversation-flow")) return { x, y };
      }
      return null;
    }))!;
    const until = async (what: string, fn: () => Promise<boolean>, ms = 15_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(150); }
      throw new Error(`timed out: ${what}`);
    };

    await test("a right-click on the empty board gives New, Open a file… and Paste; no View or Save canvas with nothing to look at (S-C3)", async () => {
      await page.mouse.click(spot.x, spot.y, { button: "right" });
      await menu.waitFor();
      assert.deepEqual((await top()).map((t) => t.replace("›", "").trim()), ["New", "Open a file…", "Paste"]);
      // A control on the canvas is New, Think & data, Control…, with its key (S-C3, S-S4).
      await menu.getByRole("menuitem", { name: /^New/ }).hover();
      assert.equal(await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: /Control…/ }).locator("kbd").innerText(), "/", "Control… shows its key (S-S4)");
      const box = (await menu.boundingBox())!;
      assert.ok(Math.abs(box.x - spot.x) < 12 && Math.abs(box.y - spot.y) < 12, "at the pointer");
      // The chat beside the canvas scrolling (a reply arriving) leaves the menu open; only the board moving under it closes it.
      await page.evaluate(() => { const el = document.createElement("div"); el.style.cssText = "position:fixed;left:0;top:0;width:40px;height:40px;overflow:auto"; el.innerHTML = "<div style='height:400px'></div>"; document.body.append(el); el.scrollTop = 100; setTimeout(() => el.remove(), 500); });
      await sleep(300);
      assert.equal(await menu.count(), 1, "a scroll elsewhere on the page leaves it open");
    });

    await test("New opens beside it to the files and the native pieces; the keys work it and Escape puts it away", async () => {
      // The caret waits in Ask Autora at the menu's top; the down key reaches the entries.
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label")), "Ask Autora");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.replace("›", "").trim()), "New");
      await page.keyboard.press("ArrowRight");
      const sub = page.getByRole("menu", { name: "New", exact: true });
      await sub.waitFor();
      const items = (await sub.getByRole("menuitem").allInnerTexts()).map((t) => t.trim());
      // Four short groups (S-C3a, CV-8): the apps this server has are listed under their group; Board and Flowchart always.
      const want = ["Document", "Spreadsheet", "Slides", "Board", "Flowchart"];
      assert.deepEqual(items.filter((t) => want.includes(t)), want);
      for (const t of ["Image", "Video", "Music", "3D model", "Game"]) if (!items.includes(t)) console.log(`  note  New has no ${t}: that app is not here`);
      assert.ok(items.includes("Table…"), "Table starts a sentence to Autora");
      const heads = (await sub.locator("h5").allTextContents()).map((t) => t.trim());
      assert.equal(heads[0], "Write");
      assert.ok(heads.includes("Think & data"), heads.join(", "));
      const [m, n] = [(await menu.boundingBox())!, (await sub.boundingBox())!];
      assert.ok(n.x >= m.x + m.width - 2 || n.x + n.width <= m.x + 2, "beside the list, not over it");
      await until("the first entry focused", async () => (await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Document", 2000);
      await page.keyboard.press("ArrowLeft");
      assert.equal(await sub.count(), 0, "left closes the group");
      await page.keyboard.press("Escape");
      assert.equal(await menu.count(), 0);
    });

    await test("New, Board puts a board where the right-click was", async () => {
      await page.mouse.click(spot.x, spot.y, { button: "right" });
      await menu.getByRole("menuitem", { name: /New/ }).hover();
      await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Board", exact: true }).click();
      await page.waitForSelector(".pa-surface.is-board");
      assert.equal(await menu.count(), 0, "the menu goes");
    });

    await test("Control… opens the picker there; with work on the board, View appears and Show all frames it", async () => {
      await page.keyboard.press("Escape");
      const empty = await emptySpot();
      await page.mouse.click(empty.x, empty.y, { button: "right" });
      await menu.waitFor();
      const names = (await top()).map((t) => t.replace("›", "").trim());
      assert.ok(names.includes("View"), names.join(", "));
      // With work on the canvas it can be kept: Save canvas is in this menu, with its key (S-C3c, S-S4).
      assert.ok(names.includes("Save canvas"), names.join(", "));
      assert.match(await menu.getByRole("menuitem", { name: /Save canvas/ }).locator("kbd").innerText(), /S$/);
      await pickControl(page);
      await page.waitForSelector(".pa-summon");
      await page.keyboard.press("Escape");
      await page.mouse.click(empty.x, empty.y, { button: "right" });
      await menu.getByRole("menuitem", { name: /View/ }).hover();
      await page.getByRole("menu", { name: "View", exact: true }).getByRole("menuitem", { name: "Show all work" }).click();
      assert.equal(await menu.count(), 0);
    });

    await test("a right-click on a piece of work gives that piece's own menu, not the board's", async () => {
      const surface = (await page.locator(".pa-surface.is-board").boundingBox())!;
      await page.mouse.click(surface.x + surface.width / 2, surface.y + surface.height / 2, { button: "right" });
      await page.locator(".pa-board-menu-icons").waitFor();
      assert.equal(await page.locator(".pa-board-menu").getByRole("menuitem", { name: /^New/ }).count(), 0, "no New: it is the piece's");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".pa-board-menu").count(), 0);
    });

    if (fs.existsSync("dist/office/web/sheets/index.html")) {
      await test("New, Spreadsheet opens a blank workbook in the Sheets window, with no turn", async () => {
        const turns = app.seen.length;
        const empty = await emptySpot();
        await page.mouse.click(empty.x, empty.y, { button: "right" });
        await menu.getByRole("menuitem", { name: /New/ }).hover();
        await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Spreadsheet", exact: true }).click();
        await until("the Sheets window", async () => (await page.locator('.pw-engine[data-work="engine:sheets"]').count()) === 1, 40_000);
        assert.equal(app.seen.length, turns, "nothing was asked of the model");
      });
    } else console.log("  skip  New, Spreadsheet: the Office editors are not built");

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
