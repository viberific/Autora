/**
 * A chart on a sheet goes with its rows: one deleted is gone from the chart too, and one put back is there again.
 *
 *   npx tsx tests/ui-office-chart-rows.test.ts
 */
import assert from "node:assert/strict";
import { officeTests, openOffice, until } from "./office-piece";
import { sleep } from "./e2e-harness";

await officeTests(async ({ app, browser, test }) => {
  await test("a row deleted from a chart's cells is gone from the chart, and Undo brings both back", async () => {
    const piece = await openOffice(app, browser, "xlsx", { rows: [["Town", "Boats"], ["Amble", 1], ["Craster", 5], ["Seahouses", 3], ["Blyth", 8]] });
    const from = await piece.onScreen(await piece.cell("A1")), to = await piece.onScreen(await piece.cell("B5"));
    await piece.page.mouse.move(from.x, from.y);
    await piece.page.mouse.down();
    await piece.page.mouse.move(to.x, to.y, { steps: 8 });
    await piece.page.mouse.up();
    await sleep(300);
    // Found by its name; the first entry of its list is the suggestions, the second a column chart.
    await piece.menu(await piece.cell("A3"));
    await piece.page.keyboard.type("Chart", { delay: 30 });
    await sleep(500);
    await piece.page.keyboard.press("Enter");
    await sleep(600);
    await piece.page.keyboard.press("ArrowDown");
    await piece.page.keyboard.press("Enter");
    const words = () => piece.frame.evaluate(() => document.querySelector(".xlsx-chart")?.textContent ?? "");
    await until("the chart", async () => (await words()).includes("Craster"));
    await piece.choose(await piece.cell("3"), "Rows & columns", "delrow");
    await until("the chart without the row", async () => { const now = await words(); return !now.includes("Craster") && now.includes("Amble") && now.includes("Blyth"); });
    await piece.page.keyboard.press("Control+z");
    await until("the row back on the chart", async () => (await words()).includes("Craster"));
    assert.ok((await words()).includes("Seahouses"));
  });
});
