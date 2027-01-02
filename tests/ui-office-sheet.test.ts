/**
 * What the menu does in a real workbook (docs/PANACEA-SPEC.md S-M6, S-K2; office/shim/rail.js, office/patches/0006 to 0012): as many rows or
 * columns as are picked go in and out at once, and a pick a column no longer reaches does not take the workbook down; a number keeps the
 * places it has when it is given more, and is never left as ####; what a cell has is shown pressed; entries about a filter, a formula or a
 * hidden row are there when there is one; the formula bar shows over the cell while it is typed in, and only then; and an editor whose
 * page went blank is opened again on the file, with a line that says so.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-sheet.test.ts
 */
import assert from "node:assert/strict";
import { sleep } from "./e2e-harness";
import { OfficePiece, officeTests, openOffice, until } from "./office-piece";

const ROWS = [["Town", "Boats", "Crew"], ["Amble", 12, 31], ["Craster", 4, 9], ["Seahouses", 9, 22], ["Beadnell", 3, 7]];
const shows = (sheet: OfficePiece, ...cells: string[]) => sheet.sheet<string[]>(`return ${JSON.stringify(cells)}.map((c) => s.getRange(c).getDisplayValue() ?? "");`);
const wide = (sheet: OfficePiece, col: number) => sheet.sheet<number>(`return Math.round(s.getSheet().getColumnWidth(${col}));`);
/** The words of a group's entries, with the menu left open. */
const words = (sheet: OfficePiece) => sheet.frame.evaluate(() => { const panels = document.querySelectorAll("#autora-pmenu .pm-panel"); return [...panels[panels.length - 1]!.querySelectorAll<HTMLElement>(":scope > .pm-row > button > span")].map((el) => el.textContent ?? ""); });
/** Whether an entry of the open group is shown pressed. */
const pressed = async (sheet: OfficePiece, id: string) => (await sheet.shown()).pressed.includes(id);

await officeTests(async ({ app, browser, test }) => {
  const one = await openOffice(app, browser, "xlsx", { rows: ROWS });
  const two = await openOffice(app, browser, "xlsx", { rows: ROWS });
  const three = await openOffice(app, browser, "xlsx", { rows: ROWS });

  const rows = async () => {
    const b3 = await one.cell("B3");
    await test("three rows picked by their numbers: the menu puts in or takes out three, says so, and offers nothing about columns", async () => {
      await one.press(await one.cell("2"));
      await one.press(await one.cell("4"), "left", { shift: true });
      await one.menu(b3);
      await one.group("Rows & columns");
      const said = await words(one);
      for (const w of ["Insert 3 rows", "Delete 3 rows", "Hide 3 rows"]) assert.ok(said.includes(w), `${w}: ${said.join(", ")}`);
      assert.deepEqual(said.filter((w) => /^(Insert|Delete|Hide|Show).*column/i.test(w)), []);
      await one.entry("delrow");
      await until("three rows gone", async () => (await shows(one, "A2", "A3")).join() === "Beadnell,", 4_000);
      await one.page.keyboard.press("Control+z");
      await until("three rows back", async () => (await shows(one, "A2", "A5")).join() === "Amble,Beadnell", 4_000);
    });
    await test("a whole row is picked and a column taken away under it: the workbook is still there", async () => {
      await one.press(b3);
      await one.choose(b3, "Rows & columns", "inscol");
      await until("a column more", async () => (await shows(one, "C1")).join() === "Boats", 4_000);
      await one.press(await one.cell("4"));
      await sleep(150);
      await one.page.keyboard.press("Control+z");
      await until("the column gone again", async () => (await shows(one, "B1", "C1")).join() === "Boats,Crew", 4_000);
      await sleep(300);
      assert.ok(await one.frame.evaluate(() => document.getElementById("root")!.childElementCount > 0 && !!document.querySelector("canvas[id^='univer-sheet-main-canvas']")), "the editor is still drawn");
    });
    await test("a row that is hidden is shown again from the rows round it, and there is nothing to show before that", async () => {
      await one.press(b3);
      await one.menu(b3);
      await one.group("Rows & columns");
      assert.deepEqual((await words(one)).filter((w) => /^Show/.test(w)), []);
      await one.entry("rows:hide");
      const hidden = () => one.sheet<boolean>("return s.getSheet().getRowVisible ? !s.getSheet().getRowVisible(2) : s.getSheet().getRowHeight(2) === 0;");
      await until("the row hidden", hidden, 4_000);
      await one.press(await one.cell("2"));
      await one.press(await one.cell("4"), "left", { shift: true });
      await one.menu(await one.cell("B4"));
      await one.group("Rows & columns");
      assert.ok((await words(one)).some((w) => /^Show/.test(w)), (await words(one)).join(", "));
      await one.entry("rows:show");
      await until("the row back", async () => !(await hidden()), 4_000);
    });
    await test("entries about a filter or a formula come with one", async () => {
      await one.press(b3);
      await one.menu(b3);
      await one.group("Data", "Filter");
      assert.deepEqual(await words(one), ["Filter", "Filter by conditions…"]);
      await one.closeMenu();
      await one.menu(b3);
      await one.group("Formula", "Check");
      assert.ok(!(await words(one)).includes("Cells it reads"));
      await one.closeMenu();
      const e2 = await one.cell("E2");
      await one.press(e2);
      await one.page.keyboard.type("=SUM(B2:B5)");
      await one.page.keyboard.press("Enter");
      await until("the sum", async () => (await shows(one, "E2")).join() === "28", 4_000);
      await one.press(e2);
      await one.menu(e2);
      await one.group("Formula", "Check");
      assert.ok((await words(one)).includes("Cells it reads"), (await words(one)).join(", "));
      await one.closeMenu();
    });

  };

  const numbers = async () => {
    const b4 = await two.cell("B4"), shown = async (what: string) => until(what, async () => (await shows(two, "B4")).join() === what, 4_000);
    await test("More decimals gives a whole number one place at a time, and Fewer takes them back", async () => {
      await two.press(b4);
      await two.choose(b4, "Numbers", "moredec");
      await shown("9.0");
      if (!(await two.menuUp())) await two.menu(b4).then(() => two.group("Numbers"));
      await two.entry("moredec");
      await shown("9.00");
      if (!(await two.menuUp())) await two.menu(b4).then(() => two.group("Numbers"));
      await two.entry("lessdec");
      await shown("9.0");
      await two.closeMenu();
    });
    await test("what the cell has is shown pressed: Currency, and Centre", async () => {
      for (const [group, id] of [["Numbers", "currency"], ["Cell", "centre"]] as const) {
        await two.menu(b4);
        await two.group(group);
        assert.equal(await pressed(two, id), false, `${id} before`);
        await two.entry(id);
        await until(`${id} pressed`, () => pressed(two, id), 4_000);
        await two.closeMenu();
      }
    });
    await test("a filter that is on is ticked in the menu", async () => {
      const id = "r:data:filter";
      await two.menu(b4);
      await two.group("Data", "Filter");
      assert.equal(await pressed(two, id), false);
      await two.entry(id);
      await sleep(600);
      await two.closeMenu();
      await two.menu(b4);
      await two.group("Data", "Filter");
      assert.equal(await pressed(two, id), true);
      await two.entry(id);
      await sleep(600);
      await two.closeMenu();
    });
    await test("a date typed in a narrow column makes room for itself, and one undo takes both back", async () => {
      const before = await wide(two, 4);
      await two.press(await two.cell("E3"));
      await two.page.keyboard.type("2023-03-15");
      await two.page.keyboard.press("Enter");
      await until(`a column wider than ${before}`, async () => (await wide(two, 4)) > before, 4_000);
      await two.page.keyboard.press("Control+z");
      await until("both back", async () => (await shows(two, "E3")).join() === "" && (await wide(two, 4)) === before, 4_000);
    });
    await two.page.close();
  };

  const editing = async () => {
    const bar = () => three.frame.evaluate(() => {
      const el = document.querySelector("[data-u-comp='formula-bar']"), r = el?.getBoundingClientRect();
      return el && r && r.width > 4 && r.height > 4 && r.right > 0 && r.bottom > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ? { x: r.x, y: r.y, bottom: r.bottom, right: r.right } : null;
    });
    await test("the formula bar is not there until a cell is typed in; then it is by that cell, and it goes with Enter", async () => {
      const c6 = await three.cell("C6");
      await three.press(c6);
      await sleep(300);
      assert.equal(await bar(), null);
      await three.page.keyboard.type("=SUM(B2:B5");
      await until("the bar", async () => !!(await bar()), 3_000);
      const at = (await bar())!;
      assert.ok(at.bottom <= c6.y && c6.y - at.bottom < 60, `just over the cell: ${JSON.stringify([at, c6])}`);
      assert.ok(at.x >= 0 && at.right <= await three.frame.evaluate(() => innerWidth), "all of it in the window");
      await three.page.keyboard.press("Enter");
      await until("the bar gone", async () => !(await bar()), 3_000);
      await until("the sum", async () => (await shows(three, "C6")).join() === "28", 4_000);
    });
    await test("an editor whose page went blank opens again on the file, and the window says so", async () => {
      await three.frame.evaluate(() => document.getElementById("root")!.replaceChildren());
      await until("the line that says it", async () => /opened again|again/i.test(await three.page.evaluate(() => document.querySelector(".office-how")?.textContent ?? "")), 6_000);
      const again = () => three.page.frames().find((f) => f.url().includes("/office-app/"));
      await until("the sheet", async () => !!(await again()?.evaluate(() => !!document.querySelector("canvas[id^='univer-sheet-main-canvas']"))), 40_000);
    });
    await three.page.close();
  };
  await Promise.all([rows(), numbers(), editing()]);

  // The browser lays out a frame that is out of sight without its hidden typing field, and a field with no height gets no caret.
  await test("a sheet that opened out of view, beside other pieces, takes what is typed into it", async () => {
    const id = one.session, page = one.page;
    const steps = [{ tools: [{ name: "office_create", args: { type: "docx", name: "notes", markdown: "# Notes\n\nOne." } }, { name: "office_create", args: { type: "pptx", name: "talk", spec: { pages: [{ elements: [{ type: "text", x: 80, y: 80, w: 600, h: 160, paragraphs: [{ runs: [{ text: "Talk" }] }] }] }] } } }] }];
    app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' } : req.tools.length === 0 ? { text: "SKIP" } : steps.shift() ?? { text: "Done." };
    await app.turn(id, "a document and a deck beside it", 120_000);
    app.decide = null;
    await page.locator('.pw-jump-dock button[data-jump="engine:slides"]').click();
    await sleep(1500);
    await page.reload();
    const piece = page.locator('.pw-engine[data-engine="sheets"]');
    await piece.waitFor({ timeout: 30_000 });
    let frame = page.mainFrame();
    await until("the workbook's frame", async () => { frame = (await (await piece.locator("iframe").first().elementHandle())!.contentFrame())!; return frame.evaluate(() => !!document.querySelector("html[data-rail-scanned] canvas[id^='univer-sheet-main-canvas']")); }, 60_000);
    await sleep(1500);
    assert.ok((await piece.boundingBox())!.x < 400, "it opened partly or wholly out of view");
    await page.locator('.pw-jump-dock button[data-jump="engine:sheets"]').click();
    await sleep(1500);
    const again = new OfficePiece(id, page, frame, false, '.pw-engine[data-engine="sheets"] iframe');
    await again.press(await again.cell("E6"));
    await page.keyboard.type("Written");
    await page.keyboard.press("Enter");
    await until("the words in the cell", async () => (await shows(again, "E6")).join() === "Written", 5_000);
  });
});
