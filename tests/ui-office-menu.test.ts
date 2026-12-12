/**
 * Sheets' right-click menu (docs/PANACEA-SPEC.md S-M2, S-M7; office/shim/rail.js, office/patches/0004): in the real
 * editor, a right-click in a cell gives the same menu as Documents, and not the grid's own long menu: the launcher with the
 * caret in it, ten quick icons in two rows of five (Bold, Italic, Underline, Cell colour, AutoSum and Save among them), and
 * All commands holding Sheets' own groups, File among them. A plain click in a cell brings up nothing; a typed command is
 * pressed with Enter; Ctrl+B with nothing typed goes to the sheet; Escape, a click elsewhere or a wheel puts it away.
 *
 * Needs the app and the Office editors built (npm run build, then node scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu.test.ts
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
const SHEETS = { name: "office_create", args: { type: "xlsx", name: "pets", rows: [["Breed", "Weight"], ["Beagle", 10.5], ["Collie", 22]] } };

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/office/web/sheets/index.html")) { console.log("  skip  the Office editors are not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const s = await app.newSession("sheets", "build");
    let n = 0;
    app.decide = (req) => guard(req) ?? (n++ === 0 ? { tools: [SHEETS] } : { text: "Done." });
    await app.turn(s, "go", 120_000);
    app.decide = null;
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".office-window");
    await until("the editor's frame", async () => !!editorOf(page), 40_000);
    const frame = editorOf(page)!;
    await frame.waitForSelector("#autora-rail", { state: "attached", timeout: 40_000 });
    await until("the editor to read its ribbon", async () => (await frame.evaluate(() => document.documentElement.getAttribute("data-rail-scanned"))) === "1", 60_000);
    // A cell of the grid, on the page: the frame's grid, a little in from its top-left.
    const grid = await frame.evaluate(() => { const r = document.querySelector("#univer-container")!.getBoundingClientRect(); return { x: r.left, y: r.top }; });
    const frameBox = (await (await frame.frameElement()).boundingBox())!;
    const cell = { x: frameBox.x + grid.x + 160, y: frameBox.y + grid.y + 110 };
    const menuOpen = () => frame.evaluate(() => !!document.querySelector("#autora-pmenu .pm-panel"));
    /** The groups at the root of the menu, or under the group that is open at `depth`. */
    const groupsAt = (depth: number) => frame.evaluate((d) => [...document.querySelectorAll(`#autora-pmenu .pm-panel[data-depth="${d}"] .pm-group`)].map((b) => (b as HTMLElement).dataset.group), depth);
    const rightClick = async () => {
      await page.mouse.click(cell.x, cell.y, { button: "right" });
      await until("the menu", menuOpen, 5_000);
    };

    await test("a click in a cell brings nothing up: no tool card pops up on a pick", async () => {
      await page.mouse.click(cell.x, cell.y);
      await sleep(400);
      await page.keyboard.press("Shift+ArrowDown");
      await sleep(300);
      assert.notEqual(await frame.evaluate(() => document.getElementById("autora-rail")?.getAttribute("data-open")), "1", "the card stays away");
      assert.equal(await menuOpen(), false);
      await page.mouse.click(cell.x, cell.y);
    });

    await test("a right-click in a cell gives the Documents menu, not the grid's own", async () => {
      await rightClick();
      assert.equal(await frame.evaluate(() => document.activeElement?.className), "pm-launch-in", "the caret waits in the launcher");
      const shape = await frame.evaluate(() => ({
        slots: document.querySelectorAll("#autora-pmenu .pm-icons button").length,
        cols: getComputedStyle(document.querySelector("#autora-pmenu .pm-icons")!).gridTemplateColumns.split(" ").length,
        old: !!document.querySelector("#autora-menu"),
        univer: document.querySelectorAll("[data-u-context-menu-submenu], .univer-menu-root, [class*='univer-context-menu']").length,
      }));
      assert.equal(shape.cols, 5, "five across");
      assert.ok(shape.slots >= 8 && shape.slots <= 10, `two rows of quick icons (${shape.slots})`);
      assert.equal(shape.old, false, "the older Sheets menu is gone");
      assert.equal(shape.univer, 0, "the grid's own menu is not shown");
      assert.deepEqual(await groupsAt(0), ["All commands", "Autora"]);
      assert.equal(await frame.evaluate(() => document.getElementById("autora-rail")?.getAttribute("data-open")), "0", "the tool card is not shown with it");
      await page.screenshot({ path: "test-results/office-menu.png" }).catch(() => undefined);
    });

    await test("the quick icons start with a sheet's own: Bold, Italic, Underline, Cell colour, AutoSum, and Save", async () => {
      const ids = await frame.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-icons button")].map((b) => b.getAttribute("data-entry")));
      assert.deepEqual(ids.slice(0, 5), ["bold", "italic", "underline", "fill", "autosum"], ids.join(", "));
      assert.ok(ids.includes("@save"), `Save is one of them: ${ids.join(", ")}`);
    });

    await test("All commands holds Sheets' groups, File among them with Save, Undo and Redo", async () => {
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="0"] .pm-group[data-group="All commands"]') as HTMLElement).click());
      await until("the groups", async () => (await groupsAt(1)).length > 0, 3_000);
      const groups = await groupsAt(1);
      for (const g of ["Text", "Cell", "Numbers", "Rows & columns", "Data", "Formula", "File"]) assert.ok(groups.includes(g), `${g} is there: ${groups.join(", ")}`);
      await frame.evaluate(() => (document.querySelector('#autora-pmenu .pm-panel[data-depth="1"] .pm-group[data-group="File"]') as HTMLElement).click());
      await until("File's entries", async () => (await frame.locator('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]').count()) > 0, 3_000);
      const file = await frame.evaluate(() => [...document.querySelectorAll('#autora-pmenu .pm-panel[data-depth="2"] [data-entry]')].map((b) => b.getAttribute("data-entry")));
      for (const id of ["@save", "@new", "@load", "@download"]) assert.ok(file.includes(id), `${id} in File: ${file.join(", ")}`);
      // A sheet on a desktop has no bar (answer 9): Rename and Close are in File.
      assert.ok(file.includes("@rename") && file.includes("@close"), `Rename and Close in File: ${file.join(", ")}`);
      await page.screenshot({ path: "test-results/office-menu-file.png" }).catch(() => undefined);
    });

    await test("Escape, a click elsewhere or a wheel puts it away", async () => {
      await frame.locator(".pm-launch-in").press("Escape");
      await until("the menu to go", async () => !(await menuOpen()), 3_000);
      await rightClick();
      await page.mouse.click(cell.x + 300, cell.y + 200);
      await until("the menu to go", async () => !(await menuOpen()), 3_000);
      await rightClick();
      await page.mouse.wheel(0, 120);
      await until("the menu to go", async () => !(await menuOpen()), 3_000);
    });

    await test("Ctrl+B with nothing typed puts the menu away and goes to the sheet", async () => {
      await page.mouse.click(cell.x, cell.y);
      await rightClick();
      await frame.locator(".pm-launch-in").press("Control+b");
      await until("the menu to go", async () => !(await menuOpen()), 3_000);
    });

    await test("a typed command is pressed with Enter: the menu goes, or stays for the next when it is a toggle the editor shows", async () => {
      await rightClick();
      await frame.locator(".pm-launch-in").fill("italic");
      await until("Italic lit", async () => (await frame.evaluate(() => document.querySelector('#autora-pmenu [data-entry="italic"]')?.getAttribute("data-hit") ?? "")) !== "", 3_000);
      await frame.locator(".pm-launch-in").press("Enter");
      // Italic is a toggle: where the editor says whether it is on, the menu stays open for the next one (as ui-office-launcher checks
      // for Bold), and the press shows on its icon; where it cannot say, the menu goes.
      const pressed = () => frame.evaluate(() => document.querySelector('#autora-pmenu [data-entry="italic"]')?.getAttribute("aria-pressed") === "true");
      await until("Italic pressed, or the menu gone", async () => !(await menuOpen()) || (await pressed()), 3_000);
      if (await menuOpen()) {
        // Put away as any open menu is (the launcher still holds the typed word, which a first Escape would only clear).
        await page.mouse.click(cell.x + 300, cell.y + 200);
        await until("the menu to go", async () => !(await menuOpen()), 3_000);
      }
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
