/**
 * A table typed in where it stands on the canvas: New › Table, cells, Enter and Tab, rows and columns from its menu, undo.
 *
 *   npx tsx tests/ui-table.test.ts      (needs `npm run build`)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { emptySpot as spotOn, workspaceReady } from "./ui-workspace-ready";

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
    const s = await app.newSession("Table", "build");
    const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    await app.api("POST", `/api/panacea/${s}/open`);
    await page.waitForSelector(".pa-board");
    await workspaceReady(page, { blank: true });
    const table = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc.surfaces[0]?.table;
    const until = async (what: string, want: unknown, fn: () => Promise<unknown>, ms = 8000) => {
      const end = Date.now() + ms;
      let got: unknown;
      while (Date.now() < end) { got = await fn().catch(() => null); if (JSON.stringify(got) === JSON.stringify(want)) return; await sleep(150); }
      assert.deepEqual(got, want, what);
    };
    const said = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label"));

    await test("New › Table is a table to type in at once: its first heading is being written, with no turn", async () => {
      const spot = await spotOn(page);
      await page.mouse.click(spot.x, spot.y, { button: "right" });
      await page.getByRole("menu", { name: "Board", exact: true }).getByRole("menuitem", { name: /^New/ }).hover();
      await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Table", exact: true }).click();
      await page.locator(".pa-surface.is-data .pa-cell").waitFor();
      assert.equal(await said(), "Column heading");
      assert.equal(app.seen.length, 0);
    });

    await test("Tab goes across, past the last column down; Enter goes down; numbers become numbers", async () => {
      await page.keyboard.type("Item"); await page.keyboard.press("Tab");
      await page.keyboard.type("Price"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
      await page.keyboard.type("Rope"); await page.keyboard.press("Tab");
      await page.keyboard.type("$12"); await page.keyboard.press("Enter");
      await page.keyboard.type("$900"); await page.keyboard.press("Enter"); await page.keyboard.press("Escape");
      await until("kept", [["Item", "Price", "Column 3"], ["Rope", 12, null], [null, 900, null]], async () => { const t = await table(); return [t.columns.map((c: any) => c.name), t.rows[0], t.rows[1]]; });
      assert.equal((await table()).columns[1].type, "number");
    });

    await test("a press on a cell writes in it, and leaving it keeps what it says; Escape does not", async () => {
      await page.locator(".pa-surface.is-data td").nth(3).click();
      assert.equal(await said(), "Item, row 2");
      await page.keyboard.type("Tent"); await page.locator(".pa-surface.is-data td").nth(6).click();
      await until("kept on leaving", "Tent", async () => (await table()).rows[1][0]);
      await page.keyboard.type("nothing"); await page.keyboard.press("Escape");
      await sleep(400);
      assert.equal((await table()).rows[2][0], null);
    });

    await test("its menu adds and deletes the row and column that were pressed, and Undo is one step", async () => {
      const menu = page.getByRole("menu", { name: "Table", exact: true });
      const pick = async (name: string | RegExp) => {
        await page.locator(".pa-surface.is-data td").nth(1).click({ button: "right" });
        await menu.getByRole("menuitem", { name: /^All commands/ }).hover();
        await page.getByRole("menuitem", { name: /^Rows and columns/ }).hover();
        await page.getByRole("menu", { name: "Rows and columns" }).getByRole("menuitem", { name }).click();
      };
      await pick("Add a row below");
      await page.locator(".pa-cell").waitFor();
      assert.equal(await said(), "Price, row 2");
      await page.keyboard.type("$40"); await page.keyboard.press("Escape");
      await until("the row is under the one pressed", ["Rope", null, "Tent"], async () => (await table()).rows.slice(0, 3).map((r: any) => r[0]));
      await pick("Add a column after Price");
      await page.keyboard.type("Shop"); await page.keyboard.press("Escape");
      await pick("Delete Price");
      await until("the column went", ["Item", "Column 4", "Column 3"], async () => (await table()).columns.map((c: any) => c.name));
      await page.locator(".pa-surface.is-data").focus();
      await page.keyboard.press("Control+z");
      await until("and came back with its numbers", [12, null, 900], async () => (await table()).rows.slice(0, 3).map((r: any) => r[1]));
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
}

main().then(() => { console.log(`\n${passed} passed`); process.exit(0); }, (err) => { console.error(err); process.exit(1); });
