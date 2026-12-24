/**
 * The one right-click menu in the three real editors (docs/PANACEA-SPEC.md S-M1, S-M2, S-M4, S-M7, S-M8; office/shim/rail.js), worked with
 * a real mouse and keyboard: a plain click brings nothing up; a right-click gives Autora's menu and not the editor's own, with the caret in
 * its launcher, ten quick icons in two rows of five and the groups, File last; Escape, a click elsewhere or a wheel puts it away and leaves
 * the work as it was, keys and all; a shortcut with nothing typed goes to the work; the menu key opens it on what is picked.
 *
 * Needs the app and the Office editors built (scripts/build-office.mjs); skips without them.
 *
 *   npx tsx tests/ui-office-menu.test.ts
 */
import assert from "node:assert/strict";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, until, type OfficePiece, type Spot } from "./office-piece";

/** What stands over the work: our menu's shape, and any menu or bar of the editor's own that can be seen. */
const over = (piece: OfficePiece) => piece.frame.evaluate(() => {
  const icons = document.querySelector("#autora-pmenu .pm-icons");
  return {
    menu: !!document.querySelector("#autora-pmenu .pm-panel"),
    across: icons ? getComputedStyle(icons).gridTemplateColumns.split(" ").length : 0,
    icons: icons?.querySelectorAll("button").length ?? 0,
    caret: document.activeElement?.className ?? "",
    theirs: [...document.querySelectorAll(".ctx-menu, [data-u-context-menu-submenu], [class*='univer-context-menu'], .ribbon, #autora-rail")]
      .filter((el) => el.getBoundingClientRect().width > 2 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((el) => el.className),
  };
});
const gone = (piece: OfficePiece) => until("the menu to go", async () => !(await piece.menuUp()), 3_000);

await officeTests(async ({ app, browser, test }) => {
  const doc = await openOffice(app, browser, "docx", { markdown: "# Memo\n\nHello team, the launch is on Friday.\n\nBring a coat.\n" });
  const sheet = await openOffice(app, browser, "xlsx", { rows: [["Breed", "Weight"], ["Beagle", 10.5], ["Collie", 22]] });
  const deck = await openOffice(app, browser, "pptx", { spec: { pages: [{ elements: [{ type: "shape", shape: "rect", x: 80, y: 80, w: 600, h: 160, fill: "#1F3A5F", paragraphs: [{ runs: [{ text: "Hello", sizePt: 40, color: "#FFFFFF" }] }] }] }] } });
  const bold = (cell: string) => sheet.sheet<boolean>(`return s.getRange("${cell}").getCellStyleData()?.bl === 1;`);

  /** The same in each editor: `at` is a place in the work, `beside` another; `icons` begin its quick icons, `groups` are some of its own. */
  const same = async (name: string, piece: OfficePiece, at: Spot, beside: Spot, icons: string[], groups: string[]) => {
    await test(`${name}: a click in the work, and a pick with Shift, bring nothing up`, async () => {
      await piece.press(at);
      await sleep(300);
      await piece.press(beside, "left", { shift: true });
      await sleep(400);
      const now = await over(piece);
      assert.equal(now.menu, false);
      assert.deepEqual(now.theirs, []);
      await piece.press(at);
    });
    await test(`${name}: a right-click gives Autora's menu, not the editor's own: the launcher with the caret, two rows of five icons, All commands and Autora`, async () => {
      await piece.menu(at);
      const now = await over(piece);
      assert.deepEqual([now.across, now.caret, now.theirs], [5, "pm-launch-in", []]);
      // Ten, less what there is nothing for yet: a file just opened has nothing to undo or to do again (S-M2a).
      assert.ok(now.icons >= 8 && now.icons <= 10, `${now.icons} icons`);
      const shown = await piece.shown();
      assert.deepEqual(shown.groups, ["All commands", "Autora"]);
      assert.deepEqual(shown.icons.slice(0, icons.length), icons);
      assert.ok(shown.icons.includes("@save"), `Save is one of them: ${shown.icons.join(", ")}`);
    });
    await test(`${name}: All commands has its groups, File last with what a file is for`, async () => {
      await piece.group();
      const has = (await piece.shown()).groups;
      for (const g of groups) assert.ok(has.includes(g), `${g} is there: ${has.join(", ")}`);
      assert.equal(has.at(-1), "File");
      await piece.group("File");
      const file = (await piece.shown()).entries;
      for (const id of ["@save", "@new", "@load", "@download", "@rename", "@close"]) assert.ok(file.includes(id), `${id} in File: ${file.join(", ")}`);
    });
    await test(`${name}: Escape, a click elsewhere and a wheel each put it away`, async () => {
      await piece.closeMenu();
      await piece.menu(at);
      await piece.press(beside);
      await gone(piece);
      await piece.menu(at);
      await piece.point(beside);
      await piece.page.mouse.wheel(0, 120);
      await gone(piece);
      await piece.page.mouse.wheel(0, -120);
      await sleep(200);
    });
  };

  await Promise.all([
    (async () => {
      const first = await doc.line(0), second = await doc.line(1);
      await same("Documents", doc, first, second, ["bold", "italic", "underline"], ["Text", "Paragraph", "Styles", "Insert", "Page", "Review"]);
      await test("Documents: the menu key opens it on the words that are picked, which are picked again when it goes, so typing goes on there", async () => {
        const on = await doc.point({ x: first.x - 15, y: first.y });
        await doc.page.mouse.dblclick(on.x, on.y);
        const word = await doc.frame.evaluate(() => String(getSelection()));
        assert.match(word, /^Hello/);
        await doc.page.keyboard.press("Shift+F10");
        await until("the menu", doc.menuUp, 3_000);
        const menu = await doc.frame.evaluate(() => { const r = document.querySelector("#autora-pmenu .pm-panel")!.getBoundingClientRect(); return { x: r.x, y: r.y }; });
        assert.ok(Math.abs(menu.x - first.x) < 160 && menu.y > first.y && menu.y - first.y < 60, `by the word, not in a corner: ${JSON.stringify([menu, first])}`);
        await doc.page.keyboard.press("Escape");
        await gone(doc);
        assert.equal(await doc.frame.evaluate(() => String(getSelection())), word);
        await doc.page.keyboard.type("Good");
        await until("the word typed over", async () => (await doc.frame.evaluate(() => document.querySelector(".ProseMirror p")!.textContent!)).includes("Good"), 3_000);
      });
      await test("Documents: a press is the last word: what the mouse was about to open before it does not open after it", async () => {
        await doc.menu(second);
        const row = (name: string) => doc.frame.locator(`#autora-pmenu .pm-panel[data-depth="0"] [data-group="${name}"]`);
        const open = () => doc.frame.evaluate(() => [...document.querySelectorAll('#autora-pmenu .pm-panel[data-depth="0"] [aria-expanded="true"]')].map((b) => (b as HTMLElement).dataset.group));
        await row("All commands").click();
        await row("Autora").click();
        // A press with no mouse behind it, as a screen reader or a switch makes one, straight after.
        await row("All commands").dispatchEvent("click");
        assert.deepEqual(await open(), ["All commands"]);
        await sleep(600);
        assert.deepEqual(await open(), ["All commands"], "it is still the one open");
        await doc.page.keyboard.press("Escape"); await doc.page.keyboard.press("Escape");
        if (await doc.menuUp()) await doc.page.keyboard.press("Escape");
        await gone(doc);
      });
    })(),
    (async () => {
      const b2 = await sheet.cell("B2");
      await same("Sheets", sheet, b2, await sheet.cell("H22"), ["bold", "italic", "underline", "fill", "autosum"], ["Text", "Cell", "Numbers", "Rows & columns", "Data", "Formula"]);
      await test("Sheets: a shortcut with nothing typed puts the menu away and works on the cell", async () => {
        await sheet.press(b2);
        await sheet.menu(b2);
        await sheet.page.keyboard.press("Control+b");
        await gone(sheet);
        await until("the cell in bold", () => bold("B2"), 3_000);
      });
      await test("Sheets: a command typed and pressed with Enter works on the cell; it is a switch, so the menu is still there, showing it pressed", async () => {
        await sheet.menu(b2);
        await sheet.page.keyboard.type("italic");
        await sheet.frame.waitForSelector('#autora-pmenu .pm-hitrow[aria-selected="true"][data-hit="italic"]', { timeout: 3_000 });
        await sheet.page.keyboard.press("Enter");
        await until("the cell in italics", () => sheet.sheet<boolean>(`return s.getRange("B2").getCellStyleData()?.it === 1;`), 3_000);
        assert.equal(await sheet.menuUp(), true);
        await until("Italic pressed", async () => (await sheet.shown()).pressed.includes("italic"), 3_000);
        await sheet.closeMenu();
      });
      await test("Sheets: Ctrl+Z straight after an entry from inside a group takes it back: the keys are the sheet's again", async () => {
        await sheet.choose(b2, "Rows & columns", "delrow");
        await until("the row gone", () => sheet.sheet<boolean>(`return s.getRange("A2").getDisplayValue() === "Collie";`), 3_000);
        await sheet.page.keyboard.press("Control+z");
        await until("the row back", () => sheet.sheet<boolean>(`return s.getRange("A2").getDisplayValue() === "Beagle";`), 3_000);
      });
      await test("Sheets: the menu lies over a pane the editor has open at the side", async () => {
        await sheet.choose(b2, "Data", "cond");
        const pane = () => sheet.frame.evaluate(() => { const r = document.querySelector("[data-u-comp='sidebar']")?.getBoundingClientRect(); return r && r.width > 40 ? { x: r.x, y: r.y } : null; });
        await until("the pane", async () => !!(await pane()), 5_000);
        const at = (await pane())!;
        await sheet.menu({ x: at.x - 30, y: b2.y });
        await sheet.group();
        const under = await sheet.frame.evaluate((left) => {
          const seen: string[] = [];
          for (const p of document.querySelectorAll("#autora-pmenu .pm-panel")) {
            const r = p.getBoundingClientRect(), x = Math.max(r.x, left) + 6;
            if (x < r.right) for (const y of [r.y + 6, r.y + r.height / 2, r.bottom - 6]) if (!p.contains(document.elementFromPoint(x, y))) seen.push(`${x},${y}`);
          }
          return seen;
        }, at.x);
        assert.deepEqual(under, []);
        await sheet.closeMenu();
      });
    })(),
    (async () => {
      const box = await deck.slide(380, 160);
      await same("Slides", deck, box, await deck.slide(900, 600), ["bold", "italic"], ["Slide", "Text", "Insert", "Arrange", "Motion", "Present"]);
      await test("Slides: a box pressed and right-pressed at once is not a double click: its words are not opened for typing, and the menu has the keys", async () => {
        const on = await deck.point(box);
        await sleep(500);
        await deck.page.mouse.click(on.x, on.y);
        await sleep(60);
        await deck.page.mouse.click(on.x, on.y, { button: "right" });
        await until("the menu", deck.menuUp, 3_000);
        await sleep(400);
        assert.deepEqual(await deck.frame.evaluate(() => [!!document.querySelector(".slide-text-editor"), document.activeElement?.className]), [false, "pm-launch-in"]);
        await deck.closeMenu();
        // Pressed twice, they still are.
        await sleep(500);
        await deck.page.mouse.dblclick(on.x, on.y);
        await until("the words open for typing", () => deck.frame.evaluate(() => !!document.querySelector(".slide-text-editor")), 3_000);
        await deck.page.keyboard.press("Escape");
      });
    })(),
  ]);
});
